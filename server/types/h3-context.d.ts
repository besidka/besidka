import type { McpAuthContext } from '~~/server/utils/mcp/auth'
import type { McpResolvedConfig } from '~~/server/utils/mcp/modern-handler'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'

export type AuthSession = NonNullable<
  Awaited<
    ReturnType<ReturnType<typeof useServerAuth>['api']['getSession']>
  >
>

declare module 'h3' {
  interface H3EventContext {
    authSession?: AuthSession
    mcpAuth?: McpAuthContext
    mcpConfig?: McpResolvedConfig
    features?: Promise<FeatureRequestContext>
    organizationPolicies?: Map<number, Promise<OrganizationPolicy | null>>
  }
}
