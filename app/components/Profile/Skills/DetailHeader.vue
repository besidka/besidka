<template>
  <button
    v-if="data"
    type="button"
    class="btn btn-sm hitslop"
    :aria-label="`Edit ${data.name}`"
    data-testid="skill-detail-edit"
    @click="editSession.open(data.id)"
  >
    <Icon name="lucide:pencil" size="14" aria-hidden="true" />
    Edit
  </button>
</template>

<script setup lang="ts">
const props = defineProps<{
  skillId: string
}>()

defineOptions({ inheritAttrs: false })

const { data } = useSkillDetail(() => props.skillId)
const editSession = useSkillEditSession()
</script>
