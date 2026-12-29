import { describe, expect, it } from 'vitest'
import { createError } from 'evlog'
import {
  createMissingKeyError,
  SITE_KEY_ERROR_COPY,
} from '~~/server/utils/keys/owner-copy'
import {
  organizationKeyScope,
  personalKeyScope,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import { createLimitReachedError } from '~~/server/utils/keys/usage-limit'
import {
  createFreeAccessBusyError,
  createFreeAccessEndedError,
  createFreeAccessFileError,
  createFreeAccessTooLongError,
  createPersonLimitError,
  createSiteDayLimitError,
} from '~~/server/utils/site/limit-errors'
import {
  buildSearchProviderNetworkError,
  buildSearchProviderStatusError,
} from '~~/server/utils/search/search-error'
import {
  WEB_SEARCH_AFTER_PRIVATE_READ_TEXT,
} from '#shared/utils/web-search-permission'
import {
  InvalidToolInputError,
  NoSuchToolError,
  RetryError,
  ToolChoiceViolationError,
} from 'ai'
import {
  MODEL_TOOL_CALL_ERROR_STATUS,
  isInvalidToolInputError,
  normalizeChatError,
  normalizeModelToolCallError,
  normalizeToolExecutionError,
} from '../../../../server/utils/chats/errors'

describe('the monthly limit in an organization', () => {
  it('keeps its own words, also next to a provider and a key', () => {
    const error = normalizeChatError({
      error: createLimitReachedError(20),
      providerId: 'openai',
      keyOwner: 'organization',
    })

    expect(error).toMatchObject({
      code: 'organization-limit-reached',
      message: 'You reached your monthly limit in this organization',
      status: 429,
    })
    expect(error.why).toContain('$20 a month')
    expect(error.fix).toContain('Ask an owner or admin')
  })
})

describe('normalizeChatError status classification', () => {
  it('classifies a 402 as provider-quota-exceeded', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 402, message: 'Insufficient balance' },
    })

    expect(chatError.code).toBe('provider-quota-exceeded')
    expect(chatError.fix).toBe(
      'Check your provider billing or switch to a different saved key.',
    )
  })

  it('still classifies a 429 as provider-rate-limit', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 429, message: 'Too many requests' },
    })

    expect(chatError.code).toBe('provider-rate-limit')
  })
})

describe('normalizeChatError on a key of the site', () => {
  it.each([
    [401, 'Incorrect API key provided: sk-proj-ab*****wxyz'],
    [402, 'Your credit balance is too low to access the Anthropic API'],
    [404, 'The model does not exist for organization org-AbC123xyz'],
    [429, 'Rate limit reached in organization org-AbC123xyz on tokens'],
    [429, 'Your project has exceeded its monthly spending cap'],
  ])('says nothing about its account after a %i', (statusCode, message) => {
    const chatError = normalizeChatError({
      error: { statusCode, message },
      providerId: 'google',
      usesGoogleSearch: true,
      keyOwner: 'site',
    })

    expect(chatError).toMatchObject({
      ...SITE_KEY_ERROR_COPY, keyOwner: 'site', status: statusCode,
    })
    expect(chatError.isGoogleSearchQuota).toBeUndefined()
    expect(JSON.stringify(chatError)).not.toMatch(/org-AbC|sk-proj|credit/)
  })

  it.each([
    'You have reached your specified API usage limits. You will regain '
    + 'access on 2027-01-01 at 00:00 UTC.',
    'This organization has been disabled.',
    'Billing hard limit has been reached.',
    'Your organization must be verified to stream this model.',
    'API key expired. Please renew the API key.',
    'Please enable billing on your project in Google AI Studio.',
    'This endpoint requires more credits, or fewer max_tokens.',
    'Your account org-abc123<ak-zzzz1234> request reached organization max '
    + 'concurrency',
    'gateway 0123456789abcdef0123456789abcdef/my-secret-gw not found',
  ])('says nothing about its account after a plain 400: %s', (message) => {
    const chatError = normalizeChatError({
      error: { statusCode: 400, message },
      providerId: 'anthropic',
      keyOwner: 'site',
    })

    expect(chatError).toMatchObject({
      ...SITE_KEY_ERROR_COPY, keyOwner: 'site', status: 400,
    })
    expect(normalizeChatError({
      error: new Error(JSON.stringify(chatError)), keyOwner: 'site',
    })).toMatchObject(SITE_KEY_ERROR_COPY)
  })

  it('names no team after a failure of the provider', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 500, message: 'error for team my-company' },
      providerId: 'xai',
      keyOwner: 'site',
    })

    expect(chatError.code).toBe('provider-unavailable')
    expect(JSON.stringify(chatError)).not.toContain('my-company')
  })

  it.each([
    ['prompt is too long: 210000 tokens > 200000 maximum', 'too long'],
    ['This model does not support image input', 'image'],
    ['application/pdf is not supported', 'PDF'],
    [
      'messages.0.content.1.image.source.base64: image exceeds 5 MB maximum: '
      + '6912345 bytes > 5242880 bytes',
      'too large',
    ],
    [
      'At least one of the image dimensions exceed max allowed size: 8000 '
      + 'pixels',
      'too large',
    ],
    ['A maximum of 100 PDF pages may be provided.', 'too large'],
    ['Request payload size exceeds the limit: 20971520 bytes.', 'too large'],
    ['Could not process image', 'could not read'],
    ['The PDF specified was not valid.', 'could not read'],
    ['You uploaded an unsupported image.', 'could not read'],
    ['Unable to process input image. Please retry', 'could not read'],
    ['The document has no pages.', 'could not read'],
  ])('still says what is wrong with the message: %s', (message, words) => {
    const chatError = normalizeChatError({
      error: { statusCode: 400, message }, keyOwner: 'site',
    })

    expect(chatError.message).toContain(words)
    expect(chatError.fix ?? '').not.toContain('Try again later')
    expect(chatError.keyOwner).toBeUndefined()
  })

  it.each([
    'Your image requests exceed the billing plan of organization org-AbC123',
    'File storage exceeds the quota of project proj_abc123',
    'This account is disabled',
  ])('says nothing about the account of the site: %s', (message) => {
    const chatError = normalizeChatError({
      error: { statusCode: 400, message }, keyOwner: 'site',
    })

    expect(chatError).toMatchObject({
      message: 'Free access to this model does not work right now',
      fix: 'Try again later or choose another model.',
      keyOwner: 'site',
    })
  })

  it('keeps the words of an error that Besidka made', () => {
    const chatError = normalizeChatError({
      error: createError({
        message: 'This tool needs your own key',
        status: 400,
      }),
      keyOwner: 'site',
    })

    expect(chatError.message).toBe('This tool needs your own key')
    expect(chatError.keyOwner).toBeUndefined()
  })
})

describe('normalizeChatError at a limit of free access', () => {
  const now = new Date('2027-01-10T18:30:00Z')
  const organizationScope = spaceKeyScope(1, 3, 'chat')

  function normalize(error: unknown) {
    return normalizeChatError({
      error, providerId: 'anthropic', keyOwner: 'site',
    })
  }

  it('says when free messages come back and offers an own key', () => {
    expect(normalize(createPersonLimitError(personalKeyScope(1), now)))
      .toMatchObject({
        code: 'free-access-limit',
        message: 'You have used your free messages for today',
        why: 'You get new ones at 00:00 UTC, in about 5 hours.',
        fix: 'Add your own key to go on now, or choose another model.',
        status: 429,
        providerId: 'anthropic',
        keyOwner: 'site',
        isOwnKeyOffered: true,
      })
  })

  it('names no own key in an organization', () => {
    for (const createError of [
      createPersonLimitError,
      createSiteDayLimitError,
      createFreeAccessEndedError,
      createFreeAccessBusyError,
      createFreeAccessTooLongError,
      createFreeAccessFileError,
    ]) {
      const payload = normalize(createError(organizationScope))

      expect(payload.isOwnKeyOffered).toBe(false)
      expect(payload.fix).not.toContain('key')
    }
  })

  it('finds the limit behind the retries of the SDK', () => {
    expect(normalize(new RetryError({
      message: 'Failed after 1 attempt',
      reason: 'errorNotRetryable',
      errors: [createFreeAccessBusyError(personalKeyScope(1))],
    })).code).toBe('free-access-busy')
  })
})

describe('normalizeChatError in an organization', () => {
  const scope = organizationKeyScope(1, 3)

  it('says that the key is missing, not that the provider refused it', () => {
    expect(normalizeChatError({
      error: createMissingKeyError(scope, 'xAI', {
        message: 'xAI API key not found. Please set it up in the settings.',
        status: 401,
      }),
      providerId: 'xai',
      keyOwner: 'organization',
    })).toMatchObject({
      code: 'provider-auth',
      message: 'xAI does not work in this organization',
      why: 'The organization has no xAI key.',
      fix: expect.stringContaining('Ask an owner or admin'),
      status: 401,
      keyOwner: 'organization',
    })
  })

  it('hides a part of a key and sends nobody to their own keys', () => {
    const payload = normalizeChatError({
      error: Object.assign(
        new Error('Incorrect API key provided: sk-proj-ab********wxyz.'),
        { statusCode: 401 },
      ),
      providerId: 'openai',
      keyOwner: 'organization',
    })

    expect(payload).toMatchObject({
      code: 'provider-auth',
      message: 'OpenAI did not accept the organization\'s API key.',
      keyOwner: 'organization',
    })
    expect(JSON.stringify(payload)).not.toMatch(/wxyz|sk-proj|Profile/)
  })

  it('keeps the words for a key of the person', () => {
    const payload = normalizeChatError({
      error: Object.assign(new Error('Unauthorized'), { statusCode: 401 }),
      providerId: 'openai',
      keyOwner: 'user',
    })

    expect(payload.message).toBe('OpenAI did not accept your API key.')
    expect(payload.keyOwner).toBeUndefined()
  })
})

describe('research questions in an organization', () => {
  const refused = Object.assign(
    new Error('Incorrect API key provided'),
    { statusCode: 401 },
  )
  const input = {
    providerId: 'openai',
    code: 'clarification-failed',
    message: 'Could not prepare research questions.',
  } as const

  it('names a refused key of the organization', () => {
    expect(normalizeChatError({
      ...input,
      error: refused,
      keyOwner: 'organization',
    })).toMatchObject({
      code: 'clarification-failed',
      message: 'Could not prepare research questions.',
      why: 'OpenAI did not accept the organization\'s API key.',
      fix: expect.stringContaining('Ask an owner or admin'),
    })
  })

  it('keeps the words for another failure and for a key of the person', () => {
    expect(normalizeChatError({
      ...input,
      error: Object.assign(new Error('Overloaded'), { statusCode: 503 }),
      keyOwner: 'organization',
    }).why).not.toContain('did not accept')
    expect(normalizeChatError({ ...input, error: refused, keyOwner: 'user' })
      .fix).not.toContain('owner or admin')
  })
})

describe('an image error in an organization', () => {
  const error = createError({
    code: 'provider-auth',
    message: 'The image provider rejected the saved API key.',
    status: 401,
    fix: 'Update the provider key in settings, then try again.',
  })

  it.each([
    ['organization', 'organization'],
    ['user', undefined],
  ] as const)('names the owner of the key, here %s', (owner, expected) => {
    expect(normalizeToolExecutionError({
      error,
      isInOrganization: true,
      modelKeyOwner: owner,
    })?.keyOwner).toBe(expected)
  })
})

describe('normalizeChatError why/message deduplication', () => {
  it('drops why when it is identical to the raw upstream message', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 400,
        message: 'No endpoints available for any resolved phaser models: '
          + 'z-ai/glm-5.2',
      },
    })

    expect(chatError.message).toBe(
      'No endpoints available for any resolved phaser models: z-ai/glm-5.2',
    )
    expect(chatError.why).toBeUndefined()
  })

  it('keeps why when it adds detail beyond the message', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 401, message: 'invalid api key' },
    })

    expect(chatError.message).not.toBe(chatError.why)
    expect(chatError.why).toBe(
      'The saved API key may be mistyped, revoked, from another account,'
      + ' or not allowed to use this model.',
    )
  })

  it('names the provider and the fix for a rejected key', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 401, message: 'invalid x-api-key' },
      providerId: 'anthropic',
    })

    expect(chatError.code).toBe('provider-auth')
    expect(chatError.message).toBe('Anthropic did not accept your API key.')
    expect(chatError.fix).toBe(
      'Check your Anthropic key on the API Keys page and try again.',
    )
  })

  it('reads xAI\'s 400 for a wrong key as a rejected key', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 400,
        message: 'invalid-argument: Incorrect API key provided: sk***56.'
          + ' You can obtain an API key from https://console.x.ai.',
      },
      providerId: 'xai',
    })

    expect(chatError.code).toBe('provider-auth')
    expect(chatError.message).toBe('xAI did not accept your API key.')
  })

  it('tells a model the account cannot use apart from an unknown error', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 404,
        message: 'The model `gpt-5.6-luna` does not exist or you do not have'
          + ' access to it.',
      },
      providerId: 'openai',
    })

    expect(chatError.code).toBe('provider-model-not-found')
    expect(chatError.message).toBe(
      'OpenAI does not offer this model to your account.',
    )
    expect(chatError.fix).toBe('Pick another model and send the message again.')
  })

  it('points a Google quota error at the free-tier model', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 429,
        message: 'You exceeded your current quota, please check your plan'
          + ' and billing details.',
      },
      providerId: 'google',
    })

    expect(chatError.code).toBe('provider-quota-exceeded')
    expect(chatError.fix).toContain('Gemini 3.5 Flash-Lite')
  })

  it('names Google search as the likely cause of a quota error', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 429,
        message: 'You exceeded your current quota, please check your plan'
          + ' and billing details.',
      },
      providerId: 'google',
      usesGoogleSearch: true,
    })

    expect(chatError.code).toBe('provider-quota-exceeded')
    expect(chatError.isGoogleSearchQuota).toBe(true)
    expect(chatError.fix).toBe('On a free Google key, Google\'s built-in web'
      + ' search does not work and each model has a small daily limit. Turn'
      + ' web search off, search with Brave or Exa, or add billing in Google'
      + ' AI Studio.')
    expect(normalizeChatError({ error: JSON.stringify(chatError) }))
      .toMatchObject({ isGoogleSearchQuota: true })
  })

  it('keeps the spend cap fix when Google search was on', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 429,
        message: 'Your project has exceeded its monthly spending cap.',
      },
      providerId: 'google',
      usesGoogleSearch: true,
    })

    expect(chatError.fix).toContain('aistudio.google.com/spend')
    expect(chatError.isGoogleSearchQuota).toBeUndefined()
  })

  it('does not name Google search for other errors', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 503, message: 'The model is overloaded.' },
      providerId: 'google',
      usesGoogleSearch: true,
    })

    expect(chatError.code).toBe('provider-unavailable')
    expect(chatError.fix).not.toContain('web search')
  })

  it('dedupes why on the structured-error path too', () => {
    const structuredError = JSON.stringify({
      code: 'unknown',
      message: 'No endpoints found for this model',
      why: 'No endpoints found for this model',
    })
    const chatError = normalizeChatError({ error: structuredError })

    expect(chatError.message).toBe('No endpoints found for this model')
    expect(chatError.why).toBeUndefined()
  })
})

describe('normalizeChatError deterministic-routing fix text', () => {
  it('does not advise retrying a deterministic "no endpoints" failure',
    () => {
      const chatError = normalizeChatError({
        error: {
          statusCode: 400,
          message: 'No endpoints available for any resolved phaser models: '
            + 'z-ai/glm-5.2',
        },
      })

      expect(chatError.fix).toBe('Try a different model or provider.')
    })

  it('still advises retrying an ordinary unknown failure', () => {
    const chatError = normalizeChatError({
      error: { statusCode: 400, message: 'Something went wrong upstream' },
    })

    expect(chatError.fix).toBe('Retry the message.')
  })
})

describe('assistant-empty-answer error code', () => {
  it('has default message/why/fix text explaining the tool-only turn',
    () => {
      const chatError = normalizeChatError({
        error: new Error('assistant-empty-answer'),
        code: 'assistant-empty-answer',
      })

      expect(chatError.code).toBe('assistant-empty-answer')
      expect(chatError.message).toBe(
        'The model finished searching but didn\'t write an answer.',
      )
      expect(chatError.fix).toBe('Try again or pick another model.')
    })
})

describe('normalizeModelToolCallError', () => {
  it('labels invalid tool input as model output, not a provider 500', () => {
    const chatError = normalizeModelToolCallError({
      error: new InvalidToolInputError({
        toolName: 'web_search_brave',
        toolInput: '{"cursor":1,"id":0}',
        cause: new Error('query: Required'),
      }),
      providerId: 'cloudflare',
    })

    expect(chatError).toEqual(expect.objectContaining({
      code: 'invalid-provider-output',
      status: MODEL_TOOL_CALL_ERROR_STATUS,
      message: 'The model sent an invalid tool call.',
      why: 'The model called web_search_brave with input that does not '
        + 'match its schema.',
      kind: 'invalid-tool-input',
    }))
  })

  it('labels a call to an undeclared tool', () => {
    const chatError = normalizeModelToolCallError({
      error: new NoSuchToolError({ toolName: 'open_file' }),
    })

    expect(chatError?.code).toBe('invalid-provider-output')
    expect(chatError?.kind).toBe('unavailable-tool')
    expect(chatError?.why)
      .toBe('The model called an unavailable tool: open_file.')
  })

  it('labels a tool call on a step whose tool choice is none', () => {
    const chatError = normalizeModelToolCallError({
      error: new ToolChoiceViolationError({
        toolChoice: { type: 'none' },
        finishReason: 'tool-calls',
        provider: 'workers-ai',
        modelId: '@cf/openai/gpt-oss-120b',
        content: [{
          type: 'tool-call',
          toolCallId: 'call-4',
          toolName: 'open_file',
          input: '{"cursor":1}',
        }],
      }),
    })

    expect(chatError?.code).toBe('invalid-provider-output')
    expect(chatError?.status).toBe(422)
    expect(chatError?.kind).toBe('unavailable-tool')
    expect(chatError?.why)
      .toBe('The model called an unavailable tool: open_file.')
  })

  it('leaves a violated required tool choice to the normal handling', () => {
    expect(normalizeModelToolCallError({
      error: new ToolChoiceViolationError({
        toolChoice: { type: 'required' },
        finishReason: 'stop',
        provider: 'openai',
        modelId: 'gpt-5',
        content: [{ type: 'text', text: 'No tool call.' }],
      }),
    })).toBeUndefined()
  })

  it('recognizes the message strings the SDK passes for tool-output-error',
    () => {
      const invalidInput = new InvalidToolInputError({
        toolName: 'web_search_brave',
        toolInput: '{"cursor":1,"id":0}',
        cause: new Error('query: Required'),
      })
      const unavailableTool = new NoSuchToolError({
        toolName: 'open_file',
        availableTools: [],
      })

      expect(normalizeModelToolCallError({
        error: `${invalidInput.name}: ${invalidInput.message}`,
      })?.why)
        .toContain('web_search_brave with input that does not match')
      expect(normalizeModelToolCallError({
        error: `${unavailableTool.name}: ${unavailableTool.message}`,
      })?.why).toBe('The model called an unavailable tool: open_file.')
    })

  it('returns undefined for any other error', () => {
    expect(normalizeModelToolCallError({
      error: new Error('Bad Request'),
    })).toBeUndefined()
    expect(normalizeModelToolCallError({
      error: 'Search limit for this message reached.',
    })).toBeUndefined()
  })
})

describe('isInvalidToolInputError', () => {
  it('recognizes the error object and the string form of the SDK', () => {
    expect(isInvalidToolInputError(new InvalidToolInputError({
      toolName: 'google__calendar_list_events',
      toolInput: '{}',
      cause: new Error('bad'),
    }))).toBe(true)
    expect(isInvalidToolInputError('AI_InvalidToolInputError: Invalid input '
      + 'for tool google__calendar_list_events: bad')).toBe(true)
  })

  it('refuses any other error', () => {
    expect(isInvalidToolInputError('The Google tool failed')).toBe(false)
    expect(isInvalidToolInputError(new Error('Invalid input'))).toBe(false)
    expect(isInvalidToolInputError(undefined)).toBe(false)
  })
})

describe('normalizeChatError PDF input rejection', () => {
  const pdfRejectionMessage = 'This model does not support PDF input.'
    + ' Remove the attached PDF or switch to a model that reads PDFs.'

  it.each([
    'application/pdf is not supported by this model',
    'PDF input is not supported',
    'This model does not support PDF files',
    'Unsupported file type: application/pdf',
    'The model cannot read PDF documents',
  ])('rewrites a raw provider rejection: %s', (message) => {
    const chatError = normalizeChatError({
      error: { statusCode: 400, message },
    })

    expect(chatError.message).toBe(pdfRejectionMessage)
  })

  it.each([
    'Rate limit reached for requests',
    'Could not parse the PDF document',
    'Your PDF exceeds the 32 MB request size limit',
    'Tool calling is not supported for this model',
    'The PDF is password-protected or uses unsupported encryption',
    'PDF has an unsupported page size',
    'Could not parse PDF: unsupported feature',
  ])('leaves an unrelated error untouched: %s', (message) => {
    const chatError = normalizeChatError({
      error: { statusCode: 400, message },
    })

    expect(chatError.message).not.toBe(pdfRejectionMessage)
  })

  it('resolves a message naming both image and PDF as the image error',
    () => {
      const chatError = normalizeChatError({
        error: {
          statusCode: 400,
          message: 'This model does not support image or PDF input',
        },
      })

      expect(chatError.message).toContain('image')
      expect(chatError.message).not.toBe(pdfRejectionMessage)
    })

  it('does not override auth failures that mention a PDF', () => {
    const chatError = normalizeChatError({
      error: {
        statusCode: 401,
        message: 'PDF access is not supported for this key',
      },
    })

    expect(chatError.message).not.toBe(pdfRejectionMessage)
  })
})

describe('normalizeToolExecutionError', () => {
  it('keeps the message of a search key the provider rejected', () => {
    const details = buildSearchProviderStatusError({
      providerLabel: 'Brave Search',
      status: 403,
    })
    const payload = normalizeToolExecutionError({
      error: createError(details),
    })

    expect(payload).toEqual({
      code: 'unknown',
      message: 'Brave Search rejected the saved API key.',
      why: details.why,
      fix: details.fix,
      status: 403,
      requestId: undefined,
    })
  })

  it('keeps the message of a failed search request', () => {
    const payload = normalizeToolExecutionError({
      error: createError(buildSearchProviderNetworkError({
        providerLabel: 'Exa',
        exception: new Error('socket closed'),
      })),
    })

    expect(payload?.code).toBe('unknown')
    expect(payload?.message).toBe('Exa is temporarily unavailable.')
    expect(payload?.status).toBe(504)
  })

  it('keeps the message of the web search guard with code unknown', () => {
    const payload = normalizeToolExecutionError({
      error: createError({
        message: WEB_SEARCH_AFTER_PRIVATE_READ_TEXT,
        status: 403,
        why: 'A tool call of this message read private data.',
        fix: 'Answer without a web search.',
      }),
    })

    expect(payload?.code).toBe('unknown')
    expect(payload?.message).toBe(WEB_SEARCH_AFTER_PRIVATE_READ_TEXT)
    expect(payload?.providerId).toBeUndefined()
  })

  it('keeps the chat error code of an image generation error', () => {
    const payload = normalizeToolExecutionError({
      error: createError({
        code: 'provider-auth',
        message: 'The provider rejected the API credentials.',
        status: 401,
        why: 'The image request was rejected.',
        fix: 'Check the key.',
      }),
    })

    expect(payload?.code).toBe('provider-auth')
    expect(payload?.status).toBe(401)
  })

  it('ignores a provider error that is not a Besidka error', () => {
    expect(normalizeToolExecutionError({
      error: { statusCode: 403, message: 'Forbidden' },
    })).toBeUndefined()
    expect(normalizeToolExecutionError({
      error: Object.assign(new Error('Forbidden'), { statusCode: 403 }),
    })).toBeUndefined()
  })

  it('leaves a limit of free access to the error of the chat', () => {
    expect(normalizeToolExecutionError({
      error: createPersonLimitError(personalKeyScope(1)),
    })).toBeUndefined()
  })

  it('ignores a structured chat error payload', () => {
    expect(normalizeToolExecutionError({
      error: {
        code: 'provider-rate-limit',
        message: 'Slow down.',
      },
    })).toBeUndefined()
    expect(normalizeToolExecutionError({
      error: createError({
        message: JSON.stringify({
          code: 'provider-rate-limit',
          message: 'Slow down.',
        }),
        status: 429,
      }),
    })).toBeUndefined()
  })
})
