<template>
  <div class="grid gap-6">
    <p class="text-sm text-base-content/70">
      The models for people who have not picked one themselves. A choice that a
      person saved stays as it is. A change is there on the next page load.
    </p>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div
        v-for="task in DEFAULT_MODEL_TASKS"
        :key="task"
        class="skeleton skeleton--default h-24 w-full"
      />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-default-models-error"
    >
      <span>The default models did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        @click="refresh()"
      />
    </div>
    <template v-else>
      <AdminDefaultModelCard
        v-for="task in DEFAULT_MODEL_TASKS"
        :key="task"
        :task="task"
        :model-id="data.models[task] ?? null"
        @changed="onChanged"
      />
      <section class="bubble rounded-box p-6">
        <AdminChangeHistory
          :history-key="ADMIN_DEFAULT_MODELS_HISTORY_KEY"
          :target="{ action: 'default-model.set' }"
          :describe="describeDefaultModelChange"
          empty-text="No default model was changed yet."
          is-card
        />
      </section>
    </template>
  </div>
</template>
<script setup lang="ts">
import { DEFAULT_MODEL_TASKS } from '#shared/utils/default-models'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Default models · Admin',
  robots: 'noindex, nofollow',
})

const { refreshFeatures } = useFeatures()

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/default-models',
)

async function onChanged() {
  await Promise.all([
    refresh(),
    refreshNuxtData(ADMIN_DEFAULT_MODELS_HISTORY_KEY),
    refreshFeatures(),
  ])
}
</script>
