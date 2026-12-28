<template>
  <LandingStatGrid :metrics="metrics" />
</template>

<script setup lang="ts">
import type { StatMetric } from '#shared/types/landing.d'

type HomeStatCard = {
  metric: StatMetric
  label: string
  icon?: string
  isOptional?: boolean
}

withDefaults(defineProps<{
  metrics?: HomeStatCard[]
}>(), {
  metrics: () => [
    {
      metric: 'users',
      label: 'People using Besidka',
      icon: 'lucide:users',
    },
    {
      metric: 'chats',
      label: 'Conversations started',
      icon: 'lucide:message-square',
    },
    {
      metric: 'messages',
      label: 'Messages exchanged',
      icon: 'lucide:messages-square',
    },
    {
      metric: 'researches',
      label: 'Research reports',
      icon: 'lucide:telescope',
    },
    {
      metric: 'generatedImages',
      label: 'Images generated',
      icon: 'lucide:image',
    },
    {
      metric: 'documents',
      label: 'Documents created',
      icon: 'lucide:file-text',
    },
    {
      metric: 'artifacts',
      label: 'Artifacts built',
      icon: 'lucide:app-window',
    },
    {
      metric: 'projects',
      label: 'Projects created',
      icon: 'lucide:folder',
    },
    {
      metric: 'uploadedFiles',
      label: 'Files uploaded',
      icon: 'lucide:paperclip',
    },
    {
      metric: 'connectors',
      label: 'Connectors in use',
      icon: 'lucide:plug',
    },
    {
      metric: 'skills',
      label: 'Skills created',
      icon: 'lucide:sparkles',
    },
    {
      metric: 'sharedChats',
      label: 'Conversations shared',
      icon: 'lucide:share-2',
    },
    {
      metric: 'organizations',
      label: 'Organizations created',
      icon: 'lucide:building-2',
      isOptional: true,
    },
  ],
})
</script>
