<template>
  <div
    class="flex flex-col gap-5 py-4"
    data-testid="google-detail-panel"
  >
    <p
      class="sr-only"
      aria-live="polite"
      data-testid="google-detail-live"
    >
      {{ announcement }}
    </p>

    <UiSidePanelSkeleton
      v-if="!entry && status === 'pending'"
      :lines="3"
    />
    <div
      v-else-if="!entry && status === 'error'"
      class="alert alert-error alert-soft"
      role="alert"
      data-testid="google-detail-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>The Google connection could not be loaded.</span>
      <button
        type="button"
        class="btn btn-sm"
        data-testid="google-detail-retry"
        @click="refresh()"
      >
        Try again
      </button>
    </div>
    <div
      v-else-if="!entry"
      class="alert alert-info alert-soft"
      role="status"
      data-testid="google-detail-missing"
    >
      <span>This Google service is not available for your account.</span>
    </div>

    <template v-else>
      <div class="flex items-start gap-3">
        <div
          class="avatar shrink-0"
          aria-hidden="true"
        >
          <div class="grid w-10 place-items-center rounded-full bg-base-200">
            <Icon
              :name="entry.icon"
              size="24"
            />
          </div>
        </div>
        <div class="grid min-w-0 gap-1">
          <p class="flex flex-wrap items-center gap-2">
            <span
              class="break-words text-lg font-semibold"
              data-testid="google-detail-title"
            >
              {{ entry.title }}
            </span>
            <span
              class="badge badge-soft badge-sm"
              data-testid="google-detail-badge"
            >
              {{ organization?.organizationName ?? 'Built in' }}
            </span>
          </p>
          <p
            class="break-all text-sm font-medium"
            data-testid="google-detail-state"
          >
            {{ entry.stateLine }}
          </p>
        </div>
      </div>

      <div
        v-if="stateNotice"
        role="status"
        class="alert alert-soft alert-warning text-sm"
        data-testid="google-detail-notice"
      >
        <Icon
          name="lucide:triangle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <p>{{ stateNotice }}</p>
      </div>

      <p
        v-if="startsConnection"
        class="break-words text-sm text-base-content/70"
        data-testid="google-detail-sensitive-note"
      >
        {{ GOOGLE_CONNECT_SENSITIVE_DATA_NOTE }}
      </p>

      <div class="flex flex-wrap gap-2">
        <NuxtLink
          v-if="entry.action === 'link' && entry.linkPath"
          :to="entry.linkPath"
          class="btn btn-sm min-h-11 sm:min-h-8"
          data-testid="google-detail-action"
        >
          {{ entry.actionLabel }}
        </NuxtLink>
        <button
          v-else-if="entry.action && entry.action !== 'disconnect'"
          type="button"
          class="btn btn-primary btn-sm min-h-11 sm:min-h-8"
          :disabled="isBusy"
          data-testid="google-detail-action"
          @click="actions.run(entry)"
        >
          {{ entry.actionLabel }}
        </button>
        <button
          v-if="entry.canDisconnect"
          type="button"
          class="btn btn-error btn-outline btn-sm min-h-11 sm:min-h-8"
          :disabled="isBusy"
          data-testid="google-detail-disconnect"
          @click="disconnect"
        >
          <Icon
            name="lucide:unplug"
            size="16"
            aria-hidden="true"
          />
          Disconnect
        </button>
      </div>

      <section
        v-if="ownClientNote"
        class="grid gap-2 rounded-box border border-base-content/10 p-3"
        data-testid="google-detail-own-client"
      >
        <p
          class="text-sm"
          data-testid="google-detail-own-client-hint"
        >
          {{ ownClientNote.text }}
        </p>
        <div>
          <NuxtLink
            v-if="ownClientNote.linkPath"
            :to="ownClientNote.linkPath"
            class="btn btn-sm min-h-11 sm:min-h-8"
            data-testid="google-detail-own-client-link"
          >
            {{ ownClientNote.linkLabel }}
          </NuxtLink>
          <button
            v-else
            type="button"
            class="btn btn-primary btn-sm min-h-11 sm:min-h-8"
            :disabled="isBusy"
            data-testid="google-detail-own-client-add-access"
            @click="actions.addDriveSearchAccess(entry)"
          >
            {{ ownClientNote.buttonLabel }}
          </button>
        </div>
      </section>

      <section
        v-if="driveWriteAccess !== 'hidden' && entry.id === 'google-drive'"
        class="grid gap-2 rounded-box border border-base-content/10 p-3"
        data-testid="google-detail-drive-write"
      >
        <p
          v-if="driveWriteAccess === 'granted'"
          class="text-sm"
          data-testid="google-detail-drive-write-granted"
        >
          {{ GOOGLE_DRIVE_WRITE_GRANTED_LINE }}
        </p>
        <template v-else>
          <label class="flex items-start gap-2 text-sm">
            <input
              v-model="isDriveWriteSelected"
              type="checkbox"
              class="checkbox checkbox-sm"
              :disabled="isBusy || driveWriteAccess === 'needs-read'"
              data-testid="google-detail-drive-write-checkbox"
            >
            <span>
              {{ GOOGLE_DRIVE_WRITE_LABEL }}
              <span
                class="block text-xs text-base-content/60"
                data-testid="google-detail-drive-write-note"
              >{{ GOOGLE_DRIVE_WRITE_ACCESS_NOTE }}
                {{ GOOGLE_DRIVE_WRITE_SCOPE_NOTE }}</span>
              <span
                v-if="driveWriteAccess === 'needs-read'"
                class="block text-xs text-base-content/60"
                data-testid="google-detail-drive-write-needs-read"
              >{{ GOOGLE_DRIVE_WRITE_NEEDS_READ_FIRST_HINT }}</span>
            </span>
          </label>
          <div>
            <button
              type="button"
              class="btn btn-primary btn-sm min-h-11 sm:min-h-8"
              :disabled="isBusy
                || driveWriteAccess !== 'available'
                || !isDriveWriteSelected"
              data-testid="google-detail-drive-write-add-access"
              @click="actions.addDriveWriteAccess(entry)"
            >
              Add access
            </button>
          </div>
        </template>
      </section>

      <ProfileGoogleRedirectNote
        v-if="showsRedirectNote && redirectUri"
        :redirect-uri="redirectUri"
      />

      <p
        class="break-words text-sm"
        data-testid="google-detail-description"
      >
        {{ entry.description }}
      </p>

      <p
        v-if="entry.id === 'google-drive'"
        class="break-words text-xs text-base-content/70"
        data-testid="google-detail-drive-trademark"
      >
        Google Drive is a trademark of Google Inc. Use of this trademark is
        subject to Google Permissions.
      </p>

      <ProfileGoogleLimitedUse v-if="entry.id === 'google-drive'" />

      <div>
        <button
          type="button"
          class="btn btn-ghost btn-sm min-h-11 gap-2 px-2 sm:min-h-8"
          :aria-expanded="isInfoOpen"
          aria-controls="google-detail-info"
          data-testid="google-detail-info-toggle"
          @click="isInfoOpen = !isInfoOpen"
        >
          <Icon
            name="lucide:info"
            size="16"
            aria-hidden="true"
          />
          What Besidka can reach
        </button>
        <p
          v-if="isInfoOpen"
          id="google-detail-info"
          class="mt-2 break-words rounded-box bg-base-200 px-3 py-2 text-xs"
          data-testid="google-detail-info"
        >
          {{ infoText }}
        </p>
      </div>

      <ProfileConnectorsGoogleOrganizationTools
        v-if="organization?.canUse"
        :organization="organization"
        :service="entry.service"
      />

      <section
        v-else-if="isToolsSectionShown"
        class="grid gap-3"
        aria-labelledby="google-detail-tools-heading"
        data-testid="google-detail-tools"
      >
        <h3
          id="google-detail-tools-heading"
          class="text-sm font-semibold"
        >
          Tools
        </h3>
        <p
          class="text-xs text-base-content/70"
          data-testid="google-detail-tools-intro"
        >
          {{ toolsIntro }}
        </p>
        <p
          class="text-xs text-base-content/70"
          data-testid="google-detail-tools-blocked-note"
        >
          A blocked tool is never offered to the model.
        </p>
        <ChatInputToolsMenuInfoNote
          v-if="isAlwaysAllowNoteShown"
          data-testid="google-detail-always-allow-note"
        >
          <template v-if="isOwnClientActive">
            Always allow is available for tools that run on your own Google
            client. Set it up in
            <NuxtLink
              :to="GOOGLE_KEYS_TAB_PATH"
              class="link"
              data-testid="google-detail-always-allow-keys-link"
            >API Keys → Google</NuxtLink>.
          </template>
          <template v-else>
            Always allow is available for tools that run on your own Google
            client. Turn on Your own Google client in
            <NuxtLink
              :to="GOOGLE_LABS_PATH"
              class="link"
              data-testid="google-detail-always-allow-labs-link"
            >Labs</NuxtLink>.
          </template>
          <span
            v-if="ownDriveClientLine"
            class="mt-1 block"
            data-testid="google-detail-always-allow-reason"
          >
            {{ ownDriveClientLine }}
          </span>
        </ChatInputToolsMenuInfoNote>
        <UiSidePanelSkeleton
          v-if="permissions.status.value === 'pending' && !hasPermissionData"
          :lines="3"
        />
        <div
          v-else-if="permissions.error.value && !hasPermissionData"
          class="alert alert-error alert-soft"
          role="alert"
          data-testid="google-detail-tools-error"
        >
          <Icon
            name="lucide:circle-alert"
            size="16"
            class="shrink-0"
            aria-hidden="true"
          />
          <span>The tool permissions did not load.</span>
          <button
            type="button"
            class="btn btn-sm"
            data-testid="google-detail-tools-retry"
            @click="permissions.refresh()"
          >
            Retry
          </button>
        </div>
        <UiToolPermissions
          v-else
          :groups="permissionGroups"
          @set-tools="onSetTools"
          @set-group="onSetGroup"
        />
        <p
          class="sr-only"
          aria-live="polite"
          data-testid="google-detail-permission-live"
        >
          {{ permissions.announcement.value }}
        </p>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { GOOGLE_CALENDAR_ACCESS_NOTE } from '#shared/utils/google-calendar-tools'
import { GOOGLE_DRIVE_WRITE_INFO_TEXT,
  GOOGLE_DRIVE_WRITE_ACCESS_NOTE,
  GOOGLE_DRIVE_WRITE_SCOPE_NOTE } from '#shared/utils/google-drive-write'
import {
  GOOGLE_ENTRY_IDS,
  GOOGLE_KEYS_TAB_PATH,
  GOOGLE_LABS_PATH,
} from '#shared/utils/google-connectors'
import type { GoogleEntryId } from '#shared/utils/google-connectors'
import { GOOGLE_CONNECT_SENSITIVE_DATA_NOTE } from '#shared/utils/google-connections'
import { GOOGLE_TOOL_KINDS } from '#shared/utils/google-tool-approvals'
import type { MemberOrganizationGoogle } from '#shared/types/organization-google.d'
import type { GoogleClientMode } from '#shared/utils/google-scopes'
import {
  GOOGLE_OWN_DRIVE_CLIENT_LINES,
  getGoogleServiceTools,
  getGoogleToolAlwaysAllowHint,
  getGoogleToolAlwaysAllowWarning,
  getGoogleToolModes,
  isGoogleToolAlwaysAllowable,
  isGoogleToolPermissionMode,
} from '#shared/utils/google-tool-catalog'
import type { GoogleToolCatalogEntry } from '#shared/utils/google-tool-catalog'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import { resolveGoogleDriveWriteAccess } from '~/utils/google-entries'
import type {
  GoogleDriveWriteAccess,
  GoogleEntry,
} from '~/utils/google-entries'
import type {
  ToolPermissionChange,
  ToolPermissionGroup,
} from '~/utils/tool-permissions'

interface ToolGroup {
  kind: 'read' | 'write'
  label: string
  tools: GoogleToolCatalogEntry[]
}

interface OwnClientNote {
  text: string
  linkPath: string | null
  linkLabel: string | null
  buttonLabel?: string
}

const INFO_TEXTS: Readonly<Record<GoogleEntryId, string>> = {
  'google-drive': 'Besidka can open only the Google Drive files you pick, '
    + 'and copies them into your Besidka files. Without Change files access '
    + 'it never changes a Google file. Saving a Besidka file to Google Drive '
    + 'creates a new Drive file '
    + 'after you approve it. The copies are deleted when Google access '
    + 'ends.',
  'google-gmail': 'Besidka reads mail only when the model searches it or '
    + 'opens a thread, and you approve each read unless you set that tool to '
    + 'Always allow. It can write drafts you approve, or without asking if '
    + 'you set that tool to Always allow. '
    + 'Google\'s permission for drafts technically also allows sending mail, '
    + 'but Besidka has no code that sends mail.',
  'google-calendar': GOOGLE_CALENDAR_ACCESS_NOTE,
}

const GOOGLE_DRIVE_EDIT_INFO_TEXT = 'Besidka can open only the Google Drive '
  + 'files you pick, and copies them into your Besidka files. It changes a '
  + 'Google file only when you pick a Google Doc or Google Sheet that you own '
  + 'and have not shared, and only after you approve the change, unless you '
  + 'set the tool to Always allow, which only your own Google client offers. '
  + 'In a Google Doc that is shared or belongs to someone else it can only '
  + 'add suggestions, and it asks you every time. '
  + 'Saving a Besidka file to Google Drive creates a new Drive file after you '
  + 'approve it. The copies are deleted when Google access ends.'

const ORGANIZATION_INFO_TEXTS: Readonly<Record<GoogleEntryId, string>> = {
  'google-drive': 'Besidka uses the Google account you connect here, and '
    + 'only in your own chats of this organization. It reads a file only when '
    + 'the model searches your Google Drive or opens a file a search found, '
    + 'after you approve it. It creates, renames or moves files only when '
    + 'your organization turned that on and you approve each change. It '
    + 'cannot delete a file or change who can see it.',
  'google-gmail': 'Besidka uses the Google account you connect here, and '
    + 'only in your own chats of this organization. It reads mail only when '
    + 'the model searches it or opens a thread, after you approve it. Google\'s '
    + 'permission for drafts technically also allows sending mail, but '
    + 'Besidka has no code that sends mail.',
  'google-calendar': 'Besidka uses the Google account you connect here, and '
    + 'only in your own chats of this organization. It lists events, checks '
    + 'when you are busy and creates one event at a time after you approve '
    + 'it, only on your primary calendar. It adds no guests and sends no '
    + 'email.',
}

const GOOGLE_DRIVE_WRITE_LABEL = 'Change files in Google Drive'
const GOOGLE_DRIVE_WRITE_GRANTED_LINE = 'Change files access granted'
const GOOGLE_DRIVE_WRITE_NEEDS_READ_FIRST_HINT
  = 'Needs Drive read access first'

const props = defineProps<{
  entryId: GoogleEntryId
}>()

const { data, status, refresh, entries } = useGoogleEntries()
const actions = useGoogleEntryActions()
const { isBusy, announcement } = actions
const permissions = useGoogleToolPermissions(() => {
  return buildGoogleEntryPath(props.entryId)
})
const ownClientFeature = useFeature('google.byo')
const docsEditFeature = useFeature('google.docs-edit')
const isInfoOpen = shallowRef<boolean>(false)
const isDriveWriteSelected = shallowRef<boolean>(false)

const entry = computed<GoogleEntry | null>(() => {
  return GOOGLE_ENTRY_IDS.includes(props.entryId)
    ? entries.value.find(candidate => candidate.id === props.entryId) ?? null
    : null
})

/** Set for the Google of an organization. */
const organization = computed<MemberOrganizationGoogle | null>(() => {
  return entry.value?.clientMode === 'organization'
    ? data.value?.organization ?? null
    : null
})

const startsConnection = computed<boolean>(() => {
  const action = entry.value?.action

  return action === 'connect'
    || action === 'reconnect'
    || action === 'add-access'
})

const redirectUri = computed<string | null>(() => {
  return data.value?.byo?.redirectUri ?? null
})

const stateNotice = computed<string | null>(() => {
  if (entry.value?.state !== 'needs-reauth') {
    return null
  }

  if (organization.value) {
    return 'Your Google connection needs to be set up again. Reconnect to '
      + `use Google in ${organization.value.organizationName}.`
  }

  return entry.value.clientMode === 'byo'
    ? 'Your own Google connection needs to be set up again. Reconnect to use '
    + 'Gmail, Google Calendar and whole-Drive search.'
    : 'Besidka\'s Google Drive connection needs to be set up again. '
      + 'Reconnect to pick Drive files.'
})

const showsRedirectNote = computed<boolean>(() => {
  if (!entry.value) {
    return false
  }

  const isOwnClientAction = entry.value.clientMode === 'byo'
    && startsConnection.value
  const isDriveAccessShown = entry.value.id === 'google-drive'
    && (
      ownClientNote.value?.linkPath === null
      || driveWriteAccess.value === 'available'
    )

  return isOwnClientAction || isDriveAccessShown
})

const infoText = computed<string>(() => {
  if (organization.value) {
    return ORGANIZATION_INFO_TEXTS[props.entryId]
  }

  const base = props.entryId === 'google-drive' && docsEditFeature.value.active
    ? GOOGLE_DRIVE_EDIT_INFO_TEXT
    : INFO_TEXTS[props.entryId]

  return props.entryId === 'google-drive' && isDriveWriteGranted.value
    ? `${base} ${GOOGLE_DRIVE_WRITE_INFO_TEXT}`
    : base
})

const canManageOwnClient = computed<boolean>(() => {
  return data.value?.byo?.canManage === true
})

const isOwnClientAvailable = computed<boolean>(() => {
  return ownClientFeature.value.enabled
})

const isOwnClientActive = computed<boolean>(() => {
  return ownClientFeature.value.active
})

const toolGroups = computed<ToolGroup[]>(() => {
  if (!entry.value) {
    return []
  }

  const tools = getGoogleServiceTools(entry.value.service).filter((tool) => {
    if (tool.flag === 'google.docs-edit' && !docsEditFeature.value.active) {
      return false
    }

    return tool.client === 'besidka' || canManageOwnClient.value
  })

  return [
    {
      kind: 'read' as const,
      label: 'Read',
      tools: tools.filter(tool => tool.kind === 'read'),
    },
    {
      kind: 'write' as const,
      label: 'Write',
      tools: tools.filter(tool => tool.kind === 'write'),
    },
  ].filter(group => group.tools.length > 0)
})

const driveWriteAccess = computed<GoogleDriveWriteAccess>(() => {
  return resolveGoogleDriveWriteAccess(data.value?.byo)
})

const isDriveWriteGranted = computed<boolean>(() => {
  const connection = data.value?.byo?.connection

  return connection?.status === 'active'
    && connection.capabilities.includes('drive-write')
})

const permissionByName = computed(() => {
  return new Map(permissions.tools.value.map(tool => [tool.name, tool]))
})

function clientOf(tool: GoogleToolCatalogEntry): GoogleClientMode {
  return permissionByName.value.get(tool.name)?.client ?? tool.client
}

function isToolAlwaysAllowable(tool: GoogleToolCatalogEntry): boolean {
  return permissionByName.value.get(tool.name)?.alwaysAllowable
    ?? isGoogleToolAlwaysAllowable(tool)
}

function getUnavailableHint(tool: GoogleToolCatalogEntry): string {
  if (tool.asksOnEveryClient) {
    return getGoogleToolAlwaysAllowHint('othersSeeIt')
  }

  return tool.ownClientScopes?.length
    && permissions.ownDriveClient.value === 'usable'
    ? getGoogleToolAlwaysAllowHint('ownClientNeedsWrite')
    : getGoogleToolAlwaysAllowHint()
}

function getGroupWarning(tools: readonly GoogleToolCatalogEntry[]): string {
  const warnings = tools
    .filter(tool => isToolAlwaysAllowable(tool))
    .map(tool => getGoogleToolAlwaysAllowWarning(tool, clientOf(tool)))
    .filter(warning => warning !== null)

  return [...new Set(warnings)].join(' ')
}

const hasPermissionData = computed<boolean>(() => {
  return permissions.tools.value.length > 0
})

const permissionGroups = computed<ToolPermissionGroup[]>(() => {
  const modesByName = new Map(permissions.tools.value.map((tool) => {
    return [tool.name, tool.mode]
  }))

  return toolGroups.value.map((group) => {
    const shownTools = group.tools.filter(tool => modesByName.has(tool.name))
    const warning = getGroupWarning(shownTools)

    return {
      id: group.kind,
      label: group.label,
      ...(warning ? { warning } : {}),
      tools: shownTools.map((tool) => {
        return {
          name: tool.name,
          title: tool.title,
          mode: modesByName.get(tool.name) ?? 'ask',
          modes: getGoogleToolModes(tool, clientOf(tool)),
          ...(isToolAlwaysAllowable(tool)
            ? {}
            : { unavailableHint: getUnavailableHint(tool) }),
        }
      }),
    }
  })
})

const isToolsSectionShown = computed<boolean>(() => {
  if (!toolGroups.value.length || permissions.isUnavailable.value) {
    return false
  }

  if (!hasPermissionData.value) {
    return permissions.status.value === 'pending'
      || permissions.error.value !== null
  }

  return permissionGroups.value.some(group => group.tools.length > 0)
})

async function saveChanges(changes: ToolPermissionChange[]) {
  for (const change of changes) {
    if (isGoogleToolPermissionMode(change.mode)) {
      await permissions.save({ tool: change.name }, change.mode)
    }
  }
}

async function onSetTools(changes: ToolPermissionChange[]) {
  await saveChanges(changes)
}

async function onSetGroup(
  groupId: string,
  mode: ToolPermissionMode,
) {
  const kind = GOOGLE_TOOL_KINDS.find(candidate => candidate === groupId)

  if (!entry.value || !kind || !isGoogleToolPermissionMode(mode)) {
    return
  }

  await permissions.save({ service: entry.value.service, kind }, mode)
}

const hasAppReviewTool = computed<boolean>(() => {
  return toolGroups.value.some((group) => {
    return group.tools.some((tool) => {
      return !tool.asksOnEveryClient && !isToolAlwaysAllowable(tool)
    })
  })
})

const toolsIntro = computed<string>(() => {
  const listedTools = toolGroups.value.flatMap(group => group.tools)
  const canAlwaysAllow = listedTools.some((tool) => {
    return isToolAlwaysAllowable(tool)
  })
  const intro = canAlwaysAllow
    ? 'Besidka asks before a Google tool runs, unless you set it to Always '
    + 'allow.'
    : 'Besidka asks before a Google tool runs.'

  return hasAppReviewTool.value
    ? `${intro} Tools that use Besidka's own Google app always ask: a read can `
    + 'be allowed for one chat from its approval, and saving or changing a '
    + 'file asks every time.'
    : intro
})

const isAlwaysAllowNoteShown = computed<boolean>(() => {
  return hasAppReviewTool.value && isOwnClientAvailable.value
})

const ownDriveClientLine = computed<string | null>(() => {
  if (entry.value?.id !== 'google-drive') {
    return null
  }

  return GOOGLE_OWN_DRIVE_CLIENT_LINES[permissions.ownDriveClient.value] ?? null
})

const ownClientNote = computed<OwnClientNote | null>(() => {
  const byo = data.value?.byo

  if (entry.value?.id !== 'google-drive' || organization.value) {
    return null
  }

  if (!byo?.canManage) {
    return isOwnClientAvailable.value && !isOwnClientActive.value
      ? {
        text: 'Searching your whole Google Drive needs your own Google '
          + 'client. Turn it on in Labs.',
        linkPath: GOOGLE_LABS_PATH,
        linkLabel: 'Open Labs',
      }
      : null
  }

  if (!byo.hasClient) {
    return {
      text: 'Searching your whole Google Drive needs your own Google client.',
      linkPath: GOOGLE_KEYS_TAB_PATH,
      linkLabel: 'Add client',
    }
  }

  const hasDriveRead = byo.connection?.status === 'active'
    && byo.connection.capabilities.includes('drive-read')

  if (hasDriveRead) {
    return null
  }

  return byo.connection?.status === 'needs_reauth'
    ? {
      text: 'Your own Google connection needs to be set up again to search '
        + 'your whole Google Drive.',
      linkPath: null,
      linkLabel: null,
      buttonLabel: 'Reconnect',
    }
    : {
      text: 'Searching your whole Google Drive needs Google Drive read '
        + 'access.',
      linkPath: null,
      linkLabel: null,
      buttonLabel: 'Add access',
    }
})

async function disconnect() {
  if (entry.value) {
    await actions.disconnect(entry.value)
  }
}
</script>
