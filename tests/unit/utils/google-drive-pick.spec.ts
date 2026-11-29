import { describe, expect, it } from 'vitest'
import {
  GOOGLE_DRIVE_PICK_RETURN_PATH_MAX,
  isGoogleDrivePickId,
  isGoogleDrivePickReturnPath,
  isSafariWebKitUserAgent,
  readGoogleDrivePickReturn,
  resolveGooglePickerMode,
} from '#shared/utils/google-drive-pick'

const PICK_ID = 'a'.repeat(43)
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15'
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
  + 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const MAC_EDGE = `${MAC_CHROME} Edg/142.0.0.0`
const MAC_FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) '
  + 'Gecko/20100101 Firefox/145.0'
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) '
  + 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile '
  + 'Safari/537.36'
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0 Mobile/15E148 '
  + 'Safari/604.1'

describe('google-drive-pick', () => {
  describe('isGoogleDrivePickReturnPath', () => {
    it.each([
      '/chats/new',
      '/chats/abc123',
      '/chats/connectors',
      '/chats/projects/p_1-2',
    ])('accepts the chat path %s', (path) => {
      expect(isGoogleDrivePickReturnPath(path)).toBe(true)
    })

    it.each([
      '',
      '/chats',
      '/chats/',
      '//evil.example/chats/new',
      'https://evil.example/chats/new',
      '/chats/new?x=1',
      '/chats/new#top',
      '/chats/../profile',
      '/chats//new',
      '/chats\\new',
      '/profile/keys',
      '/chats/new/',
      'javascript:alert(1)',
    ])('refuses %s', (path) => {
      expect(isGoogleDrivePickReturnPath(path)).toBe(false)
    })

    it('refuses a path over the length cap', () => {
      const path = `/chats/${'a'.repeat(GOOGLE_DRIVE_PICK_RETURN_PATH_MAX)}`

      expect(isGoogleDrivePickReturnPath(path)).toBe(false)
    })

    it('refuses anything that is not a string', () => {
      expect(isGoogleDrivePickReturnPath(['/chats/new'])).toBe(false)
      expect(isGoogleDrivePickReturnPath(null)).toBe(false)
    })
  })

  describe('readGoogleDrivePickReturn', () => {
    it('reads a pick id', () => {
      expect(readGoogleDrivePickReturn(PICK_ID))
        .toEqual({ kind: 'picked', pickId: PICK_ID })
      expect(isGoogleDrivePickId(PICK_ID)).toBe(true)
    })

    it.each(['canceled', 'other-account', 'error'] as const)(
      'reads the outcome %s',
      (outcome) => {
        expect(readGoogleDrivePickReturn(outcome)).toEqual({ kind: outcome })
      },
    )

    it.each(['', 'short', `${PICK_ID}x`, 'a'.repeat(42) + '!', 42])(
      'ignores %s',
      (value) => {
        expect(readGoogleDrivePickReturn(value)).toBeNull()
      },
    )
  })

  describe('resolveGooglePickerMode', () => {
    it('keeps a forced mode whatever the browser', () => {
      expect(resolveGooglePickerMode('iframe', {
        userAgent: MAC_SAFARI,
        isIosDevice: true,
      })).toBe('iframe')
      expect(resolveGooglePickerMode('redirect', {
        userAgent: MAC_CHROME,
        isIosDevice: false,
      })).toBe('redirect')
    })

    it.each(['auto', undefined, '', 'popup'])(
      'resolves %s from the browser',
      (configured) => {
        expect(resolveGooglePickerMode(configured, {
          userAgent: MAC_SAFARI,
          isIosDevice: false,
        })).toBe('redirect')
        expect(resolveGooglePickerMode(configured, {
          userAgent: MAC_CHROME,
          isIosDevice: false,
        })).toBe('iframe')
      },
    )

    it('uses the redirect Picker in every iOS browser', () => {
      expect(resolveGooglePickerMode('auto', {
        userAgent: IPHONE_CHROME,
        isIosDevice: true,
      })).toBe('redirect')
    })

    it.each([MAC_CHROME, MAC_EDGE, MAC_FIREFOX, ANDROID_CHROME])(
      'keeps the frame Picker outside Safari: %s',
      (userAgent) => {
        expect(isSafariWebKitUserAgent(userAgent)).toBe(false)
        expect(resolveGooglePickerMode('auto', {
          userAgent,
          isIosDevice: false,
        })).toBe('iframe')
      },
    )

    it('recognizes Safari on macOS', () => {
      expect(isSafariWebKitUserAgent(MAC_SAFARI)).toBe(true)
    })
  })
})
