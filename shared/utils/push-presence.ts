/**
 * How often a visible page of a subscribed device tells the server that it is
 * on screen, and how much later than that a report may still arrive. The grace
 * covers a slow network and the one-second resolution of `last_seen_at`. The
 * sum has to stay under 30 seconds: that is how long Workers keep a request
 * alive in `waitUntil`, where the server waits for the next report.
 */
export const PUSH_PRESENCE_INTERVAL_MS = 15_000
export const PUSH_PRESENCE_GRACE_MS = 5_000
