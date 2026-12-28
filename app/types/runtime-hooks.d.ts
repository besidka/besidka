import type { FileMetadata } from '#shared/types/files.d'
import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { AttachedArtifact } from '~/types/chat-input-tools'
import type { CookieConsentChangedPayload } from '@besidka/nuxt-cookie-consent'

declare module '#app' {
  interface RuntimeNuxtHooks {
    'chat:rendered': (container: Ref<HTMLDivElement | null>) => void
    'chat:submit': (payload: { text: string }) => void
    'chat:attach-file': (
      file: Pick<FileMetadata, 'id' | 'storageKey' | 'name' | 'size' | 'type'>,
    ) => void
    'cookie-consent:receipt-sent': (
      payload: CookieConsentChangedPayload,
    ) => void
    'chat:stop': () => void
    'chat:regenerate': () => void
    'chat:continue': () => void
    'chat:voice-turns-shown': () => void
    'chat:generation-ready-while-hidden': () => void
    'chat:generation-finished': () => void
    'chat:context-changed': () => void
    'artifacts:deleted': (artifactIds: string[]) => void
    'artifacts:version-deleted': (artifactId: string) => void
    'documents:version-deleted': () => void
    'chat:message-selected': (messageId: string | null) => void
    'chat:scroll-to-user-message': () => void
    'chat:scroll-to-bottom': () => void
    'chat:init-captured-padding': () => void
    'chat-input:height': (
      height: number,
      options?: { isDraftTyped?: boolean },
    ) => void
    'chat-input:prefill': (text: string) => void
    'chat-input:attach-artifact': (artifact: AttachedArtifact) => void
    'chat-input:open-model-picker': (options?: { voice?: boolean }) => void
    'chat-input:visibility-changed': (visible: boolean) => void
    'chat-spacer:changed': (height: number) => void
    'device-keyboard:state-changed': (isOpen: boolean) => void
    'features:changed': (payload: ClientFeaturesPayload) => void
    'files:uploaded': () => void
    'files:deleted': (fileIds: string[]) => void
    /** Another layout is on the screen, with its page in it. */
    'layout:shown': () => void
    /** The page of the current route is on the screen. */
    'page:shown': () => void
    'projects:context-updated': (payload: {
      projectIds: string[]
    }) => void
  }
}

export {}
