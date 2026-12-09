// src/lib/micMixer.js
// Mixer do microfone do criador: o som passa por um controle de volume (WebAudio)
// antes de ir para a live — então o volume/mudo afeta o que os ESPECTADORES ouvem.
// Enquanto ativo, ele assume o lugar do microfone padrão do GetStream.
const AUDIO_TRACK = 1; // TrackType.AUDIO do GetStream (o enum não é exportado na versão instalada)

let snapshot = { active: false, muted: false, volume: 1, level: 0, error: '' };
const listeners = new Set();
let rt = null; // { stream, ctx, gain, analyser, raf }

const set = (patch) => {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
};

export const micMixer = {
  subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
  getSnapshot() { return snapshot; },

  async start(call) {
    if (rt || !call) return;
    set({ error: '' });
    try {
      try { await call.microphone.disable(); } catch { /* ok */ }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const dest = ctx.createMediaStreamDestination();
      src.connect(gain);
      gain.connect(analyser);
      gain.connect(dest);
      gain.gain.value = snapshot.muted ? 0 : snapshot.volume;
      if (call.publish) await call.publish(dest.stream, AUDIO_TRACK);
      else await call.publishAudioStream(dest.stream);

      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i += 1) peak = Math.max(peak, Math.abs(buf[i] - 128));
        const level = Math.min(1, peak / 100);
        if (Math.abs(level - snapshot.level) > 0.03) set({ level });
        rt.raf = requestAnimationFrame(tick);
      };
      rt = { stream, ctx, gain, analyser, raf: 0, dest };
      rt.raf = requestAnimationFrame(tick);
      set({ active: true });
    } catch (e) {
      console.error('[mixer] iniciar:', e);
      set({ error: 'Não foi possível ativar o mixer do microfone.' });
      this.cleanup();
    }
  },

  cleanup() {
    if (!rt) return;
    cancelAnimationFrame(rt.raf);
    rt.stream.getTracks().forEach((t) => t.stop());
    try { rt.ctx.close(); } catch { /* ok */ }
    rt = null;
  },

  async stop(call) {
    if (!rt) return;
    try { await call?.stopPublish?.(AUDIO_TRACK); } catch (e) { console.warn('[mixer] parar:', e?.message); }
    this.cleanup();
    set({ active: false, level: 0 });
    // devolve o microfone normal (se não estava mudo)
    if (!snapshot.muted) { try { await call?.microphone.enable(); } catch { /* ok */ } }
  },

  setVolume(v) {
    set({ volume: v });
    if (rt && !snapshot.muted) rt.gain.gain.value = v;
  },
  toggleMute() {
    const muted = !snapshot.muted;
    set({ muted });
    if (rt) rt.gain.gain.value = muted ? 0 : snapshot.volume;
  },
};
