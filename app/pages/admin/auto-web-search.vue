<template>
  <div class="grid gap-6">
    <p class="text-sm text-base-content/70">
      Answers to "Should it have searched?" under replies where Auto web
      search did not search. Decisions and searches themselves are in Axiom
      (<code>autoWebSearchJev</code>, <code>autoWebSearchResult</code>).
    </p>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div
        v-for="index in 3"
        :key="index"
        class="skeleton skeleton--default h-16 w-full"
      />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-auto-search-error"
    >
      <span>The answers did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        @click="refresh()"
      />
    </div>
    <template v-else>
      <div
        class="grid grid-cols-1 gap-3 sm:grid-cols-3"
        data-testid="admin-auto-search-totals"
      >
        <div class="bubble rounded-box grid gap-1 p-4">
          <span class="text-sm text-base-content/70">Should have searched</span>
          <span class="text-2xl font-semibold">
            {{ data.totals.shouldSearch }}
          </span>
        </div>
        <div class="bubble rounded-box grid gap-1 p-4">
          <span class="text-sm text-base-content/70">Fine without search</span>
          <span class="text-2xl font-semibold">{{ data.totals.fine }}</span>
        </div>
        <div class="bubble rounded-box grid gap-1 p-4">
          <span class="text-sm text-base-content/70">Miss rate</span>
          <span class="text-2xl font-semibold">
            {{ formatRate(data.totals) }}
          </span>
        </div>
      </div>

      <p
        v-if="!data.recent.length"
        class="text-sm text-base-content/70"
        data-testid="admin-auto-search-empty"
      >
        No answers yet.
      </p>
      <template v-else>
        <section class="grid gap-2">
          <h2 class="text-sm font-medium">
            By decision
          </h2>
          <div class="overflow-x-auto">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th>Outcome</th>
                  <th>Search ran</th>
                  <th>Should have</th>
                  <th>Fine</th>
                  <th>Miss rate</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in data.byOutcome"
                  :key="`${row.outcome}:${row.searched}`"
                >
                  <td>{{ row.outcome }}</td>
                  <td>{{ row.searched }}</td>
                  <td>{{ row.shouldSearch }}</td>
                  <td>{{ row.fine }}</td>
                  <td>{{ formatRate(row) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="grid gap-2">
          <h2 class="text-sm font-medium">
            By model
          </h2>
          <div class="overflow-x-auto">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Search</th>
                  <th>Should have</th>
                  <th>Fine</th>
                  <th>Miss rate</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in data.byModel"
                  :key="`${row.provider}:${row.model}:${row.searchProvider}`"
                >
                  <td class="break-all">
                    {{ row.provider }} · {{ row.model }}
                  </td>
                  <td>{{ row.searchProvider || 'none' }}</td>
                  <td>{{ row.shouldSearch }}</td>
                  <td>{{ row.fine }}</td>
                  <td>{{ formatRate(row) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="grid gap-2">
          <h2 class="text-sm font-medium">
            Last 30 days
          </h2>
          <div class="overflow-x-auto">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Should have</th>
                  <th>Fine</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in data.byDay"
                  :key="row.day"
                >
                  <td>{{ row.day }}</td>
                  <td>{{ row.shouldSearch }}</td>
                  <td>{{ row.fine }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="grid gap-2">
          <h2 class="text-sm font-medium">
            Latest answers
          </h2>
          <ul
            class="grid gap-3"
            data-testid="admin-auto-search-list"
          >
            <li
              v-for="item in data.recent"
              :key="`${item.userId}:${item.messageId}`"
              class="bubble rounded-box grid gap-1 p-4 text-sm"
            >
              <span class="flex flex-wrap items-center gap-1.5">
                <span
                  class="badge badge-soft badge-sm"
                  :class="item.verdict === 'should-search'
                    ? 'badge-warning'
                    : 'badge-success'"
                >
                  {{ item.verdict === 'should-search'
                    ? 'Should have searched'
                    : 'Fine' }}
                </span>
                <span class="badge badge-soft badge-sm">
                  {{ item.outcome }}
                </span>
                <span
                  v-if="item.score !== null"
                  class="badge badge-soft badge-sm"
                >
                  score {{ item.score.toFixed(2) }}
                </span>
                <span class="ml-auto text-xs text-base-content/70">
                  <UiLocalDate
                    :value="item.createdAt"
                    with-time
                  />
                </span>
              </span>
              <span class="break-all text-base-content/80">
                {{ item.provider ?? 'unknown' }} ·
                {{ item.model ?? 'unknown' }} ·
                {{ item.searchProvider ?? 'no search provider' }}
              </span>
              <span class="text-xs break-all text-base-content/70">
                account #{{ item.userId }} ·
                <NuxtLink
                  v-if="item.chatSlug"
                  :to="`/chats/${item.chatSlug}`"
                  class="link"
                >chat {{ item.chatSlug }}</NuxtLink>
                <template v-else>deleted chat</template>
                · reply {{ item.messageId }}
              </span>
            </li>
          </ul>
        </section>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: 'admin',
  middleware: ['admin'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Auto search · Admin',
  robots: 'noindex, nofollow',
})

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/auto-web-search',
  { query: { days: 30 } },
)

function formatRate(count: { shouldSearch: number, fine: number }): string {
  const total = count.shouldSearch + count.fine

  if (!total) {
    return 'n/a'
  }

  return `${Math.round(count.shouldSearch / total * 100)}%`
}
</script>
