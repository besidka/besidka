/**
 * At this cost a desktop Chromium blocks the page for about 40 ms at most and
 * paints in under half a second (docs/artifacts/panel.md has the numbers).
 * Ordinary drawings stay far below it.
 */
export const SVG_PREVIEW_MAX_COST = 8000

const MAX_DEPTH = 200
const MAX_CSS_REFERENCE_RULES = 200
const MAX_CSS_REFERENCE_CHARACTERS = 500_000
const PATH_CHARACTERS_PER_UNIT = 10
const TEXT_CHARACTERS_PER_UNIT = 20
const FILTER_COST = 100
const TEXT_NODE_TYPE = 3

const ELEMENT_COSTS: Record<string, number> = {
  mask: 15,
  clipPath: 15,
}
const UNDRAWN_ELEMENTS = new Set([
  'metadata',
  'title',
  'desc',
  'script',
  'style',
])
const ANIMATION_ELEMENTS = new Set([
  'animate',
  'animateMotion',
  'animateTransform',
  'set',
])
const DRAWN_ELEMENTS = [
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'image',
  'use',
  'foreignObject',
].join(',')

const REFERENCE_PATTERN = /#([^\s"'();,]+)/g
const NUMBER_PATTERN = /\d+(?:\.\d+)?/g
const MARKER_ATTRIBUTE_PATTERN = /^(?:marker(?:-start|-mid|-end)?|style)$/
const FILTER_FUNCTION_PATTERN = /(?:blur|drop-shadow)\(/i
const CSS_BRACE_PATTERN = /([{}])/
const CSS_DECLARATION_END_PATTERN = /[;{}]/
const CSS_URL_PATTERN = /url\(/i
const CSS_NESTING_PATTERN = /&|:scope/i
const LINE_BREAK_PATTERN = /[\t\n\r]/g
const EMBEDDED_FILE_PATTERN = /svg|css/i
const ENCODED_CHARACTER_PATTERN = /%[\da-f]{2}/i
const UNSAFE_ID_PATTERN = /[\s"'();,]/

interface CostContext {
  elementsById: Map<string, Element>
  cssByElement: Map<Element, string>
  costs: Map<Element, number>
  open: Set<Element>
}

function readCss(root: Element): string {
  return Array.from(root.querySelectorAll('style'))
    .map(element => element.textContent ?? '')
    .join('\n')
}

/** The text without comments, or `null` when a comment holds a `url()`. */
function removeCssComments(source: string): string | null {
  let css = ''
  let position = 0

  while (position < source.length) {
    const start = source.indexOf('/*', position)

    if (start === -1) {
      return css + source.slice(position)
    }

    const close = source.indexOf('*/', start + 2)
    const end = close === -1 ? source.length : close + 2

    if (CSS_URL_PATTERN.test(source.slice(start, end))) {
      return null
    }

    css += source.slice(position, start)
    position = end
  }

  return css
}

function hasLocalUrl(css: string): boolean {
  return css.split(CSS_URL_PATTERN)
    .slice(1)
    .some(part => (part.split(')', 1)[0] ?? '').includes('#'))
}

interface CssRule {
  selector: string
  declarations: string
}

/**
 * The innermost rules, and the text that is in none of them: what surrounds a
 * nested rule, an `@import`, a rule that never closes.
 */
function readCssRules(css: string): { rules: CssRule[], rest: string } {
  const parts = css.split(CSS_BRACE_PATTERN)
  const rules: CssRule[] = []
  let rest = ''

  for (let index = 0; index < parts.length; index += 2) {
    const text = parts[index] ?? ''
    const isBody = parts[index - 1] === '{' && parts[index + 1] === '}'

    if (isBody) {
      const prelude = parts[index - 2] ?? ''

      rules.push({
        selector: prelude.slice(prelude.lastIndexOf(';') + 1).trim(),
        declarations: text,
      })
    } else {
      rest += `${text};`
    }
  }

  return { rules, rest }
}

/**
 * The declarations of the `<style>` rules that point at another element or
 * use a filter, by the element they apply to. `null` when a reference is
 * somewhere this reader does not follow, or when there are too many. Throws on
 * a selector that the browser cannot read.
 */
function mapCssToElements(
  root: Element,
  source: string,
): Map<Element, string> | null {
  const css = removeCssComments(source)

  if (css === null) {
    return null
  }

  const { rules, rest } = readCssRules(css)

  if (hasLocalUrl(rest)) {
    return null
  }

  const referenceRules = rules.filter(({ selector, declarations }) => {
    return selector.toLowerCase() !== '@font-face'
      && (CSS_URL_PATTERN.test(declarations)
        || FILTER_FUNCTION_PATTERN.test(declarations))
  })

  if (
    referenceRules.length > MAX_CSS_REFERENCE_RULES
    || referenceRules.some(rule => CSS_NESTING_PATTERN.test(rule.selector))
  ) {
    return null
  }

  const cssByElement = new Map<Element, string>()
  let characters = 0

  for (const { selector, declarations } of referenceRules) {
    const elements = Array.from(root.querySelectorAll(selector))

    if (root.matches(selector)) {
      elements.push(root)
    }

    characters += elements.length * declarations.length

    if (characters > MAX_CSS_REFERENCE_CHARACTERS) {
      return null
    }

    for (const element of elements) {
      cssByElement.set(
        element,
        `${cssByElement.get(element) ?? ''} ${declarations}`,
      )
    }
  }

  return cssByElement
}

function countPoints(element: Element): number {
  const points = element.getAttribute('d') ?? element.getAttribute('points')
  const numbers = points?.match(NUMBER_PATTERN)?.length ?? 4

  return Math.max(Math.ceil(numbers / 2), 1)
}

function getOwnCost(element: Element): number {
  const name = element.localName
  const pathLength = (element.getAttribute('d')?.length ?? 0)
    + (element.getAttribute('points')?.length ?? 0)
  const textLength = Array.from(element.childNodes)
    .filter(node => node.nodeType === TEXT_NODE_TYPE)
    .reduce((length, node) => {
      return length + (node.nodeValue?.trim().length ?? 0)
    }, 0)
  const isFilterPrimitive = element.parentElement?.localName === 'filter'

  return (ELEMENT_COSTS[name] ?? 1)
    + pathLength / PATH_CHARACTERS_PER_UNIT
    + textLength / TEXT_CHARACTERS_PER_UNIT
    + (isFilterPrimitive ? FILTER_COST : 0)
}

function getReferencesCost(
  element: Element,
  context: CostContext,
  depth: number,
): number {
  const values = Array.from(element.attributes)
    .filter((attribute) => {
      return !(attribute.localName === 'href'
        && ANIMATION_ELEMENTS.has(element.localName))
    })
    .map(attribute => ({ name: attribute.localName, value: attribute.value }))

  values.push({
    name: 'style',
    value: context.cssByElement.get(element) ?? '',
  })

  let cost = 0

  for (const { name, value } of values) {
    if (FILTER_FUNCTION_PATTERN.test(value)) {
      cost += FILTER_COST
    }

    for (const [, id] of value.matchAll(REFERENCE_PATTERN)) {
      const target = context.elementsById.get(id!)

      if (!target) {
        continue
      }

      const copies = target.localName === 'marker'
        && MARKER_ATTRIBUTE_PATTERN.test(name)
        ? countPoints(element)
        : 1

      cost += copies * getElementCost(target, context, depth + 1)
    }
  }

  return cost
}

function getElementCost(
  element: Element,
  context: CostContext,
  depth: number,
): number {
  if (UNDRAWN_ELEMENTS.has(element.localName)) {
    return 0
  }

  const known = context.costs.get(element)

  if (known !== undefined) {
    return known
  }

  if (depth > MAX_DEPTH || context.open.has(element)) {
    return Infinity
  }

  context.open.add(element)

  let cost = getOwnCost(element) + getReferencesCost(element, context, depth)

  for (const child of Array.from(element.children)) {
    cost += getElementCost(child, context, depth + 1)
  }

  context.open.delete(element)
  context.costs.set(element, cost)

  return cost
}

function hasEmbeddedFile(value: string): boolean {
  return value.replace(LINE_BREAK_PATTERN, '')
    .toLowerCase()
    .split('data:')
    .slice(1)
    .some(part => EMBEDDED_FILE_PATTERN.test(part.split(',', 1)[0] ?? ''))
}

function hasHiddenUrl(value: string): boolean {
  return value.includes('--')
    && value.split(CSS_DECLARATION_END_PATTERN).some((declaration) => {
      return declaration.trimStart().startsWith('--')
        && CSS_URL_PATTERN.test(declaration)
    })
}

/** Works in linear time: one value can be half a megabyte long. */
function hasUnreadableReference(value: string): boolean {
  return value.includes('\\')
    || hasHiddenUrl(value)
    || hasEmbeddedFile(value)
    || Array.from(value.matchAll(REFERENCE_PATTERN))
      .some(([reference]) => ENCODED_CHARACTER_PATTERN.test(reference))
}

export function hasSvgDrawing(root: Element): boolean {
  return !!root.querySelector(DRAWN_ELEMENTS)
}

/**
 * How much work a browser has to draw this SVG, in elements after every
 * reference (`<use>`, masks, patterns, clips, markers, filters) is replaced
 * by a copy of what it points at. A few nested references make tens of
 * thousands of copies from 1 KB of text and freeze the page. Each element is
 * counted once and remembered, so the estimate itself stays fast. What cannot
 * be estimated costs `Infinity`: a circle of references, very deep nesting,
 * an SVG or CSS file inside a data URL, and a reference that is escaped or
 * otherwise hidden from this reader.
 */
export function estimateSvgDrawingCost(root: Element): number {
  const css = readCss(root)
  const elements = Array.from(root.querySelectorAll('*'))

  if (elements.length > SVG_PREVIEW_MAX_COST) {
    return Infinity
  }

  const values = [root, ...elements].flatMap((element) => {
    return Array.from(element.attributes).map(attribute => attribute.value)
  })

  if ([css, ...values].some(hasUnreadableReference)) {
    return Infinity
  }

  const elementsById = new Map<string, Element>()

  for (const element of [root, ...elements]) {
    const id = element.getAttribute('id')

    if (!id || elementsById.has(id)) {
      continue
    }

    if (UNSAFE_ID_PATTERN.test(id)) {
      return Infinity
    }

    elementsById.set(id, element)
  }

  try {
    const cssByElement = mapCssToElements(root, css)

    return cssByElement
      ? getElementCost(root, {
        elementsById,
        cssByElement,
        costs: new Map(),
        open: new Set(),
      }, 0)
      : Infinity
  } catch {
    return Infinity
  }
}
