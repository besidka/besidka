import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checkEagerServerCode,
  findStaticSpecifiers,
} from '../../../scripts/ci/eager-server-code-budget.mjs'

describe('findStaticSpecifiers', () => {
  it('reads minified static imports and re-exports', () => {
    const source = [
      'import"node:fs";',
      'import{a as b}from"./chunks/a.mjs";',
      'import*as c from"../b.mjs";',
      'import d from \'./d.mjs\';',
      'export{uY as default}from"./chunks/nitro/nitro.mjs";',
      'export*from"./e.mjs";',
    ].join('')

    expect(findStaticSpecifiers(source).sort()).toEqual([
      '../b.mjs',
      './chunks/a.mjs',
      './chunks/nitro/nitro.mjs',
      './d.mjs',
      './e.mjs',
    ])
  })

  it('skips dynamic imports and bare specifiers', () => {
    const source = [
      'const lazy=()=>import("./chunks/routes/a.mjs");',
      'const other=()=>import ( "./chunks/routes/b.mjs" );',
      'import{x}from"h3";',
    ].join('')

    expect(findStaticSpecifiers(source)).toEqual([])
  })
})

describe('checkEagerServerCode', () => {
  let serverDir: string

  beforeEach(() => {
    serverDir = mkdtempSync(join(tmpdir(), 'eager-server-code-'))
    mkdirSync(join(serverDir, 'chunks/nitro'), { recursive: true })
    mkdirSync(join(serverDir, 'chunks/routes'), { recursive: true })
    writeFileSync(
      join(serverDir, 'index.mjs'),
      'export{a as default}from"./chunks/nitro/nitro.mjs";',
    )
    writeFileSync(
      join(serverDir, 'chunks/nitro/nitro.mjs'),
      `const lazy=()=>import("../routes/route.mjs");${'x'.repeat(2048)}`,
    )
    writeFileSync(
      join(serverDir, 'chunks/routes/route.mjs'),
      'y'.repeat(8192),
    )
  })

  afterEach(() => {
    rmSync(serverDir, { recursive: true, force: true })
  })

  it('sums only the statically reachable chunks', () => {
    const result = checkEagerServerCode({ serverDir, budgetKib: 10 })

    expect(result.status).toBe('ok')
    expect(result.rows!.map(row => row.file).sort()).toEqual([
      'chunks/nitro/nitro.mjs',
      'index.mjs',
    ])
    expect(result.totalKib).toBeLessThan(3)
  })

  it('reports a chunk that turns eager as over budget', () => {
    writeFileSync(
      join(serverDir, 'chunks/nitro/nitro.mjs'),
      `import"../routes/route.mjs";${'x'.repeat(2048)}`,
    )

    const result = checkEagerServerCode({ serverDir, budgetKib: 5 })

    expect(result.status).toBe('over')
    expect(result.rows!.map(row => row.file)).toContain(
      'chunks/routes/route.mjs',
    )
  })

  it('reports a static import that points to no file', () => {
    writeFileSync(
      join(serverDir, 'chunks/nitro/nitro.mjs'),
      `import"../routes/gone.mjs";${'x'.repeat(2048)}`,
    )

    const result = checkEagerServerCode({ serverDir, budgetKib: 10 })

    expect(result.status).toBe('unresolved')
    expect(result.unresolved).toEqual([{
      file: 'chunks/routes/gone.mjs',
      importer: 'chunks/nitro/nitro.mjs',
    }])
  })

  it('reports a missing build', () => {
    const result = checkEagerServerCode({
      serverDir: join(serverDir, 'missing'),
      budgetKib: 10,
    })

    expect(result.status).toBe('missing')
  })
})
