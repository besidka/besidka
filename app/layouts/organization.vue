<template>
  <div class="relative z-30">
    <div class="relative w-full max-w-4xl mx-auto py-8 px-3 sm:px-24">
      <div class="pb-24">
        <div class="mb-8 flex items-center justify-between gap-4">
          <UiButton
            to="/chats/new"
            ghost
            mode="default"
            normal-case
            size="sm"
            text="Back to Chat"
            class="group/cta hitslop"
          >
            <template #icon>
              <Icon
                name="lucide:arrow-left"
                size="20"
                class="cta-icon-left"
              />
            </template>
          </UiButton>
          <SidebarThemeSwitcher
            show-label
            mode="default"
            size="sm"
          />
        </div>
        <NuxtPage />
      </div>
    </div>
  </div>
</template>
