import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SECONDS_PER_TEST,
  FILES_THAT_RUN_ALONE,
  assignShards,
  collectSpecEntries,
  parseShardArgument,
  selectLanes,
  weightOfFile,
} from '../../../scripts/ci/e2e-shards.mjs'
import {
  extractReportArchive,
  sumFileSeconds,
} from '../../../scripts/ci/e2e-shard-weights.mjs'

function createEntries(count: number) {
  return Array.from({ length: count }, (_item, index) => {
    return { file: `area/spec-${String(index).padStart(2, '0')}.spec.ts`, tests: 3 }
  })
}

function createWeights(entries: Array<{ file: string }>) {
  return Object.fromEntries(entries.map((entry, index) => {
    return [entry.file, (index % 7) * 9 + 5]
  }))
}

describe('parseShardArgument', () => {
  it('reads index and count', () => {
    expect(parseShardArgument('3/8')).toEqual({ index: 3, count: 8 })
  })

  it('rejects malformed and out of range values', () => {
    expect(() => parseShardArgument(undefined)).toThrow()
    expect(() => parseShardArgument('3')).toThrow()
    expect(() => parseShardArgument('0/8')).toThrow()
    expect(() => parseShardArgument('9/8')).toThrow()
    expect(() => parseShardArgument('1/0')).toThrow()
  })
})

describe('weightOfFile', () => {
  it('uses the table when the file is in it', () => {
    expect(weightOfFile({ file: 'a.spec.ts', tests: 9 }, { 'a.spec.ts': 12 }))
      .toBe(12)
  })

  it('counts the default per test for a file that is not in the table', () => {
    expect(weightOfFile({ file: 'new.spec.ts', tests: 5 }, {}))
      .toBe(5 * DEFAULT_SECONDS_PER_TEST)
  })

  it('ignores a table entry that is not a number', () => {
    expect(weightOfFile({ file: 'a.spec.ts', tests: 2 }, { 'a.spec.ts': 'x' }))
      .toBe(2 * DEFAULT_SECONDS_PER_TEST)
  })
})

describe('assignShards', () => {
  it('puts every file in exactly one shard', () => {
    const entries = createEntries(41)
    const shards = assignShards(entries, createWeights(entries), 8)
    const assigned = shards.flatMap(shard => shard.files)

    expect(assigned).toHaveLength(entries.length)
    expect(new Set(assigned)).toEqual(new Set(entries.map(entry => entry.file)))
  })

  it('gives the same assignment for the same input in any order', () => {
    const entries = createEntries(30)
    const weights = createWeights(entries)
    const forward = assignShards(entries, weights, 6)
    const backward = assignShards([...entries].reverse(), weights, 6)

    expect(backward.map(shard => [...shard.files].sort()))
      .toEqual(forward.map(shard => [...shard.files].sort()))
  })

  it('keeps the heaviest and lightest shard close together', () => {
    const entries = createEntries(60)
    const shards = assignShards(entries, createWeights(entries), 8)
    const seconds = shards.map(shard => shard.seconds)
    const heaviestFile = Math.max(...Object.values(createWeights(entries)))

    expect(Math.max(...seconds) - Math.min(...seconds))
      .toBeLessThanOrEqual(heaviestFile)
  })

  it('never splits one file across shards and tolerates empty shards', () => {
    const entries = createEntries(2)
    const shards = assignShards(entries, {}, 5)

    expect(shards.filter(shard => shard.files.length === 0)).toHaveLength(3)
  })

  it('runs a spec file that is missing from the table', () => {
    const entries = [...createEntries(10), { file: 'brand-new.spec.ts', tests: 4 }]
    const shards = assignShards(entries, createWeights(entries.slice(0, 10)), 4)

    expect(shards.flatMap(shard => shard.files)).toContain('brand-new.spec.ts')
  })
})

describe('selectLanes', () => {
  const alone = ['area/spec-03.spec.ts', 'area/spec-11.spec.ts']

  it('runs every spec file in exactly one lane of one shard', () => {
    const entries = createEntries(47)
    const weights = createWeights(entries)
    const files = [1, 2, 3, 4].flatMap((index) => {
      return selectLanes(entries, weights, {
        index,
        count: 4,
        lanes: 2,
        alone,
      }).flatMap(lane => lane.files)
    })

    expect(files.toSorted()).toEqual(entries.map(entry => entry.file))
  })

  it('gives the last shard one lane with the files that run alone', () => {
    const entries = createEntries(47)
    const lanesOfShards = [1, 2, 3, 4].map((index) => {
      return selectLanes(entries, {}, { index, count: 4, lanes: 2, alone })
    })

    expect(lanesOfShards.map(lanes => lanes.length)).toEqual([2, 2, 2, 1])
    expect(lanesOfShards[3]?.[0]?.files).toEqual(alone)
  })

  it('runs everything in one lane when there is one shard', () => {
    const lanes = selectLanes(createEntries(12), {}, {
      index: 1,
      count: 1,
      lanes: 2,
      alone,
    })

    expect(lanes).toHaveLength(1)
    expect(lanes[0]?.files).toHaveLength(12)
  })

  it('leaves out a lane without spec files', () => {
    const lanes = selectLanes(createEntries(1), {}, {
      index: 1,
      count: 2,
      lanes: 2,
      alone,
    })

    expect(lanes).toEqual([{ files: ['area/spec-00.spec.ts'], seconds: 12 }])
  })

  it('names files that exist', () => {
    for (const file of FILES_THAT_RUN_ALONE) {
      expect(existsSync(`tests/e2e/${file}`), file).toBe(true)
    }
  })
})

describe('collectSpecEntries', () => {
  it('counts the specs of every file across nested suites', () => {
    const report = {
      suites: [
        {
          file: 'a.spec.ts',
          specs: [{ file: 'a.spec.ts' }],
          suites: [{ file: 'a.spec.ts', specs: [{ file: 'a.spec.ts' }] }],
        },
        { file: 'b.spec.ts', specs: [{ file: 'b.spec.ts' }] },
      ],
    }

    expect(collectSpecEntries(report)).toEqual([
      { file: 'a.spec.ts', tests: 2 },
      { file: 'b.spec.ts', tests: 1 },
    ])
  })
})

describe('sumFileSeconds', () => {
  it('sums chromium test durations per file, rounded up to seconds', () => {
    const reports = [
      {
        fileName: 'b.spec.ts',
        tests: [
          { projectName: 'chromium', duration: 1200 },
          { projectName: 'chromium', duration: 1000 },
          { projectName: 'webkit', duration: 99000 },
        ],
      },
      {
        fileName: 'a.spec.ts',
        tests: [{ projectName: 'chromium', duration: 400 }],
      },
      { fileName: 'auth.setup.ts', tests: [{ projectName: 'setup', duration: 5 }] },
    ]

    expect(sumFileSeconds(reports)).toEqual({
      'a.spec.ts': 1,
      'b.spec.ts': 3,
    })
  })

  it('counts the lanes of a shard and no other project', () => {
    const reports = [
      {
        fileName: 'a.spec.ts',
        tests: [
          { projectName: 'chromium-1', duration: 1400 },
          { projectName: 'chromium-2', duration: 1400 },
          { projectName: 'chromium-mobile', duration: 99000 },
        ],
      },
      { fileName: 'auth.setup.ts', tests: [{ projectName: 'setup-1', duration: 5 }] },
    ]

    expect(sumFileSeconds(reports)).toEqual({ 'a.spec.ts': 3 })
  })

  it('fails instead of writing an empty table', () => {
    const directory = mkdtempSync(join(tmpdir(), 'e2e-weights-'))
    const table = readFileSync('tests/e2e/shard-weights.json', 'utf8')

    try {
      const { status, stderr } = spawnSync(
        process.execPath,
        ['scripts/ci/e2e-shard-weights.mjs', directory],
        { encoding: 'utf8' },
      )

      expect(status).toBe(1)
      expect(stderr).toContain('No chromium test found')
      expect(readFileSync('tests/e2e/shard-weights.json', 'utf8')).toBe(table)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('extractReportArchive', () => {
  it('decodes the embedded report and rejects a page without one', () => {
    const html = '<template id="playwrightReportBase64">'
      + `data:application/zip;base64,${Buffer.from('zip-bytes').toString('base64')}`
      + '</template>'

    expect(extractReportArchive(html).toString()).toBe('zip-bytes')
    expect(() => extractReportArchive('<html></html>')).toThrow()
  })
})

describe('tests/e2e/shard-weights.json', () => {
  const table = JSON.parse(
    readFileSync('tests/e2e/shard-weights.json', 'utf8'),
  )

  it('holds positive whole seconds for spec files only', () => {
    expect(table.unit).toBe('seconds')

    for (const [file, seconds] of Object.entries(table.files)) {
      expect(file.endsWith('.spec.ts'), file).toBe(true)
      expect(Number.isInteger(seconds) && (seconds as number) > 0, file)
        .toBe(true)
    }
  })
})
