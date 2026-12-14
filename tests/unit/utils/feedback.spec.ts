import { describe, expect, it } from 'vitest'
import {
  FEEDBACK_ERROR_CODES,
  describeFeedbackEmailError,
  describeFeedbackRatingChange,
  formatFeedbackImageMaxSize,
  formatFeedbackRating,
  isFeedbackImageMediaType,
  isFeedbackRating,
  isFeedbackWebChannel,
  isLowFeedbackRating,
  validateFeedbackInput,
} from '#shared/utils/feedback'

describe('validateFeedbackInput', () => {
  it('refuses an empty submission', () => {
    expect(validateFeedbackInput({
      rating: null,
      message: '   ',
      imageCount: 0,
    })).toMatchObject({
      ok: false,
      code: FEEDBACK_ERROR_CODES.empty,
      field: 'rating',
    })
  })

  it('refuses screenshots without a message or a rating', () => {
    expect(validateFeedbackInput({
      rating: null,
      message: '',
      imageCount: 2,
    })).toMatchObject({
      ok: false,
      code: FEEDBACK_ERROR_CODES.imagesNeedMessage,
      field: 'message',
    })
  })

  it.each([1, 2])('needs a message for %i stars', (rating) => {
    expect(validateFeedbackInput({
      rating,
      message: '',
      imageCount: 0,
    })).toMatchObject({
      ok: false,
      code: FEEDBACK_ERROR_CODES.messageRequired,
      field: 'message',
    })
  })

  it.each([3, 4, 5])('accepts %i stars alone', (rating) => {
    expect(validateFeedbackInput({
      rating,
      message: '',
      imageCount: 0,
    })).toEqual({ ok: true, dropImages: false })
  })

  it('drops screenshots sent with stars and no message', () => {
    expect(validateFeedbackInput({
      rating: 4,
      message: '',
      imageCount: 3,
    })).toEqual({ ok: true, dropImages: true })
  })

  it('keeps screenshots that come with a message', () => {
    expect(validateFeedbackInput({
      rating: 1,
      message: 'The export button does nothing',
      imageCount: 2,
    })).toEqual({ ok: true, dropImages: false })
  })
})

describe('describeFeedbackRatingChange', () => {
  it('tells first, up, down and same apart', () => {
    expect(describeFeedbackRatingChange(null, 3)).toBe('first')
    expect(describeFeedbackRatingChange(2, 5)).toBe('up')
    expect(describeFeedbackRatingChange(5, 1)).toBe('down')
    expect(describeFeedbackRatingChange(4, 4)).toBe('same')
  })
})

describe('feedback guards and labels', () => {
  it('accepts whole ratings from 1 to 5 only', () => {
    expect(isFeedbackRating(1)).toBe(true)
    expect(isFeedbackRating(5)).toBe(true)
    expect(isFeedbackRating(0)).toBe(false)
    expect(isFeedbackRating(6)).toBe(false)
    expect(isFeedbackRating(2.5)).toBe(false)
    expect(isFeedbackRating('3')).toBe(false)
  })

  it('marks 1 and 2 stars as low', () => {
    expect(isLowFeedbackRating(1)).toBe(true)
    expect(isLowFeedbackRating(2)).toBe(true)
    expect(isLowFeedbackRating(3)).toBe(false)
    expect(isLowFeedbackRating(null)).toBe(false)
  })

  it('knows the web channels and image types', () => {
    expect(isFeedbackWebChannel('help')).toBe(true)
    expect(isFeedbackWebChannel('chat-panel')).toBe(true)
    expect(isFeedbackWebChannel('mcp')).toBe(false)
    expect(isFeedbackWebChannel('chat-tool')).toBe(false)
    expect(isFeedbackImageMediaType('image/webp')).toBe(true)
    expect(isFeedbackImageMediaType('image/gif')).toBe(false)
    expect(isFeedbackImageMediaType('image/svg+xml')).toBe(false)
  })

  it('formats ratings and the image size limit', () => {
    expect(formatFeedbackRating(2)).toBe('2 of 5: Poor')
    expect(formatFeedbackRating(5)).toBe('5 of 5: Great')
    expect(formatFeedbackImageMaxSize()).toBe('3 MB')
  })
})

describe('describeFeedbackEmailError', () => {
  it('explains a suppressed recipient', () => {
    expect(describeFeedbackEmailError('E_RECIPIENT_SUPPRESSED'))
      .toContain('suppression list')
  })

  it('explains limits, senders and missing setup', () => {
    expect(describeFeedbackEmailError('E_DAILY_LIMIT_EXCEEDED'))
      .toContain('tomorrow')
    expect(describeFeedbackEmailError('E_SENDER_NOT_ALLOWED'))
      .toContain('sender address (E_SENDER_NOT_ALLOWED)')
    expect(describeFeedbackEmailError('E_EMAIL_NOT_CONFIGURED'))
      .toContain('not set up')
  })

  it('names an unknown code and handles no code', () => {
    expect(describeFeedbackEmailError('E_SOMETHING'))
      .toBe('The email service refused the message (E_SOMETHING).')
    expect(describeFeedbackEmailError(null)).toContain('without a reason')
  })
})
