type GuideNode = string | [string, Record<string, unknown>, ...GuideNode[]]

interface GuideBody {
  value: GuideNode[]
}

/** Where the page of the keys is, in the words of the last step. */
export interface KeyGuidePlace {
  area: string
  page: string
}

const STEP_START = 'In Besidka, go to '

function hasText(node: GuideNode, text: string): boolean {
  return Array.isArray(node) && node.length === 3 && node[2] === text
}

function toPlaceStep(node: GuideNode, place: KeyGuidePlace): GuideNode {
  if (hasText(node, 'Profile')) {
    return ['strong', {}, place.area]
  }

  return hasText(node, 'API Keys') ? ['strong', {}, place.page] : node
}

function toPlaceNode(node: GuideNode, place: KeyGuidePlace): GuideNode {
  if (!Array.isArray(node)) {
    return node
  }

  const [tag, props, ...children] = node
  const isSaveStep = children.some((child) => {
    return typeof child === 'string' && child.includes(STEP_START)
  })

  return [tag, props, ...children.map((child) => {
    return isSaveStep
      ? toPlaceStep(child, place)
      : toPlaceNode(child, place)
  })]
}

/**
 * The guide of a key ends with "In Besidka, go to Profile, API Keys", where a
 * person saves a key for themselves. On the key page of an organization or of
 * the site the same step names that page.
 */
export function toPlaceGuideBody<Body>(
  body: Body,
  place: KeyGuidePlace,
): Body {
  const { value } = body as GuideBody

  return {
    ...body,
    value: value.map(node => toPlaceNode(node, place)),
  }
}
