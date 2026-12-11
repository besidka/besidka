import { tooltipDirective } from '~/utils/tooltip-directive'

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive('tooltip', tooltipDirective)
})
