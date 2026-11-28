# Post-mortem: Google and GitHub sign-in broken by an http request URL

**Date:** 2026-11-21 to 2026-11-29
**Severity:** SEV-2 (sign-in outage for every OAuth user, no data loss)
**Ticket:** BES-489
**Status:** Fixed in the PR that adds this note; production sign-in to be
confirmed with a real account

## Impact

- From 2026-11-21 21:16 UTC every "Sign in with Google" and "Sign in with
  GitHub" in production ended on Better Auth's error page with
  `error=invalid_code`. The last successful Google sign-in was at 10:07 UTC
  that day.
- 39 failed callbacks in Axiom (`/api/auth/error?error=invalid_code`) from
  about 16 people in 12 countries until the fix. No other error code appeared
  in the window, so there was a single failure mode.
- No Google sign-ups for a week (before: 1 to 8 a day, about 90 % of
  sign-ups). 178 of about 237 users have a Google account; any of them whose
  session expired could not get back in. Email and password sign-in kept
  working.
- The MCP OAuth discovery document (`/.well-known/oauth-authorization-server`)
  advertised every endpoint as `http://besidka.com/...`. Cloudflare answers
  those with a 301, which a client's POST to the token endpoint may not
  survive. The effect on new MCP connections was not measured.
- Nobody noticed for a week: a failed social callback is a 302 to the error
  page, so nothing reached the error logs or alerts.

## Cause

The dependency batch `8d28107a` (deployed 20:52 UTC) upgraded Nuxt 4.6.2 to
4.6.4. Its `@nuxt/nitro-server` builds the portable `event.req` with
`getRequestURL(event, { xForwardedProto: false })`. On Workers, Nitro serves
the request through h3 v1's node shim, which has no TLS socket, so every
`event.req.url` became `http://besidka.com/...`. Version 4.6.2 still trusted
`x-forwarded-proto` and reported `https://`.

The auth route passed `event.req` to Better Auth, whose base URL was dynamic
(`protocol: 'auto'`), so it took the scheme from that URL:

1. Sign-in (`POST /api/auth/sign-in/social`): the `oAuthProxy` plugin compares
   the configured production URL (`https://besidka.com`) with the request URL
   (`http://besidka.com`). They differ, so it treated production as a preview
   and set the base URL to the https production URL. Google got
   `redirect_uri=https://besidka.com/api/auth/callback/google`.
2. Callback (`GET /api/auth/callback/google`): the code exchange built
   `redirect_uri` from the request, `http://besidka.com/...`. Google requires
   the same `redirect_uri` in both steps and answered `redirect_uri_mismatch`,
   which Better Auth reports as `invalid_code`.

Better Auth itself (1.7.14 to 1.7.27 in the same batch) was not the cause: a
harness with both versions fails the same way with an http request URL and
works with an https one.

The same regression was noticed on 2026-11-22 for PR preview origins and
worked around in #1023 by reading `event.context.cloudflare.url`; the auth
route was not covered then.

## How it was found

- Cloudflare Workers Logs kept Better Auth's own log line: `Failed to validate
  authorization code` with `error: redirect_uri_mismatch`.
- `curl 'https://besidka.com/api/auth/callback/google?state=x&code=y'` answered
  `Location: http://besidka.com/api/auth/error?error=state_mismatch`, so the
  callback resolved its base URL as http.

## Fix

- `server/utils/auth-request.ts`: the auth route and the four OAuth
  `.well-known` routes give Better Auth the request with the scheme the Worker
  received it on (`withPlatformScheme`, from `event.context.cloudflare.url`).
- `baseURL.protocol` stays `auto`. Pinning it to `https` looks like a cheap
  second guard, but Better Auth then adds the `__Secure-` prefix to every
  cookie name, which signs every user out (see `docs/auth-security.md`, "Why
  `defaultCookieAttributes` and not `useSecureCookies`").
- Regression test: `tests/unit/server/auth/google-callback-exchange.spec.ts`
  runs the real sign-in and callback with an http request URL and checks that
  the token request repeats the authorize `redirect_uri`.

## Monitoring added

- Every OAuth callback now records `attributes.authCallback` on the wide event
  (`provider`, `outcome`, `errorCode`, `redirectScheme`), and Better Auth's
  error logs land in `attributes.betterAuthError` with only the provider's
  `error`, `error_description` and status kept.
- Axiom monitor "Social sign-in: callbacks failing with no success (6h)"
  (`jhAYQNV58XODHNsRsU`) on `besidka-prod` runs hourly over the last 6 hours
  and alerts the owner's security mailbox and admin push when OAuth callbacks
  arrived and every one ended on `/api/auth/error` (user cancels excluded).
  Run over 2026-11-18 to 2026-11-28 in 6-hour windows, it is 0 in every
  window before the outage and 1 in every window from 2026-11-21 18:00 UTC.
  It counts paths, so a callback whose error redirect is never followed
  counts as a success; switch it to `attributes.authCallback.outcome` once
  that field has data.

## Follow-ups

- Other code still reads `event.url` or `event.req.url` for an origin and gets
  http on Workers, for example `server/middleware/00.studio-guard.ts` and the
  shared-chat avatar route (`server/api/v1/shared/[slug]/avatar.get.ts`). They
  need checking against the same platform URL.
- Report the `xForwardedProto: false` change to Nuxt, or pin the behavior in a
  test that runs the built Worker.
