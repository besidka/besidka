import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const TABLES = 'chats|projects|files|artifacts|documents|connectors'
  + '|memoryEntries|memory_entries|memoryBackfillJobs|memory_backfill_jobs'
  + '|projectMemoryEntries|project_memory_entries'
const STATEMENT_MAX_CHARACTERS = 1_600

const QUERY_PATTERN = new RegExp([
  String.raw`query\.(?:${TABLES})\.find\w+`,
  String.raw`\.(?:from|update|delete|innerJoin|leftJoin|crossJoin)`
  + String.raw`\(\s*(?:schema\.)?(?:${TABLES})\b`,
  String.raw`\b(?:from|update|join)\s+\$\{(?:schema\.)?(?:${TABLES})\b`,
  String.raw`\b(?:from|update|join)\s+["\x60]?(?:${TABLES})["\x60]?`
  + String.raw`(?=\s+(?:where|set)\b|\s+\w{1,2}\s+(?:on|where)\b`
  + String.raw`|\s+\w*chat\s+on\b|[ \t]*\n)`,
].join('|'), 'gi')

const SPACE_PATTERN
  = /Space|organization|isLeftBy|OpenProject|isOwnerless|MemoryPlace/
/** Reading the column is not a check: `organizationId: true` in a select. */
const SELECTED_SPACE_PATTERN
  = /\borganizationId:\s*(?:true|(?:\w+\.)+organizationId)\b/g

const LOADED = 'works on a row that the caller found with its space'
const CHECKED = 'reads the space and checks the membership right after'
const FILTER = 'takes a filter from another place that has the space'
const SHARE = 'reads the chat of a public link that is still active'
const PROJECT_FILE = 'reads or writes files of a project that the caller opened'
const OWN_NOTES = 'reads the own notes in a project that the caller opened'
const SHARED_MEMORY = 'works on the memory of a project that the caller opened'
const OPEN_SHARE = 'reads what a share shows that the caller found open'
const PROJECT_ITEM = 'works on items of a project that the caller opened'
const CLEANUP = 'cleans up for its owner or by age, in every space'
const ACCOUNT = 'belongs to the person, in every space'
const ADMIN = 'counts or moderates for an administrator, without the text'

/**
 * The statements on tables with an `organization_id` that name no space, how
 * many a file has, and why that is right (BES-761). A new one fails here:
 * add `isInReachableSpace` or `isInSpace` from
 * `server/utils/spaces/filters.ts`, or explain it in this list.
 */
const EXCEPTIONS: ReadonlyMap<string, [count: number, reason: string]>
  = new Map([
    ['server/api/v1/chats/[slug]/share/index.post.ts', [1, LOADED]],
    ['server/api/v1/chats/[slug]/title.patch.ts', [2, LOADED]],
    ['server/api/v1/chats/shares/[slug]/branch.post.ts', [1, SHARE]],
    ['server/api/v1/files/index.get.ts', [5, FILTER]],
    ['server/api/v1/files/projects/index.get.ts', [1, FILTER]],
    [
      'server/api/v1/projects/[id]/knowledge/items/[itemId]/original.get.ts',
      [1, PROJECT_FILE],
    ],
    ['server/api/v1/shared/[slug]/avatar.get.ts', [1, SHARE]],
    ['server/api/v1/shared/[slug]/context.get.ts', [1, SHARE]],
    ['server/api/v1/shared/[slug]/index.get.ts', [1, SHARE]],
    ['server/routes/files/[key].get.ts', [1, CHECKED]],
    ['server/utils/account/purge-user-data.ts', [3, ACCOUNT]],
    ['server/utils/admin/user-storage-plan.ts', [2, ACCOUNT]],
    ['server/utils/admin/users-queries.ts', [10, ADMIN]],
    ['server/utils/analytics/funnel.ts', [1, ADMIN]],
    ['server/utils/artifacts/chat-artifacts.ts', [1, LOADED]],
    ['server/utils/artifacts/context.ts', [2, FILTER]],
    ['server/utils/artifacts/delete-version.ts', [2, LOADED]],
    ['server/utils/artifacts/queries.ts', [5, FILTER]],
    ['server/utils/artifacts/report-retention.ts', [1, CLEANUP]],
    ['server/utils/artifacts/store.ts', [7, LOADED]],
    ['server/utils/artifacts/takedown.ts', [7, ADMIN]],
    ['server/utils/artifacts/viewer-storage-retention.ts', [2, CLEANUP]],
    ['server/utils/chats/auto-web-search-feedback-stats.ts', [1, ADMIN]],
    ['server/utils/chats/builtin-commands.ts', [2, LOADED]],
    ['server/utils/chats/context/artifacts.ts', [1, LOADED]],
    ['server/utils/chats/persist-user-message.ts', [1, LOADED]],
    [
      'server/utils/chats/test/document-scenario.ts',
      [1, 'a scenario of the test provider, in development only'],
    ],
    ['server/utils/connectors/cleanup.ts', [1, ACCOUNT]],
    ['server/utils/connectors/store.ts', [9, LOADED]],
    ['server/utils/documents/cleanup.ts', [12, CLEANUP]],
    ['server/utils/documents/library.ts', [7, FILTER]],
    ['server/utils/documents/store.ts', [4, LOADED]],
    ['server/utils/files/chat-deletion-cleanup.ts', [5, CLEANUP]],
    ['server/utils/files/cleanup-expired-files.ts', [2, CLEANUP]],
    ['server/utils/files/file-governance.ts', [3, ACCOUNT]],
    ['server/utils/files/persist-file.ts', [2, LOADED]],
    ['server/utils/google/access-ended.ts', [5, ACCOUNT]],
    ['server/utils/google/data-guard.ts', [1, LOADED]],
    ['server/utils/knowledge/ingest.ts', [5, PROJECT_FILE]],
    ['server/utils/knowledge/items.ts', [1, LOADED]],
    ['server/utils/knowledge/pack.ts', [1, LOADED]],
    ['server/utils/knowledge/purge.ts', [1, ACCOUNT]],
    ['server/utils/knowledge/send-data.ts', [1, PROJECT_FILE]],
    ['server/utils/knowledge/sweep.ts', [1, CLEANUP]],
    ['server/utils/knowledge/unscreened.ts', [1, CLEANUP]],
    ['server/utils/knowledge/version.ts', [1, LOADED]],
    ['server/utils/legal/consent.ts', [1, ACCOUNT]],
    ['server/utils/mcp/private/files.ts', [2, FILTER]],
    ['server/utils/mcp/private/projects.ts', [1, OWN_NOTES]],
    ['server/utils/mcp/private/research.ts', [1, FILTER]],
    ['server/utils/memory/backfill-queue.ts', [1, FILTER]],
    ['server/utils/memory/backfill.ts', [4, LOADED]],
    ['server/utils/memory/chat-deletion.ts', [3, ACCOUNT]],
    ['server/utils/memory/entries.ts', [4, LOADED]],
    ['server/utils/memory/extract-apply.ts', [6, LOADED]],
    ['server/utils/memory/extract-sweep.ts', [1, LOADED]],
    ['server/utils/memory/extract.ts', [2, LOADED]],
    ['server/utils/memory/index-builder.ts', [1, OWN_NOTES]],
    ['server/utils/memory/instruct-apply.ts', [1, LOADED]],
    ['server/utils/memory/tools/memory-tools.ts', [1, LOADED]],
    ['server/utils/memory/tools/search-chats.ts', [1, FILTER]],
    ['server/utils/organizations/connections.ts', [2, CLEANUP]],
    ['server/utils/profile-avatar/store.ts', [2, ACCOUNT]],
    ['server/utils/projects/files.ts', [7, PROJECT_FILE]],
    ['server/utils/projects/lifecycle.ts', [2, FILTER]],
    ['server/utils/projects/memory-entries.ts', [1, OWN_NOTES]],
    ['server/utils/projects/memory-state.ts', [2, LOADED]],
    ['server/utils/projects/memory-toggle.ts', [1, OWN_NOTES]],
    ['server/utils/projects/share-cleanup.ts', [5, CLEANUP]],
    ['server/utils/projects/shared-memory.ts', [6, SHARED_MEMORY]],
    ['server/utils/projects/sharing.ts', [2, FILTER]],
    ['server/utils/research/custom/finish.ts', [1, LOADED]],
    ['server/utils/research/finalize.ts', [1, LOADED]],
    ['server/utils/search/index-writer.ts', [1, CLEANUP]],
    ['server/utils/search/sweeper.ts', [1, CLEANUP]],
    ['server/utils/settings/apply-user-settings.ts', [1, ACCOUNT]],
    ['server/utils/space-shares/cleanup.ts', [2, CLEANUP]],
    ['server/utils/space-shares/item-copies.ts', [1, LOADED]],
    ['server/utils/space-shares/items.ts', [1, LOADED]],
    ['server/utils/space-shares/project-items.ts', [6, PROJECT_ITEM]],
    ['server/utils/space-shares/reader.ts', [2, OPEN_SHARE]],
    ['server/utils/space-shares/shared-items.ts', [2, OPEN_SHARE]],
    ['server/utils/space-shares/takedown.ts', [1, CLEANUP]],
    ['server/utils/spaces/key-scope.ts', [2, LOADED]],
    ['server/utils/spaces/left-data.ts', [10, FILTER]],
    ['server/utils/spaces/memory.ts', [1, FILTER]],
    ['server/utils/tool-approval/cleanup.ts', [1, CLEANUP]],
    ['server/utils/tool-approval/google.ts', [3, LOADED]],
    ['server/utils/usage/usage-stats.ts', [1, ADMIN]],
    ['server/utils/voice-chat/turns.ts', [1, LOADED]],
  ])

function listSources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (statSync(path).isDirectory()) {
      return listSources(path)
    }

    return path.endsWith('.ts') ? [path] : []
  })
}

function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

/** The statements that never mention a space before the next blank line. */
function countStatementsWithoutSpace(source: string): number {
  const code = withoutComments(source)

  return [...code.matchAll(QUERY_PATTERN)].filter((match) => {
    const rest = code.slice(match.index, match.index + STATEMENT_MAX_CHARACTERS)
    const end = rest.search(/\n\n(?=\s{0,6}\S)/)

    const statement = (end === -1 ? rest : rest.slice(0, end))
      .replace(SELECTED_SPACE_PATTERN, '')

    return !SPACE_PATTERN.test(statement)
  }).length
}

/** Functions that take `spaceId` and never use it, so nothing checks it. */
function listUnusedSpaceParameters(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const unused: string[] = []

  function countUses(node: ts.Node): number {
    const own = ts.isIdentifier(node) && node.text === 'spaceId' ? 1 : 0
    let nested = 0

    ts.forEachChild(node, (child) => {
      nested += countUses(child)
    })

    return own + nested
  }

  function visit(node: ts.Node) {
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      const takesSpace = node.parameters.some((parameter) => {
        return countUses(parameter.name) > 0
      })

      if (takesSpace && countUses(node.body as ts.Node) === 0) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart())

        unused.push(`${path}:${line + 1}`)
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(file)

  return unused
}

const found = Object.fromEntries(
  listSources(join(ROOT, 'server'))
    .map((path): [string, number] => {
      return [
        relative(ROOT, path),
        countStatementsWithoutSpace(readFileSync(path, 'utf8')),
      ]
    })
    .filter(([, count]) => count > 0),
)

describe('space boundary of the tables', () => {
  it('sees a query without a space, and accepts one with it', () => {
    expect(countStatementsWithoutSpace(
      'await db.query.chats.findFirst({\n  where: { slug, userId },\n})\n',
    )).toBe(1)
    expect(countStatementsWithoutSpace(
      'await db\n  .select()\n  .from(\n    schema.files,\n  )\n',
    )).toBe(1)
    expect(countStatementsWithoutSpace(
      'sql`select id from chats where user_id = ${userId}`',
    )).toBe(1)
    expect(countStatementsWithoutSpace(
      'await db.query.chats.findFirst({\n'
      + '  where: { slug, userId, RAW: isInReachableSpace },\n})\n',
    )).toBe(0)
    expect(countStatementsWithoutSpace(
      'await db.query.chats.findFirst({\n  where: { slug, userId },\n'
      + '  columns: { organizationId: true },\n})\n',
    )).toBe(1)
  })

  it('names the space in every statement that is not listed', () => {
    const listed = Object.fromEntries(
      [...EXCEPTIONS].map(([path, [count]]) => [path, count]),
    )

    expect(found).toEqual(listed)
  })

  it('uses every space that a function takes', () => {
    expect(listUnusedSpaceParameters(
      'example.ts',
      'function find(id: string, spaceId: SpaceId) {\n  return id\n}\n',
    )).toEqual(['example.ts:1'])

    const unused = listSources(join(ROOT, 'server')).flatMap((path) => {
      const source = readFileSync(path, 'utf8')

      return source.includes('spaceId')
        ? listUnusedSpaceParameters(relative(ROOT, path), source)
        : []
    })

    expect(unused).toEqual([])
  })
})
