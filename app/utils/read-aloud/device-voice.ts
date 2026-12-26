/**
 * The voice of the device (Web Speech). Only voices that are installed on
 * the device count: Chrome also lists online voices of Google, and those
 * would send the text away, which the notice says never happens here.
 */

export function isDeviceVoiceSupported(): boolean {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof SpeechSynthesisUtterance !== 'undefined'
}

/** The browser loads the list late, so it is asked for ahead of a press. */
export function warmUpDeviceVoices(): void {
  if (isDeviceVoiceSupported()) {
    window.speechSynthesis.getVoices()
  }
}

/** An iPhone lets a page speak later only after it spoke in a press. */
export function unlockDeviceVoice(): void {
  if (isDeviceVoiceSupported()) {
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(''))
  }
}

/**
 * True when the browser has given its list and none of these languages has
 * an installed voice. An empty list only means that it is not loaded yet.
 */
export function isDeviceVoiceMissing(languages: readonly string[]): boolean {
  if (!isDeviceVoiceSupported()) {
    return true
  }

  return window.speechSynthesis.getVoices().length > 0
    && !languages.some((language) => {
      return findDeviceVoice(language.toLowerCase().split('-')[0]!)
    })
}

export function findDeviceVoice(language: string): SpeechSynthesisVoice | null {
  if (!isDeviceVoiceSupported()) {
    return null
  }

  const candidates = window.speechSynthesis.getVoices().filter((voice) => {
    return voice.localService
      && voice.lang.toLowerCase().split(/[-_]/)[0] === language
  })
  const region = navigator.languages.find((candidate) => {
    return candidate.toLowerCase().startsWith(`${language}-`)
  })?.toLowerCase()

  return candidates.find((voice) => {
    return voice.lang.toLowerCase().replace('_', '-') === region
  })
  ?? candidates.find(voice => voice.default)
  ?? candidates[0]
  ?? null
}

export interface DeviceSpeech {
  voice: SpeechSynthesisVoice
  text: string
  onStart: () => void
  onEnd: () => void
  onError: () => void
}

/** The browser drops an utterance that nothing refers to. */
let currentUtterance: SpeechSynthesisUtterance | null = null

export function speakWithDevice(speech: DeviceSpeech): void {
  const utterance = new SpeechSynthesisUtterance(speech.text)

  utterance.voice = speech.voice
  utterance.lang = speech.voice.lang
  utterance.onstart = () => {
    if (currentUtterance === utterance) {
      speech.onStart()
    }
  }
  utterance.onend = () => {
    if (currentUtterance === utterance) {
      speech.onEnd()
    }
  }
  utterance.onerror = () => {
    if (currentUtterance === utterance) {
      speech.onError()
    }
  }
  currentUtterance = utterance
  window.speechSynthesis.speak(utterance)
}

export function stopDeviceVoice(): void {
  currentUtterance = null

  if (!isDeviceVoiceSupported()) {
    return
  }

  const { speaking, pending, paused } = window.speechSynthesis

  if (speaking || pending || paused) {
    window.speechSynthesis.cancel()
    window.speechSynthesis.resume()
  }
}
