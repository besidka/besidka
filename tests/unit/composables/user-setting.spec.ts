import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useUserSetting } from '../../../app/composables/user-setting'

const {
  errorMessageMock,
  fetchMock,
  getProvidersMock,
  requestPersistenceMock,
} = vi.hoisted(() => ({
  errorMessageMock: vi.fn(),
  fetchMock: vi.fn(),
  getProvidersMock: vi.fn(),
  requestPersistenceMock: vi.fn(),
}))

mockNuxtImport('$fetch', () => fetchMock)
mockNuxtImport('getProviders', () => getProvidersMock)
mockNuxtImport('requestPersistence', () => requestPersistenceMock)
mockNuxtImport('useErrorMessage', () => errorMessageMock)

describe('useUserSetting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()

    getProvidersMock.mockReturnValue({
      providers: [
        {
          id: 'openai',
          name: 'OpenAI',
          models: [{ id: 'gpt-5.4' }],
        },
        {
          id: 'google',
          name: 'Google AI Studio',
          models: [{ id: 'gemini-3.5-flash' }],
        },
      ],
    })

    const { clearUserContext } = useUserSetting()

    clearUserContext()
  })

  it('uses local storage fallback before user settings are loaded', () => {
    localStorage.setItem('settings_reasoning_expanded', 'true')

    const { stepsExpanded } = useUserSetting()

    expect(stepsExpanded.value).toBe(true)
  })

  it('syncs settings once for the same user and reuses cached value', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: true,
      reasoningAutoHide: true,
    })
    const {
      syncForUser,
      stepsExpanded,
    } = useUserSetting()

    await syncForUser('user-1')

    const callsAfterFirstSync = fetchMock.mock.calls.length

    await syncForUser('user-1')

    expect(fetchMock.mock.calls.length).toBe(callsAfterFirstSync)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/profiles/settings',
    )
    expect(stepsExpanded.value).toBe(true)
  })

  it('uses DB value as source of truth after authenticated sync', async () => {
    localStorage.setItem('settings_reasoning_expanded', 'true')

    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
    })
    const {
      stepsExpanded,
      syncForUser,
    } = useUserSetting()

    expect(stepsExpanded.value).toBe(true)

    await syncForUser('user-1')

    expect(stepsExpanded.value).toBe(false)
    expect(localStorage.getItem('settings_reasoning_expanded')).toBe(
      'false',
    )
  })

  it('updates local storage without API call for guests', async () => {
    fetchMock.mockReset()
    const {
      stepsExpanded,
      setStepsExpanded,
    } = useUserSetting()

    await setStepsExpanded(true)

    expect(stepsExpanded.value).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('persists setting for authenticated users', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
      })
      .mockResolvedValueOnce({
        reasoningExpanded: true,
        reasoningAutoHide: true,
      })
    const {
      syncForUser,
      stepsExpanded,
      setStepsExpanded,
    } = useUserSetting()

    await syncForUser('user-1')

    const savePromise = setStepsExpanded(true)

    expect(stepsExpanded.value).toBe(true)
    await savePromise

    expect(stepsExpanded.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          reasoningExpanded: true,
        },
      },
    )
  })

  it('persists setting when authenticated user is active before sync', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: true,
      reasoningAutoHide: true,
    })
    const {
      activeUserId,
      stepsExpanded,
      setStepsExpanded,
    } = useUserSetting()

    activeUserId.value = 'user-1'

    await setStepsExpanded(true)

    expect(stepsExpanded.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          reasoningExpanded: true,
        },
      },
    )
  })

  it('rolls back optimistic value when authenticated save fails', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
      })
      .mockRejectedValueOnce(new Error('Save failed'))
    const {
      stepsExpanded,
      settingsError,
      syncForUser,
      setStepsExpanded,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(stepsExpanded.value).toBe(false)

    const savePromise = setStepsExpanded(true)

    expect(stepsExpanded.value).toBe(true)
    await savePromise

    expect(stepsExpanded.value).toBe(false)
    expect(settingsError.value).not.toBeNull()
  })

  it('uses localStorage fallback of true for stepsAutoHide before sync', () => {
    const { stepsAutoHide } = useUserSetting()

    expect(stepsAutoHide.value).toBe(true)
  })

  it('syncs stepsAutoHide from server response', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: false,
    })
    const { syncForUser, stepsAutoHide } = useUserSetting()

    await syncForUser('user-1')

    expect(stepsAutoHide.value).toBe(false)
    expect(localStorage.getItem('settings_reasoning_auto_hide')).toBe(
      'false',
    )
  })

  it('updates stepsAutoHide without API call for guests', async () => {
    fetchMock.mockReset()
    const { stepsAutoHide, setStepsAutoHide } = useUserSetting()

    await setStepsAutoHide(false)

    expect(stepsAutoHide.value).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('persists stepsAutoHide for authenticated users', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
      })
      .mockResolvedValueOnce({
        reasoningAutoHide: false,
      })
    const {
      syncForUser,
      stepsAutoHide,
      setStepsAutoHide,
    } = useUserSetting()

    await syncForUser('user-1')

    const savePromise = setStepsAutoHide(false)

    expect(stepsAutoHide.value).toBe(false)
    await savePromise

    expect(stepsAutoHide.value).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          reasoningAutoHide: false,
        },
      },
    )
  })

  it('rolls back optimistic stepsAutoHide when authenticated save fails', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
      })
      .mockRejectedValueOnce(new Error('Save failed'))
    const {
      stepsAutoHide,
      settingsError,
      syncForUser,
      setStepsAutoHide,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(stepsAutoHide.value).toBe(true)

    const savePromise = setStepsAutoHide(false)

    expect(stepsAutoHide.value).toBe(false)
    await savePromise

    expect(stepsAutoHide.value).toBe(true)
    expect(settingsError.value).not.toBeNull()
  })

  it('defaults allowExternalLinks to false for guests', () => {
    const { allowExternalLinks } = useUserSetting()

    expect(allowExternalLinks.value).toBe(false)
  })

  it('syncs allowExternalLinks from server response', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      allowExternalLinks: true,
    })
    const { syncForUser, allowExternalLinks } = useUserSetting()

    await syncForUser('user-1')

    expect(allowExternalLinks.value).toBe(true)
  })

  it('does not persist allowExternalLinks for guests', async () => {
    fetchMock.mockReset()
    const { allowExternalLinks, setAllowExternalLinks } = useUserSetting()

    await setAllowExternalLinks(true)

    expect(allowExternalLinks.value).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('persists allowExternalLinks for authenticated users', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        allowExternalLinks: false,
      })
      .mockResolvedValueOnce({
        allowExternalLinks: true,
      })
    const {
      syncForUser,
      allowExternalLinks,
      setAllowExternalLinks,
    } = useUserSetting()

    await syncForUser('user-1')

    const savePromise = setAllowExternalLinks(true)

    expect(allowExternalLinks.value).toBe(true)
    await savePromise

    expect(allowExternalLinks.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          allowExternalLinks: true,
        },
      },
    )
  })

  it('rolls back optimistic allowExternalLinks when save fails', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        allowExternalLinks: false,
      })
      .mockRejectedValueOnce(new Error('Save failed'))
    const {
      allowExternalLinks,
      settingsError,
      syncForUser,
      setAllowExternalLinks,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(allowExternalLinks.value).toBe(false)

    const savePromise = setAllowExternalLinks(true)

    expect(allowExternalLinks.value).toBe(true)
    await savePromise

    expect(allowExternalLinks.value).toBe(false)
    expect(settingsError.value).not.toBeNull()
  })

  it('defaults notificationPromptState to null for guests', () => {
    const { notificationPromptState } = useUserSetting()

    expect(notificationPromptState.value).toBeNull()
  })

  it('syncs notificationPromptState from server response', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      notificationPromptState: false,
    })
    const { syncForUser, notificationPromptState } = useUserSetting()

    await syncForUser('user-1')

    expect(notificationPromptState.value).toBe(false)
  })

  it('does not persist notificationPromptState for guests', async () => {
    fetchMock.mockReset()
    const {
      notificationPromptState,
      setNotificationPromptState,
    } = useUserSetting()

    await setNotificationPromptState(true)

    expect(notificationPromptState.value).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('persists notificationPromptState for authenticated users', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        notificationPromptState: null,
      })
      .mockResolvedValueOnce({
        notificationPromptState: true,
      })
    const {
      syncForUser,
      notificationPromptState,
      setNotificationPromptState,
    } = useUserSetting()

    await syncForUser('user-1')

    const savePromise = setNotificationPromptState(true)

    expect(notificationPromptState.value).toBe(true)
    await savePromise

    expect(notificationPromptState.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          notificationPromptState: true,
        },
      },
    )
  })

  it('rolls back optimistic notificationPromptState when save fails', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        notificationPromptState: null,
      })
      .mockRejectedValueOnce(new Error('Save failed'))
    const {
      notificationPromptState,
      settingsError,
      syncForUser,
      setNotificationPromptState,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(notificationPromptState.value).toBeNull()

    const savePromise = setNotificationPromptState(false)

    expect(notificationPromptState.value).toBe(false)
    await savePromise

    expect(notificationPromptState.value).toBeNull()
    expect(settingsError.value).not.toBeNull()
  })

  it('uses local storage fallback of false for sidebarPinned before sync', () => {
    localStorage.setItem('settings_sidebar_pinned', 'true')

    const { sidebarPinned } = useUserSetting()

    expect(sidebarPinned.value).toBe(true)
  })

  it('uses DB value as source of truth for sidebarPinned after sync', async () => {
    localStorage.setItem('settings_sidebar_pinned', 'true')

    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      sidebarPinned: false,
    })
    const {
      sidebarPinned,
      syncForUser,
    } = useUserSetting()

    expect(sidebarPinned.value).toBe(true)

    await syncForUser('user-1')

    expect(sidebarPinned.value).toBe(false)
    expect(localStorage.getItem('settings_sidebar_pinned')).toBe(
      'false',
    )
  })

  it('updates local storage without API call for sidebarPinned guests', async () => {
    fetchMock.mockReset()
    const {
      sidebarPinned,
      setSidebarPinned,
    } = useUserSetting()

    await setSidebarPinned(true)

    expect(sidebarPinned.value).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('persists sidebarPinned for authenticated users', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        sidebarPinned: false,
      })
      .mockResolvedValueOnce({
        sidebarPinned: true,
      })
    const {
      syncForUser,
      sidebarPinned,
      setSidebarPinned,
    } = useUserSetting()

    await syncForUser('user-1')

    const savePromise = setSidebarPinned(true)

    expect(sidebarPinned.value).toBe(true)
    await savePromise

    expect(sidebarPinned.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          sidebarPinned: true,
        },
      },
    )
  })

  it('persists sidebarPinned when authenticated user is active before sync', async () => {
    fetchMock.mockResolvedValue({
      sidebarPinned: true,
    })
    const {
      activeUserId,
      sidebarPinned,
      setSidebarPinned,
    } = useUserSetting()

    activeUserId.value = 'user-1'

    await setSidebarPinned(true)

    expect(sidebarPinned.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          sidebarPinned: true,
        },
      },
    )
  })

  it('rolls back optimistic sidebarPinned when authenticated save fails', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        sidebarPinned: false,
      })
      .mockRejectedValueOnce(new Error('Save failed'))
    const {
      sidebarPinned,
      settingsError,
      syncForUser,
      setSidebarPinned,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(sidebarPinned.value).toBe(false)

    const savePromise = setSidebarPinned(true)

    expect(sidebarPinned.value).toBe(true)
    await savePromise

    expect(sidebarPinned.value).toBe(false)
    expect(settingsError.value).not.toBeNull()
  })

  it('uses the local storage fallback for favoriteModels before sync', () => {
    localStorage.setItem(
      'settings_favorite_models',
      JSON.stringify(['gpt-5.4']),
    )

    const { favoriteModels } = useUserSetting()

    expect(favoriteModels.value).toEqual(['gpt-5.4'])
  })

  it('falls back to an empty list when stored favorites are corrupt', () => {
    localStorage.setItem('settings_favorite_models', 'not json')

    const { favoriteModels } = useUserSetting()

    expect(favoriteModels.value).toEqual([])
  })

  it('uses DB favoriteModels as source of truth after sync', async () => {
    localStorage.setItem(
      'settings_favorite_models',
      JSON.stringify(['gpt-5.4']),
    )

    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      favoriteModels: ['gemini-3.5-flash'],
    })
    const {
      favoriteModels,
      syncForUser,
    } = useUserSetting()

    expect(favoriteModels.value).toEqual(['gpt-5.4'])

    await syncForUser('user-1')

    expect(favoriteModels.value).toEqual(['gemini-3.5-flash'])
    expect(localStorage.getItem('settings_favorite_models')).toBe(
      JSON.stringify(['gemini-3.5-flash']),
    )
  })

  it('updates local storage without API call for favorites guests', async () => {
    fetchMock.mockReset()
    const {
      favoriteModels,
      toggleFavoriteModel,
    } = useUserSetting()

    await toggleFavoriteModel('gpt-5.4')

    expect(favoriteModels.value).toEqual(['gpt-5.4'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('toggles a favorite off and persists it for authenticated users',
    async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          reasoningExpanded: false,
          reasoningAutoHide: true,
          favoriteModels: ['gpt-5.4', 'gemini-3.5-flash'],
        })
        .mockResolvedValueOnce({
          favoriteModels: ['gemini-3.5-flash'],
        })
      const {
        syncForUser,
        favoriteModels,
        toggleFavoriteModel,
      } = useUserSetting()

      await syncForUser('user-1')
      await toggleFavoriteModel('gpt-5.4')

      expect(favoriteModels.value).toEqual(['gemini-3.5-flash'])
      expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/v1/profiles/settings',
        {
          method: 'PATCH',
          body: {
            favoriteModels: ['gemini-3.5-flash'],
          },
        },
      )
    })

  it('rolls back optimistic favoriteModels when the save fails', async () => {
    fetchMock.mockReset()
      .mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        favoriteModels: [],
      })
      .mockRejectedValueOnce(new Error('Save failed'))
    const {
      favoriteModels,
      settingsError,
      syncForUser,
      setFavoriteModels,
    } = useUserSetting()

    await syncForUser('user-1')

    const savePromise = setFavoriteModels(['gpt-5.4'])

    expect(favoriteModels.value).toEqual(['gpt-5.4'])
    await savePromise

    expect(favoriteModels.value).toEqual([])
    expect(settingsError.value).not.toBeNull()
  })

  it('applies only the latest toggle when responses resolve out of order',
    async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          reasoningExpanded: false,
          reasoningAutoHide: true,
          favoriteModels: [],
        })
      const {
        syncForUser,
        favoriteModels,
        setFavoriteModels,
      } = useUserSetting()

      await syncForUser('user-1')

      let resolveFirstRequest: (value: unknown) => void = () => {}
      let resolveSecondRequest: (value: unknown) => void = () => {}

      fetchMock
        .mockImplementationOnce(() => new Promise((resolve) => {
          resolveFirstRequest = resolve
        }))
        .mockImplementationOnce(() => new Promise((resolve) => {
          resolveSecondRequest = resolve
        }))

      const callsBeforeSaves = fetchMock.mock.calls.length
      const firstSave = setFavoriteModels(['gpt-5.4'])
      const secondSave = setFavoriteModels(['gemini-3.5-flash'])

      resolveSecondRequest({})
      await secondSave

      resolveFirstRequest({})
      await firstSave

      expect(favoriteModels.value).toEqual(['gemini-3.5-flash'])
      expect(fetchMock.mock.calls.length - callsBeforeSaves).toBe(2)
    })

  it(
    'filters stale favorite ids from the derived list but keeps them '
    + 'in what gets persisted',
    async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          reasoningExpanded: false,
          reasoningAutoHide: true,
          favoriteModels: ['gpt-5.4', 'legacy-model-removed'],
        })
      const {
        syncForUser,
        favoriteModels,
        toggleFavoriteModel,
      } = useUserSetting()

      await syncForUser('user-1')

      expect(favoriteModels.value).toEqual(['gpt-5.4'])

      fetchMock.mockResolvedValueOnce({
        favoriteModels: [
          'gpt-5.4',
          'legacy-model-removed',
          'gemini-3.5-flash',
        ],
      })

      await toggleFavoriteModel('gemini-3.5-flash')

      expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/v1/profiles/settings',
        {
          method: 'PATCH',
          body: {
            favoriteModels: [
              'gpt-5.4',
              'legacy-model-removed',
              'gemini-3.5-flash',
            ],
          },
        },
      )
      expect(favoriteModels.value).toEqual(['gpt-5.4', 'gemini-3.5-flash'])
    },
  )

  it('uses the local storage fallback for gateway favorites before sync', () => {
    localStorage.setItem(
      'settings_favorite_gateway_models',
      JSON.stringify({ vercel: ['openai/gpt-4o'] }),
    )

    const { getFavoriteGatewayModels } = useUserSetting()

    expect(getFavoriteGatewayModels('vercel')).toEqual(['openai/gpt-4o'])
    expect(getFavoriteGatewayModels('openrouter')).toEqual([])
  })

  it('falls back to an empty map when stored gateway favorites are corrupt', () => {
    localStorage.setItem('settings_favorite_gateway_models', '{not json')

    const { favoriteGatewayModels } = useUserSetting()

    expect(favoriteGatewayModels.value).toEqual({})
  })

  it('syncs gateway favorites from the server response', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      favoriteGatewayModels: {
        vercel: ['openai/gpt-4o'],
        openrouter: ['anthropic/claude-opus-5:free'],
      },
    })

    const { syncForUser, getFavoriteGatewayModels } = useUserSetting()

    await syncForUser('user-1')

    expect(getFavoriteGatewayModels('vercel')).toEqual(['openai/gpt-4o'])
    expect(getFavoriteGatewayModels('openrouter'))
      .toEqual(['anthropic/claude-opus-5:free'])
  })

  it('keeps the same model id favorited per gateway independently', async () => {
    fetchMock.mockReset().mockResolvedValueOnce({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      favoriteModels: ['gpt-5.4'],
      favoriteGatewayModels: { vercel: ['openai/gpt-4o'] },
    })

    const {
      syncForUser,
      favoriteModels,
      getFavoriteGatewayModels,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(getFavoriteGatewayModels('vercel')).toEqual(['openai/gpt-4o'])
    expect(getFavoriteGatewayModels('openrouter')).toEqual([])
    expect(favoriteModels.value).toEqual(['gpt-5.4'])
    expect(favoriteModels.value).not.toContain('openai/gpt-4o')
  })

  it('toggles a gateway favorite without touching other gateways', async () => {
    fetchMock.mockReset().mockResolvedValueOnce({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      favoriteGatewayModels: {
        vercel: ['openai/gpt-4o'],
        openrouter: ['anthropic/claude-opus-5:free'],
      },
    })

    const {
      syncForUser,
      toggleFavoriteGatewayModel,
      getFavoriteGatewayModels,
    } = useUserSetting()

    await syncForUser('user-1')

    fetchMock.mockResolvedValueOnce({})

    await toggleFavoriteGatewayModel('openrouter', 'meta/llama-4')

    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/profiles/settings',
      {
        method: 'PATCH',
        body: {
          favoriteGatewayModels: {
            vercel: ['openai/gpt-4o'],
            openrouter: ['anthropic/claude-opus-5:free', 'meta/llama-4'],
          },
        },
      },
    )
    expect(getFavoriteGatewayModels('vercel')).toEqual(['openai/gpt-4o'])
  })

  it('rolls back an optimistic gateway favorite when the save fails', async () => {
    fetchMock.mockReset().mockResolvedValueOnce({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      favoriteGatewayModels: { vercel: ['openai/gpt-4o'] },
    })

    const {
      syncForUser,
      toggleFavoriteGatewayModel,
      getFavoriteGatewayModels,
      settingsError,
    } = useUserSetting()

    await syncForUser('user-1')

    fetchMock.mockRejectedValueOnce(new Error('nope'))

    await toggleFavoriteGatewayModel('vercel', 'meta/llama-4')

    expect(getFavoriteGatewayModels('vercel')).toEqual(['openai/gpt-4o'])
    expect(settingsError.value).toBeTruthy()
  })

  it(
    'never filters gateway favorites against a catalog, so an unloaded '
    + 'catalog cannot wipe them',
    async () => {
      getProvidersMock.mockReturnValue({ providers: [] })
      fetchMock.mockReset().mockResolvedValueOnce({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        favoriteGatewayModels: { vercel: ['openai/gpt-4o', 'meta/llama-4'] },
      })

      const {
        syncForUser,
        getFavoriteGatewayModels,
        toggleFavoriteGatewayModel,
      } = useUserSetting()

      await syncForUser('user-1')

      expect(getFavoriteGatewayModels('vercel'))
        .toEqual(['openai/gpt-4o', 'meta/llama-4'])

      fetchMock.mockResolvedValueOnce({})

      await toggleFavoriteGatewayModel('vercel', 'google/gemini-3')

      expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/v1/profiles/settings',
        {
          method: 'PATCH',
          body: {
            favoriteGatewayModels: {
              vercel: ['openai/gpt-4o', 'meta/llama-4', 'google/gemini-3'],
            },
          },
        },
      )
    },
  )

  it('clears gateway favorites when the user context is cleared', async () => {
    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: true,
      favoriteGatewayModels: { vercel: ['openai/gpt-4o'] },
    })

    const {
      syncForUser,
      clearUserContext,
      getFavoriteGatewayModels,
    } = useUserSetting()

    await syncForUser('user-1')

    expect(getFavoriteGatewayModels('vercel')).toEqual(['openai/gpt-4o'])

    clearUserContext()
    localStorage.clear()

    expect(getFavoriteGatewayModels('vercel')).toEqual([])
  })

  it('keeps the closed banners of free offers on the account', async () => {
    fetchMock.mockResolvedValue({ dismissedOfferIds: [3] })

    const { dismissOffer, dismissedOfferIds, syncForUser } = useUserSetting()

    await syncForUser('user-1')
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ dismissedOfferIds: [3, 7] })

    await dismissOffer(3)
    expect(fetchMock).not.toHaveBeenCalled()

    await dismissOffer(7)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/profiles/settings', {
      method: 'PATCH', body: { dismissOfferIds: [7] },
    })
    expect(dismissedOfferIds.value).toEqual([3, 7])
  })

  describe('dismissed legal notices', () => {
    const NOTICE_ID = '2026-11-legal-notices'

    async function syncWithDismissed(dismissedLegalNoticeIds: string[]) {
      fetchMock.mockResolvedValue({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        dismissedLegalNoticeIds,
      })

      const setting = useUserSetting()

      await setting.syncForUser('user-1')
      fetchMock.mockReset()

      return setting
    }

    it('is empty before the settings are loaded', () => {
      const { dismissedLegalNoticeIds } = useUserSetting()

      expect(dismissedLegalNoticeIds.value).toEqual([])
    })

    it('syncs the dismissed ids from the server response', async () => {
      const { dismissedLegalNoticeIds } = await syncWithDismissed([NOTICE_ID])

      expect(dismissedLegalNoticeIds.value).toEqual([NOTICE_ID])
    })

    it('adds the id at once and sends only the id to the account',
      async () => {
        const { dismissedLegalNoticeIds, dismissLegalNotice }
          = await syncWithDismissed([])

        fetchMock.mockResolvedValue({
          dismissedLegalNoticeIds: [NOTICE_ID],
        })

        const pending = dismissLegalNotice(NOTICE_ID)

        expect(dismissedLegalNoticeIds.value).toEqual([NOTICE_ID])

        await pending

        expect(fetchMock).toHaveBeenCalledWith(
          '/api/v1/profiles/settings',
          {
            method: 'PATCH',
            body: { dismissLegalNoticeIds: [NOTICE_ID] },
          },
        )
        expect(dismissedLegalNoticeIds.value).toEqual([NOTICE_ID])
      })

    it('writes nothing to browser storage', async () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      const { dismissLegalNotice } = await syncWithDismissed([])

      fetchMock.mockResolvedValue({ dismissedLegalNoticeIds: [NOTICE_ID] })
      setItem.mockClear()

      await dismissLegalNotice(NOTICE_ID)

      expect(setItem).not.toHaveBeenCalled()
      setItem.mockRestore()
    })

    it('does not call the server for an id that is already dismissed',
      async () => {
        const { dismissLegalNotice } = await syncWithDismissed([NOTICE_ID])

        await dismissLegalNotice(NOTICE_ID)

        expect(fetchMock).not.toHaveBeenCalled()
      })

    it('does not call the server before the settings are loaded',
      async () => {
        const { dismissLegalNotice } = useUserSetting()

        await dismissLegalNotice(NOTICE_ID)

        expect(fetchMock).not.toHaveBeenCalled()
      })

    it('rolls back the id without throwing when the save fails',
      async () => {
        const { dismissedLegalNoticeIds, dismissLegalNotice, settingsError }
          = await syncWithDismissed([])

        fetchMock.mockRejectedValue(new Error('offline'))

        await expect(dismissLegalNotice(NOTICE_ID)).resolves.toBeUndefined()

        expect(dismissedLegalNoticeIds.value).toEqual([])
        expect(settingsError.value).toBeNull()
      })

    it('never shows another user dismissed ids after a user switch',
      async () => {
        const { dismissedLegalNoticeIds, isSettingsLoaded, syncForUser }
          = await syncWithDismissed([NOTICE_ID])

        let resolveSettings: (value: unknown) => void = () => undefined

        fetchMock.mockImplementation(() => {
          return new Promise((resolve) => {
            resolveSettings = resolve
          })
        })

        const pendingSync = syncForUser('user-2')

        expect(isSettingsLoaded.value).toBe(false)
        expect(dismissedLegalNoticeIds.value).toEqual([])

        resolveSettings({
          reasoningExpanded: false,
          reasoningAutoHide: true,
          dismissedLegalNoticeIds: [],
        })
        await pendingSync

        expect(isSettingsLoaded.value).toBe(true)
        expect(dismissedLegalNoticeIds.value).toEqual([])
      })

    async function startDismissThenSwitchUser(
      secondUserDismissedIds: string[],
    ) {
      const setting = await syncWithDismissed([])
      let settlePatch: {
        resolve: (value: unknown) => void
        reject: (reason: unknown) => void
      } = { resolve: () => undefined, reject: () => undefined }

      fetchMock.mockImplementation(() => {
        return new Promise((resolve, reject) => {
          settlePatch = { resolve, reject }
        })
      })

      const pendingDismiss = setting.dismissLegalNotice(NOTICE_ID)

      fetchMock.mockReset()
      fetchMock.mockResolvedValue({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        dismissedLegalNoticeIds: secondUserDismissedIds,
      })

      await setting.syncForUser('user-2')

      return { setting, settlePatch, pendingDismiss }
    }

    it('does not apply a late save response to the next user', async () => {
      const { setting, settlePatch, pendingDismiss }
        = await startDismissThenSwitchUser(['2026-01-another-notice'])

      settlePatch.resolve({ dismissedLegalNoticeIds: [NOTICE_ID] })
      await pendingDismiss

      expect(setting.dismissedLegalNoticeIds.value)
        .toEqual(['2026-01-another-notice'])
    })

    it('does not roll back over the next user after a late failure',
      async () => {
        const { setting, settlePatch, pendingDismiss }
          = await startDismissThenSwitchUser(['2026-01-another-notice'])

        settlePatch.reject(new Error('offline'))
        await pendingDismiss

        expect(setting.dismissedLegalNoticeIds.value)
          .toEqual(['2026-01-another-notice'])
      })

    it('clears the dismissed ids with the user context', async () => {
      const { dismissedLegalNoticeIds, clearUserContext }
        = await syncWithDismissed([NOTICE_ID])

      clearUserContext()

      expect(dismissedLegalNoticeIds.value).toEqual([])
    })
  })
})

describe('useUserSetting just-in-time consent request', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()

    getProvidersMock.mockReturnValue({
      providers: [{ id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5.4' }] }],
    })

    useUserSetting().clearUserContext()
  })

  it('asks for every explicit guest change', async () => {
    const settings = useUserSetting()

    await settings.setStepsExpanded(true)
    await settings.setStepsAutoHide(false)
    await settings.setSidebarPinned(true)
    await settings.setFavoriteModels(['gpt-5.4'])
    await settings.setFavoriteGatewayModels({ vercel: ['openai/gpt-5.4'] })
    await settings.toggleFavoriteModel('gpt-5.4')
    await settings.toggleFavoriteGatewayModel('vercel', 'openai/gpt-5.4')

    expect(requestPersistenceMock).toHaveBeenCalledTimes(7)
  })

  it('does not ask for signed-in users, whose settings live on the account',
    async () => {
      fetchMock.mockResolvedValue({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        sidebarPinned: false,
        favoriteModels: [],
        favoriteGatewayModels: {},
      })

      const settings = useUserSetting()

      await settings.syncForUser('user-1')
      await settings.setStepsExpanded(true)
      await settings.setStepsAutoHide(false)
      await settings.setSidebarPinned(true)
      await settings.setFavoriteModels(['gpt-5.4'])
      await settings.setFavoriteGatewayModels({ vercel: ['openai/gpt-5.4'] })

      expect(requestPersistenceMock).not.toHaveBeenCalled()
    })

  it('never asks while syncing server values after sign-in', async () => {
    localStorage.setItem('settings_reasoning_expanded', 'true')
    fetchMock.mockResolvedValue({
      reasoningExpanded: false,
      reasoningAutoHide: false,
      sidebarPinned: true,
      favoriteModels: ['gpt-5.4'],
      favoriteGatewayModels: { vercel: ['openai/gpt-5.4'] },
    })

    await useUserSetting().syncForUser('user-1')

    expect(requestPersistenceMock).not.toHaveBeenCalled()
  })

  describe('defaultReasoningLevel', () => {
    const baseResponse = {
      reasoningExpanded: false,
      reasoningAutoHide: true,
    }

    function patchCalls() {
      return fetchMock.mock.calls.filter(([, options]) => {
        return options?.method === 'PATCH'
      })
    }

    it('is null before settings are loaded', () => {
      localStorage.setItem('settings_reasoning_level', 'high')

      const { defaultReasoningLevel, isSettingsLoaded } = useUserSetting()

      expect(defaultReasoningLevel.value).toBeNull()
      expect(isSettingsLoaded.value).toBe(false)
    })

    it('exposes the server value after sync', async () => {
      fetchMock.mockResolvedValue({
        ...baseResponse,
        defaultReasoningLevel: 'medium',
      })
      const {
        defaultReasoningLevel,
        isSettingsLoaded,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')

      expect(defaultReasoningLevel.value).toBe('medium')
      expect(isSettingsLoaded.value).toBe(true)
      expect(patchCalls()).toHaveLength(0)
    })

    it('treats an unrecognized server value as not set', async () => {
      fetchMock.mockResolvedValue({
        ...baseResponse,
        defaultReasoningLevel: 'extreme',
      })
      const { defaultReasoningLevel, syncForUser } = useUserSetting()

      await syncForUser('user-1')

      expect(defaultReasoningLevel.value).toBeNull()
      expect(patchCalls()).toHaveLength(0)
    })

    it('migrates a valid local level to the server once when none is saved',
      async () => {
        localStorage.setItem('settings_reasoning_level', 'high')
        fetchMock.mockResolvedValue({
          ...baseResponse,
          defaultReasoningLevel: null,
        })
        const { defaultReasoningLevel, syncForUser } = useUserSetting()

        await syncForUser('user-1')

        expect(defaultReasoningLevel.value).toBe('high')
        expect(patchCalls()).toEqual([[
          '/api/v1/profiles/settings',
          {
            method: 'PATCH',
            body: {
              defaultReasoningLevel: 'high',
            },
          },
        ]])

        expect(localStorage.getItem('settings_reasoning_level')).toBeNull()

        await syncForUser('user-1')

        expect(patchCalls()).toHaveLength(1)
      })

    it('migrates a local off level as an explicit choice', async () => {
      localStorage.setItem('settings_reasoning_level', 'off')
      fetchMock.mockResolvedValue({
        ...baseResponse,
        defaultReasoningLevel: null,
      })
      const { defaultReasoningLevel, syncForUser } = useUserSetting()

      await syncForUser('user-1')

      expect(defaultReasoningLevel.value).toBe('off')
      expect(patchCalls()).toHaveLength(1)
    })

    it.each([
      ['an empty key', null],
      ['an unknown level', 'extreme'],
      ['a legacy boolean', 'true'],
    ])('does not migrate %s', async (_label, stored) => {
      if (stored !== null) {
        localStorage.setItem('settings_reasoning_level', stored)
      }

      fetchMock.mockResolvedValue({
        ...baseResponse,
        defaultReasoningLevel: null,
      })
      const { defaultReasoningLevel, syncForUser } = useUserSetting()

      await syncForUser('user-1')

      expect(defaultReasoningLevel.value).toBeNull()
      expect(patchCalls()).toHaveLength(0)
    })

    it('keeps the server value over a different local level', async () => {
      localStorage.setItem('settings_reasoning_level', 'low')
      fetchMock.mockResolvedValue({
        ...baseResponse,
        defaultReasoningLevel: 'off',
      })
      const { defaultReasoningLevel, syncForUser } = useUserSetting()

      await syncForUser('user-1')

      expect(defaultReasoningLevel.value).toBe('off')
      expect(patchCalls()).toHaveLength(0)
    })

    it('stays unset and retries on the next load when migration fails',
      async () => {
        localStorage.setItem('settings_reasoning_level', 'high')
        fetchMock.mockReset()
          .mockResolvedValueOnce({
            ...baseResponse,
            defaultReasoningLevel: null,
          })
          .mockRejectedValueOnce(new Error('Save failed'))
        const {
          defaultReasoningLevel,
          isSettingsLoaded,
          syncForUser,
        } = useUserSetting()

        await syncForUser('user-1')

        expect(defaultReasoningLevel.value).toBeNull()
        expect(isSettingsLoaded.value).toBe(true)
        expect(errorMessageMock).not.toHaveBeenCalled()
        expect(localStorage.getItem('settings_reasoning_level')).toBe('high')
      })

    it('persists a chosen level and updates optimistically', async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          ...baseResponse,
          defaultReasoningLevel: 'low',
        })
        .mockResolvedValueOnce({ defaultReasoningLevel: 'high' })
      const {
        defaultReasoningLevel,
        setDefaultReasoningLevel,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')

      const savePromise = setDefaultReasoningLevel('high')

      expect(defaultReasoningLevel.value).toBe('high')
      await savePromise

      expect(defaultReasoningLevel.value).toBe('high')
      expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/v1/profiles/settings',
        {
          method: 'PATCH',
          body: {
            defaultReasoningLevel: 'high',
          },
        },
      )
    })

    it('clears the level when set to null', async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          ...baseResponse,
          defaultReasoningLevel: 'high',
        })
        .mockResolvedValueOnce({ defaultReasoningLevel: null })
      const {
        defaultReasoningLevel,
        setDefaultReasoningLevel,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')
      await setDefaultReasoningLevel(null)

      expect(defaultReasoningLevel.value).toBeNull()
      expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/v1/profiles/settings',
        {
          method: 'PATCH',
          body: {
            defaultReasoningLevel: null,
          },
        },
      )
    })

    it('rolls back and shows an error when the save fails', async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          ...baseResponse,
          defaultReasoningLevel: 'low',
        })
        .mockRejectedValueOnce(new Error('Save failed'))
      const {
        defaultReasoningLevel,
        setDefaultReasoningLevel,
        settingsError,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')

      const savePromise = setDefaultReasoningLevel('high')

      expect(defaultReasoningLevel.value).toBe('high')
      await savePromise

      expect(defaultReasoningLevel.value).toBe('low')
      expect(settingsError.value).not.toBeNull()
      expect(errorMessageMock).toHaveBeenCalledTimes(1)
    })

    it('does not call the API or touch local storage for guests', async () => {
      fetchMock.mockReset()
      const { defaultReasoningLevel, setDefaultReasoningLevel }
        = useUserSetting()

      await setDefaultReasoningLevel('high')

      expect(defaultReasoningLevel.value).toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(localStorage.getItem('settings_reasoning_level')).toBeNull()
      expect(requestPersistenceMock).not.toHaveBeenCalled()
    })

    it('never writes the default to local storage', async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          ...baseResponse,
          defaultReasoningLevel: null,
        })
        .mockResolvedValueOnce({ defaultReasoningLevel: 'medium' })
      const { setDefaultReasoningLevel, syncForUser } = useUserSetting()

      await syncForUser('user-1')
      await setDefaultReasoningLevel('medium')

      expect(localStorage.getItem('settings_reasoning_level')).toBeNull()
    })

    it('resets when the user context is cleared', async () => {
      fetchMock.mockResolvedValue({
        ...baseResponse,
        defaultReasoningLevel: 'high',
      })
      const {
        clearUserContext,
        defaultReasoningLevel,
        isSettingsLoaded,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')
      clearUserContext()

      expect(defaultReasoningLevel.value).toBeNull()
      expect(isSettingsLoaded.value).toBe(false)
    })
  })

  describe('imageUploadPreferences', () => {
    const baseResponse = {
      reasoningExpanded: false,
      reasoningAutoHide: true,
    }

    it('reads the saved values and fills the rest with defaults', async () => {
      fetchMock.mockReset().mockResolvedValueOnce({
        ...baseResponse,
        imageUploadFormat: 'png',
        imageUploadMaxWidth: 1600,
        imageUploadQuality: null,
      })
      const { imageUploadPreferences, syncForUser } = useUserSetting()

      await syncForUser('user-1')

      expect(imageUploadPreferences.value).toEqual({
        format: 'png',
        maxWidth: 1600,
        quality: 85,
      })
    })

    it('saves all three in one PATCH', async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({ ...baseResponse })
        .mockResolvedValueOnce({})
      const {
        imageUploadPreferences,
        setImageUploadPreferences,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')

      const isSaved = await setImageUploadPreferences({
        format: 'jpeg',
        maxWidth: 2400,
        quality: 90,
      })

      expect(isSaved).toBe(true)
      expect(imageUploadPreferences.value).toEqual({
        format: 'jpeg',
        maxWidth: 2400,
        quality: 90,
      })
      expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/v1/profiles/settings',
        {
          method: 'PATCH',
          body: {
            imageUploadFormat: 'jpeg',
            imageUploadMaxWidth: 2400,
            imageUploadQuality: 90,
          },
        },
      )
    })

    it('puts every value back when the save fails', async () => {
      fetchMock.mockReset()
        .mockResolvedValueOnce({
          ...baseResponse,
          imageUploadFormat: 'png',
        })
        .mockRejectedValueOnce(new Error('Save failed'))
      const {
        imageUploadPreferences,
        setImageUploadPreferences,
        syncForUser,
      } = useUserSetting()

      await syncForUser('user-1')

      const isSaved = await setImageUploadPreferences({
        format: 'webp',
        quality: 40,
      })

      expect(isSaved).toBe(false)
      expect(imageUploadPreferences.value).toEqual({
        format: 'png',
        maxWidth: 1600,
        quality: 85,
      })
      expect(errorMessageMock).toHaveBeenCalledTimes(1)
    })
  })
})
