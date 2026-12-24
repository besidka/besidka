/**
 * The link for the password reset email. Better Auth's own link holds the
 * token in its path (`/api/auth/reset-password/<token>`) and only redirects to
 * this page. Request logs drop queries but keep paths, so the email links to
 * the page directly. The page and `POST /reset-password` handle a token that
 * is used or expired.
 */
export function buildPasswordResetUrl(
  betterAuthUrl: string,
  token: string,
): string {
  const url = new URL('/new-password', betterAuthUrl)

  url.searchParams.set('token', token)

  return url.toString()
}
