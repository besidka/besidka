import type { OrganizationSummary } from '#shared/types/organizations.d'

export interface AppPage {
  id: string
  to: string
  label: string
  icon: string
  /** Other words people type in the search popup to find the page. */
  keywords?: string
}

/**
 * The pages of the app, by name. The two cards of the sidebar list them and
 * the search popup finds them, so a page has the same name, icon and link in
 * all of them (BES-869).
 */
export function useAppPages() {
  const isAdmin = useIsAdmin()
  const hasOrganizations = useHasOrganizations()
  const artifactsFeature = useFeature('artifacts')
  const documentsFeature = useFeature('documents')
  const skillsFeature = useFeature('skills')
  const connectorsFeature = useFeature('connectors')
  const { spaces, organization: currentOrganization } = useSpace()

  /** The tabs of the history page, in their order. */
  const libraryPages = computed<AppPage[]>(() => [
    {
      id: 'history',
      to: '/chats/history',
      label: 'Chat history',
      icon: 'lucide:history',
      keywords: 'manage chats conversations',
    },
    {
      id: 'projects',
      to: '/chats/projects',
      label: 'Projects',
      icon: 'lucide:folder',
      keywords: 'folders',
    },
    ...(artifactsFeature.value.active
      ? [{
        id: 'artifacts',
        to: '/chats/artifacts',
        label: 'Artifacts',
        icon: 'lucide:app-window',
      }]
      : []),
    ...(documentsFeature.value.active
      ? [{
        id: 'documents',
        to: '/chats/documents',
        label: 'Documents',
        icon: 'lucide:file-text',
      }]
      : []),
    ...(skillsFeature.value.active
      ? [{
        id: 'skills',
        to: '/chats/skills',
        label: 'Skills',
        icon: 'lucide:sparkles',
      }]
      : []),
    ...(connectorsFeature.value.active
      ? [{
        id: 'connectors',
        to: '/chats/connectors',
        label: 'Connectors',
        icon: 'lucide:cable',
        keywords: 'mcp google integrations',
      }]
      : []),
    {
      id: 'shared',
      to: '/chats/shared',
      label: 'Shared',
      icon: 'lucide:share-2',
      keywords: 'public links',
    },
  ])

  /** The tabs of the profile, except the list of organizations. */
  const settingsPages: AppPage[] = [
    {
      id: 'preferences',
      to: '/profile/preferences',
      label: 'Preferences',
      icon: 'lucide:sliders-horizontal',
      keywords: 'settings appearance colors',
    },
    {
      id: 'security',
      to: '/profile/security',
      label: 'Security',
      icon: 'lucide:shield-check',
      keywords: 'password passkeys two-factor 2fa email sessions account',
    },
    {
      id: 'keys',
      to: '/profile/keys',
      label: 'API keys',
      icon: 'lucide:key-round',
      keywords: 'providers',
    },
    {
      id: 'memory',
      to: '/profile/memory',
      label: 'Memory',
      icon: 'lucide:book-user',
      keywords: 'facts',
    },
    {
      id: 'storage',
      to: '/profile/storage',
      label: 'Storage',
      icon: 'lucide:hard-drive',
      keywords: 'space used files',
    },
    {
      id: 'connected-apps',
      to: '/profile/connected-apps',
      label: 'Connected apps',
      icon: 'lucide:plug',
      keywords: 'mcp access',
    },
    {
      id: 'labs',
      to: '/profile/labs',
      label: 'Labs',
      icon: 'lucide:flask-conical',
      keywords: 'experiments beta',
    },
  ]

  const organizationsPage = computed<AppPage | null>(() => {
    return hasOrganizations.value
      ? {
        id: 'organizations',
        to: '/profile/organizations',
        label: 'Organizations',
        icon: 'lucide:building-2',
        keywords: 'teams members invitations',
      }
      : null
  })

  const managedOrganizations = computed<OrganizationSummary[]>(() => {
    return spaces.value.filter(({ role }) => {
      return role === 'owner' || role === 'admin'
    })
  })

  /**
   * For owners and admins of an organization: the one of the open space, or
   * the only one they manage. With several and none of them open, the list
   * lets the person pick.
   */
  const managedOrganizationPage = computed<AppPage | null>(() => {
    const managed = managedOrganizations.value

    if (!managed.length) {
      return null
    }

    const target = managed.find(({ id }) => {
      return id === currentOrganization.value?.id
    }) ?? (managed.length === 1 ? managed[0] : undefined)

    return {
      id: 'organization',
      to: target ? `/organizations/${target.slug}` : '/profile/organizations',
      label: target ? 'Organization' : 'Organizations',
      icon: 'lucide:building-2',
    }
  })

  const adminPages = computed<AppPage[]>(() => {
    return isAdmin.value
      ? [
        {
          id: 'admin',
          to: '/admin',
          label: 'Admin',
          icon: 'lucide:shield-ellipsis',
        },
        {
          id: 'admin-organizations',
          to: '/admin/organizations',
          label: 'Organizations of the site',
          icon: 'lucide:building-2',
          keywords: 'admin',
        },
        {
          id: 'admin-reports',
          to: '/admin/artifact-reports',
          label: 'Content reports',
          icon: 'lucide:flag-triangle-right',
          keywords: 'admin',
        },
      ]
      : []
  })

  return {
    libraryPages,
    settingsPages,
    organizationsPage,
    managedOrganizationPage,
    adminPages,
  }
}
