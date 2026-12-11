import type { tooltipDirective } from '~/utils/tooltip-directive'

declare module 'vue' {
  interface GlobalDirectives {
    vTooltip: typeof tooltipDirective
  }
}

export {}
