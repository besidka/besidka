import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SIDE_PANEL_TRANSITION_DURATION,
  SIDE_PANEL_TRANSITION_EASING,
  SIDE_PANEL_TRANSITION_MS,
} from '../../../../app/composables/side-panel'

const stylesheet = readFileSync(
  resolve(process.cwd(), 'app/assets/css/main.css'),
  'utf8',
)

const DURATION_VARIABLE = '--side-panel-transition-duration'
const EASING_VARIABLE = '--side-panel-transition-easing'
const SEAM_FOLLOWER_SELECTORS = [
  '.side-panel-inset',
  '.side-panel-width-follow',
  '.side-panel-collapsible',
  '.side-panel-seam-right',
  '.side-panel-pill',
]

function getDeclarations(selector: string): string {
  const escapedSelector = selector.replace(/[.[\]]/g, '\\$&')
  const rulePattern = new RegExp(
    `(?:^|\\n)\\s*${escapedSelector}\\s*\\{([^{}]*)\\}`,
  )

  return rulePattern.exec(stylesheet)?.[1] ?? ''
}

describe('sheet bottom padding', () => {
  it('adds more than the safe area, and more again in the installed app', () => {
    const rootDeclarations = [...stylesheet.matchAll(
      /--sheet-bottom-padding:\s*([^;]+);/g,
    )].map((match) => {
      return match[1]!.trim()
    })

    expect(rootDeclarations).toEqual([
      'calc(env(safe-area-inset-bottom, 0px) + 1.5rem)',
      'calc(env(safe-area-inset-bottom, 0px) + 2rem)',
    ])
    expect(stylesheet).toMatch(
      /@media \(display-mode: standalone\)\s*\{\s*--sheet-bottom-padding/,
    )
  })

  it('feeds the sheet-safe-padding utility below sm', () => {
    const utility = /@utility sheet-safe-padding\s*\{([\s\S]*?)\n\}/
      .exec(stylesheet)?.[1]

    expect(utility).toContain('padding-bottom: var(--sheet-bottom-padding)')
  })
})

describe('side panel seam transition', () => {
  it('declares one duration that matches the scroll-anchor hold', () => {
    const durations = [...stylesheet.matchAll(
      new RegExp(`${DURATION_VARIABLE}:\\s*([^;]+);`, 'g'),
    )].map((match) => {
      return match[1]!.trim()
    })

    expect(durations).toEqual([`${SIDE_PANEL_TRANSITION_MS}ms`, '0ms'])
  })

  it('turns the transition off for reduced motion', () => {
    const reducedMotionBlock = new RegExp(
      '@media \\(prefers-reduced-motion: reduce\\)\\s*\\{\\s*:root\\s*'
      + '\\{([^{}]*)\\}',
    ).exec(stylesheet)?.[1]

    expect(reducedMotionBlock).toContain(`${DURATION_VARIABLE}: 0ms`)
  })

  it.each(SEAM_FOLLOWER_SELECTORS)(
    '%s takes its duration and easing from the shared variables',
    (selector) => {
      const declarations = getDeclarations(selector)

      expect(declarations).toContain(`var(${DURATION_VARIABLE})`)
      expect(declarations).toContain(`var(${EASING_VARIABLE})`)
    },
  )

  it('hands the composer the same variables', () => {
    expect(SIDE_PANEL_TRANSITION_DURATION).toBe(`var(${DURATION_VARIABLE})`)
    expect(SIDE_PANEL_TRANSITION_EASING).toBe(`var(${EASING_VARIABLE})`)
  })

  it('stops every follower from transitioning while the panel is dragged',
    () => {
      const resizingRule = new RegExp(
        '\\.side-panel-resizing\\s*:is\\(([^)]*)\\)\\s*\\{([^{}]*)\\}',
      ).exec(stylesheet)

      expect(resizingRule?.[1]).toContain('.side-panel-inset')
      expect(resizingRule?.[1]).toContain('.side-panel-follow')
      expect(resizingRule?.[1]).toContain('.side-panel-width-follow')
      expect(resizingRule?.[2]).toContain('transition: none !important')
    })
})

describe('scroll-list utility', () => {
  const utility = /@utility scroll-list \{([\s\S]*?)\n\}/.exec(stylesheet)?.[1]
    ?? ''

  it('pads the list so row highlights never touch the scroll edges', () => {
    expect(utility).toMatch(/overflow-y:\s*auto;/)
    expect(utility).toMatch(/padding:\s*--spacing\(1\);/)
    expect(utility).toMatch(/scroll-padding-block:\s*--spacing\(1\);/)
  })

  it('fades the bottom only while rows remain below', () => {
    expect(utility).toContain('@supports (animation-timeline: scroll())')
    expect(utility).toContain('animation-timeline: scroll(self);')
    expect(stylesheet).toMatch(
      /@property --scroll-list-fade \{[^}]*initial-value:\s*0px;/,
    )
  })
})

describe('scroll-row utility', () => {
  it('fades an edge only while more items follow behind it', () => {
    const utility = /@utility scroll-row \{([\s\S]*?)\n\}/.exec(stylesheet)?.[1]

    expect(utility).toContain('@supports (animation-timeline: scroll())')
    expect(utility).toContain('animation-timeline: scroll(self inline);')

    for (const edge of ['start', 'end']) {
      expect(stylesheet).toMatch(new RegExp(
        `@property --scroll-row-${edge} \\{[^}]*initial-value:\\s*0px;`,
      ))
      expect(utility).toContain(`scroll-row-${edge} 1s linear both`)
    }
  })
})

describe('scroll lists use the shared utility and box-radius rows', () => {
  const read = (path: string) => {
    return readFileSync(resolve(process.cwd(), path), 'utf8')
  }

  it('applies scroll-list to the chat context panel list', () => {
    const section = read('app/components/Chat/ContextPanelSection.vue')
    const panel = read('app/components/Chat/ContextPanel.vue')

    expect(section).toMatch(/\.chat-context-section-list \{\s*@apply scroll-list/)
    expect(panel).toMatch(/\.chat-context-row \{\s*@apply[^;]*rounded-box/)
    expect(panel).not.toMatch(/\.chat-context-row \{\s*@apply[^;]*rounded-field/)
  })

  it.each([
    'app/components/ChatInput/SkillPicker.client.vue',
    'app/components/ChatInput/ArtifactPicker.client.vue',
    'app/components/ChatInput/ConnectorPicker.client.vue',
    'app/components/ChatInput/CommandPicker.vue',
  ])('applies scroll-list to %s inside a framed wrapper', (path) => {
    const source = read(path)
    const listClasses = [...source.matchAll(/class="([^"]*scroll-list[^"]*)"/g)]
      .map((match) => {
        return match[1]!
      })

    expect(listClasses.length).toBeGreaterThan(0)

    for (const classes of listClasses) {
      expect(classes).not.toMatch(/\b(border|shadow|bg-|rounded-)/)
    }
  })
})
