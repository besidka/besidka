<template>
  <div />
</template>
<script setup lang="ts">
definePageMeta({
  layout: 'admin',
  middleware: ['admin'],
  auth: {
    only: 'user',
  },
  redirect: (to) => {
    return {
      path: '/admin/users',
      query: {
        user: String((to.params as { id?: string }).id ?? ''),
      },
    }
  },
})
</script>
