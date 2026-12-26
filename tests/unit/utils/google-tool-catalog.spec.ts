import { describe, expect, it } from 'vitest'
import { GOOGLE_CALENDAR_TOOL_SCOPES } from '#shared/utils/google-calendar-tools'
import {
  GOOGLE_DRIVE_CREATE_FILE_TOOL_NAME,
  GOOGLE_DRIVE_CREATE_FOLDER_TOOL_NAME,
  GOOGLE_DRIVE_MOVE_TOOL_NAME,
  GOOGLE_DRIVE_RENAME_TOOL_NAME,
  GOOGLE_DRIVE_WRITE_TOOL_NAMES,
} from '#shared/utils/google-drive-tools'
import { GOOGLE_DRIVE_WRITE_TOOL_SCOPES } from '#shared/utils/google-drive-write'
import { GOOGLE_BYO_TOOL_SCOPES } from '#shared/utils/google-gmail-tools'
import {
  GOOGLE_SCOPES,
  GOOGLE_SCOPE_CAPABILITIES,
  hasScopes,
} from '#shared/utils/google-scopes'
import {
  GOOGLE_OWN_DRIVE_CLIENT_LINES,
  GOOGLE_OWN_DRIVE_CLIENT_REASONS,
  GOOGLE_PICKED_DRIVE_TOOL_NAMES,
  GOOGLE_ALWAYS_ALLOW_READS_PER_MESSAGE,
  GOOGLE_ALWAYS_ALLOW_WRITES_PER_HOUR,
  GOOGLE_ALWAYS_ALLOW_WRITES_PER_MESSAGE,
  GOOGLE_SERVICES,
  GOOGLE_TOOL_APPROVAL_LABELS,
  GOOGLE_TOOL_ALWAYS_ALLOW_HINTS,
  GOOGLE_TOOL_CATALOG,
  GOOGLE_TOOL_MODE_LABELS,
  GOOGLE_TOOL_PERMISSION_MODES,
  findGoogleCatalogTool,
  getGoogleServiceTools,
  getGoogleToolAlwaysAllowHint,
  getGoogleToolAlwaysAllowWarning,
  getGoogleToolApprovalLabel,
  getGoogleToolModes,
  isGoogleToolAlwaysAllowable,
  isGoogleToolPermissionMode,
  readGoogleToolPermissionMode,
  resolveGoogleToolClient,
} from '#shared/utils/google-tool-catalog'
import { FEATURE_REGISTRY } from '#shared/utils/features/registry'
import { buildGoogleByoTools } from '~~/server/utils/google/byo-tools'
import { createGoogleReferenceIndex } from '~~/server/utils/google/chat-references'
import { buildGoogleCalendarTools } from '~~/server/utils/google/calendar-tools'
import { buildGoogleDriveTools } from '~~/server/utils/google/drive-tools'
import { buildGoogleDriveWriteTools } from '~~/server/utils/google/drive-write-tools'
import type { GoogleSendTools } from '~~/server/utils/tool-approval/google-send-candidates'

const ALL_SCOPES = Object.values(GOOGLE_SCOPES)

const DRIVE_WRITE_WARNING = 'Always allow lets the model create files and '
  + 'folders, and rename and move Drive items, without asking. The model '
  + 'writes the content of a new file, and it may carry text from other '
  + 'content (such as an email) into your Drive. Besidka does not rename or '
  + 'move an item that is shared with other people. Google\'s permission for '
  + 'Drive also allows deleting and sharing; Besidka has no code that deletes '
  + 'or shares.'

const logger = { set: () => undefined, warn: () => undefined }

const stubStores = {
  db: {} as never,
  kv: {} as never,
  userId: 1,
  chatGrantHashes: {},
  logger: logger as never,
}

async function buildAllTools(): Promise<GoogleSendTools[]> {
  return [
    await buildGoogleDriveTools({
      ...stubStores,
      event: { context: {} } as never,
      docsEditActive: true,
    }),
    await buildGoogleByoTools({
      ...stubStores,
      grantedScopes: ALL_SCOPES,
    }),
    await buildGoogleDriveWriteTools({
      ...stubStores,
      grantedScopes: ALL_SCOPES,
      index: createGoogleReferenceIndex([]),
    }),
    await buildGoogleCalendarTools({
      ...stubStores,
      grantedScopes: ALL_SCOPES,
    }),
  ]
}

describe('google tool catalog', () => {
  it('lists exactly the tools the four builders offer', async () => {
    const built = await buildAllTools()
    const builtNames = built.flatMap((tools) => {
      return Object.keys(tools.tools)
    })

    expect(GOOGLE_TOOL_CATALOG.map(tool => tool.name).sort())
      .toEqual(builtNames.sort())
  })

  it('names each tool once', () => {
    const names = GOOGLE_TOOL_CATALOG.map(tool => tool.name)

    expect(new Set(names).size).toBe(names.length)
  })

  it('tells the model to name created and changed Drive items, never to '
    + 'print an id or a link', async () => {
    const tools = await buildGoogleDriveWriteTools({
      ...stubStores,
      grantedScopes: ALL_SCOPES,
      index: createGoogleReferenceIndex([]),
    })
    const descriptionOf = (name: string) => {
      return String(tools.tools[name]?.description)
    }

    expect(descriptionOf(GOOGLE_DRIVE_CREATE_FILE_TOOL_NAME)).toContain(
      'The user sees a card with the file name and an Open button, so '
      + 'refer to the file by its name and kind, and never print its id or '
      + 'a link.',
    )
    expect(descriptionOf(GOOGLE_DRIVE_CREATE_FOLDER_TOOL_NAME)).toContain(
      'Name the folder in words; never print its id.',
    )
    expect(descriptionOf(GOOGLE_DRIVE_RENAME_TOOL_NAME)).toContain(
      'Name the item in words, by its old and new name; never print its id.',
    )
    expect(descriptionOf(GOOGLE_DRIVE_MOVE_TOOL_NAME)).toContain(
      'Name the item and the folder it went to in words; never print their '
      + 'ids.',
    )
  })

  it('gives every tool the kind its approval entry declares', async () => {
    const built = await buildAllTools()

    for (const tools of built) {
      for (const [name, entry] of tools.entries) {
        const catalogEntry = GOOGLE_TOOL_CATALOG.find((tool) => {
          return tool.name === name
        })

        expect(catalogEntry?.kind, name).toBe(entry.descriptor.access)
      }
    }
  })

  it('maps every tool to a capability that grants its scopes', () => {
    const scopesByTool = {
      ...GOOGLE_BYO_TOOL_SCOPES,
      ...GOOGLE_CALENDAR_TOOL_SCOPES,
      ...Object.fromEntries(GOOGLE_DRIVE_WRITE_TOOL_NAMES.map((name) => {
        return [name, GOOGLE_DRIVE_WRITE_TOOL_SCOPES]
      })),
    }

    for (const tool of GOOGLE_TOOL_CATALOG) {
      const required = scopesByTool[tool.name]

      if (!required) {
        expect(tool.client, tool.name).toBe('besidka')
        expect(tool.neededCapability, tool.name).toBe('drive-picked')

        continue
      }

      const needsDriveRead = tool.neededCapability === 'drive-write'
      const granted = [
        ...GOOGLE_SCOPE_CAPABILITIES[tool.neededCapability].scopes,
        ...(needsDriveRead
          ? GOOGLE_SCOPE_CAPABILITIES['drive-read'].scopes
          : []),
      ]

      expect(hasScopes(granted, required), tool.name).toBe(true)
      expect(tool.client, tool.name).toBe('byo')
    }
  })

  it('allows each tool capability on the client the tool runs on', () => {
    for (const tool of GOOGLE_TOOL_CATALOG) {
      expect(
        GOOGLE_SCOPE_CAPABILITIES[tool.neededCapability].clients,
        tool.name,
      ).toContain(tool.client)
    }
  })

  it('names a registered feature flag for every tool', () => {
    for (const tool of GOOGLE_TOOL_CATALOG) {
      expect(FEATURE_REGISTRY[tool.flag], tool.name).toBeDefined()
    }
  })

  it('has tools for each service', () => {
    for (const service of GOOGLE_SERVICES) {
      expect(getGoogleServiceTools(service).length).toBeGreaterThan(0)
    }
  })

  it('shows Needs approval only for reads that can be allowed in a chat',
    () => {
      const labelsByName = Object.fromEntries(
        GOOGLE_TOOL_CATALOG.map((tool) => {
          return [tool.name, getGoogleToolApprovalLabel(tool)]
        }),
      )

      expect(labelsByName).toEqual({
        google__drive_list_picked: GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__drive_read_file: GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__drive_save_file: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__docs_edit: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__docs_suggest_shared:
          GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__docs_replace: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__sheets_edit: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__drive_search: GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__drive_read_found_file:
          GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__drive_list_folder: GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__drive_create_folder:
          GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__drive_create_file:
          GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__drive_rename: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__drive_move: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__gmail_search: GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__gmail_read_thread: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__gmail_create_draft: GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
        google__calendar_list_events:
          GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__calendar_free_busy: GOOGLE_TOOL_APPROVAL_LABELS.needsApproval,
        google__calendar_create_event:
          GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime,
      })
    })

  describe('permission modes', () => {
    it('offers Blocked, Needs approval and Always allow', () => {
      expect([...GOOGLE_TOOL_PERMISSION_MODES])
        .toEqual(['blocked', 'ask', 'allow'])
      expect(isGoogleToolPermissionMode('allow')).toBe(true)
      expect(isGoogleToolPermissionMode('ask')).toBe(true)
      expect(isGoogleToolPermissionMode('blocked')).toBe(true)
      expect(isGoogleToolPermissionMode(undefined)).toBe(false)
    })

    it('allows Always allow only for the tools of the own client', () => {
      const allowable = GOOGLE_TOOL_CATALOG
        .filter(tool => isGoogleToolAlwaysAllowable(tool))
        .map(tool => tool.name)
        .sort()

      expect(allowable).toEqual([
        'google__calendar_create_event',
        'google__calendar_free_busy',
        'google__calendar_list_events',
        'google__drive_create_file',
        'google__drive_create_folder',
        'google__drive_list_folder',
        'google__drive_move',
        'google__drive_read_found_file',
        'google__drive_rename',
        'google__drive_search',
        'google__gmail_create_draft',
        'google__gmail_read_thread',
        'google__gmail_search',
      ])
      expect(GOOGLE_TOOL_CATALOG.every((tool) => {
        return isGoogleToolAlwaysAllowable(tool) === (tool.client === 'byo')
      })).toBe(true)
    })

    it('takes a tool name too, and never allows an unknown name', () => {
      expect(isGoogleToolAlwaysAllowable('google__gmail_search')).toBe(true)
      expect(isGoogleToolAlwaysAllowable('google__drive_read_file'))
        .toBe(false)
      expect(isGoogleToolAlwaysAllowable('google__drive_save_file'))
        .toBe(false)
      expect(isGoogleToolAlwaysAllowable('gmail_search')).toBe(false)
      expect(isGoogleToolAlwaysAllowable('GOOGLE__GMAIL_SEARCH')).toBe(false)
      expect(isGoogleToolAlwaysAllowable('')).toBe(false)
    })

    it('offers Always allow in the modes of an allowable tool only', () => {
      for (const tool of GOOGLE_TOOL_CATALOG) {
        expect([...getGoogleToolModes(tool)], tool.name).toEqual(
          isGoogleToolAlwaysAllowable(tool)
            ? ['blocked', 'ask', 'allow']
            : ['blocked', 'ask'],
        )
      }
    })

    it('reads no stored value as ask', () => {
      expect(readGoogleToolPermissionMode('google__gmail_search', undefined))
        .toBe('ask')
      expect(readGoogleToolPermissionMode('google__gmail_search', 'ask'))
        .toBe('ask')
      expect(readGoogleToolPermissionMode('google__gmail_search', 'blocked'))
        .toBe('blocked')
    })

    it('reads allow as allow for an allowable tool only', () => {
      expect(readGoogleToolPermissionMode('google__gmail_search', 'allow'))
        .toBe('allow')
      expect(readGoogleToolPermissionMode('google__drive_read_file', 'allow'))
        .toBe('ask')
      expect(readGoogleToolPermissionMode('google__drive_save_file', 'allow'))
        .toBe('ask')
      expect(readGoogleToolPermissionMode('google__unknown', 'allow'))
        .toBe('ask')
    })

    it('reads an unknown stored value as blocked', () => {
      expect(readGoogleToolPermissionMode('google__gmail_search', 'x'))
        .toBe('blocked')
      expect(readGoogleToolPermissionMode('google__drive_read_file', 'x'))
        .toBe('blocked')
      expect(readGoogleToolPermissionMode('google__gmail_search', ''))
        .toBe('blocked')
    })

    it('says why Always allow is off for a tool of Besidka\'s own client', () => {
      expect(getGoogleToolAlwaysAllowHint())
        .toBe(GOOGLE_TOOL_ALWAYS_ALLOW_HINTS.appReview)
      expect(GOOGLE_TOOL_ALWAYS_ALLOW_HINTS.appReview).toBe(
        'this connection goes through Google\'s app review',
      )
    })

    it('warns under each allowable tool and under no other', () => {
      const warnings = Object.fromEntries(GOOGLE_TOOL_CATALOG.map((tool) => {
        return [tool.name, getGoogleToolAlwaysAllowWarning(tool)]
      }))

      expect(warnings).toEqual({
        google__drive_list_picked: null,
        google__drive_read_file: null,
        google__drive_save_file: null,
        google__docs_edit: null,
        google__docs_suggest_shared: null,
        google__docs_replace: null,
        google__sheets_edit: null,
        google__drive_search: 'Always allow lets the model read this '
          + 'without asking, including text written by other people.',
        google__drive_read_found_file: 'Always allow lets the model open the '
          + 'files a search found without asking, including everything other '
          + 'people wrote in them.',
        google__drive_list_folder: 'Always allow lets the model read this '
          + 'without asking, including text written by other people.',
        google__drive_create_folder: DRIVE_WRITE_WARNING,
        google__drive_create_file: DRIVE_WRITE_WARNING,
        google__drive_rename: DRIVE_WRITE_WARNING,
        google__drive_move: DRIVE_WRITE_WARNING,
        google__gmail_search: 'Always allow lets the model read this '
          + 'without asking, including text written by other people.',
        google__gmail_read_thread: 'Always allow lets the model open whole '
          + 'email threads without asking, including everything other '
          + 'people wrote in them.',
        google__gmail_create_draft: 'Always allow lets the model create '
          + 'drafts without asking. A draft can be addressed to anyone, and '
          + 'drafts are never sent. Google\'s permission for drafts also '
          + 'allows sending mail; Besidka has no code that sends mail.',
        google__calendar_list_events: 'Always allow lets the model read this '
          + 'without asking, including text written by other people.',
        google__calendar_free_busy: 'Always allow lets the model read this '
          + 'without asking, including text written by other people.',
        google__calendar_create_event: 'Always allow lets the model create '
          + 'events without asking. Events may carry text from other '
          + 'content (such as an email) into your calendar, where people who '
          + 'can see your calendar can read it.',
      })
    })

    it('names exactly the picked-file Drive tools', () => {
      expect([...GOOGLE_PICKED_DRIVE_TOOL_NAMES]).toEqual([
        'google__drive_list_picked',
        'google__drive_read_file',
        'google__drive_save_file',
        'google__docs_edit',
        'google__docs_suggest_shared',
        'google__docs_replace',
        'google__sheets_edit',
      ])
    })

    it('says why Always allow is off on save while the own client runs the '
      + 'reads', () => {
      expect(getGoogleToolAlwaysAllowHint('ownClientNeedsWrite')).toBe(
        'it needs Change files access on your own Google client',
      )
    })

    it('warns about saves and reads once the own client runs the picked-file '
      + 'tools', () => {
      const list = findGoogleCatalogTool('google__drive_list_picked')!
      const read = findGoogleCatalogTool('google__drive_read_file')!
      const save = findGoogleCatalogTool('google__drive_save_file')!

      expect(getGoogleToolAlwaysAllowWarning(list, 'byo')).toBe(
        'Always allow lets the model read this without asking, including '
        + 'text written by other people.',
      )
      expect(getGoogleToolAlwaysAllowWarning(read, 'byo')).toBe(
        'Always allow lets the model read this without asking, including '
        + 'text written by other people.',
      )
      expect(getGoogleToolAlwaysAllowWarning(save, 'byo')).toBe(
        'Always allow lets the model save Besidka files to your Google Drive '
        + 'without asking. Each save creates a new file, and a file made from '
        + 'other content can carry that text into your Drive.',
      )
      expect(getGoogleToolAlwaysAllowWarning(save, 'besidka')).toBeNull()
      expect(getGoogleToolAlwaysAllowWarning(save)).toBeNull()
    })

    it('has a line for every reason that leaves the picked-file tools on '
      + 'Besidka\'s client', () => {
      const withLines = GOOGLE_OWN_DRIVE_CLIENT_REASONS.filter((reason) => {
        return GOOGLE_OWN_DRIVE_CLIENT_LINES[reason] !== undefined
      })

      expect(withLines).toEqual([
        'no-own-client',
        'own-client-needs-reconnect',
        'no-drive-access',
        'besidka-needs-reconnect',
        'other-account',
      ])
    })

    it('has a label for every mode and the three caps', () => {
      expect(GOOGLE_TOOL_MODE_LABELS).toEqual({
        blocked: 'Blocked',
        ask: 'Needs approval',
        allow: 'Always allow',
      })
      expect(GOOGLE_ALWAYS_ALLOW_READS_PER_MESSAGE).toBe(5)
      expect(GOOGLE_ALWAYS_ALLOW_WRITES_PER_MESSAGE).toBe(10)
      expect(GOOGLE_ALWAYS_ALLOW_WRITES_PER_HOUR).toBe(30)
    })

    it('finds a catalog tool by its exposed name only', () => {
      expect(findGoogleCatalogTool('google__gmail_search')?.service)
        .toBe('gmail')
      expect(findGoogleCatalogTool('gmail_search')).toBeNull()
    })
  })

  describe('the client that runs a tool', () => {
    const list = findGoogleCatalogTool('google__drive_list_picked')!
    const read = findGoogleCatalogTool('google__drive_read_file')!
    const save = findGoogleCatalogTool('google__drive_save_file')!
    const search = findGoogleCatalogTool('google__drive_search')!
    const readonlyOnly = { grantedScopes: [GOOGLE_SCOPES.driveReadonly] }
    const driveOnly = { grantedScopes: [GOOGLE_SCOPES.drive] }
    const both = {
      grantedScopes: [GOOGLE_SCOPES.driveReadonly, GOOGLE_SCOPES.drive],
    }
    const neither = { grantedScopes: [GOOGLE_SCOPES.gmailReadonly] }

    it('runs list and read on the own client with drive.readonly or drive, '
      + 'preferring drive.readonly', () => {
      for (const tool of [list, read]) {
        expect(resolveGoogleToolClient(tool, readonlyOnly)).toEqual({
          client: 'byo',
          requiredScopes: [GOOGLE_SCOPES.driveReadonly],
        })
        expect(resolveGoogleToolClient(tool, driveOnly)).toEqual({
          client: 'byo',
          requiredScopes: [GOOGLE_SCOPES.drive],
        })
        expect(resolveGoogleToolClient(tool, both)).toEqual({
          client: 'byo',
          requiredScopes: [GOOGLE_SCOPES.driveReadonly],
        })
        expect(resolveGoogleToolClient(tool, neither)).toEqual({
          client: 'besidka',
          requiredScopes: [GOOGLE_SCOPES.driveFile],
        })
      }
    })

    it('runs save on the own client only with drive', () => {
      expect(resolveGoogleToolClient(save, readonlyOnly)).toEqual({
        client: 'besidka',
        requiredScopes: [GOOGLE_SCOPES.driveFile],
      })
      expect(resolveGoogleToolClient(save, driveOnly)).toEqual({
        client: 'byo',
        requiredScopes: [GOOGLE_SCOPES.drive],
      })
      expect(resolveGoogleToolClient(save, both)).toEqual({
        client: 'byo',
        requiredScopes: [GOOGLE_SCOPES.drive],
      })
    })

    it('keeps the picked-file tools on Besidka\'s client without a usable '
      + 'own client', () => {
      for (const tool of [list, read, save]) {
        expect(resolveGoogleToolClient(tool, null)).toEqual({
          client: 'besidka',
          requiredScopes: [GOOGLE_SCOPES.driveFile],
        })
      }
    })

    it('always runs an own-client tool on the own client', () => {
      expect(resolveGoogleToolClient(search, null)).toEqual({
        client: 'byo',
        requiredScopes: [GOOGLE_SCOPES.driveReadonly],
      })
    })

    it('allows Always allow on a picked-file tool only for the own client, '
      + 'and fails closed without a client', () => {
      for (const tool of [list, read, save]) {
        expect(isGoogleToolAlwaysAllowable(tool, 'byo'), tool.name)
          .toBe(true)
        expect(isGoogleToolAlwaysAllowable(tool, 'besidka'), tool.name)
          .toBe(false)
        expect(isGoogleToolAlwaysAllowable(tool), tool.name).toBe(false)
        expect(isGoogleToolAlwaysAllowable(tool.name, 'byo')).toBe(true)
        expect([...getGoogleToolModes(tool, 'byo')])
          .toEqual(['blocked', 'ask', 'allow'])
        expect([...getGoogleToolModes(tool, 'besidka')])
          .toEqual(['blocked', 'ask'])
      }
    })

    it('never allows suggestions in a shared Doc without asking', () => {
      const shared = findGoogleCatalogTool('google__docs_suggest_shared')!

      expect(resolveGoogleToolClient(shared, {
        grantedScopes: [GOOGLE_SCOPES.drive],
      }).client).toBe('byo')
      expect(isGoogleToolAlwaysAllowable(shared, 'byo')).toBe(false)
      expect(isGoogleToolAlwaysAllowable(shared.name, 'byo')).toBe(false)
      expect([...getGoogleToolModes(shared, 'byo')])
        .toEqual(['blocked', 'ask'])
      expect(getGoogleToolAlwaysAllowWarning(shared, 'byo')).toBeNull()
      expect(readGoogleToolPermissionMode(shared.name, 'allow', 'byo'))
        .toBe('ask')
      expect(getGoogleToolAlwaysAllowHint('othersSeeIt'))
        .toBe('other people see what it writes')
    })

    it('never allows a tool on a client it cannot run on', () => {
      expect(isGoogleToolAlwaysAllowable(search, 'besidka')).toBe(false)
      expect(isGoogleToolAlwaysAllowable({ client: 'besidka' }, 'byo'))
        .toBe(false)
      expect(isGoogleToolAlwaysAllowable('google__unknown', 'byo'))
        .toBe(false)
    })

    it('reads a stored allow of a picked-file tool for the client that runs '
      + 'it', () => {
      expect(readGoogleToolPermissionMode('google__drive_read_file', 'allow',
        'byo')).toBe('allow')
      expect(readGoogleToolPermissionMode('google__drive_read_file', 'allow',
        'besidka')).toBe('ask')
      expect(readGoogleToolPermissionMode('google__drive_save_file', 'allow'))
        .toBe('ask')
      expect(readGoogleToolPermissionMode('google__drive_save_file', 'x',
        'byo')).toBe('blocked')
    })
  })
})
