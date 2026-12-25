export const PRODUCTION_FRAME_ANCESTORS = [
  'https://besidka.com',
  'https://*.chernenko.workers.dev',
]

export const DEVELOPMENT_FRAME_ANCESTORS = [
  'http://localhost:*',
  'http://127.0.0.1:*',
]

export const PRODUCTION_ORIGIN
  = 'https://besidka-artifacts.chernenko.workers.dev'

export function createDevelopmentOrigins(port = '8788') {
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`]
}

/**
 * The policy names the origin that serves the runtime next to `'self'`.
 * Safari before WebKit bug 316847 was fixed (26.5 and older) compares `'self'`
 * with the opaque origin of a sandboxed document, so nothing matches it and
 * the runtime's own scripts and fonts are blocked (BES-721).
 */
export function createContentSecurityPolicy({
  dev = false,
  origins = [PRODUCTION_ORIGIN],
} = {}) {
  const ownSources = ['\'self\'', ...origins].join(' ')
  const frameAncestors = dev
    ? [...PRODUCTION_FRAME_ANCESTORS, ...DEVELOPMENT_FRAME_ANCESTORS]
    : PRODUCTION_FRAME_ANCESTORS

  return [
    'sandbox allow-scripts',
    'default-src \'none\'',
    `script-src ${ownSources} 'unsafe-inline' blob:`,
    `style-src ${ownSources} 'unsafe-inline'`,
    `img-src ${ownSources} data: blob:`,
    `font-src ${ownSources} data:`,
    'media-src data: blob:',
    'connect-src \'none\'',
    'form-action \'none\'',
    'frame-src \'none\'',
    'base-uri \'none\'',
    'webrtc \'block\'',
    `frame-ancestors ${frameAncestors.join(' ')}`,
  ].join('; ')
}

export function createHeadersFile(options = {}) {
  return [
    '/*',
    `  Content-Security-Policy: ${createContentSecurityPolicy(options)}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Cross-Origin-Resource-Policy: cross-origin',
    '  X-Robots-Tag: noindex, nofollow',
    '',
    '/v1/index.html',
    '  Cache-Control: no-cache',
    '',
    '/v1/THIRD_PARTY_NOTICES.txt',
    '  Cache-Control: no-cache',
    '  Content-Type: text/plain; charset=utf-8',
    '',
    '/v1/assets/*',
    '  Access-Control-Allow-Origin: *',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n')
}
