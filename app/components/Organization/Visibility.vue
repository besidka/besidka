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
      in the organization, unless you share it with them, and nothing of your
      personal space or your API keys.
    </p>
    <p data-testid="organization-visibility-shared">
      <strong>What you put into a shared project</strong>
      belongs to the organization. The people of the project can read it, and it
      stays when you leave or delete your account.
    </p>
    <p data-testid="organization-visibility-telemetry">
      <template v-if="telemetryHost">
        <strong>This organization sends</strong>
        a record of each of your requests on its keys to its own monitoring
        service at <strong class="wrap-anywhere">{{ telemetryHost }}</strong>:
      </template>
      <template v-else>
        <strong>The organization can also send</strong>
        a record of each of your requests on its keys to a monitoring service of
        its own:
      </template>
      your email address, the exact time, the feature, the provider and model,
      tokens, the cost and the kind of an error. It gets the same way what you
      change in the organization and what an admin changes for you. What is in
      your chats never goes there. That service keeps the data under its own
      rules, also after you leave.
    </p>
    <p>
      <strong>If you leave,</strong>
      your chats, projects and files in the organization stay in it. You can no
      longer open them, and what you showed to colleagues closes for them. An
      owner sees how many there are and can delete them.
      Owners and admins still see your name, your email address and what you
      used on the organization's keys per month, for up to 13 months.
      Your personal space stays yours.
    </p>
    <p data-testid="organization-visibility-legal">
      The organization is responsible for the data in its space, and Besidka
      processes it for the organization. Read more in the
      <NuxtLink
        to="/privacy-policy#organizations"
        class="underline hover:no-underline"
      >Privacy Policy</NuxtLink>
      and the
      <NuxtLink
        to="/terms-of-use#organizations"
        class="underline hover:no-underline"
      >Terms of Use</NuxtLink>.
    </p>
  </div>
</template>
<script setup lang="ts">
defineProps<{
  /** The service that gets the data now, when the page knows it. */
  telemetryHost?: string | null
}>()
</script>
