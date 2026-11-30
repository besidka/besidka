import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

type Vars = Record<string, unknown>

interface VarsBlock {
  vars?: Vars
  previews?: VarsBlock
}

interface WranglerConfig extends VarsBlock {
  env?: Record<string, VarsBlock>
}

function parseWranglerConfig(): WranglerConfig {
  const raw = readFileSync(
    resolve(import.meta.dirname, '../../../wrangler.jsonc'),
    'utf-8',
  )

  return JSON.parse(
    raw
      .split('\n')
      .filter(line => !line.trim().startsWith('//'))
      .join('\n'),
  )
}

function collectVarsBlocks(config: WranglerConfig): Array<[string, Vars]> {
  const blocks: Array<[string, Vars]> = [['vars', config.vars ?? {}]]

  for (const [name, environment] of Object.entries(config.env ?? {})) {
    blocks.push([`env.${name}.vars`, environment.vars ?? {}])

    if (environment.previews) {
      blocks.push([
        `env.${name}.previews.vars`,
        environment.previews.vars ?? {},
      ])
    }
  }

  return blocks
}

describe('wrangler.jsonc vars', () => {
  it('declares every var as a string', () => {
    const nonStringVars = collectVarsBlocks(parseWranglerConfig())
      .flatMap(([block, vars]) => {
        return Object.entries(vars)
          .filter(([, value]) => typeof value !== 'string')
          .map(([key, value]) => `${block}.${key} = ${JSON.stringify(value)}`)
      })

    expect(nonStringVars).toEqual([])
  })
})
