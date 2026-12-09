<template>
  <div
    v-if="isOpen"
    class="absolute bottom-full left-0 right-0 z-10 mb-2 px-2 md:right-auto md:w-md"
    data-testid="command-picker"
  >
    <div class="flex max-h-72 flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-lg">
      <ul
        :id="listId"
        role="listbox"
        aria-label="Commands"
        class="scroll-list min-h-0 flex-1"
      >
        <li
          v-for="(command, index) in matches"
          :id="getOptionId(index)"
          :key="getComposerCommandKey(command)"
          role="option"
          :aria-selected="index === activeIndex"
        >
          <button
            type="button"
            tabindex="-1"
            class="flex w-full items-center gap-3 rounded-box px-3 py-2 text-left cursor-pointer max-sm:min-h-11"
            :class="index === activeIndex ? 'bg-base-200' : 'hover:bg-base-200'"
            :data-testid="`command-picker-item-${command.command}`"
            @mousedown.prevent
            @click="emit('pick', command)"
          >
            <span class="shrink-0 font-semibold">
              /{{ command.command }}
              <span
                v-if="command.kind === 'builtin' && command.argumentHint"
                class="font-normal text-base-content/60"
              >
                {{ command.argumentHint }}
              </span>
            </span>
            <span class="min-w-0 grow">
              <span class="block truncate text-sm">{{ command.name }}</span>
              <span class="block truncate text-xs text-base-content/70">
                {{ command.description }}
              </span>
            </span>
            <span
              v-if="command.kind === 'builtin'"
              class="badge badge-soft badge-accent badge-xs shrink-0"
              :data-testid="`command-picker-builtin-${command.command}`"
            >
              Built-in
            </span>
            <span
              v-else
              class="badge badge-soft badge-xs shrink-0"
            >
              {{ SKILL_MODE_LABELS[command.mode] }}
            </span>
          </button>
        </li>
        <li
          v-if="hasNoCommands"
          role="presentation"
          class="px-3 py-3 text-sm text-base-content/70"
          data-testid="command-picker-empty"
        >
          No commands.
          <NuxtLink
            to="/chats/skills"
            class="link link-accent"
            data-testid="command-picker-manage"
            @mousedown.prevent
          >
            Add one on the Skills page
          </NuxtLink>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { SKILL_MODE_LABELS } from '#shared/utils/skills/mode'
import { getComposerCommandKey } from '~/utils/composer-command'
import type { ComposerCommand } from '~/utils/composer-command'

const props = defineProps<{
  isOpen: boolean
  matches: ComposerCommand[]
  activeIndex: number
  hasNoCommands: boolean
}>()

const emit = defineEmits<{
  pick: [command: ComposerCommand]
}>()

const listId = useId()

const activeOptionId = computed<string | undefined>(() => {
  return props.isOpen && props.matches.length > 0
    ? getOptionId(props.activeIndex)
    : undefined
})

function getOptionId(index: number): string {
  return `${listId}-option-${index}`
}

defineExpose({ listId, activeOptionId })
</script>
