import type { MinimarkNode } from '~~/server/utils/content/minimark'

interface LabeledLink {
  label: string
  href: string
}

interface TitledItem {
  title: string
  body: string
}

interface FaqItem {
  question: string
  answer: string
}

interface CarouselSlide {
  caption: string
}

interface ComparisonSource {
  label: string
  url: string
}

interface ComparisonRow {
  label: string
  values: string[]
}

interface Comparison {
  caption?: string
  columns: string[]
  rows: ComparisonRow[]
  note?: string
  method?: string
  priceDate?: string
  sources?: ComparisonSource[]
}

export interface LandingPage {
  hero?: {
    primaryCta?: LabeledLink
    secondaryCta?: LabeledLink
    guideLink?: LabeledLink
  }
  carousel?: CarouselSlide[]
  steps?: TitledItem[]
  features?: TitledItem[]
  benefits?: TitledItem[]
  faqs?: FaqItem[]
  comparison?: Comparison
  body: {
    value: MinimarkNode[]
  }
}

export interface GuideLink {
  title: string
  path: string
}

const INLINE_PATTERN
  = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*/g
const BULLET_ITEM_PATTERN = /^[-*]\s+(.*)$/
const ORDERED_ITEM_PATTERN = /^\d+[.)]\s+(.*)$/
const ELEMENT_TAG_INDEX = 0
const ELEMENT_PROPS_INDEX = 1
const ELEMENT_CHILDREN_START_INDEX = 2

const LIVE_DATA_COMPONENTS = new Set([
  'home-stats',
  'home-video',
  'home-testimonials',
])

const DROPPED_COMPONENTS = new Set([
  ...LIVE_DATA_COMPONENTS,
  'home-stars',
])

const STATIC_LINKS: GuideLink[] = [
  { title: 'BYOK guide: cost and key storage', path: '/byok' },
  { title: 'How memory works', path: '/memory' },
  { title: 'Privacy Policy', path: '/privacy-policy' },
  { title: 'Terms of Use', path: '/terms-of-use' },
  { title: 'Cookie Policy', path: '/cookie-policy' },
]

interface ListLine {
  tag: 'ul' | 'ol'
  text: string
}

function parseListLine(line: string): ListLine | null {
  const bulletText = BULLET_ITEM_PATTERN.exec(line)?.[1]

  if (bulletText !== undefined) {
    return { tag: 'ul', text: bulletText }
  }

  const orderedText = ORDERED_ITEM_PATTERN.exec(line)?.[1]

  if (orderedText !== undefined) {
    return { tag: 'ol', text: orderedText }
  }

  return null
}

function inlineMatchToNode(match: RegExpExecArray): MinimarkNode {
  const linkLabel = match[1]
  const linkHref = match[2]
  const strongText = match[3]
  const codeText = match[4]
  const emphasisText = match[5]

  if (linkLabel !== undefined && linkHref !== undefined) {
    return ['a', { href: linkHref }, ...parseInlineMarkdown(linkLabel)]
  }

  if (strongText !== undefined) {
    return ['strong', {}, ...parseInlineMarkdown(strongText)]
  }

  if (codeText !== undefined) {
    return ['code', {}, codeText]
  }

  return ['em', {}, ...parseInlineMarkdown(emphasisText ?? '')]
}

export function parseInlineMarkdown(text: string): MinimarkNode[] {
  const nodes: MinimarkNode[] = []
  let cursor = 0

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0

    if (start > cursor) {
      nodes.push(text.slice(cursor, start))
    }

    nodes.push(inlineMatchToNode(match))
    cursor = start + match[0].length
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor))
  }

  return nodes
}

interface BlockRun {
  tag: 'p' | 'ul' | 'ol'
  lines: string[]
}

function groupLinesIntoRuns(block: string): BlockRun[] {
  const runs: BlockRun[] = []
  const lines = block.split('\n').map((line) => {
    return line.trim()
  }).filter(Boolean)

  for (const line of lines) {
    const listLine = parseListLine(line)
    const tag = listLine?.tag ?? 'p'
    const text = listLine?.text ?? line
    const lastRun = runs.at(-1)

    if (lastRun?.tag === tag) {
      lastRun.lines.push(text)

      continue
    }

    runs.push({ tag, lines: [text] })
  }

  return runs
}

function blockToNodes(block: string): MinimarkNode[] {
  return groupLinesIntoRuns(block).map((run): MinimarkNode => {
    if (run.tag === 'p') {
      return ['p', {}, ...parseInlineMarkdown(run.lines.join(' '))]
    }

    return [
      run.tag,
      {},
      ...run.lines.map((text): MinimarkNode => {
        return ['li', {}, ...parseInlineMarkdown(text)]
      }),
    ]
  })
}

export function markdownToNodes(markdown: string): MinimarkNode[] {
  return markdown.split(/\n{2,}/).flatMap(blockToNodes)
}

function listOfTitledItems(
  items: TitledItem[] | undefined,
  tag: 'ul' | 'ol',
): MinimarkNode[] {
  if (!items?.length) {
    return []
  }

  return [[
    tag,
    {},
    ...items.map((item): MinimarkNode => {
      return [
        'li',
        {},
        ['strong', {}, item.title],
        `: ${item.body}`,
      ]
    }),
  ]]
}

function faqNodes(faqs: FaqItem[] | undefined): MinimarkNode[] {
  return (faqs ?? []).flatMap((faq): MinimarkNode[] => {
    return [
      ['h3', {}, faq.question],
      ...markdownToNodes(faq.answer),
    ]
  })
}

function carouselNodes(slides: CarouselSlide[] | undefined): MinimarkNode[] {
  if (!slides?.length) {
    return []
  }

  return [[
    'ul',
    {},
    ...slides.map((slide): MinimarkNode => {
      return ['li', {}, slide.caption]
    }),
  ]]
}

function tableRow(cells: string[], cellTag: 'th' | 'td'): MinimarkNode {
  return [
    'tr',
    {},
    ...cells.map((cell): MinimarkNode => {
      return [cellTag, {}, cell]
    }),
  ]
}

function comparisonNodes(comparison: Comparison | undefined): MinimarkNode[] {
  if (!comparison?.columns.length || !comparison.rows.length) {
    return []
  }

  const nodes: MinimarkNode[] = [[
    'table',
    {},
    [
      'thead',
      {},
      tableRow(['', ...comparison.columns], 'th'),
    ],
    [
      'tbody',
      {},
      ...comparison.rows.map((row) => {
        return tableRow([row.label, ...row.values], 'td')
      }),
    ],
  ]]

  if (comparison.note) {
    nodes.push(['p', {}, comparison.note])
  }

  if (comparison.method) {
    nodes.push(['p', {}, comparison.method])
  }

  if (comparison.priceDate) {
    nodes.push(['p', {}, `Prices checked ${comparison.priceDate}.`])
  }

  if (comparison.sources?.length) {
    nodes.push([
      'p',
      {},
      'Sources: ',
      ...comparison.sources.flatMap((source, index): MinimarkNode[] => {
        const link: MinimarkNode = ['a', { href: source.url }, source.label]

        return index === 0 ? [link] : [', ', link]
      }),
    ])
  }

  return nodes
}

function callToActionNodes(props: Record<string, unknown>): MinimarkNode[] {
  const links = [props.primary, props.secondary].filter((link) => {
    return typeof link === 'object' && link !== null
  }) as LabeledLink[]

  if (!links.length) {
    return []
  }

  return [[
    'ul',
    {},
    ...links.map((link): MinimarkNode => {
      return ['li', {}, ['a', { href: link.href }, link.label]]
    }),
  ]]
}

function expandComponent(
  tag: string,
  props: Record<string, unknown>,
  page: LandingPage,
): MinimarkNode[] {
  if (DROPPED_COMPONENTS.has(tag)) {
    return []
  }

  switch (tag) {
    case 'home-features': {
      const set = (props.set as string | undefined) ?? 'features'

      if (set === 'steps') {
        return listOfTitledItems(page.steps, 'ul')
      }

      return listOfTitledItems(
        set === 'benefits' ? page.benefits : page.features,
        'ul',
      )
    }
    case 'home-faq':
      return faqNodes(page.faqs)
    case 'home-carousel':
      return carouselNodes(page.carousel)
    case 'home-comparison':
      return comparisonNodes(page.comparison)
    case 'home-cta':
      return callToActionNodes(props)
    default:
      return []
  }
}

function isElement(node: MinimarkNode): node is Exclude<MinimarkNode, string> {
  return Array.isArray(node)
}

function textOf(node: MinimarkNode): string {
  if (!isElement(node)) {
    return node
  }

  return node.slice(ELEMENT_CHILDREN_START_INDEX).map((child) => {
    return textOf(child as MinimarkNode)
  }).join('')
}

function unwrapBubble(
  bubble: Exclude<MinimarkNode, string>,
  page: LandingPage,
): MinimarkNode[] {
  const props = bubble[ELEMENT_PROPS_INDEX]
  const children = bubble.slice(ELEMENT_CHILDREN_START_INDEX) as MinimarkNode[]
  const hasLiveDataComponent = children.some((child) => {
    return isElement(child)
      && LIVE_DATA_COMPONENTS.has(child[ELEMENT_TAG_INDEX])
  })

  if (hasLiveDataComponent) {
    return []
  }

  if (props.role === 'user') {
    const isHeading = props[':heading'] === 'true' || props.heading === true

    return isHeading ? [['h2', { id: props.id }, textOf(bubble)]] : []
  }

  return children.flatMap((child): MinimarkNode[] => {
    if (!isElement(child)) {
      return [child]
    }

    const tag = child[ELEMENT_TAG_INDEX]

    if (tag.startsWith('home-')) {
      return expandComponent(tag, child[ELEMENT_PROPS_INDEX], page)
    }

    return [child]
  })
}

function dropEmptySections(nodes: MinimarkNode[]): MinimarkNode[] {
  return nodes.filter((node, index) => {
    if (!isElement(node) || node[ELEMENT_TAG_INDEX] !== 'h2') {
      return true
    }

    const nextNode = nodes[index + 1]

    if (nextNode === undefined) {
      return false
    }

    return !(isElement(nextNode) && nextNode[ELEMENT_TAG_INDEX] === 'h2')
  })
}

function linkListNodes(
  heading: string,
  links: GuideLink[],
): MinimarkNode[] {
  if (!links.length) {
    return []
  }

  return [
    ['h2', {}, heading],
    [
      'ul',
      {},
      ...links.map((link): MinimarkNode => {
        return ['li', {}, ['a', { href: link.path }, link.title]]
      }),
    ],
  ]
}

export function buildLandingBody(
  page: LandingPage,
  keyGuides: GuideLink[],
): MinimarkNode[] {
  const expandedBody = page.body.value.flatMap((node): MinimarkNode[] => {
    if (!isElement(node)) {
      return [node]
    }

    if (node[ELEMENT_TAG_INDEX] === 'home-bubble') {
      return unwrapBubble(node, page)
    }

    if (node[ELEMENT_TAG_INDEX].startsWith('home-')) {
      return expandComponent(
        node[ELEMENT_TAG_INDEX],
        node[ELEMENT_PROPS_INDEX],
        page,
      )
    }

    return [node]
  })
  const body = dropEmptySections(expandedBody)

  const getStartedLinks = [
    page.hero?.primaryCta,
    page.hero?.guideLink,
    page.hero?.secondaryCta,
  ].filter((link): link is LabeledLink => {
    return Boolean(link)
  }).map((link) => {
    return { title: link.label, path: link.href }
  })

  return [
    ...linkListNodes('Get started', getStartedLinks),
    ...body,
    ...linkListNodes('API key guides', keyGuides),
    ...linkListNodes('More from Besidka', STATIC_LINKS),
  ]
}
