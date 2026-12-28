import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SENDER = 'server/utils/organizations/telemetry/send.ts'
const STORE = 'server/utils/organizations/telemetry/store.ts'
const SCHEMA = 'server/db/schemas/organization-telemetry.ts'
const ROUTES = 'server/api/v1/organizations'

/** Changes that report through a helper, or that change nothing. */
const ROUTES_WITHOUT_REPORT: ReadonlyMap<string, string> = new Map([
  ['[slug]/connectors/index.post.ts', 'addConnectorToList reports it'],
  [
    '[slug]/connectors/requests/[id]/approve.post.ts',
    'addConnectorToList reports it',
  ],
  ['[slug]/connectors/[id]/app/discover.post.ts', 'only asks the service'],
  ['[slug]/connectors/[id]/tools/list.post.ts', 'only asks the service'],
  ['[slug]/google/connection/index.delete.ts', 'a person and their account'],
  ['[slug]/google/connection/index.post.ts', 'a person and their account'],
  ['[slug]/keys/check/index.post.ts', 'only asks the provider'],
  ['[slug]/telemetry/check.post.ts', 'only sends a test record'],
  ['join/index.delete.ts', 'a person who is no member yet'],
])

/**
 * An event about a member sends their email address, so each of these proves
 * that the person belongs to the organization, or did.
 */
const ROUTES_THAT_NAME_A_PERSON: ReadonlyMap<string, string> = new Map([
  ['[slug]/join-requests/[id]/approve.post.ts', 'their request to join'],
  ['[slug]/projects/[id]/owner.post.ts', 'a member of the project'],
  [
    '[slug]/space/former-members/[userId].delete.ts',
    'data of theirs was deleted',
  ],
  ['[slug]/usage/members/[userId].put.ts', 'a member now'],
])

function listSources(directory: string): string[] {
  return readdirSync(join(process.cwd(), directory), {
    recursive: true, encoding: 'utf8',
  })
    .filter(path => path.endsWith('.ts'))
    .map(path => `${directory}/${path.replaceAll('\\', '/')}`)
}

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

describe('telemetry of organizations', () => {
  const sources = listSources('server')

  it('has one file that reads the key', () => {
    const readers = sources.filter((path) => {
      return read(path).includes('organizationTelemetry.headersEncrypted')
    })

    expect(readers).toEqual([SENDER])
  })

  it('has one file that takes events out of the queue to send them', () => {
    const users = sources.filter((path) => {
      return /\b(?:organizationTelemetryEvents|organization_telemetry_events)\b/
        .test(read(path))
    })

    expect(users.sort()).toEqual([
      SCHEMA,
      'server/utils/organizations/telemetry/record.ts',
      SENDER,
      STORE,
    ])
  })

  it('reports every change that a route of an organization makes', () => {
    const silent = listSources(ROUTES)
      .filter(path => /\.(?:post|put|patch|delete)\.ts$/.test(path))
      .filter((path) => {
        return !/\b(?:reportAdminChange|logOrganization\w+Change)\(/
          .test(read(path))
      })
      .map(path => path.slice(ROUTES.length + 1))

    expect(silent.sort()).toEqual([...ROUTES_WITHOUT_REPORT.keys()].sort())
  })

  it('names a person only in routes that prove the tie to them', () => {
    const naming = listSources(ROUTES)
      .filter(path => /\.(?:post|put|patch|delete)\.ts$/.test(path))
      .filter(path => /\bmemberUserId\b/.test(read(path)))
      .map(path => path.slice(ROUTES.length + 1))

    expect(naming.sort()).toEqual([...ROUTES_THAT_NAME_A_PERSON.keys()].sort())
  })
})
