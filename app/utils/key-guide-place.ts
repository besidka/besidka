type GuideNode = string | [string, Record<string, unknown>, ...GuideNode[]]

interface GuideBody {
  value: GuideNode[]
}

const STEP_START = 'In Besidka, go to '

function hasText(node: GuideNode, text: string): boolean {
  return Array.isArray(node) && node.length === 3 && node[2] === text
}

function toOrganizationStep(node: GuideNode, name: string): GuideNode {
  if (hasText(node, 'Profile')) {
    return ['strong', {}, name]
  }

  return hasText(node, 'API Keys') ? ['strong', {}, 'Keys'] : node
}

function toOrganizationNode(node: GuideNode, name: string): GuideNode {
  if (!Array.isArray(node)) {
    return node
  }

  const [tag, props, ...children] = node
  const isSaveStep = children.some((child) => {
    return typeof child === 'string' && child.includes(STEP_START)
  })

  return [tag, props, ...children.map((child) => {
    return isSaveStep
      ? toOrganizationStep(child, name)
      : toOrganizationNode(child, name)
  })]
}

/**
 * The guide of a key ends with "In Besidka, go to Profile, API Keys", where a
 * person saves a key for themselves. On the key page of an organization the
 * same step names that page.
 */
export function toOrganizationGuideBody<Body>(body: Body, name: string): Body {
  const { value } = body as GuideBody

  return {
    ...body,
    value: value.map(node => toOrganizationNode(node, name)),
  }
}
