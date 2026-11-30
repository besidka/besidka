import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BuiltinSkillsList from '../../../../../app/components/Profile/Skills/BuiltinSkillsList.vue'
import type { BuiltinSkillSummary } from '#shared/utils/skills/builtin/types'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)

enableAutoUnmount(afterEach)

function testId(id: string) {
  return `[data-testid="${id}"]`
}

function summary(
  name: string,
  overrides: Partial<BuiltinSkillSummary> = {},
): BuiltinSkillSummary {
  return {
    id: `builtin:${name}`,
    name,
    title: name.replace('google-', 'Google '),
    description: `Use when the user attached a ${name} file.`,
    command: name,
    argumentHint: null,
    version: 1,
    ...overrides,
  }
}

const SKILLS = [
  summary('google-docs'),
  summary('google-sheets'),
  summary('google-slides', { command: null }),
]

describe('Profile/Skills/BuiltinSkillsList', () => {
  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.fetch.mockImplementation(async (url: string) => {
      return { skill: summary('google-docs'), text: `TEXT OF ${url}` }
    })
  })

  it('renders nothing when the server lists no built-in skills', async () => {
    const wrapper = await mountSuspended(BuiltinSkillsList, {
      props: { skills: [] },
    })

    expect(wrapper.find(testId('skills-builtin-skills')).exists()).toBe(false)
  })

  it('lists each skill under a labelled Built-in skills heading', async () => {
    const wrapper = await mountSuspended(BuiltinSkillsList, {
      props: { skills: SKILLS },
    })
    const section = wrapper.get(testId('skills-builtin-skills'))
    const heading = section.get('h2')

    expect(section.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    expect(heading.text()).toBe('Built-in skills')
    expect(wrapper.findAll(testId('skill-builtin-skill-row')).map((row) => {
      return row.attributes('data-name')
    })).toEqual(['google-docs', 'google-sheets', 'google-slides'])
    expect(wrapper.get(testId('skill-builtin-skill-command-google-sheets'))
      .text()).toBe('/google-sheets')
    expect(wrapper.find(testId('skill-builtin-skill-command-google-slides'))
      .exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/Edit|Delete|Rename|Versions/)
  })

  it('filters by the search query', async () => {
    const wrapper = await mountSuspended(BuiltinSkillsList, {
      props: { skills: SKILLS, query: 'sheets' },
    })

    expect(wrapper.findAll(testId('skill-builtin-skill-row'))).toHaveLength(1)
  })

  it('loads the text once from the built-in route and toggles it', async () => {
    const wrapper = await mountSuspended(BuiltinSkillsList, {
      props: { skills: SKILLS },
    })
    const view = wrapper.get(testId('skill-builtin-skill-view-google-docs'))

    await view.trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/builtin-skills/google-docs',
    )
    expect(view.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get(testId('skill-builtin-skill-text-google-docs')).text())
      .toContain('TEXT OF /api/v1/builtin-skills/google-docs')

    await view.trigger('click')
    await view.trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps the loading state and the error of each row apart', async () => {
    let resolveDocs: (value: unknown) => void = () => {}

    mocks.fetch.mockImplementation((url: string) => {
      if (url.endsWith('google-docs')) {
        return new Promise((resolve) => {
          resolveDocs = resolve
        })
      }

      return Promise.reject({ data: { message: 'Skill not found' } })
    })

    const wrapper = await mountSuspended(BuiltinSkillsList, {
      props: { skills: SKILLS },
    })

    await wrapper.get(testId('skill-builtin-skill-view-google-docs'))
      .trigger('click')
    await wrapper.get(testId('skill-builtin-skill-view-google-sheets'))
      .trigger('click')
    await flushPromises()

    expect(wrapper.get(testId('skill-builtin-skill-text-google-sheets'))
      .text()).toContain('Skill not found')

    await wrapper.get(testId('skill-builtin-skill-view-google-docs'))
      .trigger('click')
    await flushPromises()

    expect(wrapper.get(testId('skill-builtin-skill-text-google-docs'))
      .find('[role="status"]').exists()).toBe(true)
    expect(wrapper.get(testId('skill-builtin-skill-text-google-docs'))
      .text()).not.toContain('Skill not found')

    resolveDocs({ skill: summary('google-docs'), text: 'DOCS TEXT' })
    await flushPromises()

    expect(wrapper.get(testId('skill-builtin-skill-text-google-docs')).text())
      .toContain('DOCS TEXT')
  })

  it('shows the server error instead of the text', async () => {
    mocks.fetch.mockRejectedValue({ data: { message: 'Skill not found' } })

    const wrapper = await mountSuspended(BuiltinSkillsList, {
      props: { skills: SKILLS },
    })

    await wrapper.get(testId('skill-builtin-skill-view-google-sheets'))
      .trigger('click')
    await flushPromises()

    expect(wrapper.get(testId('skill-builtin-skill-text-google-sheets'))
      .text()).toContain('Skill not found')
  })
})
