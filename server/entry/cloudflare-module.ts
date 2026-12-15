import presetHandler from '#nitro-preset-entry'
import {
  withUncacheableAssetError,
} from '~~/server/utils/http/asset-error-cache-control'

export default {
  ...presetHandler,
  async fetch(
    request: Request,
    env: unknown,
    context: unknown,
  ): Promise<Response> {
    const response = await presetHandler.fetch(request, env, context)

    return withUncacheableAssetError(response)
  },
}
