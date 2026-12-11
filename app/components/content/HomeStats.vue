<template>
  <LandingStatGrid :metrics="metrics" />
</template>

<script setup lang="ts">
import type { StatMetric } from '#shared/types/landing.d'

type HomeStatCard = {
  metric: StatMetric
  label: string
  icon?: string
  minValue?: number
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
      metric: 'uploadedFiles',
      label: 'Files uploaded',
      icon: 'lucide:paperclip',
    },
    {
      metric: 'generatedImages',
      label: 'Images generated',
      icon: 'lucide:image',
    },
    {
      metric: 'sharedChats',
      label: 'Conversations shared',
      icon: 'lucide:share-2',
    },
    {
      metric: 'researches',
      label: 'Research reports generated',
      icon: 'lucide:telescope',
    },
    {
      metric: 'projects',
      label: 'Projects created',
      icon: 'lucide:folder',
      minValue: 10,
    },
    {
      metric: 'projectKnowledge',
      label: 'Project knowledge items',
      icon: 'lucide:library',
      minValue: 10,
    },
    {
      metric: 'memories',
      label: 'Memories saved',
      icon: 'lucide:brain',
      minValue: 10,
    },
    {
      metric: 'documents',
      label: 'Documents created',
      icon: 'lucide:file-text',
      minValue: 10,
    },
    {
      metric: 'artifacts',
      label: 'Artifacts built',
      icon: 'lucide:app-window',
      minValue: 10,
    },
    {
      metric: 'connectors',
      label: 'Connectors connected',
      icon: 'lucide:plug',
      minValue: 10,
    },
    {
      metric: 'googleConnections',
      label: 'Google accounts connected',
      icon: 'lucide:cloud',
      minValue: 10,
    },
    {
      metric: 'skills',
      label: 'Skills created',
      icon: 'lucide:sparkles',
      minValue: 10,
    },
  ],
})
</script>
