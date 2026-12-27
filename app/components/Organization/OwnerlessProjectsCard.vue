<template>
  <OrganizationLoadError
    v-if="error && !data"
    message="The projects without an owner did not load."
    @retry="refresh()"
  />
  <section
    v-else-if="data?.projects.length"
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-ownerless-projects"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Shared projects without an owner</h2>
      <p class="text-sm text-base-content/70">
        Their owners left. People still work in them, but nobody can change who
        they are shared with. Choose the next owner among the people who can
        open the project.
      </p>
    </div>
    <ul class="grid divide-y divide-base-300">
      <li
        v-for="project in data.projects"
        :key="project.id"
        class="grid gap-3 py-3"
        :data-testid="`organization-ownerless-${project.id}`"
      >
        <div class="grid min-w-0">
          <span class="font-medium wrap-anywhere">
            {{ describeName(project) }}
          </span>
          <span class="text-xs opacity-70">
            {{ project.audience === 'organization'
              ? 'Shared with everyone in the organization'
              : 'Shared with chosen people' }}
          </span>
          <span
            v-if="!project.name"
            class="text-xs opacity-70"
          >
            The name is hidden, because it is not shared with you.
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <template v-if="project.candidates.length">
            <select
              v-model="nextOwners[project.id]"
              class="select select-sm w-full overflow-clip pointer-coarse:min-h-12 sm:w-96 [overflow-clip-margin:content-box]"
              :aria-label="`Next owner of ${describeName(project)}`"
              :disabled="isPending"
              :data-testid="`organization-ownerless-owner-${project.id}`"
            >
              <option
                :value="undefined"
                disabled
              >
                Choose the next owner
              </option>
              <option
                v-for="candidate in project.candidates"
                :key="candidate.userId"
                :value="candidate.userId"
              >
                {{ candidate.name }} ({{ candidate.email }})
              </option>
            </select>
            <UiButton
              text="Make owner"
              icon-name="lucide:crown"
              :icon-size="16"
              size="sm"
              mode="default"
              outline
              normal-case
              class="hitslop pointer-coarse:min-h-12"
              :disabled="isPending || !nextOwners[project.id]"
              :data-testid="`organization-ownerless-save-${project.id}`"
              @click="makeOwner(project)"
            />
          </template>
          <p
            v-else
            class="text-sm text-base-content/70"
          >
            Nobody else can open it.
          </p>
          <UiCountdownButton
            text="Delete"
            :action-text="`Deleting ${describeName(project)}`"
            size="sm"
            outline
            class="hitslop pointer-coarse:min-h-12"
            :disabled="isPending"
            :data-testid="`organization-ownerless-delete-${project.id}`"
            @confirm="deleteProject(project)"
          />
        </div>
      </li>
    </ul>
    <p class="text-xs text-base-content/70">
      Deleting a project deletes its instructions. Everybody keeps their own
      chats, outside the project.
    </p>
  </section>
</template>
<script setup lang="ts">
import type {
  OwnerlessProject,
  OwnerlessProjectsPayload,
} from '#shared/types/project-sharing.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { isPending, run } = useOrganizationChange()
const nextOwners = ref<Record<string, string | undefined>>({})
const { data, error, refresh } = await useLazyFetch<OwnerlessProjectsPayload>(
  () => `/api/v1/organizations/${props.organization.slug}/projects`,
  {
    key: computed(() => {
      return `organization-ownerless-projects:${props.organization.slug}`
    }),
  },
)

function describeName(project: OwnerlessProject): string {
  return project.name ?? `A project of ${project.formerOwnerName}`
}

async function makeOwner(project: OwnerlessProject) {
  const userId = nextOwners.value[project.id]
  const owner = project.candidates.find((candidate) => {
    return candidate.userId === userId
  })

  if (!owner) {
    return
  }

  const isSaved = await run(() => changeOrganization(
    `/api/v1/organizations/${props.organization.slug}/projects/${
      project.id
    }/owner`,
    'POST',
    { userId: owner.userId },
  ), 'The next owner was not saved')

  if (isSaved) {
    useSuccessMessage(`${owner.name} owns the project now`)
  }

  await refresh()
}

async function deleteProject(project: OwnerlessProject) {
  const isDeleted = await run(() => changeOrganization(
    `/api/v1/organizations/${props.organization.slug}/projects/${project.id}`,
    'DELETE',
  ), 'The project was not deleted')

  if (isDeleted) {
    useSuccessMessage('The project is deleted')
  }

  await refresh()
}
</script>
