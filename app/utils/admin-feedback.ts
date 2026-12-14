import type {
  FeedbackRatingChange,
  FeedbackReplyEmailStatus,
  FeedbackStatus,
} from '#shared/utils/feedback'

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: 'Open',
  closed: 'Closed',
}

export const FEEDBACK_REPLY_STATUS_LABELS: Record<
  FeedbackReplyEmailStatus,
  string
> = {
  sent: 'Email sent',
  failed: 'Email not sent',
}

export const FEEDBACK_CHANGE_LABELS: Record<FeedbackRatingChange, string> = {
  first: 'First rating',
  up: 'Better',
  down: 'Worse',
  same: 'Same',
}

export function formatFeedbackStars(rating: number): string {
  return `${rating}/5`
}

export function isLowFeedbackStars(rating: number | null): boolean {
  return rating !== null && rating <= 2
}

export function describeFeedbackAccount(item: {
  userId: number | null
  account: { email: string | null } | null
}): string {
  if (item.userId === null) {
    return 'Not linked to an account'
  }

  if (!item.account) {
    return 'Deleted account'
  }

  return item.account.email ?? `account #${item.userId}`
}
