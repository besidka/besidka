// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  estimateSvgDrawingCost,
  hasSvgDrawing,
  SVG_PREVIEW_MAX_COST,
} from '../../../app/utils/artifact-svg-cost'

const SHAPE = '<path d="M0 0h9"/>'

function parse(content: string): Element {
  return new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${content}</svg>`,
    'image/svg+xml',
  ).documentElement
}

function getCost(content: string): number {
  return estimateSvgDrawingCost(parse(content))
}

function nest(
  levels: number,
  copies: number,
  build: (level: number, inner: string) => string,
  copy: (level: number) => string,
): string {
  return Array.from({ length: levels }, (_, index) => {
    const level = index + 1
    const inner = index ? copy(index).repeat(copies) : SHAPE

    return build(level, inner)
  }).join('') + copy(levels).repeat(copies)
}

describe('estimateSvgDrawingCost', () => {
  it('keeps ordinary and detailed drawings far below the limit', () => {
    const chart = Array.from({ length: 200 }, (_, index) => {
      return `<g><rect x="${index}" width="8" height="90" fill="#0af"/>`
        + `<text x="${index}" y="99">Label ${index}</text></g>`
    }).join('')
    const icon = '<defs><linearGradient id="g"><stop offset="0"/>'
      + '</linearGradient><filter id="f"><feGaussianBlur stdDeviation="4"/>'
      + '<feOffset dy="2"/></filter></defs>'
      + '<circle r="40" fill="url(#g)" filter="url(#f)"/>'

    expect(getCost(chart)).toBeLessThan(SVG_PREVIEW_MAX_COST / 5)
    expect(getCost(icon)).toBeLessThan(SVG_PREVIEW_MAX_COST / 10)
  })

  it('ignores metadata and other text that is not drawn', () => {
    const metadata = `<metadata>${'x'.repeat(200_000)}</metadata>`

    expect(getCost(`${metadata}${SHAPE}`)).toBe(getCost(SHAPE))
  })

  it('counts every copy that nested use elements make', () => {
    const fractal = nest(
      10,
      3,
      (level, inner) => `<g id="s${level}">${inner}</g>`,
      level => `<use href="#s${level}"/>`,
    )

    expect(fractal.length).toBeLessThan(1500)
    expect(getCost(fractal)).toBeGreaterThan(3 ** 10)
  })

  it.each([
    ['mask', 'mask'],
    ['clip path', 'clipPath'],
    ['pattern', 'pattern'],
  ])('counts nested copies of a %s', (_name, tag) => {
    const attribute = {
      mask: 'mask',
      clipPath: 'clip-path',
      pattern: 'fill',
    }[tag]
    const content = nest(
      5,
      9,
      (level, inner) => `<${tag} id="m${level}">${inner}</${tag}>`,
      level => `<rect ${attribute}="url(#m${level})"/>`,
    )

    expect(getCost(content)).toBeGreaterThan(SVG_PREVIEW_MAX_COST)
  })

  it('counts a marker once for each point of the line', () => {
    const marker = `<marker id="m">${SHAPE.repeat(10)}</marker>`
    const points = '1,2 '.repeat(500)

    expect(getCost(`${marker}<polyline points="${points}"/>`))
      .toBeLessThan(SVG_PREVIEW_MAX_COST)
    expect(getCost(
      `${marker}<polyline points="${points}" marker-mid="url(#m)"/>`,
    )).toBeGreaterThan(SVG_PREVIEW_MAX_COST / 2)
  })

  it('counts filters apart, from attributes and from CSS', () => {
    const filter = '<filter id="f"><feGaussianBlur stdDeviation="9"/></filter>'

    expect(getCost(filter + '<rect filter="url(#f)"/>'.repeat(100)))
      .toBeGreaterThan(SVG_PREVIEW_MAX_COST)
    expect(getCost('<rect style="filter: blur(9px)"/>'.repeat(100)))
      .toBeGreaterThan(SVG_PREVIEW_MAX_COST)
    expect(getCost(
      `<style>rect{filter:drop-shadow(0 0 9px red)}</style>${
        '<rect/>'.repeat(100)}`,
    )).toBeGreaterThan(SVG_PREVIEW_MAX_COST)
  })

  it('counts a long path and a long text', () => {
    expect(getCost(`<path d="M0 0${'l1 1'.repeat(50_000)}"/>`))
      .toBeGreaterThan(SVG_PREVIEW_MAX_COST)
    expect(getCost(`<text>${'word '.repeat(50_000)}</text>`))
      .toBeGreaterThan(SVG_PREVIEW_MAX_COST)
  })

  it('stops at too many elements and at very deep nesting', () => {
    expect(getCost('<g/>'.repeat(SVG_PREVIEW_MAX_COST + 1))).toBe(Infinity)
    expect(getCost(`${'<g>'.repeat(300)}${SHAPE}${'</g>'.repeat(300)}`))
      .toBe(Infinity)
  })

  it('stops at a circle of references', () => {
    expect(getCost('<g id="a"><use href="#a"/></g>')).toBe(Infinity)
    expect(getCost(
      '<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>',
    )).toBe(Infinity)
  })

  it('follows a reference that an animation puts in later', () => {
    const group = `<g id="big">${SHAPE.repeat(100)}</g>`

    expect(getCost(
      group + '<use><set attributeName="href" to="#big"/></use>'.repeat(90),
    )).toBeGreaterThan(SVG_PREVIEW_MAX_COST)
    expect(getCost(
      `${group}<animate href="#big" attributeName="x" to="1"/>`,
    )).toBeLessThan(SVG_PREVIEW_MAX_COST / 10)
  })

  describe('style elements', () => {
    const MASK = `<mask id="m">${SHAPE.repeat(100)}</mask>`
    const SHAPES = '<path class="a"/>'.repeat(100)

    it('follows the references of a rule', () => {
      expect(getCost(`<style>.b{mask:url(#m)}</style>${MASK}${SHAPES}`))
        .toBeLessThan(SVG_PREVIEW_MAX_COST / 10)
      expect(getCost(`<style>.a{mask:url(#m)}</style>${MASK}${SHAPES}`))
        .toBeGreaterThan(SVG_PREVIEW_MAX_COST)
      expect(getCost(
        `<style>@media screen{.a{mask:url("#m")}}</style>${MASK}${SHAPES}`,
      )).toBeGreaterThan(SVG_PREVIEW_MAX_COST)
    })

    it('reads ordinary rules without counting them', () => {
      const css = '@import url("https://example.com/css?a=1;700&amp;b=2");'
        + '@font-face{src:url(a.woff2)}'
        + '/* Colors */ .a{fill:#f00}'
        + '@keyframes spin{0%{fill:#fff}to{transform:rotate(1turn)}}'

      expect(getCost(`<style>${css}</style>${SHAPES}`))
        .toBe(getCost(SHAPES))
    })

    it.each([
      ['a nested rule', '.a{mask:url(#m);.b{fill:red}}'],
      ['a rule after a nested one', '.a{.b{fill:red}mask:url(#m)}'],
      ['a parent selector', '.a{&amp;{mask:url(#m)}}'],
      ['a rule that never closes', '.a{mask:url(#m)'],
      ['an escape', '.a{mask:url(\\23 m)}'],
      ['a custom property', ':root{--x:url(#m)}'],
      ['a string that looks like a comment',
        '.b{content:"/*"}.a{mask:url(#m)}/**/'],
      ['a selector that the browser cannot read', '..a{mask:url(#m)}'],
      ['another style sheet', '@import "data:text/css,.a{}"'],
    ])('stops at %s', (_name, css) => {
      expect(getCost(`<style>${css}</style>${MASK}${SHAPES}`)).toBe(Infinity)
    })

    it('stops at too many rules with references', () => {
      expect(getCost(
        `<style>${'*{mask:url(#m)}'.repeat(201)}</style>${SHAPE}`,
      )).toBe(Infinity)
    })
  })

  it.each([
    ['an SVG inside a data URL',
      '<image href="data:image/svg+xml,%3Csvg/%3E"/>'],
    ['the same with a line break',
      '<image href="da&#10;ta:image/svg+xml,%3Csvg/%3E"/>'],
    ['an encoded reference', '<g id="a"/><use href="#%61"/>'],
    ['an escaped reference', '<rect fill="url(\\23 a)"/>'],
    ['an id that a reference cannot be read from', '<g id="a)b"/>'],
  ])('stops at %s', (_name, content) => {
    expect(getCost(content)).toBe(Infinity)
  })

  it.each([
    'url(', '/*a', 'a', '--a:', 'data:', '#', '-', '{', '}', '#%',
  ])('reads half a megabyte of "%s" at once', (text) => {
    const content = text.repeat(Math.floor(500_000 / text.length))
    const start = performance.now()

    getCost(`<style>${content}</style><rect fill="${content}"/>`)

    expect(performance.now() - start).toBeLessThan(2000)
  })

  it('allows a photo inside a data URL', () => {
    expect(getCost('<image href="data:image/png;base64,iVBORw0KGgo="/>'))
      .toBeLessThan(10)
  })
})

describe('hasSvgDrawing', () => {
  it('needs an element that puts something on the screen', () => {
    expect(hasSvgDrawing(parse(`<g>${SHAPE}</g>`))).toBe(true)
    expect(hasSvgDrawing(parse('<use href="#a"/>'))).toBe(true)
    expect(hasSvgDrawing(parse(''))).toBe(false)
    expect(hasSvgDrawing(parse('<title>Sun</title><g/>'))).toBe(false)
  })
})
