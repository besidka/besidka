import {
  estimateSvgDrawingCost,
  hasSvgDrawing,
  SVG_PREVIEW_MAX_COST,
} from '~/utils/artifact-svg-cost'

export const SVG_IMAGE_MIME_TYPE = 'image/svg+xml'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const PIXEL_LENGTH_PATTERN = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/

function parseSvgRoot(content: string): Element | null {
  const parser = new DOMParser()
  const root = parser.parseFromString(content, SVG_IMAGE_MIME_TYPE)
    .documentElement

  if (
    root?.localName === 'svg'
    && root.namespaceURI === SVG_NAMESPACE
    && !root.querySelector('parsererror')
  ) {
    return root
  }

  return parser.parseFromString(content, 'text/html').querySelector('svg')
}

function readPixels(value: string | null): string | null {
  return value?.match(PIXEL_LENGTH_PATTERN)?.[1] ?? null
}

/**
 * The markup of an SVG artifact as a file for `<img>`, or `null` when there is
 * no SVG in it, nothing to draw, or too much to draw without a click. A
 * browser reads such a file as strict XML and scales it only with a `viewBox`.
 * The side panel is as tolerant as HTML, so a source without
 * `xmlns` or with an open tag would work there and break here. Both parsers
 * build an inert document: nothing in the source runs or loads.
 *
 * `color` stands for the text color of the page, which `currentColor` has in
 * the side panel and does not have in an image.
 */
export function buildSvgImageMarkup(
  content: string,
  color = '',
): string | null {
  const root = parseSvgRoot(content)

  if (
    !root
    || !hasSvgDrawing(root)
    || estimateSvgDrawingCost(root) > SVG_PREVIEW_MAX_COST
  ) {
    return null
  }

  const width = readPixels(root.getAttribute('width'))
  const height = readPixels(root.getAttribute('height'))

  if (!root.hasAttribute('viewBox') && width && height) {
    root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }

  if (color && !root.hasAttribute('color')) {
    root.setAttribute('color', color)
  }

  return new XMLSerializer().serializeToString(root)
}
