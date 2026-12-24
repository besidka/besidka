import presetHandler from '#nitro-preset-entry'
import {
  withArchivedBuildAsset,
} from '~~/server/utils/http/build-asset-archive'
import {
  withUncacheableAssetError,
} from '~~/server/utils/http/asset-error-cache-control'

export default {
  ...presetHandler,
  async fetch(
    request: Request,
    env: { KV?: KVNamespace },
    context: unknown,
  ): Promise<Response> {
    const response = await withArchivedBuildAsset(
      request,
      await presetHandler.fetch(request, env, context),
      env.KV,
    )

    return withUncacheableAssetError(response)
  },
}
