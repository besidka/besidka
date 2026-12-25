/* eslint-disable */
/** Runs before the app: a scripted microphone and a log of the call. */
(() => {
  const log = []
  const clips = {}
  const at = () => Math.round(performance.now())
  let context = null
  let microphone = null
  let voiceAnalyser = null
  let isVoice = false
  let lastVoiceAt = 0
  window.__voice = {
    log,
    lastVoiceAt: () => lastVoiceAt,
    isVoice: () => isVoice,
    async load(name, base64) { clips[name] = Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer },
    async say(name) {
      const buffer = await context.decodeAudioData(clips[name].slice(0))
      const data = buffer.getChannelData(0)
      const size = Math.round(buffer.sampleRate / 50)
      let first = null
      let last = 0
      for (let index = 0; index + size <= data.length; index += size) {
        let sum = 0
        for (let offset = index; offset < index + size; offset++) sum += data[offset] ** 2
        if (Math.sqrt(sum / size) > 0.006) { first ??= index; last = index + size }
      }
      const from = Math.max(0, (first ?? 0) / buffer.sampleRate - 0.05)
      const seconds = last / buffer.sampleRate - from
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(microphone)
      source.start(0, from, seconds + 0.05)
      log.push({ at: at(), type: 'say', name })
      await new Promise(resolve => setTimeout(resolve, seconds * 1000))
      log.push({ at: at(), type: 'said', name })
    },
  }
  const NativeContext = window.AudioContext
  const nativeStart = OscillatorNode.prototype.start
  OscillatorNode.prototype.start = function (when) {
    log.push({ at: at() + Math.max(0, Math.round(((when ?? 0) - this.context.currentTime) * 1000)), type: 'heard-sound' })
    return nativeStart.apply(this, arguments)
  }
  navigator.mediaDevices.getUserMedia = async () => {
    context ??= new NativeContext()
    await context.resume()
    microphone = context.createMediaStreamDestination()
    const hum = context.createOscillator()
    const humGain = context.createGain()
    humGain.gain.value = 0.00005
    hum.connect(humGain).connect(microphone)
    nativeStart.call(hum)
    log.push({ at: at(), type: 'microphone' })
    return microphone.stream
  }
  const NativePeer = window.RTCPeerConnection
  window.RTCPeerConnection = class extends NativePeer {
    constructor(...args) {
      super(...args)
      this.addEventListener('connectionstatechange', () => log.push({ at: at(), type: `peer-${this.connectionState}` }))
      this.addEventListener('track', (event) => {
        voiceAnalyser = context.createAnalyser()
        voiceAnalyser.fftSize = 1024
        context.createMediaStreamSource(event.streams[0] ?? new MediaStream([event.track])).connect(voiceAnalyser)
      })
    }
    createDataChannel(...args) {
      const channel = super.createDataChannel(...args)
      const nativeSend = channel.send.bind(channel)
      channel.send = (data) => {
        const event = JSON.parse(data)
        log.push({ at: at(), type: `> ${event.type}`, text: String(event.content ?? '').slice(0, 300) })
        nativeSend(data)
      }
      channel.addEventListener('message', (message) => {
        const event = JSON.parse(message.data)
        log.push({ at: at(), type: event.type, text: event.delta ?? event.text, start: event.start_ms, end: event.end_ms, usage: event.usage, code: event.error?.code })
      })
      return channel
    }
  }
  setInterval(() => {
    if (!voiceAnalyser) return
    const data = new Float32Array(1024)
    voiceAnalyser.getFloatTimeDomainData(data)
    let sum = 0
    for (const value of data) sum += value * value
    const loud = Math.sqrt(sum / data.length) > 0.006
    if (loud) lastVoiceAt = performance.now()
    if (loud && !isVoice) { isVoice = true; log.push({ at: at(), type: 'voice-start' }) }
    if (!loud && isVoice && performance.now() - lastVoiceAt > 700) { isVoice = false; log.push({ at: Math.round(lastVoiceAt), type: 'voice-end' }) }
  }, 20)
  let label = ''
  let replyLength = 0
  new MutationObserver(() => {
    const next = document.querySelector('[data-testid="voice-call-label"]')?.textContent?.trim() ?? ''
    const reply = [...document.querySelectorAll('[data-role="assistant"], [data-testid="chat-message-assistant"], .chat-start')].at(-1)?.textContent?.trim().length ?? 0
    if (replyLength === 0 && reply > 0) log.push({ at: at(), type: 'reply-visible' })
    if (reply < replyLength) log.push({ at: at(), type: 'reply-replaced' })
    replyLength = reply
    if (next !== label) { label = next; log.push({ at: at(), type: 'label', text: next }) }
  }).observe(document, { subtree: true, childList: true, characterData: true })
})()
