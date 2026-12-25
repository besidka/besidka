<template>
  <span class="grid gap-0.5">
    <span class="font-medium">
      {{ details.title }}
      <span
        v-if="note"
        class="badge badge-soft badge-info badge-sm ml-1 align-middle"
        :data-testid="`oauth-scope-note-${scope}`"
      >{{ note }}</span>
    </span>
    <span
      v-if="withDescription && details.description"
      class="text-sm text-base-content/70"
    >
      {{ details.description }}
    </span>
  </span>
</template>
<script setup lang="ts">
interface ScopeDetails {
  title: string
  description: string
}

const props = withDefaults(defineProps<{
  scope: string
  withDescription?: boolean
  note?: string
}>(), {
  withDescription: false,
  note: '',
})

const scopeDetails: Record<string, ScopeDetails> = {
  'chats:read': {
    title: 'Read your chats',
    description: 'See your chat titles, the messages in them and the state '
      + 'of your deep research.',
  },
  'projects:read': {
    title: 'Read your projects',
    description: 'See your projects, their instructions and knowledge.',
  },
  'memory:read': {
    title: 'Read your memory',
    description: 'See what Besidka remembers about you.',
  },
  'files:read': {
    title: 'Read your files',
    description: 'See your file list and storage use, and read text files.',
  },
  'settings:read': {
    title: 'Read your settings',
    description: 'See your preferences, memory switches and storage use.',
  },
  'artifacts:read': {
    title: 'Read your artifacts and their share links',
    description: 'See your artifacts, their content and versions, and the '
      + 'public links that are active.',
  },
  'connectors:read': {
    title: 'See your connectors: names and addresses, never their keys',
    description: 'See the connectors you added with their host, status and '
      + 'tool names. Never their keys or sign-in tokens.',
  },
  'skills:read': {
    title: 'See your skills and their full text',
    description: 'See the skills and commands you saved, their files and '
      + 'their full text, never anyone else\'s.',
  },
  'projects:write': {
    title: 'Change your projects',
    description: 'Create, rename, pin, archive and edit projects, their '
      + 'instructions and knowledge.',
  },
  'memory:write': {
    title: 'Change your memory',
    description: 'Add and edit what Besidka remembers about you.',
  },
  'chats:write': {
    title: 'Change your chats',
    description: 'Rename, pin, move and branch chats, exclude them from '
      + 'memory, stop sharing and cancel deep research. It cannot send '
      + 'messages or start research.',
  },
  'files:write': {
    title: 'Change your files',
    description: 'Create text files and documents (PDF, Word, PowerPoint, '
      + 'Excel) and rename files.',
  },
  'settings:write': {
    title: 'Change your settings',
    description: 'Change your preferences, favorite models and the memory '
      + 'and chat search switches. It cannot add keys, turn on automatic '
      + 'memory updates or change the models memory uses.',
  },
  'artifacts:write': {
    title: 'Create and edit your artifacts',
    description: 'Create artifacts, add new versions to them and stop their '
      + 'public links. It cannot publish a link.',
  },
  'artifacts:share': {
    title: 'Publish artifacts as public links (up to 30 days)',
    description: 'Create a public link to one of your artifacts. Anyone who '
      + 'has the link can open it and report it. The link expires within 30 '
      + 'days, you can revoke it, and the app can create only a few a day.',
  },
  'connectors:write': {
    title: 'Add, change and delete connectors, and disconnect Google. New '
      + 'ones start switched off; you switch them on in Besidka',
    description: 'Add a connector, switched off, turn its tools off or end '
      + 'their Always allow setting, and permanently delete connectors with '
      + 'their stored sign-in and settings. It can also disconnect your '
      + 'Google account, which revokes the grant and deletes the copies of '
      + 'Google Drive files that Besidka made. It cannot '
      + 'switch a connector on, sign in, connect Google, enter keys or '
      + 'allow a tool without asking. You do that in Besidka.',
  },
  'skills:write': {
    title: 'Add, change and delete skills. New skills are saved switched '
      + 'off, and changes wait for your confirmation',
    description: 'Add a skill, change its files, rename it, and permanently '
      + 'delete skills with all their versions. A new skill, a new name and '
      + 'a new command wait switched off for your review in Besidka. A '
      + 'change to the files is not used until you accept it, and a skill '
      + 'that is on keeps working with the version you had. It '
      + 'cannot switch a skill on, set it to Auto or share it.',
  },
  'feedback:write': {
    title: 'Send feedback to Besidka in your name',
    description: 'Send feedback and a star rating to the person who runs '
      + 'Besidka, as text only. The feedback shows which app sent it, and '
      + 'you get a receipt email with its text. At most one a minute and ten '
      + 'a day.',
  },
  'data:delete': {
    title: 'Delete your data',
    description: 'Permanently delete chats, messages, projects, knowledge, '
      + 'files, artifacts and memory, and reset memory. Deleted data cannot '
      + 'be restored.',
  },
  'admin:features': {
    title: 'Manage feature access (admin)',
    description: 'Grant or revoke experimental features for individual '
      + 'users. Cannot change rollout or switch features off for everyone.',
  },
  'openid': {
    title: 'Know who you are',
    description: 'Confirm that you are signed in to Besidka.',
  },
  'profile': {
    title: 'See your name',
    description: 'Read the name on your Besidka account.',
  },
  'email': {
    title: 'See your email address',
    description: 'Read the email address on your Besidka account.',
  },
  'offline_access': {
    title: 'Stay connected',
    description: 'Keep access without asking you again, until you '
      + 'disconnect it.',
  },
}

const details = computed<ScopeDetails>(() => {
  return scopeDetails[props.scope] ?? {
    title: props.scope,
    description: '',
  }
})
</script>
