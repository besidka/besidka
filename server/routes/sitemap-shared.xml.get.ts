import { defineEventHandler } from 'nuxt/server'
import {
  buildShareSitemapXml,
  listShareSitemapEntries,
} from '~~/server/utils/chats/share-sitemap'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'

/**
 * Sitemap of the shared chats whose owner turned search indexing on. It is
 * separate from `/sitemap.xml` so it can be watched and withdrawn on its own.
 * See docs/seo.md.
 */
export default defineEventHandler(async (event) => {
  const entries = await listShareSitemapEntries(useDb())

  applyResponseHeaders(event, {
    'content-type': 'application/xml; charset=utf-8',
    'cache-control': 'public, max-age=600',
    'x-robots-tag': 'noindex',
  })

  return buildShareSitemapXml(getSiteOrigin(event), entries)
})
