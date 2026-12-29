import type {
  Message,
  MessageCopy,
  MessageLink,
  MessageWithId,
  MessageType,
} from '~/types/message.d'
import { messagesStateName } from '~/types/message.d'

export const useMessages = () => {
  return useState<MessageWithId[]>(messagesStateName, () => [])
}

const addMessage = (message: Message) => {
  const messages = useMessages()

  messages.value = [
    {
      ...message,
      id: Math.max(Date.now(), (messages.value[0]?.id ?? 0) + 1),
    },
    ...messages.value,
  ]
}

export const useErrorMessage = (
  title: string = '',
  description?: string,
  link?: MessageLink,
  copy?: MessageCopy,
) => {
  addMessage({
    title: title || 'Something went wrong',
    description,
    ...(link ? { link } : {}),
    ...(copy ? { copy } : {}),
    type: 'error' as MessageType,
  })
}

export const useSuccessMessage = (
  title: string,
  description?: string,
) => {
  addMessage({
    title,
    description,
    type: 'success' as MessageType,
  })
}

export const useInfoMessage = (
  title: string,
  description?: string,
  link?: MessageLink,
) => {
  addMessage({
    title,
    description,
    ...(link ? { link } : {}),
    type: 'info' as MessageType,
  })
}

export const useWarningMessage = (
  title: string,
  description?: string,
) => {
  addMessage({
    title,
    description,
    type: 'warning' as MessageType,
  })
}
