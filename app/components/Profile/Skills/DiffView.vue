<template>
  <div
    class="flex min-w-0 flex-col gap-3"
    data-testid="skill-diff"
  >
    <p
      class="text-sm"
      data-testid="skill-diff-summary"
    >
      <template v-if="files.length">
        {{ files.length }}
        {{ files.length === 1 ? 'file changed' : 'files changed' }}:
        {{ added }} {{ added === 1 ? 'line' : 'lines' }} added,
        {{ removed }} {{ removed === 1 ? 'line' : 'lines' }} removed.
      </template>
      <template v-else>
        No file changes.
      </template>
    </p>
    <p
      v-if="truncated || skipped.length"
      class="text-xs text-base-content/70"
      data-testid="skill-diff-truncated"
    >
      Some changes are not shown because the diff is capped
      at {{ SKILL_DIFF_MAX_LINES }} lines and {{ SKILL_DIFF_MAX_FILES }} files.
      <template v-if="skipped.length">
        Not compared: {{ skipped.map(file => file.path).join(', ') }}.
      </template>
    </p>
    <section
      v-for="file in files"
      :key="file.path"
      class="min-w-0 rounded-box border border-base-300"
      :aria-label="`Changes in ${file.path}`"
      data-testid="skill-diff-file"
    >
      <header class="flex flex-wrap items-center gap-2 border-b border-base-300 px-2 py-1 text-xs">
        <span class="min-w-0 truncate font-mono font-medium">
          {{ file.path }}
        </span>
        <span class="badge badge-soft badge-sm">
          {{ STATUS_LABELS[file.status] }}
        </span>
        <span class="ml-auto font-mono">
          +{{ file.added }} -{{ file.removed }}
        </span>
      </header>
      <div
        class="max-h-80 overflow-auto py-1 font-mono text-xs"
        tabindex="0"
        role="region"
        :aria-label="`Diff of ${file.path}`"
      >
        <p
          v-if="file.truncated && !file.lines.length"
          class="px-2 py-1 text-base-content/70"
        >
          Too large to compare line by line.
        </p>
        <template
          v-for="(line, index) in file.lines"
          :key="index"
        >
          <p
            v-if="line.kind === 'gap'"
            class="px-2 py-0.5 text-base-content/60"
          >
            ... {{ line.text }}
          </p>
          <p
            v-else
            class="flex gap-2 whitespace-pre-wrap break-words px-2"
            :class="{
              'bg-success/15': line.kind === 'add',
              'bg-error/15': line.kind === 'remove',
            }"
            :data-testid="`skill-diff-line-${line.kind}`"
          >
            <span
              class="w-4 shrink-0 select-none font-bold"
              aria-hidden="true"
            >{{ MARKERS[line.kind] }}</span>
            <span class="sr-only">{{ LINE_LABELS[line.kind] }}:</span>
            <span class="min-w-0 grow">{{ showHiddenCharacters(line.text) }}</span>
          </p>
        </template>
      </div>
    </section>
    <section
      v-for="path in fullTextPaths"
      :key="path"
      class="min-w-0"
      :aria-label="`Whole new text of ${path}`"
      data-testid="skill-diff-full-text"
    >
      <button
        type="button"
        class="btn btn-sm h-auto max-w-full pointer-coarse:min-h-12"
        :aria-expanded="openPaths.includes(path)"
        data-testid="skill-diff-full-text-toggle"
        @click="toggleFullText(path)"
      >
        <span class="min-w-0 truncate">
          {{ openPaths.includes(path) ? 'Hide' : 'Show' }}
          the whole new text of {{ path }}
        </span>
      </button>
      <ProfileSkillsFileText
        v-if="fullTextSource && openPaths.includes(path)"
        :skill-id="fullTextSource.skillId"
        :version="fullTextSource.version"
        :path="path"
        class="mt-2"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import {
  SKILL_DIFF_MAX_FILES,
  SKILL_DIFF_MAX_LINES,
} from '#shared/utils/skills-policy'
import {
  hasCutHiddenText,
  showHiddenCharacters,
} from '#shared/utils/skills/hidden-characters'
import type {
  SkillDiffLineKind,
  SkillFileDiff,
  SkillFileDiffStatus,
} from '#shared/utils/skills/diff'

const STATUS_LABELS: Record<SkillFileDiffStatus, string> = {
  added: 'Added',
  removed: 'Removed',
  modified: 'Changed',
}
const MARKERS: Record<SkillDiffLineKind, string> = {
  add: '+',
  remove: '-',
  context: ' ',
  gap: '',
}
const LINE_LABELS: Record<SkillDiffLineKind, string> = {
  add: 'Added',
  remove: 'Removed',
  context: 'Unchanged',
  gap: '',
}

const props = withDefaults(defineProps<{
  files: SkillFileDiff[]
  added: number
  removed: number
  truncated?: boolean
  skipped?: Array<{ path: string, status: SkillFileDiffStatus }>
  fullTextSource?: { skillId: string, version: number }
}>(), {
  truncated: false,
  skipped: () => [],
  fullTextSource: undefined,
})

const openPaths = ref<string[]>([])

/**
 * The files the diff does not show whole. With a source to read them from,
 * each one gets a button that shows its new text.
 */
const fullTextPaths = computed<string[]>(() => {
  if (!props.fullTextSource) {
    return []
  }

  const cutFiles = props.files.filter((file) => {
    return file.truncated || file.lines.some((line) => {
      return hasCutHiddenText(line.text)
    })
  })

  return [...cutFiles, ...props.skipped]
    .filter(file => file.status !== 'removed')
    .map(file => file.path)
})

function toggleFullText(path: string) {
  openPaths.value = openPaths.value.includes(path)
    ? openPaths.value.filter(openPath => openPath !== path)
    : [...openPaths.value, path]
}
</script>
