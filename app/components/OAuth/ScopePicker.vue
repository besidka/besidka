<template>
  <div class="grid gap-4">
    <div
      v-if="previous && resourceScopes.length"
      role="note"
      class="alert alert-info alert-soft !items-start text-sm"
      data-testid="oauth-previous-choice"
    >
      <Icon
        name="lucide:info"
        size="16"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <div class="grid gap-2">
        <p v-if="previous.isSameClient">
          You connected this app before. What you allowed last time is ticked,
          and the rest is marked "Not allowed last time".
        </p>
        <p v-else>
          You connected an app with this name before. What it could read is
          ticked the way you left it. What it could change stays off until you
          turn it on.
        </p>
        <div v-if="hasEarlierWriteScopes">
          <UiButton
            text="Turn on what I allowed last time"
            size="sm"
            mode="info"
            normal-case
            class="hitslop"
            :disabled="disabled || !offeredScopes.length"
            data-testid="oauth-restore-previous"
            @click="restorePrevious"
          />
        </div>
      </div>
    </div>
    <ul
      v-if="resourceScopes.length"
      class="grid gap-3"
      data-testid="oauth-scope-picker"
    >
      <li
        v-for="scope in resourceScopes"
        :key="scope"
      >
        <label class="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            name="scope"
            class="checkbox checkbox-sm mt-0.5"
            :class="{ 'checkbox-warning': isMcpWriteScope(scope) }"
            :value="scope"
            :checked="selected.includes(scope)"
            :disabled="disabled"
            :data-testid="`oauth-scope-${scope}`"
            @change="toggle(scope)"
          >
          <OAuthScopeLabel
            :scope="scope"
            with-description
            :note="describePrevious(scope)"
          />
        </label>
      </li>
    </ul>
    <p
      v-if="hasWriteScopes && mode === 'grant'"
      role="note"
      class="alert alert-warning alert-soft text-sm"
      data-testid="oauth-write-warning"
    >
      <Icon
        name="lucide:triangle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>
        Write access lets this app change your chats, projects, files, memory,
        settings and artifacts, publishing an artifact lets it create a public
        link anyone can open, connectors access lets it add and remove
        connectors (it cannot switch one on), skills access lets it add,
        change and delete skills (new ones stay switched off, and changes
        wait until you confirm them), feedback access lets it send feedback in
        your name (you get a receipt email), and Delete your data lets it
        permanently delete the rest.
        <template v-if="previous?.isSameClient">
          Turn off what the app no longer needs.
        </template>
        <template v-else>
          Each one is off unless you turn it on.
        </template>
      </span>
    </p>
    <div
      v-if="identityScopes.length"
      class="text-sm text-base-content/70"
      data-testid="oauth-identity-scopes"
    >
      <p class="mb-1">Always included:</p>
      <ul class="grid gap-1 list-disc pl-5">
        <li
          v-for="scope in identityScopes"
          :key="scope"
        >
          <OAuthScopeLabel :scope="scope" />
        </li>
      </ul>
    </div>
  </div>
</template>
<script setup lang="ts">
import {
  initialSelectedMcpScopes,
  isMcpAdminScope,
  isMcpWriteScope,
  MCP_IDENTITY_SCOPES,
} from '#shared/utils/mcp-oauth-scopes'
import type { PreviousMcpConsent } from '#shared/utils/mcp-oauth-scopes'

const NOT_ALLOWED_LAST_TIME = 'Not allowed last time'
const ALLOWED_LAST_TIME = 'Allowed last time'

const props = withDefaults(defineProps<{
  scopes: string[]
  disabled?: boolean
  mode?: 'grant' | 'edit'
  previous?: PreviousMcpConsent | null
}>(), {
  disabled: false,
  mode: 'grant',
  previous: null,
})

const selected = defineModel<string[]>({ default: () => [] })

const isAdmin = useIsAdmin()

const identityScopeSet = new Set<string>(MCP_IDENTITY_SCOPES)

const identityScopes = computed<string[]>(() => {
  return props.scopes.filter((scope) => {
    return identityScopeSet.has(scope)
  })
})

const resourceScopes = computed<string[]>(() => {
  return props.scopes.filter((scope) => {
    if (identityScopeSet.has(scope)) {
      return false
    }

    return isAdmin.value || !isMcpAdminScope(scope)
  })
})

const hasWriteScopes = computed<boolean>(() => {
  return resourceScopes.value.some((scope) => {
    return isMcpWriteScope(scope)
  })
})

const offeredScopes = computed<string[]>(() => {
  return resourceScopes.value.filter((scope) => {
    return props.previous?.scopes.includes(scope)
      && !props.previous.isSameClient
      && !selected.value.includes(scope)
  })
})

const hasEarlierWriteScopes = computed<boolean>(() => {
  return resourceScopes.value.some((scope) => {
    return describePrevious(scope) === ALLOWED_LAST_TIME
  })
})

function describePrevious(scope: string): string {
  if (!props.previous) {
    return ''
  }

  if (!props.previous.scopes.includes(scope)) {
    return NOT_ALLOWED_LAST_TIME
  }

  return !props.previous.isSameClient && isMcpWriteScope(scope)
    ? ALLOWED_LAST_TIME
    : ''
}

function restorePrevious() {
  selected.value = [...selected.value, ...offeredScopes.value]
}

function initialSelection(scopes: string[]): string[] {
  return props.mode === 'edit'
    ? [...scopes]
    : initialSelectedMcpScopes(scopes, props.previous)
}

watch(resourceScopes, (scopes, previousScopes) => {
  if (!previousScopes) {
    selected.value = initialSelection(scopes)

    return
  }

  const addedScopes = scopes.filter((scope) => {
    return !previousScopes.includes(scope)
  })
  const keptSelection = selected.value.filter((scope) => {
    return scopes.includes(scope)
  })

  selected.value = [...keptSelection, ...initialSelection(addedScopes)]
}, { immediate: true })

function toggle(scope: string) {
  if (selected.value.includes(scope)) {
    selected.value = selected.value.filter((item) => {
      return item !== scope
    })

    return
  }

  selected.value = [...selected.value, scope]
}
</script>
