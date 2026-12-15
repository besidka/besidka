import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  findReviewedListProblems,
  findUnreviewedModels,
  formatUnreviewedModelsMarkdown,
} from '../../../scripts/audit-curated-models.mjs'
import anthropic from '../../../providers/anthropic'
import deepseek from '../../../providers/deepseek'
import google from '../../../providers/google'
import moonshotai from '../../../providers/moonshotai'
import openai from '../../../providers/openai'
import qwen from '../../../providers/qwen'
import xai from '../../../providers/xai'
import reviewedList from '../../../providers/data/reviewed-uncurated-models.json'

const repositoryRoot = resolve(__dirname, '../../..')
const workflow = readFileSync(
  join(repositoryRoot, '.github/workflows/models-drift-check.yml'),
  'utf8',
)
const fetchScript = readFileSync(
  join(repositoryRoot, 'scripts/fetch-models-metadata.mjs'),
  'utf8',
)

const curatedIdsByProvider = Object.fromEntries(
  [anthropic, google, openai, xai, deepseek, moonshotai, qwen]
    .map((provider) => {
      return [
        provider.id,
        new Set<string>(provider.models.map(model => model.id)),
      ]
    }),
)

describe('findUnreviewedModels', () => {
  it('drops reviewed ids and keeps the order of the rest', () => {
    const uncurated = [
      { id: 'new-b', name: 'New B', releaseDate: '2026-12-01' },
      { id: 'embedding', name: 'Embedding', releaseDate: '2026-11-01' },
      { id: 'new-a', name: 'New A', releaseDate: '2026-10-01' },
    ]

    const unreviewed = findUnreviewedModels(uncurated, new Set(['embedding']))

    expect(unreviewed.map(model => model.id)).toEqual(['new-b', 'new-a'])
  })
})

describe('formatUnreviewedModelsMarkdown', () => {
  it('returns an empty string when nothing is unreviewed', () => {
    expect(formatUnreviewedModelsMarkdown([
      { providerId: 'openai', models: [] },
    ])).toBe('')
  })

  it('lists models under a heading per provider, skipping empty ones', () => {
    const markdown = formatUnreviewedModelsMarkdown([
      { providerId: 'anthropic', models: [] },
      {
        providerId: 'openai',
        models: [
          { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', releaseDate: '2026-11-17' },
          { id: 'gpt-x', name: 'GPT X', releaseDate: undefined },
        ],
      },
    ])

    expect(markdown).not.toContain('anthropic')
    expect(markdown).toContain('### openai')
    expect(markdown).toContain(
      '- `gpt-6.2-sol` (GPT-6.2 Sol, released 2026-11-17)',
    )
    expect(markdown).toContain('- `gpt-x` (GPT X, released unknown)')
  })
})

describe('findReviewedListProblems', () => {
  it('reports unknown providers, empty reasons and curated ids', () => {
    const problems = findReviewedListProblems(
      {
        providers: {
          openai: { 'gpt-5.6-sol': 'Alias', 'gpt-x': ' ' },
          nobody: { model: 'Reason' },
        },
      },
      { openai: new Set(['gpt-5.6-sol']) },
    )

    expect(problems).toEqual([
      'openai/gpt-5.6-sol is curated in providers/*.ts',
      'openai/gpt-x has no reason',
      'unknown provider "nobody"',
    ])
  })
})

describe('providers/data/reviewed-uncurated-models.json', () => {
  it('names only curated providers, gives every id a reason and '
    + 'lists no curated id', () => {
    expect(findReviewedListProblems(reviewedList, curatedIdsByProvider))
      .toEqual([])
  })

  it('leaves the models waiting for the owner decision unreviewed', () => {
    const pendingByProvider: Record<string, string[]> = {
      anthropic: ['claude-fable-5-2'],
      google: ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon'],
      openai: ['gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'],
      moonshotai: ['kimi-k3.1-pro'],
      qwen: ['qwen4-35b-a3b', 'qwen4-max'],
    }
    const providers = reviewedList.providers as Record<
      string,
      Record<string, string>
    >

    for (const [providerId, ids] of Object.entries(pendingByProvider)) {
      for (const id of ids) {
        const isCurated = curatedIdsByProvider[providerId]?.has(id) ?? false

        if (isCurated) {
          continue
        }

        expect(providers[providerId]?.[id]).toBeUndefined()
      }
    }
  })
})

describe('drift check workflow wiring', () => {
  it('writes the report before the hard failures of the fetch script', () => {
    const reportWrite = fetchScript.indexOf(
      'process.env.UNREVIEWED_MODELS_REPORT',
    )

    expect(reportWrite).toBeGreaterThan(-1)
    expect(reportWrite).toBeLessThan(
      fetchScript.indexOf('if (missingIds.length > 0)'),
    )
  })

  it('passes the report path to the first fetch only', () => {
    const matches = workflow.match(/UNREVIEWED_MODELS_REPORT:/g) ?? []

    expect(matches).toHaveLength(1)
  })

  it('surfaces unreviewed models in the PR body and a weekly issue', () => {
    expect(workflow).toContain('## New upstream models nobody has reviewed')
    expect(workflow).toContain('<!-- models-drift-check-unreviewed -->')
    expect(workflow).toContain(
      'name: Open, update or close the unreviewed models issue',
    )
    expect(workflow).toContain('gh issue close "$EXISTING"')
  })

  it('runs the issue step even after a failed step or fetch', () => {
    const stepStart = workflow.indexOf(
      'name: Open, update or close the unreviewed models issue',
    )
    const condition = workflow.slice(stepStart, stepStart + 300)

    expect(condition).toContain('!cancelled()')
    expect(condition).not.toContain('steps.fetch.outputs.exit_code')
    expect(condition).toContain('steps.unreviewed.outputs.found == \'false\'')
  })

  it('leaves the issue alone when the catalog never loaded', () => {
    expect(workflow).toContain('echo "found=unknown" >> "$GITHUB_OUTPUT"')
  })
})
