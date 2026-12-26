/** Plays one short recording of a voice at a time. */
export function useVoiceSample() {
  const isPlaying = shallowRef<boolean>(false)
  const hasFailed = shallowRef<boolean>(false)
  let sample: HTMLAudioElement | null = null

  function stop(): void {
    sample?.pause()
    sample = null
    isPlaying.value = false
  }

  /** Plays the sample, or stops the one that plays. */
  async function toggle(url: string): Promise<void> {
    if (isPlaying.value) {
      stop()

      return
    }

    const audio = new Audio(url)

    sample = audio
    isPlaying.value = true
    hasFailed.value = false
    audio.addEventListener('ended', stop)

    try {
      await audio.play()
    } catch {
      if (sample === audio) {
        stop()
        hasFailed.value = true
      }
    }
  }

  onBeforeUnmount(stop)

  return { isPlaying, hasFailed, toggle, stop }
}
