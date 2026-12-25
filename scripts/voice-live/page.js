/* eslint-disable */
/** Runs in the browser page: one session per voice, one recording per line. */
window.recordVoice = async ({ voice, lines = [], hangUp = false }) => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const ctx = new AudioContext()
  await ctx.resume()
  const mic = ctx.createMediaStreamDestination()
  const hum = ctx.createOscillator()
  const humGain = ctx.createGain()
  humGain.gain.value = 0.00005
  hum.connect(humGain).connect(mic)
  hum.start()
  const pc = new RTCPeerConnection()
  const dc = pc.createDataChannel('oai-events')
  const events = []
  const out = { voice, clips: [], errors: [] }
  let analyser = null
  let stream = null
  let usage = null
  let started = false
  let closed = false
  let text = ''
  dc.onmessage = (message) => {
    const event = JSON.parse(message.data)
    events.push(event.type)
    if (event.type === 'session.started') started = true
    if (event.type === 'session.closed') { closed = true; usage = event.usage ?? usage }
    if (event.type === 'session.usage.updated') usage = event.usage
    if (event.type === 'session.output_transcript.delta') text += event.delta ?? event.text ?? ''
    if (event.type === 'error') out.errors.push(event.error?.code ?? 'unknown')
  }
  pc.ontrack = (event) => {
    stream = event.streams[0] ?? new MediaStream([event.track])
    const sink = new Audio(); sink.muted = true; sink.srcObject = stream; sink.play().catch(() => {})
    analyser = ctx.createAnalyser(); analyser.fftSize = 2048
    ctx.createMediaStreamSource(stream).connect(analyser)
  }
  const level = () => {
    if (!analyser) return -120
    const data = new Float32Array(2048)
    analyser.getFloatTimeDomainData(data)
    let sum = 0
    for (const value of data) sum += value * value
    return sum ? 10 * Math.log10(sum / data.length) : -120
  }
  const until = async (check, ms) => {
    const end = performance.now() + ms
    while (performance.now() < end) { if (check()) return true; await wait(40) }
    return false
  }
  pc.addTrack(mic.stream.getAudioTracks()[0], mic.stream)
  await pc.setLocalDescription(await pc.createOffer())
  await until(() => pc.iceGatheringState === 'complete', 3000)
  const response = await fetch('/api/v1/voice-chat/calls', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatSlug: null, sampleVoice: voice, transport: { type: 'webrtc', sdp: pc.localDescription.sdp } }),
  })
  const call = await response.json()
  if (!response.ok) { pc.close(); return { ...out, errors: [`start ${response.status} ${call?.data?.code ?? ''}`] } }
  out.usedVoice = call.call.voice
  try {
    await pc.setRemoteDescription({ type: 'answer', sdp: call.transport.sdp })
    if (!await until(() => started && analyser, 12000)) throw new Error('not started')
    for (const line of lines) {
      text = ''
      const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 })
      const chunks = []
      recorder.ondataavailable = event => chunks.push(event.data)
      recorder.start()
      dc.send(JSON.stringify({ type: 'session.instructions.append', event_id: `line_${line.name}`, delegation_id: null, content: `Immediately say the following line exactly and in full, and nothing else: ${line.text}` }))
      const spoke = await until(() => level() > -45, 7000)
      let quietFrom = performance.now()
      await until(() => { if (level() > -50) quietFrom = performance.now(); return performance.now() - quietFrom > 900 }, 20000)
      await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop() })
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
      let binary = ''
      for (let index = 0; index < bytes.length; index += 32768) binary += String.fromCharCode(...bytes.subarray(index, index + 32768))
      out.clips.push({ name: line.name, spoke, transcript: text.trim(), audio: btoa(binary) })
    }
    if (hangUp) {
      const eventsBefore = events.length
      const from = performance.now()
      const result = await fetch(`/api/v1/voice-chat/calls/${call.call.id}/end`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ activeSeconds: 0, standbySeconds: 0, reason: 'page-closed' }),
      })
      const ended = await until(() => closed || dc.readyState !== 'open' || ['closed', 'failed', 'disconnected'].includes(pc.connectionState), 20000)
      out.hangUp = {
        status: result.status,
        ended,
        afterMs: Math.round(performance.now() - from),
        sessionClosedEvent: closed,
        channel: dc.readyState,
        connection: pc.connectionState,
        eventsAfter: events.slice(eventsBefore),
      }
    }
  } catch (exception) { out.errors.push(String(exception)) }
  if (dc.readyState === 'open') { dc.send(JSON.stringify({ type: 'session.close' })); await until(() => closed, 3000) }
  await fetch(`/api/v1/voice-chat/calls/${call.call.id}/end`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ activeSeconds: usage?.active_seconds ?? 0, standbySeconds: usage?.paused_seconds ?? 0, reason: 'hangup' }),
  })
  pc.close(); await ctx.close()
  out.activeSeconds = usage?.active_seconds ?? null
  out.eventTypes = [...new Set(events)]
  return out
}
