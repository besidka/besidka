<template>
  <section
    v-if="visibleSkills.length"
    :aria-labelledby="headingId"
    data-testid="skills-builtin-skills"
  >
    <div class="mb-2 px-1">
      <h2
        :id="headingId"
        class="flex items-center gap-2 text-sm font-semibold"
      >
        <Icon
          name="lucide:sparkles"
          size="16"
          aria-hidden="true"
        />
        Built-in skills
      </h2>
      <p
        class="mt-1 text-xs text-base-content/70"
        data-testid="skills-builtin-skills-note"
      >
        Besidka wrote these skills for Google Sheets, Docs and Slides files.
        You see them because Google Drive is connected and Run code is on in
        Labs. The model uses them when a chat has Run code on, and you can run
        one with its command. They cannot be edited, renamed or deleted.
      </p>
    </div>

    <ul
      class="list"
      data-testid="skills-builtin-skills-list"
    >
      <li
        v-for="skill in visibleSkills"
        :key="skill.id"
        class="list-row flex flex-col items-stretch gap-2 py-3 sm:py-2"
        data-testid="skill-builtin-skill-row"
        :data-name="skill.name"
      >
        <div class="flex items-start gap-3">
          <div class="min-w-0 flex-1">
            <p class="py-1 font-medium">
              {{ skill.title }}
            </p>
            <p class="text-sm text-base-content/70">
              {{ skill.description }}
            </p>
            <div
              class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
            >
              <code
                v-if="skill.command"
                class="badge badge-soft badge-sm font-mono"
                :data-testid="`skill-builtin-skill-command-${skill.name}`"
              >/{{ skill.command }}</code>
              <span class="badge badge-soft badge-accent badge-sm">
                Built-in
              </span>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm max-sm:min-h-11"
            :aria-expanded="openName === skill.name"
            :aria-controls="`${headingId}-${skill.name}`"
            :data-testid="`skill-builtin-skill-view-${skill.name}`"
            @click="onToggle(skill.name)"
          >
            <Icon
              :name="openName === skill.name
                ? 'lucide:chevron-up'
                : 'lucide:eye'"
              size="16"
              aria-hidden="true"
            />
            {{ openName === skill.name ? 'Hide' : 'View' }}
          </button>
        </div>

        <div
          v-if="openName === skill.name"
          :id="`${headingId}-${skill.name}`"
          :data-testid="`skill-builtin-skill-text-${skill.name}`"
        >
          <div
            v-if="loadingNames.has(skill.name)"
            class="skeleton skeleton--default h-32 w-full"
            role="status"
            aria-label="Loading the skill"
          />
          <p
            v-else-if="loadErrors[skill.name]"
            class="text-sm text-error"
            role="alert"
          >
            {{ loadErrors[skill.name] }}
          </p>
          <pre
            v-else
            class="max-h-96 overflow-auto rounded-box border border-base-300 bg-base-200 p-3 font-mono text-xs whitespace-pre-wrap break-words"
            tabindex="0"
            aria-label="SKILL.md"
          >{{ texts[skill.name] }}</pre>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import type { BuiltinSkillSummary } from '#shared/utils/skills/builtin/types'

const props = withDefaults(defineProps<{
  skills: readonly BuiltinSkillSummary[]
  query?: string
}>(), {
  query: '',
})

const headingId = useId()
const openName = shallowRef<string | null>(null)
const loadingNames = shallowRef<ReadonlySet<string>>(new Set())
const loadErrors = shallowRef<Record<string, string>>({})
const texts = shallowRef<Record<string, string>>({})

const visibleSkills = computed<BuiltinSkillSummary[]>(() => {
  const query = props.query.trim().toLowerCase()

  if (!query) {
    return [...props.skills]
  }

  return props.skills.filter((skill) => {
    return [skill.name, skill.title, skill.description, skill.command ?? '']
      .some(value => value.toLowerCase().includes(query))
  })
})

async function loadText(name: string) {
  if (texts.value[name] !== undefined) {
    return
  }

  loadingNames.value = new Set([...loadingNames.value, name])
  loadErrors.value = { ...loadErrors.value, [name]: '' }

  try {
    const result = await $fetch(
      `/api/v1/builtin-skills/${encodeURIComponent(name)}`,
    )

    texts.value = { ...texts.value, [name]: result.text }
  } catch (exception) {
    const parsedException = parseError(exception)

    loadErrors.value = {
      ...loadErrors.value,
      [name]: parsedException.message || 'The skill could not load.',
    }
  } finally {
    loadingNames.value = new Set(
      [...loadingNames.value].filter(loadingName => loadingName !== name),
    )
  }
}

async function onToggle(name: string) {
  if (openName.value === name) {
    openName.value = null

    return
  }

  openName.value = name
  await loadText(name)
}
</script>
