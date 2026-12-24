/* eslint-disable */
/**
 * Runs inside the browser page. The microphone is a WebAudio stream: silence,
 * or a scripted phrase. Both sides are metered every ~21 ms and recorded in
 * stereo (caller left, assistant right). All times are ms since `start()`.
 */
(() => {
  const S = { events: [], levels: { mic: [], out: [] }, t0: 0 }
  const now = () => Math.round(performance.now() - S.t0)
  const log = (type, data = {}) => {
    const entry = { t: now(), type, ...data }
    S.events.push(entry)
    window.spikeEvent?.(entry)
  }

  const b64 = (bytes) => {
    let out = ''
    for (let i = 0; i < bytes.length; i += 32768) {
      out += String.fromCharCode(...bytes.subarray(i, i + 32768))
    }
    return btoa(out)
  }
  const fromB64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

  const meter = (ctx, node, key) => {
    const sp = ctx.createScriptProcessor(1024, 1, 1)
    sp.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0)
      let sum = 0
      for (let i = 0; i < d.length; i++) sum += d[i] * d[i]
      const db = sum ? 10 * Math.log10(sum / d.length) : -120
      S.levels[key].push([now(), Math.round(db)])
      if (key === 'out') track(db)
    }
    node.connect(sp)
    sp.connect(ctx.destination)
  }

  // Assistant speech segments: on above -45 dB, off after 700 ms below it.
  let speaking = false
  let lastLoud = -1e9
  const track = (db) => {
    const t = now()
    if (db > -45) {
      if (!speaking) { speaking = true; log('voice.start') }
      lastLoud = t
    } else if (speaking && t - lastLoud > 700) {
      speaking = false
      log('voice.end', { at: lastLoud })
    }
  }

  window.spike = {
    async start(clips) {
      const ctx = new AudioContext({ sampleRate: 48000 })
      await ctx.resume()
      S.ctx = ctx
      S.t0 = performance.now()
      S.clips = {}
      for (const [name, data] of Object.entries(clips)) {
        S.clips[name] = await ctx.decodeAudioData(fromB64(data).buffer)
      }
      S.mic = ctx.createGain()
      S.micOut = ctx.createMediaStreamDestination()
      S.mic.connect(S.micOut)
      S.merge = ctx.createChannelMerger(2)
      S.mic.connect(S.merge, 0, 0)
      const rec = ctx.createMediaStreamDestination()
      rec.channelCount = 2
      S.merge.connect(rec)
      meter(ctx, S.mic, 'mic')
      S.recorder = new MediaRecorder(rec.stream, {
        mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000,
      })
      S.chunks = []
      S.recorder.ondataavailable = e => S.chunks.push(e.data)
      S.recorder.start(1000)
      log('recorder.start')
    },

    async offer(channel) {
      const pc = new RTCPeerConnection()
      S.pc = pc
      pc.onconnectionstatechange = () => log('pc', { state: pc.connectionState })
      pc.ontrack = (e) => {
        if (e.track.kind !== 'audio') return
        const stream = new MediaStream([e.track])
        // Chromium feeds a remote stream to WebAudio only when it also plays.
        S.sink = new Audio()
        S.sink.muted = true
        S.sink.srcObject = stream
        S.sink.play().catch(() => {})
        const src = S.ctx.createMediaStreamSource(stream)
        src.connect(S.merge, 0, 1)
        meter(S.ctx, src, 'out')
        log('track')
      }
      const [micTrack] = S.micOut.stream.getAudioTracks()
      pc.addTrack(micTrack, S.micOut.stream)
      if (channel === 'events') pc.addTransceiver('video', { direction: 'recvonly' })
      const attach = (dc) => {
        dc.onopen = () => log('dc.open', { label: dc.label })
        dc.onclose = () => log('dc.close', { label: dc.label })
        dc.onmessage = onMessage
      }
      const onMessage = async (e) => {
        const text = typeof e.data === 'string'
          ? e.data
          : new TextDecoder().decode(e.data.arrayBuffer ? await e.data.arrayBuffer() : e.data)
        let event
        try { event = JSON.parse(text) } catch { event = { raw: text.slice(0, 300) } }
        log('server', { event })
      }
      S.dc = pc.createDataChannel(channel)
      attach(S.dc)
      // Google's own SDK also listens on a channel that the server opens.
      pc.ondatachannel = (e) => { log('dc.remote', { label: e.channel.label }); attach(e.channel) }
      await pc.setLocalDescription(await pc.createOffer())
      if (pc.iceGatheringState !== 'complete') {
        await Promise.race([
          new Promise((r) => {
            pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r()
          }),
          new Promise(r => setTimeout(r, 4000)),
        ])
      }
      log('offer')
      return pc.localDescription.sdp
    },

    async answer(sdp) {
      await S.pc.setRemoteDescription({ type: 'answer', sdp })
      log('answer')
    },

    send(event) {
      S.dc.send(JSON.stringify(event))
      log('client', { event })
    },

    // Resolves when the phrase has ended; the clip is trimmed, so its end is
    // the end of the caller's speech.
    say(name) {
      return new Promise((resolve) => {
        const node = S.ctx.createBufferSource()
        node.buffer = S.clips[name]
        node.connect(S.mic)
        node.onended = () => { log('say.end', { name }); resolve(now()) }
        log('say.start', { name, ms: Math.round(node.buffer.duration * 1000) })
        node.start()
      })
    },

    state: () => ({ speaking, lastLoud, now: now() }),

    async stop() {
      const stats = await S.pc?.getStats().catch(() => null)
      for (const item of stats?.values() ?? []) {
        if (item.type === 'candidate-pair' && item.nominated) {
          log('stats', { rttMs: Math.round((item.currentRoundTripTime ?? 0) * 1000) })
        }
      }
      S.pc?.close()
      await new Promise((r) => { S.recorder.onstop = r; S.recorder.stop() })
      const bytes = new Uint8Array(await new Blob(S.chunks).arrayBuffer())
      return { events: S.events, levels: S.levels, audio: b64(bytes) }
    },
  }
})()
