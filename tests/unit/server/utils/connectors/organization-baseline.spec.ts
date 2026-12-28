import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import type { ConnectorRecord } from '~~/server/utils/connectors/store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readCurrentToolBaseline } from '~~/server/utils/connectors/organization-baseline'
import {
  createConnector,
  listConnectorToolSettings,
  upsertConnectorToolSettings,
} from '~~/server/utils/connectors/store'
import {
  fakeDecrypt,
  fakeEncrypt,
} from '../../../../setup/helpers/connectors-oauth'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'

describe('the tool baseline of a sign-in for an organization', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number
  let connector: ConnectorRecord

  function read(
    hashes: Record<string, string>,
    ofConnector = connector,
  ) {
    return readCurrentToolBaseline(testDb.db as never, userId, ofConnector, {
      definitions: Object.keys(hashes).map((name) => {
        return {
          name,
          description: '',
          inputSchema: { type: 'object' },
          annotations: { readOnlyHint: true },
        }
      }) as never,
      hashes: new Map(Object.entries(hashes)),
    })
  }

  async function stored() {
    const rows = await listConnectorToolSettings(
      testDb.db as never,
      userId,
      connector.id,
    )

    return Object.fromEntries(rows.map((row) => {
      return [row.toolName, [row.definitionHash, row.enabled, row.approval]]
    }))
  }

  function save(toolName: string, values: Record<string, unknown>) {
    return upsertConnectorToolSettings(
      testDb.db as never,
      userId,
      connector.id,
      [{
        toolName,
        definitionHash: 'a1',
        serverReadOnly: true,
        enabled: true,
        approval: 'ask',
        ...values,
      } as never],
    )
  }

  beforeEach(async () => {
    vi.stubGlobal('useEncryptText', async (text: string) => fakeEncrypt(text))
    vi.stubGlobal('useDecryptText', async (text: string) => fakeDecrypt(text))
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
    connector = {
      ...await createConnector(testDb.db as never, {
        userId,
        title: 'Notes',
        url: 'https://mcp.notes.example.com/mcp',
        slugBase: 'notes',
        createdVia: 'app',
      }),
      organizationId: 1,
      organizationConnectorId: 2,
    }
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('takes the first list without a review', async () => {
    const baseline = await read({ list: 'a1', create: 'b1' })

    expect(baseline.isBaselined).toBe(true)
    expect(await stored()).toEqual({
      list: ['a1', true, 'ask'],
      create: ['b1', true, 'ask'],
    })
  })

  it('leaves the baseline of a personal connection to its review', async () => {
    const personal = { ...connector, organizationConnectorId: null }

    expect(await read({ list: 'a1' }, personal))
      .toMatchObject({ isBaselined: false })
    expect(await stored()).toEqual({})
  })

  it('takes "Always allow" back from a changed tool and keeps "off"',
    async () => {
      await read({ list: 'a1', create: 'a1', remove: 'a1' })
      await save('list', {
        approval: 'always', approvedDefinitionHash: 'a1',
      })
      await save('create', { enabled: false })

      await read({ list: 'a2', create: 'a2', remove: 'a1' })

      expect(await stored()).toEqual({
        list: ['a2', true, 'needs-approval'],
        create: ['a2', false, 'ask'],
        remove: ['a1', true, 'ask'],
      })
    })

  it('forgets a tool that is gone, except a choice of the member', async () => {
    await read({ list: 'a1', create: 'a1', keep: 'a1' })
    await save('create', { enabled: false })
    await read({ keep: 'a1' })

    expect(await stored()).toEqual({
      create: ['a1', false, 'ask'],
      keep: ['a1', true, 'ask'],
    })

    await read({ keep: 'a1', create: 'a1' })

    expect((await stored()).create).toEqual(['a1', false, 'ask'])
  })

  it('writes nothing for the same list', async () => {
    await read({ list: 'a1' })

    const batch = vi.spyOn(testDb.db, 'batch')

    await read({ list: 'a1' })

    expect(batch).not.toHaveBeenCalled()
  })
})
