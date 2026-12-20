(() => {
  'use strict';

  const sounds = {
    fold: { length: 0.24, slides: [[0, 0.15, 0.65], [0.075, 0.15, 0.85]] },
    check: { length: 0.21, knocks: [[0, 1], [0.105, 0.78]] },
    animatedCheck: { length: 0.31, knocks: [[0, 1], [0.195, 0.78]] },
    call: { length: 0.13, chips: [[0, 1, 1]] },
    bet: { length: 0.18, chips: [[0, 0.9, 0.87], [0.067, 1, 1.06]] },
    raise: { length: 0.25, chips: [[0, 0.86, 0.83], [0.058, 0.82, 1.07], [0.145, 1, 1.16]] },
    allIn: { length: 0.39, slides: [[0, 0.25, 0.6]], chips: [
      [0.045, 0.77, 0.8], [0.085, 0.73, 0.97], [0.13, 0.7, 1.11],
      [0.166, 0.82, 0.89], [0.216, 0.78, 1.12], [0.283, 1, 1]
    ] }
  };

  let enabled = true;
  let context;
  let resuming;
  let source;
  let generation = 0;
  const buffers = new Map();

  // Generate each effect once. Independent deterministic noise keeps audio out of the shuffle RNG.
  function bufferFor(kind) {
    if (buffers.has(kind)) return buffers.get(kind);
    const sound = sounds[kind];
    const rate = context.sampleRate;
    const buffer = context.createBuffer(1, Math.ceil(rate * sound.length), rate);
    const samples = buffer.getChannelData(0);
    let seed = 723493;
    function noise() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2147483648 - 1;
    }
    function mix(start, duration, sample) {
      const offset = Math.round(start * rate);
      const frames = Math.min(samples.length - offset, Math.ceil(duration * rate));
      for (let i = 0; i < frames; i++) samples[offset + i] += sample(i / rate);
    }
    const wave = (hz, t) => Math.sin(2 * Math.PI * hz * t);
    for (const [at, duration, level] of sound.slides || []) {
      let body = 0, edge = 0;
      mix(at, duration, t => {
        // Two bands of short-grain noise form the card brushing across the felt.
        const white = noise();
        body += 0.19 * (white - body);
        edge += 0.68 * (white - edge);
        const envelope = Math.sin(Math.PI * t / duration) ** 1.6;
        return level * 0.76 * envelope * (edge - body);
      });
    }
    for (const [at, level] of sound.knocks || []) {
      mix(at, 0.1, t => level * Math.min(t / 0.0015, 1) * (
        0.39 * wave(228, t) * Math.exp(-t / 0.024) +
        0.26 * wave(518, t) * Math.exp(-t / 0.013) +
        0.12 * noise() * Math.exp(-t / 0.005)
      ));
    }
    for (const [at, level, pitch] of sound.chips || []) {
      mix(at, 0.095, t => level * Math.min(t / 0.0009, 1) * (
        0.30 * wave(1130 * pitch, t) * Math.exp(-t / 0.016) +
        0.17 * wave(2340 * pitch, t) * Math.exp(-t / 0.011) +
        0.18 * wave(405 * pitch, t) * Math.exp(-t / 0.012) +
        0.20 * noise() * Math.exp(-t / 0.005)
      ));
    }
    buffers.set(kind, buffer);
    return buffer;
  }

  function stop() {
    generation++;
    if (source) {
      try { source.stop(); } catch { /* It may already have ended. */ }
      source = null;
    }
  }

  // Called in a real pointer/keyboard gesture to satisfy mobile autoplay rules.
  async function unlock() {
    if (!enabled || document.hidden) return false;
    try {
      if (!context) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return false;
        context = new Audio();
      }
      if (context.state === 'running') return true;
      if (!resuming) {
        resuming = context.resume().then(() => context.state === 'running').catch(() => false)
          .finally(() => { resuming = null; });
      }
      return await resuming;
    } catch { return false; }
  }

  async function play(event) {
    if (!enabled || document.hidden || !context || !event) return false;
    const action = event.action;
    if (!Object.hasOwn(sounds, action)) return false;
    const allIn = ['call', 'bet', 'raise'].includes(action) && (event.stack === 0 || event.allIn === true);
    const acting = globalThis.TableMode?.is3D() && event.seat > 0 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const kind = allIn ? 'allIn' : acting && action === 'check' ? 'animatedCheck' : action;
    stop();
    const current = generation;
    try {
      if (context.state !== 'running') {
        const requestedAt = performance.now();
        if (!resuming || !await resuming || performance.now() - requestedAt > 250) return false;
      }
      if (generation !== current || !enabled || document.hidden) return false;
      const next = context.createBufferSource();
      next.buffer = bufferFor(kind);
      // Keep felt, chips and taps below the spoken action.
      const gain = context.createGain();
      gain.gain.value = .36;
      next.connect(gain).connect(context.destination);
      next.onended = () => {
        next.disconnect();
        if (source === next) source = null;
      };
      source = next;
      const contact = acting ? globalThis.PlayerTheatre?.impact[action] ?? 0 : 0;
      next.start(context.currentTime + contact / 1000);
      return true;
    } catch { return false; }
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    if (!enabled) stop();
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', stop);
  window.ActionAudio = Object.freeze({ unlock, setEnabled, play, stop });
})();
