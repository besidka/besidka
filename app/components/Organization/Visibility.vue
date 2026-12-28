<template>
  <div
    class="grid gap-3 rounded-box bg-base-200/60 p-4 text-sm"
    data-testid="organization-visibility"
  >
    <p>
      <strong>Owners and admins see</strong>
      your name, your email address, your role, the date you joined, and how
      many chats, projects and files the organization has in all. For requests
      on the organization's keys they also see how much you used per month:
      the cost, the number of requests and tokens, the models and the
      features.
    </p>
    <p>
      <strong>They do not see</strong>
      what is in your chats, projects and files, also not in the ones you make
      in the organization, and nothing of your personal space or your API keys.
    </p>
    <p data-testid="organization-visibility-telemetry">
      <template v-if="telemetryHost">
        <strong>This organization sends</strong>
        this usage, the kind of an error and what its members and admins change
        in the organization, with your email address, to its own monitoring
        service at <strong class="wrap-anywhere">{{ telemetryHost }}</strong>.
      </template>
      <template v-else>
        <strong>The organization can also send</strong>
        this usage, the kind of an error and changes in the organization, with
        your email address, to a monitoring service of its own.
      </template>
      What is in your chats never goes there. That service keeps the data under
      its own rules, also after you leave.
    </p>
    <p>
      <strong>If you leave,</strong>
      your chats, projects and files in the organization stay in it. You can no
      longer open them. An owner sees how many there are and can delete them.
      Owners and admins still see your name, your email address and what you
      used on the organization's keys per month, for up to 13 months.
      Your personal space stays yours.
    </p>
  </div>
</template>
<script setup lang="ts">
defineProps<{
  /** The service that gets the data now, when the page knows it. */
  telemetryHost?: string | null
}>()
</script>
