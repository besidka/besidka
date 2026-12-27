<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-organization-suspension-heading"
    data-testid="admin-organization-suspension"
  >
    <div class="grid gap-1">
      <h3
        id="admin-organization-suspension-heading"
        class="font-medium"
      >
        {{ organization.isSuspended ? 'Suspended' : 'Suspend' }}
      </h3>
      <p
        class="text-xs text-base-content/70"
        data-testid="admin-organization-suspension-text"
      >
        <template v-if="organization.isSuspended">
          Suspended on {{ organization.suspendedDay }}. Members cannot open
          its chats, projects and files or use its keys. The suspension
          deleted nothing, and members get access back when you restore it.
        </template>
        <template v-else>
          Members can no longer open its chats, projects and files or use its
          keys, and its public links stop. They can still leave, and an owner
          can delete the organization. Suspending deletes nothing, and you can
          restore it at any time.
        </template>
      </p>
    </div>
    <div class="flex justify-end">
      <UiButton
        v-if="organization.isSuspended"
        text="Restore organization"
        size="sm"
        normal-case
        class="hitslop"
        :disabled="isPending"
        data-testid="admin-organization-restore"
        @click="change('restore')"
      />
      <UiCountdownButton
        v-else
        text="Suspend organization"
        action-text="Suspending the organization"
        size="sm"
        outline
        class="hitslop"
        :disabled="isPending"
        data-testid="admin-organization-suspend"
        @confirm="change('suspend')"
      />
    </div>
  </section>
</template>
<script setup lang="ts">
import type { AdminOrganizationDetail } from '#shared/types/admin-organizations.d'

const props = defineProps<{
  organization: AdminOrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { isPending, run } = useOrganizationChange()

async function change(action: 'suspend' | 'restore') {
  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch(
        `/api/v1/admin/organizations/${props.organization.id}/${action}`,
        { method: 'POST' },
      )
    })
  }, `Failed to ${action} the organization`)

  if (isSaved) {
    useSuccessMessage(action === 'suspend'
      ? `${props.organization.name} is suspended`
      : `${props.organization.name} is restored`)
    emit('changed')
  }
}
</script>
