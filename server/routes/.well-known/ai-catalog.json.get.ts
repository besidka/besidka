import { defineEventHandler } from 'nuxt/server'
import { MCP_SERVER_CARD_PATH } from '~~/config/mcp-server'
import { DEFAULT_SITE_URL } from '~~/config/site-url'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'

const SITE_SEARCH_HOSTNAME = new URL(DEFAULT_SITE_URL).hostname

function buildSiteSearchEntries(origin: string, hostname: string) {
  if (hostname !== SITE_SEARCH_HOSTNAME) {
    return []
  }

  return [
    {
      identifier: `urn:air:${hostname}:search:site`,
      displayName: 'Besidka site search (Cloudflare Search for Agents)',
      type: 'text/markdown',
      url: `${origin}/.well-known/search`,
      representativeQueries: [
        'How do I get a Gemini API key for Besidka?',
        'Does Besidka store my API keys?',
        'What does Besidka remember about me?',
      ],
    },
  ]
}

export default defineEventHandler((event) => {
  const origin = getSiteOrigin(event)
  const hostname = getSiteHostname(event)

  applyResponseHeaders(event, {
    'content-type': 'application/ai-catalog+json; charset=utf-8',
    'cache-control': 'public, max-age=3600',
    'access-control-allow-origin': '*',
  })

  return JSON.stringify({
    specVersion: '1.0',
    host: {
      displayName: 'Besidka',
      identifier: getSiteDidWebIdentifier(event),
    },
    entries: [
      {
        identifier: `urn:air:${hostname}:skills:index`,
        displayName: 'Besidka agent skills',
        type: 'application/json',
        url: `${origin}/.well-known/agent-skills/index.json`,
        representativeQueries: [
          'How do I get an API key and add it to Besidka?',
          'What is Besidka and which AI providers does it support?',
          'How does bring-your-own-key billing work in Besidka?',
        ],
      },
      {
        identifier: `urn:air:${hostname}:docs:llms-txt`,
        displayName: 'Besidka llms.txt',
        type: 'text/plain',
        url: `${origin}/llms.txt`,
        representativeQueries: [
          'Which public pages does Besidka have?',
          'Where is the Besidka guide for getting a Claude API key?',
          'How does memory work in Besidka?',
        ],
      },
      {
        identifier: `urn:air:${hostname}:mcp:besidka`,
        displayName: 'Besidka MCP server (public and OAuth-protected tools)',
        type: 'application/json',
        url: `${origin}${MCP_SERVER_CARD_PATH}`,
        representativeQueries: [
          'Which models does Besidka support and what do they cost?',
          'Which AI providers and gateways does Besidka connect to?',
          'How do I get an API key for Anthropic, OpenAI or Google?',
          'What does the Besidka privacy policy say about my data?',
          'How do I sign in with OAuth to use my own chats through MCP?',
        ],
      },
      ...buildSiteSearchEntries(origin, hostname),
    ],
  }, null, 2)
})
