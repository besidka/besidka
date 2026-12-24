import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  collectArchiveEntries,
  createWranglerArguments,
} from '../../../scripts/ci/archive-build-assets.mjs'

describe('collectArchiveEntries', () => {
  let assetsDir: string

  beforeEach(() => {
    assetsDir = mkdtempSync(join(tmpdir(), 'archive-build-assets-'))
  })

  afterEach(() => {
    rmSync(assetsDir, { recursive: true, force: true })
  })

  it('takes hashed scripts and styles and nothing else', () => {
    mkdirSync(join(assetsDir, 'builds'))
    writeFileSync(join(assetsDir, 'builds', 'latest.json'), '{}')
    writeFileSync(join(assetsDir, 'logo.C-EYIfko.svg'), '<svg/>')
    writeFileSync(join(assetsDir, 'app.js'), 'unhashed')
    writeFileSync(join(assetsDir, 'BdYGvvOj.js'), 'export const a = "є"')
    writeFileSync(join(assetsDir, 'entry.D7IRt6Pp.css'), 'a{}')

    const entries = collectArchiveEntries(assetsDir)

    expect(entries.map(entry => entry.key).sort()).toEqual([
      'build-asset:BdYGvvOj.js',
      'build-asset:entry.D7IRt6Pp.css',
    ])

    for (const entry of entries) {
      expect(entry.base64).toBe(true)
      expect(entry.expiration_ttl).toBe(2_592_000)
    }

    const script = entries.find((entry) => {
      return entry.key === 'build-asset:BdYGvvOj.js'
    })

    expect(Buffer.from(script!.value, 'base64').toString('utf8'))
      .toBe('export const a = "є"')
  })
})

describe('createWranglerArguments', () => {
  it('writes to the remote KV of the environment', () => {
    expect(createWranglerArguments({
      file: '/tmp/entries.json',
      env: 'production',
      isLocal: false,
    })).toEqual([
      'exec',
      'wrangler',
      'kv',
      'bulk',
      'put',
      '/tmp/entries.json',
      '--binding=KV',
      '--env=production',
      '--remote',
    ])
  })
})
