import type { UIMessage } from 'ai'
import { computed, defineComponent, nextTick, shallowRef, triggerRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '#shared/types/chats.d'
import { usePreferenceStorage } from '../../../app/composables/preference-storage'
import { useComposerSkillInvocation } from '../../../app/composables/composer-skill-invocation'
import { useChatConnectorSelection } from '../../../app/composables/composer-connectors'
import { useFeatures } from '../../../app/composables/features'
import {
  applyChatErrorToMessages,
  buildChatErrorLines,
  buildChatErrorMessage,
  createReasoningSegmentTracker,
  findLastUserMessageReasoning,
  findLastUserMessageTools,
  foldReasoningSegment,
  getRenderableChatMessages,
  hasMeaningfulAssistantParts,
  hasVisibleAssistantContent,
  hasRetryableAssistantFailure,
  isAutoRecoverableTransportInterruption,
  isChatErrorTextPart,
  isFailureOnlyAssistantMessage,
  isReasoningActiveForTurn,
  normalizeChatClientError,
  REASONING_SEGMENT_GRACE_WINDOW_MS,
  resolveInitialChatTools,
  shouldBlockGenerationRecovery,
  shouldDisplayRegenerate,
  shouldForceGenericLoadingIndicator,
  shouldShowGenericLoadingIndicator,
  shouldNotifyGenerationReadyWhileHidden,
  shouldRecoverGeneration,
  shouldRecoverInterruptedGeneration,
  shouldSurfaceChatError,
  shouldSurfaceEmptyAssistantResponse,
  useChat,
  INVALID_CHAT_REQUEST_MESSAGE,
  isSendableUserMessage,
} from '../../../app/composables/chat'

const sdkMocks = vi.hoisted(() => ({
  transportOptions: [] as Array<{
    prepareSendMessagesRequest: (context: {
      messages: unknown[]
    }) => { body: Record<string, unknown> }
  }>,
}))

vi.mock('ai', async (importOriginal) => {
  const original = await importOriginal<typeof import('ai')>()

  const DefaultChatTransport = vi.fn(function (
    options: (typeof sdkMocks.transportOptions)[number],
  ) {
    sdkMocks.transportOptions.push(options)
  })

  return { ...original, DefaultChatTransport }
})

mockNuxtImport('useSetChatTitle', () => {
  return () => undefined
})

mockNuxtImport('convertFilesToUIParts', () => {
  return async () => {
    await Promise.resolve()

    return [{
      type: 'file',
      mediaType: 'text/plain',
      filename: 'notes.txt',
      url: '/files/notes',
    }]
  }
})

vi.mock('@ai-sdk/vue', () => {
  return {
    useChat: () => ({
      messages: shallowRef([]),
      status: shallowRef('ready'),
      error: shallowRef(undefined),
      regenerate: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      sendMessage: vi.fn(),
    }),
  }
})

describe('chat error helpers', () => {
  it('parses structured stream errors from the AI SDK', () => {
    const result = normalizeChatClientError(new Error(JSON.stringify({
      code: 'provider-rate-limit',
      message: 'The provider is rate limiting requests right now.',
      why: 'The upstream model provider is temporarily throttling requests.',
      providerRequestId: 'req_123',
      status: 429,
    })))

    expect(result).toEqual({
      code: 'provider-rate-limit',
      message: 'The provider is rate limiting requests right now.',
      why: 'The upstream model provider is temporarily throttling requests.',
      providerRequestId: 'req_123',
      status: 429,
    })
  })

  it('reads the connectors of a consent refusal', () => {
    const result = normalizeChatClientError(new Error(JSON.stringify({
      url: '/api/v1/chats/chat-1',
      status: 403,
      message: 'Consent is required for this connector',
      error: true,
      data: {
        code: 'CONNECTOR_CONSENT_REQUIRED',
        connectorId: 'conn1',
        connectorIds: ['conn1', 'conn2'],
      },
    })), { requestId: 'req-1' })

    expect(result).toEqual({
      code: 'connector-consent-required',
      message: 'Some connectors in this chat need your consent',
      why: 'Besidka sends data to a connector only after you agree to it.',
      fix: 'Review the consent, or turn these connectors off in this chat.',
      connectorIds: ['conn1', 'conn2'],
      requestId: 'req-1',
    })
  })

  it('does not accept generic JSON errors as structured chat payloads', () => {
    const result = normalizeChatClientError(new Error(JSON.stringify({
      message: 'Worker exceeded memory limit.',
    })))

    expect(result).toEqual(expect.objectContaining({
      code: 'unknown',
      message: 'Worker exceeded memory limit.',
    }))
  })

  it.each([
    ['the reason and the fix of a refusal', { fix: 'Ask an owner.' }, {
      why: 'The organization pays up to $5.', fix: 'Ask an owner.',
    }],
    ['no reason without a fix', {}, { why: undefined, fix: undefined }],
  ])('shows %s from the nested data', (_name, texts, expected) => {
    const result = normalizeChatClientError(new Error(JSON.stringify({
      message: 'You reached your monthly limit in this organization',
      statusCode: 429,
      data: { why: 'The organization pays up to $5.', ...texts },
    })))

    expect(result).toMatchObject({
      message: 'You reached your monthly limit in this organization',
      status: 429,
    })
    expect({ why: result.why, fix: result.fix }).toEqual(expected)
  })

  it('normalizes load errors into a user-friendly transport failure', () => {
    const result = normalizeChatClientError(
      new Error('Load Error'),
      { requestId: 'transport-123' },
    )

    expect(result).toEqual({
      code: 'unknown',
      message: 'The chat response failed to load.',
      why: 'The connection was interrupted before the response finished streaming.',
      fix: 'Retry the message. If it keeps failing, contact support with the request ID.',
      status: 500,
      requestId: 'transport-123',
    })
  })

  it('assigns a local correlation id for load errors without a server request id', () => {
    const result = normalizeChatClientError(new Error('Failed to fetch'))

    expect(result).toEqual(expect.objectContaining({
      code: 'unknown',
      message: 'The chat response failed to load.',
      requestId: expect.any(String),
    }))
    expect(result.requestId).toHaveLength(26)
  })

  it('does not treat raw provider error objects as normalized chat payloads', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: {
        type: 'error',
        error: {
          type: 'tokens',
          code: 'rate_limit_exceeded',
          message: 'Rate limit reached for gpt-5.4 on tokens per min (TPM). Please try again in 3.984s.',
        },
      },
      providerId: 'openai',
    })

    expect(result).toEqual(expect.objectContaining({
      code: 'provider-rate-limit',
      providerId: 'openai',
      why: 'The upstream model provider is temporarily throttling requests.',
    }))
  })

  it('replaces an empty assistant placeholder with an inline error message', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    const nextMessages = applyChatErrorToMessages(messages, {
      code: 'provider-unavailable',
      message: 'The provider failed to process this request.',
      why: 'The upstream model provider returned an internal error.',
      requestId: 'cf-ray-123',
    })

    expect(nextMessages).toHaveLength(2)
    expect(nextMessages[1]).toEqual(expect.objectContaining({
      id: 'assistant-1',
      parts: [{
        type: 'text',
        text: buildChatErrorMessage({
          code: 'provider-unavailable',
          message: 'The provider failed to process this request.',
          why: 'The upstream model provider returned an internal error.',
          requestId: 'cf-ray-123',
        }),
        error: {
          code: 'provider-unavailable',
          message: 'The provider failed to process this request.',
          why: 'The upstream model provider returned an internal error.',
          requestId: 'cf-ray-123',
        },
      }],
    }))
  })

  it('merges the error into the last assistant message when content exists', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Partial answer' }],
      } as UIMessage,
    ]

    const nextMessages = applyChatErrorToMessages(messages, {
      code: 'provider-rate-limit',
      message: 'The provider is rate limiting requests right now.',
      fix: 'Wait a moment and retry the message.',
    })

    expect(nextMessages).toHaveLength(2)
    expect(nextMessages[1]).toEqual(expect.objectContaining({
      id: 'assistant-1',
      parts: [
        { type: 'text', text: 'Partial answer' },
        {
          type: 'text',
          text: buildChatErrorMessage({
            code: 'provider-rate-limit',
            message: 'The provider is rate limiting requests right now.',
            fix: 'Wait a moment and retry the message.',
          }),
          error: {
            code: 'provider-rate-limit',
            message: 'The provider is rate limiting requests right now.',
            fix: 'Wait a moment and retry the message.',
          },
        },
      ],
    }))
  })

  it('preserves streamed source parts when adding an error', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{
          type: 'source-url',
          sourceId: 'source-1',
          url: 'https://example.com',
          title: 'Example',
        }],
      } as UIMessage,
    ]

    const nextMessages = applyChatErrorToMessages(messages, {
      code: 'provider-unavailable',
      message: 'The provider failed to process this request.',
    })

    expect(nextMessages).toHaveLength(2)
    expect(nextMessages[1]).toEqual(expect.objectContaining({
      id: 'assistant-1',
      parts: [
        {
          type: 'source-url',
          sourceId: 'source-1',
          url: 'https://example.com',
          title: 'Example',
        },
        {
          type: 'text',
          text: buildChatErrorMessage({
            code: 'provider-unavailable',
            message: 'The provider failed to process this request.',
          }),
          error: {
            code: 'provider-unavailable',
            message: 'The provider failed to process this request.',
          },
        },
      ],
    }))
  })

  it('builds chat error lines in the rendered order', () => {
    expect(buildChatErrorLines({
      code: 'message-persist-failed',
      message: 'The response could not be saved.',
      why: 'The response could not be stored in the database.',
      fix: 'Retry the message. If it keeps failing, contact support with the request ID.',
      requestId: 'cf-ray-123',
    })).toEqual([
      'The response could not be saved.',
      'The response could not be stored in the database.',
      'Retry the message. If it keeps failing, contact support with the request ID.',
      'Request ID: cf-ray-123',
    ])
  })

  it('identifies text parts that carry chat error metadata', () => {
    expect(isChatErrorTextPart({
      type: 'text',
      text: 'The response could not be saved.',
      error: {
        code: 'message-persist-failed',
        message: 'The response could not be saved.',
      },
    } as UIMessage['parts'][number])).toBe(true)

    expect(isChatErrorTextPart({
      type: 'text',
      text: 'Plain text',
    } as UIMessage['parts'][number])).toBe(false)
  })

  it('does not surface rate-limit errors when assistant text is already visible', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ]

    expect(shouldSurfaceChatError(messages, {
      code: 'provider-rate-limit',
      message: 'The provider is rate limiting requests right now.',
    })).toBe(false)
  })

  it('still surfaces rate-limit errors when no assistant text was produced', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(shouldSurfaceChatError(messages, {
      code: 'provider-rate-limit',
      message: 'The provider is rate limiting requests right now.',
    })).toBe(true)
  })

  it('detects empty assistant responses after a stream closes cleanly', () => {
    expect(shouldSurfaceEmptyAssistantResponse([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
    ])).toBe(true)

    expect(shouldSurfaceEmptyAssistantResponse([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ])).toBe(true)
  })

  it('does not flag assistant responses with visible content as empty', () => {
    expect(shouldSurfaceEmptyAssistantResponse([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ])).toBe(false)
  })

  it('marks a hydrated empty assistant response as retryable', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ])).toBe(true)
  })

  it('does not mark a meaningful assistant response as retryable', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ])).toBe(false)
  })

  it('does not mark a lone empty assistant as retryable', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ])).toBe(false)
  })

  it('marks a persisted empty-answer notice as retryable after reload', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          { type: 'tool-web_search', state: 'output-available' },
          {
            type: 'source-url',
            sourceId: 'source-1',
            url: 'https://example.com',
          },
          {
            type: 'text',
            text: 'The model finished searching but didn\'t write an'
              + ' answer. Try again or pick another model.',
          },
        ],
      } as UIMessage,
    ])).toBe(true)
  })

  it('marks a persisted image-generation failure notice as retryable', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Draw a cat' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'text',
            text: 'Image generation failed. Revise the prompt or try a'
              + ' different provider. (ref: abc123)',
          },
        ],
      } as UIMessage,
    ])).toBe(true)
  })

  it('marks a persisted gateway generated-image-save failure notice as '
    + 'retryable', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Draw a cat' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'text',
            text: 'An image was generated but could not be saved.',
          },
        ],
      } as UIMessage,
    ])).toBe(true)
  })

  it('does not mark an image failure retryable when a real image succeeded', () => {
    expect(isFailureOnlyAssistantMessage({
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        {
          type: 'tool-generate_image',
          state: 'output-available',
          output: { status: 'ready' },
        },
        {
          type: 'text',
          text: 'Image generation failed. Revise the prompt or try a'
            + ' different provider.',
        },
      ],
    } as unknown as UIMessage)).toBe(false)
  })

  it('does not mark a normal reply with sources as retryable', () => {
    expect(hasRetryableAssistantFailure([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'source-url',
            sourceId: 'source-1',
            url: 'https://example.com',
          },
          { type: 'text', text: 'Here is a real answer.' },
        ],
      } as UIMessage,
    ])).toBe(false)
  })

  it('recovers an interrupted generation left with no assistant reply', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
    ]

    expect(shouldRecoverInterruptedGeneration('ready', messages)).toBe(true)
    expect(shouldRecoverInterruptedGeneration('error', messages)).toBe(true)
  })

  it('recovers an interrupted generation left with an empty assistant reply', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(shouldRecoverInterruptedGeneration('ready', messages)).toBe(true)
  })

  it('does not recover while a generation is actively in flight', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
    ]

    expect(shouldRecoverInterruptedGeneration('submitted', messages)).toBe(false)
    expect(shouldRecoverInterruptedGeneration('streaming', messages)).toBe(false)
  })

  it('does not recover when the assistant already replied', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ]

    expect(shouldRecoverInterruptedGeneration('ready', messages)).toBe(false)
  })

  it('does not show regenerate while a fresh assistant message is streaming', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(
      shouldDisplayRegenerate('streaming', false, messages, false),
    ).toBe(false)
  })

  it('does not show regenerate for a lone empty assistant while streaming', () => {
    const messages: UIMessage[] = [
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(
      shouldDisplayRegenerate('streaming', false, messages, false),
    ).toBe(false)
  })

  it('shows regenerate for a genuinely errored empty assistant reply', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(
      shouldDisplayRegenerate('error', false, messages, false),
    ).toBe(true)
  })

  it('shows regenerate after the user stops an in-flight generation', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ]

    expect(
      shouldDisplayRegenerate('ready', true, messages, false),
    ).toBe(true)
  })

  it('does not show regenerate for a research model even when otherwise retryable', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(
      shouldDisplayRegenerate('error', false, messages, true),
    ).toBe(false)
  })

  it('auto-recovers from a Safari "Load failed" disconnect even when the SDK does not flag isDisconnect', () => {
    // Reproduces the real-world iOS PWA bug: the AI SDK only sets
    // isDisconnect for a TypeError whose message contains "fetch" or
    // "network" — Safari's actual wording ("Load failed") never matches, so
    // this must fall back to the broader transport-error recognizer instead
    // of trusting the SDK flag alone.
    const parsedError = normalizeChatClientError(new Error('Load failed'))

    expect(isAutoRecoverableTransportInterruption(parsedError, {
      isAbort: false,
      isDisconnect: false,
      isTestChat: false,
    })).toBe(true)
  })

  it('auto-recovers when the SDK does flag isDisconnect', () => {
    expect(isAutoRecoverableTransportInterruption(null, {
      isAbort: false,
      isDisconnect: true,
      isTestChat: false,
    })).toBe(true)
  })

  it('does not auto-recover a deliberate user-initiated stop', () => {
    const parsedError = normalizeChatClientError(new Error('Load failed'))

    expect(isAutoRecoverableTransportInterruption(parsedError, {
      isAbort: true,
      isDisconnect: false,
      isTestChat: false,
    })).toBe(false)
  })

  it('does not auto-recover on the dev test route', () => {
    const parsedError = normalizeChatClientError(new Error('Load failed'))

    expect(isAutoRecoverableTransportInterruption(parsedError, {
      isAbort: false,
      isDisconnect: true,
      isTestChat: true,
    })).toBe(false)
  })

  it('does not treat an unrelated error as auto-recoverable', () => {
    const parsedError = normalizeChatClientError(new Error('Something else'))

    expect(isAutoRecoverableTransportInterruption(parsedError, {
      isAbort: false,
      isDisconnect: false,
      isTestChat: false,
    })).toBe(false)
  })

  it('does not treat a clean "still generating" pending signal as an interruption', () => {
    expect(isAutoRecoverableTransportInterruption(null, {
      isAbort: false,
      isDisconnect: false,
      isTestChat: false,
    })).toBe(false)
  })

  it('notifies when a turn finishes while the tab is hidden, with no interruption', () => {
    expect(shouldNotifyGenerationReadyWhileHidden(false, 'hidden')).toBe(true)
  })

  it('notifies when a turn required recovery, even once the tab is visible again', () => {
    // The iOS case: recovery only ever resolves after the user has already
    // returned (the connection died while the page was frozen, undetected
    // until execution resumes), so by the time onFinish sees a clean
    // success, visibilityState already reads 'visible' — the interruption
    // flag is the only signal that a real disruption happened.
    expect(shouldNotifyGenerationReadyWhileHidden(true, 'visible')).toBe(true)
  })

  it('does not notify for a turn that finished normally while visible', () => {
    expect(shouldNotifyGenerationReadyWhileHidden(false, 'visible')).toBe(false)
  })

  it('forces the generic loading indicator during an idle recovery gap', () => {
    // No assistant message at all yet — the message list still ends on the
    // user's own turn.
    expect(shouldForceGenericLoadingIndicator(true, undefined)).toBe(true)

    const emptyAssistantMessage: UIMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [],
    } as UIMessage

    expect(shouldForceGenericLoadingIndicator(
      true,
      emptyAssistantMessage,
    )).toBe(true)
  })

  it('does not duplicate the loader once the recovered stream has visible content', () => {
    // Reproduces the real-world bug: returning from an app switch mid-
    // generation showed the real, actively-streaming reasoning bubble AND a
    // separate, empty generic loader underneath it.
    const streamingAssistantMessage: UIMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [{ type: 'reasoning', text: 'Searching for news sources' }],
    } as UIMessage

    expect(shouldForceGenericLoadingIndicator(
      true,
      streamingAssistantMessage,
    )).toBe(false)
  })

  it('treats image generation progress as visible assistant content', () => {
    const generatingAssistantMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        {
          type: 'tool-generate_image',
          state: 'output-available',
          output: { status: 'generating' },
        },
      ],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(generatingAssistantMessage)).toBe(true)
    expect(shouldForceGenericLoadingIndicator(
      true,
      generatingAssistantMessage,
    )).toBe(false)
    expect(shouldShowGenericLoadingIndicator(
      'streaming',
      false,
      generatingAssistantMessage,
    )).toBe(false)
    expect(shouldShowGenericLoadingIndicator(
      'submitted',
      false,
      generatingAssistantMessage,
    )).toBe(false)
  })

  it('refreshes an in-place streamed image tool update for Vue rendering', () => {
    const imageToolPart = {
      type: 'tool-generate_image',
      toolCallId: 'image-1',
      state: 'input-available',
      input: { prompt: 'A quiet forest' },
    }
    const messages = [{
      id: 'assistant-1',
      role: 'assistant',
      parts: [imageToolPart],
    }] as unknown as UIMessage[]
    const sdkMessages = shallowRef<UIMessage[]>(messages)
    const renderableMessages = computed<UIMessage[]>(() => {
      return getRenderableChatMessages(sdkMessages.value)
    })
    const preparingSnapshot = renderableMessages.value

    Object.assign(imageToolPart, {
      state: 'output-available',
      output: {
        status: 'ready',
        provider: 'openai',
        model: 'gpt-image-2',
        file: {
          id: 'file-1',
          storageKey: 'generated.webp',
          name: 'generated.webp',
          size: 1024,
          type: 'image/webp',
          source: 'assistant',
          url: '/files/generated.webp',
          downloadUrl: '/files/generated.webp?download=1',
        },
      },
    })
    triggerRef(sdkMessages)

    const readySnapshot = renderableMessages.value
    const preparingPart = preparingSnapshot[0]?.parts[0]
    const readyPart = readySnapshot[0]?.parts[0] as {
      output?: { status?: string }
    }

    expect(readyPart).not.toBe(preparingPart)
    expect(readyPart.output?.status).toBe('ready')
  })

  it('returns a fresh array without cloning messages for text replies', () => {
    const messages = [{
      id: 'assistant-1',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Hello' }],
    }] as UIMessage[]

    const result = getRenderableChatMessages(messages)

    expect(result).not.toBe(messages)
    expect(result[0]).toBe(messages[0])
  })

  it('propagates an in-place streamed text update to a computed consumer', () => {
    const textPart = { type: 'text', text: '' }
    const messages = [{
      id: 'assistant-1',
      role: 'assistant',
      parts: [textPart],
    }] as unknown as UIMessage[]
    const sdkMessages = shallowRef<UIMessage[]>(messages)
    const renderableMessages = computed<UIMessage[]>(() => {
      return getRenderableChatMessages(sdkMessages.value)
    })
    const isAssistantVisible = computed<boolean>(() => {
      const message = renderableMessages.value.find((candidate) => {
        return candidate.id === 'assistant-1'
      })

      return hasVisibleAssistantContent(message)
    })

    expect(isAssistantVisible.value).toBe(false)

    textPart.text = 'This is a streamed reply.'
    triggerRef(sdkMessages)

    expect(isAssistantVisible.value).toBe(true)
  })

  it('treats a tool-only assistant message with no text or reasoning as visible content', () => {
    const toolOnlyMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'tool-web_search_preview', state: 'input-available' },
      ],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(toolOnlyMessage)).toBe(true)
  })

  it('leaves a generate_image-only message governed by the existing image path', () => {
    const generateImageOnlyMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        {
          type: 'tool-generate_image',
          state: 'input-available',
          input: { prompt: 'A quiet forest' },
        },
      ],
    } as unknown as UIMessage

    // Already true via isVisibleGenerateImageToolPart (input-available is a
    // visible in-progress state for image generation) — unaffected by the
    // new isThinkingToolPart clause, since generate_image is excluded there.
    expect(hasVisibleAssistantContent(generateImageOnlyMessage)).toBe(true)
  })

  it('counts a code_execution part in every state as visible content', () => {
    const states = [
      'input-streaming',
      'input-available',
      'output-available',
      'output-error',
    ]

    for (const state of states) {
      const message = {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-code_execution',
            toolCallId: 'call_1',
            state,
            input: { language: 'python', code: 'print(1)' },
          },
        ],
      } as unknown as UIMessage

      expect(hasVisibleAssistantContent(message)).toBe(true)
    }
  })

  it('treats a persisted file-only reply as visible assistant content', () => {
    const fileAssistantMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        {
          type: 'file',
          mediaType: 'image/webp',
          filename: 'generated.webp',
          url: '/files/generated.webp',
        },
      ],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(fileAssistantMessage)).toBe(true)
  })

  it('never forces the loader once a generation is not being awaited', () => {
    const emptyAssistantMessage: UIMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [],
    } as UIMessage

    expect(shouldForceGenericLoadingIndicator(
      false,
      emptyAssistantMessage,
    )).toBe(false)
  })

  it('does not surface raw rate-limit errors when assistant text is already visible', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ]

    expect(shouldSurfaceChatError(messages, {
      code: 'unknown',
      message: 'Rate limit reached for gpt-5.4-mini on tokens per min (TPM). Please try again in 3.5s.',
    })).toBe(false)
  })

  it('preserves explicit setup errors instead of replacing them with generic text', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: new Error('Please select a model to continue.'),
      status: 400,
    })

    expect(result).toEqual(expect.objectContaining({
      code: 'unknown',
      message: 'Please select a model to continue.',
      status: 400,
    }))
  })

  it('redacts an unknown-code message that looks like a leaked header value',
    async () => {
      const { normalizeChatError } = await import(
        '../../../server/utils/chats/errors'
      )

      const result = normalizeChatError({
        error: new TypeError(
          'Headers.append: "Bearer sk-real-secret-token\n'
          + '" is an invalid header value.',
        ),
        status: 500,
      })

      expect(result.code).toBe('unknown')
      expect(result.message).not.toContain('sk-real-secret-token')
      expect(result.why).toBeUndefined()
    })

  it('redacts an unknown-code message containing a raw control character',
    async () => {
      const { normalizeChatError } = await import(
        '../../../server/utils/chats/errors'
      )

      const result = normalizeChatError({
        error: new Error('x-account-id: bad-account-id\nsome-secret'),
        status: 500,
      })

      expect(result.code).toBe('unknown')
      expect(result.message).not.toContain('some-secret')
      expect(result.why).toBeUndefined()
    })

  it('rewrites an upstream "image input" rejection embedded mid-sentence '
    + 'into a friendly message', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: new Error(
        'No endpoints found that support image input.',
      ),
      status: 400,
    })

    expect(result.message).toBe(
      'This model does not support image input. Remove the attached'
      + ' image or switch to a vision-capable model.',
    )
    expect(result.why).toBe('No endpoints found that support image input.')
  })

  it('rewrites a "does not support image" rejection into a friendly '
    + 'message', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: new Error(
        'Bad Request: this model does not support image inputs.',
      ),
      status: 400,
    })

    expect(result.message).toBe(
      'This model does not support image input. Remove the attached'
      + ' image or switch to a vision-capable model.',
    )
  })

  it('leaves an unrelated 400 error message untouched', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: new Error('Invalid request: missing required field "model".'),
      status: 400,
    })

    expect(result.message).toBe(
      'Invalid request: missing required field "model".',
    )
  })

  it('reads cf-ray from the request event when available', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: new Error('Persistence failed'),
      event: {
        req: {
          headers: new Headers({ 'cf-ray': 'cf-ray-123' }),
        },
      } as any,
    })

    expect(result).toEqual(expect.objectContaining({
      requestId: 'cf-ray-123',
    }))
  })

  it('preserves structured chat payloads without downgrading their fields', async () => {
    const { normalizeChatError } = await import(
      '../../../server/utils/chats/errors'
    )

    const result = normalizeChatError({
      error: {
        code: 'message-persist-failed',
        message: 'The response could not be saved.',
        why: 'The response could not be stored in the database.',
        fix: 'Retry the message. If it keeps failing, contact support.',
        status: 500,
        requestId: 'cf-ray-123',
        providerId: 'openai',
        providerRequestId: 'req_123',
      },
    })

    expect(result).toEqual({
      code: 'message-persist-failed',
      message: 'The response could not be saved.',
      why: 'The response could not be stored in the database.',
      fix: 'Retry the message. If it keeps failing, contact support.',
      status: 500,
      requestId: 'cf-ray-123',
      providerId: 'openai',
      providerRequestId: 'req_123',
    })
  })

  it('blocks recovery when a deep-research model is selected and no job exists', () => {
    expect(shouldBlockGenerationRecovery(true, false)).toBe(true)
  })

  it('blocks recovery when a research job exists, regardless of status, even on a normal model', () => {
    // Model-independent: a running, failed, or canceled job kept in memory
    // this session all collapse to the same "a research job exists" signal
    // at this predicate's boundary.
    expect(shouldBlockGenerationRecovery(false, true)).toBe(true)
  })

  it('does not block a normal chat with no research job — regression guard', () => {
    expect(shouldBlockGenerationRecovery(false, false)).toBe(false)
  })

  it('blocks recovery when both a deep-research model and a job are present', () => {
    expect(shouldBlockGenerationRecovery(true, true)).toBe(true)
  })

  it('does not recover a chat reduced to a single assistant message — the bug case', () => {
    // Only reachable via single-message delete: the user deletes the first
    // user message, leaving the AI's reply as the sole message. Regressing
    // this would resolve messageIndex to 0 in ai@7's regenerate(), slicing
    // the message array to [] and sending an invalid request body.
    const messages: UIMessage[] = [
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Completed answer' }],
      } as UIMessage,
    ]

    expect(shouldRecoverGeneration(messages)).toBe(false)
  })

  it('does not auto-recover a hydrated empty assistant response', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [],
      } as UIMessage,
    ]

    expect(shouldRecoverGeneration(messages)).toBe(false)
  })

  it('recovers a fresh single-message chat with only an unanswered user prompt', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
    ]

    expect(shouldRecoverGeneration(messages)).toBe(true)
  })

  it('recovers when the last message in a longer history is a user turn', () => {
    const messages: UIMessage[] = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      } as UIMessage,
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Hi there' }],
      } as UIMessage,
      {
        id: 'user-2',
        role: 'user',
        parts: [{ type: 'text', text: 'Follow-up' }],
      } as UIMessage,
    ]

    expect(shouldRecoverGeneration(messages)).toBe(true)
  })

  it('does not recover an empty message list', () => {
    expect(shouldRecoverGeneration([])).toBe(false)
  })
})

describe('isReasoningActiveForTurn', () => {
  function reasoningMessage(
    state: 'streaming' | 'done',
    text = 'Thinking…',
  ): UIMessage {
    return {
      id: 'assistant-1',
      role: 'assistant',
      parts: [{ type: 'reasoning', text, state }],
    } as UIMessage
  }

  it('is false when the chat status is not streaming', () => {
    expect(
      isReasoningActiveForTurn('ready', reasoningMessage('streaming')),
    ).toBe(false)
  })

  it('is false when the last message is not the assistant', () => {
    const message = {
      id: 'user-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(false)
  })

  it('is true for an empty streaming reasoning part after a text part', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Let me check.', state: 'done' },
        { type: 'reasoning', text: '', state: 'streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('is true while the last message has a streaming reasoning part', () => {
    expect(
      isReasoningActiveForTurn('streaming', reasoningMessage('streaming')),
    ).toBe(true)
  })

  it('is false once every reasoning part has settled to done and text has appeared', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Thinking…', state: 'done' },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(false)
  })

  it('ignores a reasoning part left streaming with no text, once text has appeared elsewhere', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: '', state: 'streaming' },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(false)
  })

  it('is true for a bodyless reasoning part before any text has appeared (dead zone)', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [{ type: 'reasoning', text: '', state: 'streaming' }],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('is true again for a second reasoning part after a tool call', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'First pass', state: 'done' },
        { type: 'tool-web_search', state: 'input-available' },
        { type: 'reasoning', text: 'Second pass', state: 'streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('is true while reasoning is done but a web-search tool call is pending', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Thinking…', state: 'done' },
        { type: 'tool-web_search_preview', state: 'input-available' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('is true once reasoning and the tool call have both settled but no text has appeared yet (dead zone)', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Thinking…', state: 'done' },
        { type: 'tool-web_search_preview', state: 'output-available' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('turns off the dead zone once text appears after reasoning and the tool call have settled', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Thinking…', state: 'done' },
        { type: 'tool-web_search_preview', state: 'output-available' },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(false)
  })

  it('is true for a pending tool call with no reasoning at all', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'tool-web_search_preview', state: 'input-streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('is false for a pending generate_image tool call once text has appeared', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'tool-generate_image', state: 'input-available' },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(false)
  })

  it('is true for a pending generate_image tool call before any text has appeared (dead zone; image generation is not itself excluded from this clause)', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'tool-generate_image', state: 'input-available' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(true)
  })

  it('is false for a pending tool call when the status is not streaming', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'tool-web_search_preview', state: 'input-available' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('ready', message)).toBe(false)
  })

  it('is false for a pending tool call on a user-role last message', () => {
    const message = {
      id: 'user-1',
      role: 'user',
      parts: [
        { type: 'tool-web_search_preview', state: 'input-available' },
      ],
    } as UIMessage

    expect(isReasoningActiveForTurn('streaming', message)).toBe(false)
  })
})

describe('foldReasoningSegment', () => {
  it('adds the elapsed segment duration into the accumulated total', () => {
    const now = Date.now()
    const segmentStartedAt = now - 1_700

    expect(foldReasoningSegment(true, 0, segmentStartedAt, now)).toBe(1_700)
  })

  it('adds on top of an already-accumulated total from prior segments', () => {
    const now = Date.now()
    const segmentStartedAt = now - 2_000

    expect(foldReasoningSegment(true, 5_000, segmentStartedAt, now))
      .toBe(7_000)
  })

  it('leaves the total unchanged when there was no active segment', () => {
    expect(foldReasoningSegment(false, 5_000, 0, Date.now())).toBe(5_000)
  })

  it('leaves the total unchanged when no segment start was ever recorded', () => {
    expect(foldReasoningSegment(true, 5_000, 0, Date.now())).toBe(5_000)
  })
})

describe('createReasoningSegmentTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function createTracker() {
    const isActive = shallowRef<boolean>(false)
    const isStreaming = shallowRef<boolean>(true)
    const tracker = createReasoningSegmentTracker(
      isActive,
      () => isStreaming.value,
    )

    return { isActive, isStreaming, tracker }
  }

  it('keeps the same segment across a transient gap recovered within the grace window', async () => {
    const { isActive, tracker } = createTracker()

    isActive.value = true
    await nextTick()

    const segmentStartedAt = tracker.segmentStartedAt.value

    vi.advanceTimersByTime(1000)

    isActive.value = false
    await nextTick()

    expect(tracker.isTurnThinkingHeld.value).toBe(true)

    vi.advanceTimersByTime(REASONING_SEGMENT_GRACE_WINDOW_MS - 100)

    isActive.value = true
    await nextTick()

    expect(tracker.isTurnThinkingHeld.value).toBe(true)
    expect(tracker.accumulatedMs.value).toBe(0)
    expect(tracker.segmentStartedAt.value).toBe(segmentStartedAt)

    vi.advanceTimersByTime(REASONING_SEGMENT_GRACE_WINDOW_MS)

    expect(tracker.isTurnThinkingHeld.value).toBe(true)
    expect(tracker.accumulatedMs.value).toBe(0)
  })

  it('folds immediately with no grace window once status itself leaves streaming', async () => {
    const { isActive, isStreaming, tracker } = createTracker()

    isActive.value = true
    await nextTick()

    vi.advanceTimersByTime(1500)

    isStreaming.value = false
    isActive.value = false
    await nextTick()

    expect(tracker.isTurnThinkingHeld.value).toBe(false)
    expect(tracker.accumulatedMs.value).toBeGreaterThanOrEqual(1500)

    const accumulatedAfterFold = tracker.accumulatedMs.value

    vi.advanceTimersByTime(REASONING_SEGMENT_GRACE_WINDOW_MS)

    expect(tracker.accumulatedMs.value).toBe(accumulatedAfterFold)
  })

  it('folds the segment once the grace window elapses with no recovery', async () => {
    const { isActive, tracker } = createTracker()

    isActive.value = true
    await nextTick()

    vi.advanceTimersByTime(1000)

    isActive.value = false
    await nextTick()

    expect(tracker.isTurnThinkingHeld.value).toBe(true)

    vi.advanceTimersByTime(REASONING_SEGMENT_GRACE_WINDOW_MS)

    expect(tracker.isTurnThinkingHeld.value).toBe(false)
    expect(tracker.accumulatedMs.value).toBeGreaterThanOrEqual(1000)
  })

  it('clears a pending grace-window fold on reset, so it cannot corrupt the next turn', async () => {
    const { isActive, tracker } = createTracker()

    isActive.value = true
    await nextTick()

    vi.advanceTimersByTime(1000)

    isActive.value = false
    await nextTick()

    tracker.reset()

    vi.advanceTimersByTime(REASONING_SEGMENT_GRACE_WINDOW_MS)

    expect(tracker.accumulatedMs.value).toBe(0)
    expect(tracker.segmentStartedAt.value).toBe(0)
    expect(tracker.isTurnThinkingHeld.value).toBe(false)
  })
})

describe('findLastUserMessageTools', () => {
  function userMessage(tools: Message['tools']): Message {
    return { role: 'user', tools } as unknown as Message
  }

  function assistantMessage(tools: Message['tools']): Message {
    return { role: 'assistant', tools } as unknown as Message
  }

  it('returns an empty array for a chat with no messages', () => {
    expect(findLastUserMessageTools([])).toEqual([])
  })

  it('reads the tools from the last user message, ignoring a trailing '
    + 'assistant reply', () => {
    const messages = [
      userMessage(['web_search_brave']),
      assistantMessage([]),
    ]

    expect(findLastUserMessageTools(messages)).toEqual(['web_search_brave'])
  })

  it('does not fall back to an assistant message\'s image_generation '
    + 'tools when the last user message selected none', () => {
    const messages = [
      userMessage([]),
      assistantMessage(['image_generation']),
    ]

    expect(findLastUserMessageTools(messages)).toEqual([])
  })

  it('picks the most recent user message, not the first one', () => {
    const messages = [
      userMessage(['web_search_exa']),
      assistantMessage([]),
      userMessage(['web_search_brave']),
      assistantMessage(['image_generation']),
    ]

    expect(findLastUserMessageTools(messages)).toEqual(['web_search_brave'])
  })

  it('returns an empty array when no user message exists', () => {
    const messages = [assistantMessage(['image_generation'])]

    expect(findLastUserMessageTools(messages)).toEqual([])
  })

  it('falls back to an empty array when the user message has no '
    + 'persisted tools', () => {
    const messages = [userMessage(null as unknown as Message['tools'])]

    expect(findLastUserMessageTools(messages)).toEqual([])
  })
})

describe('hasMeaningfulAssistantParts omitted context files notice', () => {
  const noticePart = {
    type: 'data-omitted-context-files',
    data: {
      files: [{
        filename: 'old.pdf',
        mediaType: 'application/pdf',
        reason: 'outside-window',
      }],
    },
  }

  it('does not count a lone omitted context files notice', () => {
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [noticePart],
    } as unknown as UIMessage)).toBe(false)
  })

  it('still counts real content next to the notice', () => {
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [noticePart, { type: 'text', text: 'An answer.' }],
    } as unknown as UIMessage)).toBe(true)
  })
})

describe('document parts in assistant messages', () => {
  const documentReference = {
    type: 'data-document',
    data: {
      documentId: 'doc-1',
      format: 'docx',
      title: 'Report',
      specVersion: 1,
      status: 'spec_ready',
    },
  }

  function assistantWith(parts: unknown[]): UIMessage {
    return {
      id: 'assistant-1',
      role: 'assistant',
      parts,
    } as unknown as UIMessage
  }

  it('counts a live data-document or create_document part as an answer', () => {
    expect(hasMeaningfulAssistantParts(
      assistantWith([documentReference]),
    )).toBe(true)
    expect(hasMeaningfulAssistantParts(assistantWith([{
      type: 'tool-create_document',
      toolCallId: 'call-1',
      state: 'input-streaming',
    }]))).toBe(true)
  })

  it('treats a persisted data-document reply as a real answer', () => {
    expect(isFailureOnlyAssistantMessage(
      assistantWith([documentReference]),
    )).toBe(false)
  })

  it('counts a persisted failed create_document call, not an unfinished one', () => {
    expect(isFailureOnlyAssistantMessage(assistantWith([{
      type: 'tool-create_document',
      toolCallId: 'call-1',
      state: 'output-error',
      input: { format: 'pdf' },
      errorText: 'The document could not be created.',
    }]))).toBe(false)
    expect(isFailureOnlyAssistantMessage(assistantWith([{
      type: 'tool-create_document',
      toolCallId: 'call-1',
      state: 'input-streaming',
    }]))).toBe(true)
  })

  it('treats a data-document reference as visible content', () => {
    expect(hasVisibleAssistantContent(
      assistantWith([documentReference]),
    )).toBe(true)
  })

  it('treats a create_document tool part in any state as visible content', () => {
    for (const state of [
      'input-streaming',
      'input-available',
      'output-available',
      'output-error',
    ]) {
      expect(hasVisibleAssistantContent(assistantWith([{
        type: 'tool-create_document',
        toolCallId: 'call-1',
        state,
      }]))).toBe(true)
    }
  })
})

describe('resolveInitialChatTools', () => {
  function userMessage(tools: Message['tools']): Message {
    return { role: 'user', tools, usage: null } as unknown as Message
  }

  function assistantMessage(autoWebSearch?: string): Message {
    return {
      role: 'assistant',
      tools: [],
      usage: autoWebSearch ? { autoWebSearch } : null,
    } as unknown as Message
  }

  const autoBrave = {
    isAutoWebSearchPreferred: true,
    savedWebSearchTool: 'web_search_brave',
  }

  it('keeps the last user message\'s tools when they are set', () => {
    expect(resolveInitialChatTools([
      userMessage(['web_search_exa']),
      assistantMessage('searched'),
    ], autoBrave)).toEqual(['web_search_exa'])
  })

  it('drops code_execution from an answered turn so it starts off on '
    + 'reopen', () => {
    expect(resolveInitialChatTools([
      userMessage(['web_search_exa', 'code_execution']),
      assistantMessage('searched'),
    ], autoBrave)).toEqual(['web_search_exa'])
  })

  it('keeps code_execution for an unanswered turn that is resuming', () => {
    expect(resolveInitialChatTools([
      userMessage(['code_execution']),
    ], autoBrave)).toEqual(['code_execution'])
  })

  it('restores the saved provider after an Auto skip, so the menu still '
    + 'shows it', () => {
    expect(resolveInitialChatTools([
      userMessage([]),
      assistantMessage('skipped'),
    ], autoBrave)).toEqual(['web_search_brave'])
  })

  it('restores the saved provider for a new chat\'s unanswered first '
    + 'message', () => {
    expect(resolveInitialChatTools([userMessage([])], autoBrave))
      .toEqual(['web_search_brave'])
  })

  it('keeps search off when the user turned it off in that chat', () => {
    expect(resolveInitialChatTools([
      userMessage([]),
      assistantMessage(),
    ], autoBrave)).toEqual([])
  })

  it('behaves like findLastUserMessageTools without the Auto preference',
    () => {
      const messages = [userMessage([]), assistantMessage('skipped')]

      expect(resolveInitialChatTools(messages, {
        isAutoWebSearchPreferred: false,
        savedWebSearchTool: 'web_search_brave',
      })).toEqual(findLastUserMessageTools(messages))
    })

  it('never restores a saved value that is not a web-search provider', () => {
    expect(resolveInitialChatTools([userMessage([])], {
      isAutoWebSearchPreferred: true,
      savedWebSearchTool: 'off',
    })).toEqual([])
  })

  it('keeps image generation instead of restoring search', () => {
    expect(resolveInitialChatTools([
      userMessage(['image_generation']),
      assistantMessage(),
    ], autoBrave)).toEqual(['image_generation'])
  })
})

describe('findLastUserMessageReasoning', () => {
  function message(
    role: 'user' | 'assistant',
    reasoning: Message['reasoning'],
  ): Message {
    return { role, reasoning } as unknown as Message
  }

  it('returns null for a chat with no user message', () => {
    expect(findLastUserMessageReasoning([])).toBeNull()
    expect(findLastUserMessageReasoning([message('assistant', 'high')]))
      .toBeNull()
  })

  it('reads the level of the last user message, ignoring assistant '
    + 'replies', () => {
    const messages = [
      message('user', 'low'),
      message('assistant', 'low'),
      message('user', 'high'),
      message('assistant', 'off'),
    ]

    expect(findLastUserMessageReasoning(messages)).toBe('high')
  })

  it('keeps an explicit off from the last user message', () => {
    expect(findLastUserMessageReasoning([message('user', 'off')]))
      .toBe('off')
  })
})

describe('useChat initial reasoning level', () => {
  const prefStorage = usePreferenceStorage()

  async function mountReasoning(messages: unknown[]) {
    let reasoning: ReturnType<typeof useChat>['reasoning'] | null = null

    const host = defineComponent({
      setup() {
        reasoning = useChat({ id: 'chat-1', messages } as never).reasoning

        return () => null
      },
    })

    await mountSuspended(host)

    return reasoning!
  }

  afterEach(() => {
    prefStorage.removeItem('settings_reasoning_level')
  })

  it('keeps the level the new-chat page sent instead of jumping to the '
    + 'saved default after the handoff', async () => {
    prefStorage.setItem('settings_reasoning_level', 'high')

    const reasoning = await mountReasoning([
      { role: 'user', reasoning: 'off', tools: [], parts: [] },
    ])

    expect(reasoning.value).toBe('off')
  })

  it('continues a reopened chat with its last user message level',
    async () => {
      prefStorage.setItem('settings_reasoning_level', 'low')

      const reasoning = await mountReasoning([
        { role: 'user', reasoning: 'medium', tools: [], parts: [] },
        { role: 'assistant', reasoning: 'medium', tools: [], parts: [] },
        { role: 'user', reasoning: 'high', tools: [], parts: [] },
        { role: 'assistant', reasoning: 'high', tools: [], parts: [] },
      ])

      expect(reasoning.value).toBe('high')
    })

  it('falls back to the effective default for a chat without a user '
    + 'message', async () => {
    prefStorage.setItem('settings_reasoning_level', 'high')

    const reasoning = await mountReasoning([])

    expect(reasoning.value).toBe('high')
  })
})

describe('useChat request body webSearchMode', () => {
  const prefStorage = usePreferenceStorage()

  async function buildRequestBody(): Promise<Record<string, unknown>> {
    sdkMocks.transportOptions.length = 0

    const host = defineComponent({
      setup() {
        useChat({ id: 'chat-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    return sdkMocks.transportOptions.at(-1)!.prepareSendMessagesRequest({
      messages: [{
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      }],
    }).body
  }

  afterEach(() => {
    prefStorage.removeItem('settings_web_search_auto')
  })

  it('sends always when Auto is not preferred', async () => {
    const body = await buildRequestBody()

    expect(body.webSearchMode).toBe('always')
  })

  it('sends always when no web-search tool is sent', async () => {
    prefStorage.setItem('settings_web_search_auto', 'on')

    const body = await buildRequestBody()

    expect(body.tools).toEqual([])
    expect(body.webSearchMode).toBe('always')
  })

  it('sends the browser time zone with a new message', async () => {
    const body = await buildRequestBody()

    expect(body.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(typeof body.timeZone).toBe('string')
  })
})

describe('useChat skips a send the server would reject (BES-566)', () => {
  async function prepare(messages: unknown[]) {
    sdkMocks.transportOptions.length = 0

    const host = defineComponent({
      setup() {
        useChat({ id: 'chat-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    return () => {
      return sdkMocks.transportOptions.at(-1)!.prepareSendMessagesRequest({
        messages,
      })
    }
  }

  it('does not send a local error message as the last message', async () => {
    const send = await prepare([
      { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
      {
        id: 'error-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Failed', error: { code: 'unknown' } }],
      },
    ])

    expect(send).toThrow(INVALID_CHAT_REQUEST_MESSAGE)
  })

  it('does not send a user message without parts', async () => {
    const send = await prepare([{ id: 'user-1', role: 'user', parts: [] }])

    expect(send).toThrow(INVALID_CHAT_REQUEST_MESSAGE)
  })

  it('tells a sendable user message apart', () => {
    expect(isSendableUserMessage({
      id: 'user-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Hi' }],
    } as never)).toBe(true)
    expect(isSendableUserMessage({
      id: 'assistant-1',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Hi' }],
    } as never)).toBe(false)
    expect(isSendableUserMessage(undefined)).toBe(false)
  })
})

describe('hasMeaningfulAssistantParts past-chat pre-retrieval chip', () => {
  const chipPart = {
    type: 'tool-search_chats',
    toolCallId: 'past-chat-pre-retrieval-user-1',
    state: 'output-available',
    input: { query: 'invoice' },
    output: { results: [] },
  }

  it('does not count a lone pre-retrieval chip as an answer', () => {
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [chipPart],
    } as unknown as UIMessage)).toBe(false)
  })

  it('still counts a model-called search_chats part', () => {
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [{ ...chipPart, toolCallId: 'call-1' }],
    } as unknown as UIMessage)).toBe(true)
  })

  it('still counts real content next to the chip', () => {
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [chipPart, { type: 'text', text: 'An answer.' }],
    } as unknown as UIMessage)).toBe(true)
  })
})

describe('useChat request body exaSearchLevel', () => {
  const prefStorage = usePreferenceStorage()

  async function buildRequestBody(): Promise<Record<string, unknown>> {
    sdkMocks.transportOptions.length = 0

    const host = defineComponent({
      setup() {
        useChat({ id: 'chat-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    const transportOptions = sdkMocks.transportOptions.at(-1)

    if (!transportOptions) {
      throw new Error('Chat transport was not created')
    }

    const lastMessage = {
      id: 'user-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
    }

    return transportOptions.prepareSendMessagesRequest({
      messages: [lastMessage],
    }).body
  }

  beforeEach(() => {
    prefStorage.removeItem('settings_exa_search_level')
  })

  afterEach(() => {
    prefStorage.removeItem('settings_exa_search_level')
  })

  it('defaults to auto when nothing is stored', async () => {
    const body = await buildRequestBody()

    expect(body.exaSearchLevel).toBe('auto')
  })

  it('sends the stored level', async () => {
    prefStorage.setItem('settings_exa_search_level', 'deep')

    const body = await buildRequestBody()

    expect(body.exaSearchLevel).toBe('deep')
  })

  it('falls back to auto for an invalid stored level', async () => {
    prefStorage.setItem('settings_exa_search_level', 'turbo')

    const body = await buildRequestBody()

    expect(body.exaSearchLevel).toBe('auto')
  })

  it('reads the level at send time so the latest choice wins', async () => {
    sdkMocks.transportOptions.length = 0

    const host = defineComponent({
      setup() {
        useChat({ id: 'chat-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    const transportOptions = sdkMocks.transportOptions.at(-1)!
    const send = () => transportOptions.prepareSendMessagesRequest({
      messages: [{
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      }],
    }).body.exaSearchLevel

    expect(send()).toBe('auto')

    prefStorage.setItem('settings_exa_search_level', 'lite')

    expect(send()).toBe('lite')
  })
})

describe('a reply that only waits for an approval', () => {
  const userMessage = {
    id: 'user-1',
    role: 'user',
    parts: [{ type: 'text', text: 'Create the issue' }],
  } as UIMessage
  const pausedMessage = {
    id: 'assistant-approval',
    role: 'assistant',
    parts: [
      { type: 'step-start' },
      {
        type: 'dynamic-tool',
        toolName: 'mcp__linear__create_issue',
        toolCallId: 'call-1',
        state: 'approval-requested',
        input: { title: 'x' },
        approval: { id: 'approval-0001' },
      },
      {
        type: 'data-tool-approval',
        id: 'call-1',
        data: { approvalId: 'approval-0001', toolCallId: 'call-1' },
      },
    ],
  } as UIMessage

  it('is a real answer, so no empty-answer notice and no Regenerate', () => {
    expect(isFailureOnlyAssistantMessage(pausedMessage)).toBe(false)
    expect(shouldSurfaceEmptyAssistantResponse([userMessage, pausedMessage]))
      .toBe(false)
    expect(hasRetryableAssistantFailure([userMessage, pausedMessage]))
      .toBe(false)
  })
})

describe('isFailureOnlyAssistantMessage with artifacts', () => {
  it('treats a reply that only holds an artifact as a real answer', () => {
    expect(isFailureOnlyAssistantMessage({
      id: 'assistant-artifact',
      role: 'assistant',
      parts: [{
        type: 'data-artifact',
        data: { artifactId: 'a', version: 1, kind: 'html', title: 'Quiz' },
      }],
    } as UIMessage)).toBe(false)
  })
})

describe('hasVisibleAssistantContent with artifact tool parts', () => {
  it('shows a message that only holds a streaming create_artifact part', () => {
    const message = {
      id: 'assistant-artifact-stream',
      role: 'assistant',
      parts: [{
        type: 'tool-create_artifact',
        toolCallId: 'call-1',
        state: 'input-streaming',
        input: { kind: 'html', title: 'Quiz', content: '<p>' },
      }],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(message)).toBe(true)
  })

  it('shows a message that only holds a finished update_artifact part', () => {
    const message = {
      id: 'assistant-artifact-update',
      role: 'assistant',
      parts: [{
        type: 'tool-update_artifact',
        toolCallId: 'call-2',
        state: 'output-available',
        input: { artifactId: 'a', content: '<p>' },
        output: { artifactId: 'a', version: 2, kind: 'html', title: 'Quiz' },
      }],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(message)).toBe(true)
  })
})

describe('useChat submit with attached artifacts', () => {
  const attachedArtifact = {
    artifactId: 'art-1',
    version: 3,
    kind: 'html' as const,
    title: 'Quiz',
  }

  async function mountChat() {
    let chat: ReturnType<typeof useChat> | null = null

    const host = defineComponent({
      setup() {
        chat = useChat({ id: 'chat-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    return chat!
  }

  it('puts the attachment part after the text of the sent message',
    async () => {
      const chat = await mountChat()

      chat.input.value = 'Change question 3'
      chat.attachedArtifacts.value = [attachedArtifact]

      await chat.submit()

      expect(chat.chatSdk.messages.at(-1)?.parts).toEqual([
        { type: 'text', text: 'Change question 3' },
        { type: 'data-artifact-attachment', data: attachedArtifact },
      ])
    })

  it('keeps the attachment when the composer clears it while the files '
    + 'are still being converted', async () => {
    const chat = await mountChat()

    chat.input.value = 'Use both'
    chat.files.value = [{
      id: 'f1',
      storageKey: 'k1',
      name: 'notes.txt',
      size: 4,
      type: 'text/plain',
    }] as never
    chat.attachedArtifacts.value = [attachedArtifact]

    const submitted = chat.submit()

    chat.attachedArtifacts.value = []
    chat.files.value = []
    await submitted

    expect(chat.chatSdk.messages.at(-1)?.parts).toEqual([
      { type: 'text', text: 'Use both' },
      expect.objectContaining({ type: 'file', filename: 'notes.txt' }),
      { type: 'data-artifact-attachment', data: attachedArtifact },
    ])
  })
})

describe('hasVisibleAssistantContent with a skill step', () => {
  it('shows a message that only holds a running activate_skill part', () => {
    const message = {
      id: 'assistant-skill-step',
      role: 'assistant',
      parts: [{
        type: 'tool-activate_skill',
        toolCallId: 'call-1',
        state: 'input-streaming',
        input: { name: 'writing-style' },
      }],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(message)).toBe(true)
  })

  it('does not count the activation data part as content on its own', () => {
    const message = {
      id: 'assistant-activation',
      role: 'assistant',
      parts: [{
        type: 'data-skill-activation',
        data: { skillId: 'skl1', name: 'writing-style', version: 1 },
      }],
    } as unknown as UIMessage

    expect(hasVisibleAssistantContent(message)).toBe(false)
  })
})

describe('useChat submit with an attached skill', () => {
  async function mountChat() {
    let chat: ReturnType<typeof useChat> | null = null

    const host = defineComponent({
      setup() {
        chat = useChat({ id: 'chat-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    return chat!
  }

  it('puts the invocation part after the text of the sent message', async () => {
    const chat = await mountChat()
    const composer = useComposerSkillInvocation()

    composer.set({ skillId: 'skl1', name: 'writing-style', version: 3 })
    chat.input.value = 'Draft the email'

    await chat.submit()

    expect(chat.chatSdk.messages.at(-1)?.parts).toEqual([
      { type: 'text', text: 'Draft the email' },
      {
        type: 'data-skill-invocation',
        data: { skillId: 'skl1', name: 'writing-style', version: 3 },
      },
    ])
    composer.clear()
  })

  it('sends a message that is only the invocation', async () => {
    const chat = await mountChat()
    const composer = useComposerSkillInvocation()

    composer.set({ skillId: 'skl1', name: 'writing-style', version: 3 })
    chat.input.value = ''

    await chat.submit()

    expect(chat.chatSdk.messages.at(-1)?.parts).toEqual([{
      type: 'data-skill-invocation',
      data: { skillId: 'skl1', name: 'writing-style', version: 3 },
    }])
    composer.clear()
  })

  it('sends no invocation part when none is attached', async () => {
    const chat = await mountChat()

    useComposerSkillInvocation().clear()
    chat.input.value = 'Plain'

    await chat.submit()

    expect(chat.chatSdk.messages.at(-1)?.parts).toEqual([
      { type: 'text', text: 'Plain' },
    ])
  })
})

describe('connector tool parts in assistant messages', () => {
  const failureNotice = {
    type: 'text',
    text: 'Image generation failed. Revise the prompt or try a'
      + ' different provider.',
  }

  function connectorPart(state: string, toolName = 'mcp__notion__search') {
    return {
      type: 'dynamic-tool',
      toolName,
      toolCallId: 'call-1',
      state,
      input: { query: 'roadmap' },
      output: '<untrusted_tool_result connector="notion" tool="search">x'
        + '</untrusted_tool_result>',
    }
  }

  function isFailureOnly(parts: unknown[]): boolean {
    return isFailureOnlyAssistantMessage({
      id: 'assistant-1',
      role: 'assistant',
      parts,
    } as unknown as UIMessage)
  }

  it('counts a finished or failed connector call as assistant content', () => {
    expect(isFailureOnly([
      { type: 'step-start' },
      connectorPart('output-available'),
      failureNotice,
    ])).toBe(false)
    expect(isFailureOnly([
      { type: 'step-start' },
      connectorPart('output-error'),
      failureNotice,
    ])).toBe(false)
  })

  it('does not count a connector call that never finished', () => {
    expect(isFailureOnly([
      { type: 'step-start' },
      connectorPart('input-available'),
      failureNotice,
    ])).toBe(true)
  })

  it('does not count a dynamic tool that is not a connector', () => {
    expect(isFailureOnly([
      { type: 'step-start' },
      connectorPart('output-available', 'other_tool'),
      failureNotice,
    ])).toBe(true)
  })

  it('does not count the connectors notice as an answer', () => {
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [{
        type: 'data-connectors-notice',
        data: { lines: ['Connectors are off for this message'] },
      }],
    } as unknown as UIMessage)).toBe(false)
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        {
          type: 'data-connectors-notice',
          data: { lines: ['Connectors are off for this message'] },
        },
        { type: 'text', text: 'Answer' },
      ],
    } as unknown as UIMessage)).toBe(true)
  })

  it('does not count the Google tools withheld note as an answer', () => {
    const withheldPart = {
      type: 'data-google-tools-withheld',
      data: { reason: 'model_may_not_receive_google_data' },
    }

    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [withheldPart],
    } as unknown as UIMessage)).toBe(false)
    expect(hasMeaningfulAssistantParts({
      id: 'assistant-1',
      role: 'assistant',
      parts: [withheldPart, { type: 'text', text: 'Answer' }],
    } as unknown as UIMessage)).toBe(true)
  })
})

describe('useChat request body connectorIds', () => {
  function setConnectorsFlag(isActive: boolean) {
    useFeatures().features.value = {
      isAdmin: false,
      features: {
        connectors: { enabled: isActive, active: isActive, variant: null },
      },
    } as never
  }

  async function buildRequestBody(): Promise<Record<string, unknown>> {
    sdkMocks.transportOptions.length = 0

    const host = defineComponent({
      setup() {
        useChat({ id: 'chat-1', slug: 'slug-1', messages: [] } as never)

        return () => null
      },
    })

    await mountSuspended(host)

    return sdkMocks.transportOptions.at(-1)!.prepareSendMessagesRequest({
      messages: [{
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      }],
    }).body
  }

  function setSelection(
    chatKey: string,
    ids: string[],
    isKnown: boolean,
    offIds: string[] = [],
  ) {
    useChatConnectorSelection().selection.value = {
      chatKey,
      ids,
      offIds,
      isKnown,
    }
  }

  beforeEach(() => {
    setSelection('new', [], true)
  })

  afterEach(() => {
    useFeatures().features.value = null
  })

  it('sends the known selection of this chat while the flag is on', async () => {
    setConnectorsFlag(true)
    setSelection('slug-1', ['c1', 'c2'], true)

    const body = await buildRequestBody()

    expect(body.connectorIds).toEqual(['c1', 'c2'])
    expect(body.offConnectorIds).toEqual([])
  })

  it('sends the connectors this chat switched off', async () => {
    setConnectorsFlag(true)
    setSelection('slug-1', ['c1'], true, ['c9'])

    const body = await buildRequestBody()

    expect(body.connectorIds).toEqual(['c1'])
    expect(body.offConnectorIds).toEqual(['c9'])
  })

  it('sends an empty array when the user turned every connector off', async () => {
    setConnectorsFlag(true)
    setSelection('slug-1', [], true)

    const body = await buildRequestBody()

    expect(body.connectorIds).toEqual([])
  })

  it('omits the field while the flag is off', async () => {
    setConnectorsFlag(false)
    setSelection('slug-1', ['c1'], true)

    const body = await buildRequestBody()

    expect('connectorIds' in body).toBe(false)
    expect('offConnectorIds' in body).toBe(false)
  })

  it('omits the field until the stored choice is known', async () => {
    setConnectorsFlag(true)
    setSelection('slug-1', [], false)

    const body = await buildRequestBody()

    expect('connectorIds' in body).toBe(false)
  })

  it('omits the field when the selection belongs to another chat', async () => {
    setConnectorsFlag(true)
    setSelection('slug-2', ['c1'], true)

    const body = await buildRequestBody()

    expect('connectorIds' in body).toBe(false)
  })
})
