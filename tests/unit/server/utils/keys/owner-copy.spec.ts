import type { KeyScope } from '../../../../../server/utils/keys/resolver'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ASK_KEY_MANAGER_TO_CHECK,
  createKeyError,
  createMissingKeyError,
  getKeyCheckAdvice,
  readKeyOwnerType,
  removeAccountDetails,
  SITE_KEY_ERROR_COPY,
} from '../../../../../server/utils/keys/owner-copy'
import { removeKeyFragments } from '../../../../../server/utils/keys/key-fragments'
import { assertSpaceHasKeys } from '../../../../../server/utils/spaces/keys'

const mocks = vi.hoisted(() => ({
  listAvailableKeys: vi.fn(),
  findKeyOwnerType: vi.fn(),
  hasSiteKeyInSpace: vi.fn(async () => false),
}))

vi.mock('~~/server/utils/keys/resolver', () => ({
  ...mocks,
  withHiddenProviders: (scope: KeyScope) => scope,
}))

const personal: KeyScope = { userId: 1, space: { type: 'personal' } }
const organization = {
  userId: 1,
  space: { type: 'organization', organizationId: '3' },
} as unknown as KeyScope

const refused = {
  message: 'Your OpenAI key was refused',
  status: 401,
  why: 'Incorrect API key provided: sk-proj-ab***********wxyz.',
  fix: 'Check your key in Profile → API keys.',
  link: '/profile/keys?provider=openai',
}

describe('errors about a key', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    'sk-proj-ab***********wxyz',
    'sk-ant-api03-abcdef',
    'AIzaSyA1234567890',
    'xai-1234abcd',
    'ak-zzzz1234',
    'AQ.Ab8RN6abcdef',
  ])('hides %s, a part of a key', (fragment) => {
    const text = removeKeyFragments(`Incorrect API key: ${fragment} given`)

    expect(text).toBe('Incorrect API key: [hidden] given')
  })

  it('keeps the words of a person\'s own key', () => {
    const error = createKeyError('user', refused)

    expect(error.message).toBe(refused.message)
    expect(error.fix).toBe(refused.fix)
    expect(error.link).toBe(refused.link)
  })

  it('never sends a member to a key of the organization', () => {
    const error = createKeyError('organization', refused)

    expect(error.message).toBe('The organization\'s OpenAI key was refused')
    expect(error.why).toBe('Incorrect API key provided: [hidden]')
    expect(error.fix).toBe(ASK_KEY_MANAGER_TO_CHECK)
    expect(error.link).toBeUndefined()
    expect(error.status).toBe(401)
  })

  it('tells nobody why the account of the site was refused', () => {
    const error = createKeyError('site', refused)

    expect(error).toMatchObject({ ...SITE_KEY_ERROR_COPY, status: 401 })
    expect(error.link).toBeUndefined()
    expect(JSON.stringify([error.message, error.why, error.fix]))
      .not.toMatch(/sk-proj|Profile/)
  })

  it.each([
    ['Limit reached in organization org-AbC123xyz on', 'org-AbC123xyz'],
    ['See projects/my-app-42/locations', 'my-app-42'],
    ['Quota of project 123456789012 is', '123456789012'],
    ['Consumer project_number:123456789012 is', '123456789012'],
    ['Account 0123456789abcdef0123456789abcdef has', '0123456789abcdef'],
    ['Write to owner@company.example now', 'owner@company.example'],
    ['Key sk-ant-api03-abcdef is', 'sk-ant-api03'],
    ['gateway 0123456789abcdef0123456789abcdef/my-gw is gone', 'my-gw'],
    ['team cd7f0a6e-1111-2222-3333-444455556666 failed', 'cd7f0a6e'],
  ])('hides the account in "%s"', (text, secret) => {
    expect(removeAccountDetails(text)).toContain('[hidden]')
    expect(removeAccountDetails(text)).not.toContain(secret)
  })

  it.each(['a', '*', 'a@', '-a'])(
    'reads half a megabyte of "%s" quickly',
    (part) => {
      const startedAt = performance.now()

      removeAccountDetails(part.repeat(524_288 / part.length))

      expect(performance.now() - startedAt).toBeLessThan(1_000)
    },
  )

  it('keeps ordinary words about a request', () => {
    const text = 'The user message is too long for this team of models. '
      + 'Send at most 4096 tokens to claude-haiku-4-5.'

    expect(removeAccountDetails(text)).toBe(text)
  })

  it('names what is missing in the space of the request', () => {
    const needed = 'OpenAI'
    const own = createMissingKeyError(personal, needed, refused)
    const shared = createMissingKeyError(organization, needed, refused)

    expect(own.message).toBe(refused.message)
    expect(shared.message).toBe('OpenAI does not work in this organization')
    expect(shared.why).toBe('The organization has no OpenAI key.')
    expect(shared.fix).toContain('Ask an owner or admin')
    expect(shared.link).toBeUndefined()
  })

  it('keeps the code that a page already knows', () => {
    const withCode = { ...refused, code: 'voice-chat-no-key' }

    expect(createMissingKeyError(organization, 'OpenAI', refused).code)
      .toBe('organization-key-missing')
    expect(createMissingKeyError(organization, 'OpenAI', withCode).code)
      .toBe('voice-chat-no-key')
  })

  it('gives advice that the person can follow', () => {
    expect(getKeyCheckAdvice(personal)).toContain('Profile')
    expect(getKeyCheckAdvice(organization)).toBe(ASK_KEY_MANAGER_TO_CHECK)
  })

  it('reads the owner only in an organization', async () => {
    expect(await readKeyOwnerType(personal, 'openai')).toBe('user')
    expect(mocks.listAvailableKeys).not.toHaveBeenCalled()

    mocks.listAvailableKeys.mockResolvedValue([{ ownerType: 'user' }])

    expect(await readKeyOwnerType(organization, 'openai')).toBe('user')
  })

  it.each([
    ['no key', () => mocks.listAvailableKeys.mockResolvedValue([])],
    ['a failed read', () => {
      mocks.listAvailableKeys.mockRejectedValue(new Error('offline'))
    }],
  ])('counts %s as the organization\'s', async (_name, prepare) => {
    prepare()

    expect(await readKeyOwnerType(organization, 'openai')).toBe('organization')
  })
})

describe('the owner when the site may pay', () => {
  const siteScope: KeyScope = { ...personal, siteService: 'chat' }

  it('asks for the model of the request', async () => {
    mocks.findKeyOwnerType.mockResolvedValue('site')

    expect(await readKeyOwnerType(siteScope, 'openai', 'gpt-5.4-mini'))
      .toBe('site')
    expect(mocks.findKeyOwnerType).toHaveBeenCalledWith({
      scope: siteScope, provider: 'openai', modelId: 'gpt-5.4-mini',
    })
  })

  it.each([
    ['no key', null],
    ['a failed read', new Error('offline')],
  ])('falls back to the space after %s', async (_name, result) => {
    mocks.findKeyOwnerType.mockImplementation(async () => {
      if (result) {
        throw result
      }

      return null
    })

    expect(await readKeyOwnerType(siteScope, 'openai', 'x')).toBe('user')
    expect(await readKeyOwnerType(
      { ...organization, siteService: 'chat' },
      'openai',
      'x',
    )).toBe('organization')
  })
})

describe('keys a send in an organization needs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not look at the personal space', async () => {
    await assertSpaceHasKeys(personal)

    expect(mocks.listAvailableKeys).not.toHaveBeenCalled()
  })

  it.each([['model'], ['gateway']])('accepts a %s key', async (kind) => {
    mocks.listAvailableKeys.mockResolvedValue([{ kind }])

    await expect(assertSpaceHasKeys(organization)).resolves.toBeUndefined()
  })

  it.each([
    ['no key', []],
    ['a search key alone', [{ kind: 'search' }]],
    ['a key for checks alone', [{ kind: 'memory-check' }]],
  ])('refuses %s', async (_name, keys) => {
    mocks.listAvailableKeys.mockResolvedValue(keys)

    await expect(assertSpaceHasKeys(organization)).rejects
      .toMatchObject({ status: 409, code: 'organization-has-no-keys' })
  })

  it('says when every provider with a key is turned off', async () => {
    mocks.listAvailableKeys.mockResolvedValueOnce([{ kind: 'search' }])
      .mockResolvedValueOnce([{ kind: 'search' }, { kind: 'model' }])

    await expect(assertSpaceHasKeys(organization)).rejects
      .toMatchObject({ status: 409, code: 'organization-model-off' })
  })
})
