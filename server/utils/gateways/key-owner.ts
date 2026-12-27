import type { GatewayId } from '#shared/types/gateways.d'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import type {
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import { keyProviderIdForGateway } from '~~/server/utils/gateways/index'
import { readKeyOwnerType } from '~~/server/utils/keys/owner-copy'

/** Who owns the key of a picked model, direct or through a gateway. */
export async function readModelKeyOwnerType(
  scope: KeyScope,
  selection: { gatewayId: GatewayId | null, providerId: string | null },
): Promise<KeyOwnerType> {
  const provider = selection.gatewayId
    ? keyProviderIdForGateway(selection.gatewayId)
    : selection.providerId

  return provider
    ? await readKeyOwnerType(scope, provider as UsableKeyProviderId)
    : 'user'
}
