// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { buildSvgImageMarkup } from '../../../app/utils/artifact-svg-image'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

function readImage(content: string, color?: string): Element {
  const markup = buildSvgImageMarkup(content, color)
  const file = new DOMParser().parseFromString(markup ?? '', 'image/svg+xml')

  expect(file.querySelector('parsererror')).toBeNull()

  return file.documentElement
}

describe('buildSvgImageMarkup', () => {
  it('keeps a valid file and its drawing', () => {
    const root = readImage(
      `<?xml version="1.0"?><svg xmlns="${SVG_NAMESPACE}" `
      + 'viewBox="0 0 10 20"><circle r="4"/></svg>',
    )

    expect(root.namespaceURI).toBe(SVG_NAMESPACE)
    expect(root.getAttribute('viewBox')).toBe('0 0 10 20')
    expect(root.querySelector('circle')?.getAttribute('r')).toBe('4')
  })

  it('adds the namespace that an image needs', () => {
    const root = readImage(
      '<svg viewBox="0 0 10 10"><linearGradient id="a"/><path/></svg>',
    )

    expect(root.namespaceURI).toBe(SVG_NAMESPACE)
    expect(root.querySelector('linearGradient')).not.toBeNull()
  })

  it('adds a view box from the size, so that the image can scale', () => {
    expect(readImage('<svg width="300px" height="150"><path/></svg>')
      .getAttribute('viewBox')).toBe('0 0 300 150')
    expect(readImage('<svg width="100%" height="150"><path/></svg>')
      .hasAttribute('viewBox')).toBe(false)
  })

  it('sets the color behind currentColor only when the source has none', () => {
    expect(readImage('<svg><path/></svg>', 'rgb(1, 2, 3)').getAttribute('color'))
      .toBe('rgb(1, 2, 3)')
    expect(readImage('<svg color="red"><path/></svg>', 'rgb(1, 2, 3)')
      .getAttribute('color')).toBe('red')
  })

  it('answers null when there is no SVG', () => {
    expect(buildSvgImageMarkup('')).toBeNull()
    expect(buildSvgImageMarkup('A plain text')).toBeNull()
    expect(buildSvgImageMarkup('<p>Hello</p>')).toBeNull()
  })

  it('answers null when there is nothing to draw', () => {
    expect(buildSvgImageMarkup('<svg></svg>')).toBeNull()
    expect(buildSvgImageMarkup('<svg><g><title>Sun</title></g></svg>'))
      .toBeNull()
  })

  it('answers null for a drawing that would freeze the page', () => {
    expect(buildSvgImageMarkup(
      '<svg><g id="a"><use href="#a"/></g></svg>',
    )).toBeNull()
  })
})
