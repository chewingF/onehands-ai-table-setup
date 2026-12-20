(() => {
  'use strict';
  const playing = new Map();
  let enabled = true;
  let context;
  let clips;
  let loading;
  let unlocking;
  let nextStart = 0;
  let generation = 0;

  function loadClips() {
    if (loading) return loading;
    loading = Promise.resolve().then(async () => {
      if (!window.OneHandsEnglish) await window.FeatureAssets?.load('voice');
      const data = window.OneHandsEnglish;
      if (!data) throw new Error('English action audio failed to load');
      const bytes = Uint8Array.from(atob(data.audio), char => char.charCodeAt(0));
      clips = {buffer: await context.decodeAudioData(bytes.buffer), cues: data.cues};
    }).catch(error => {
      loading = null;
      throw error;
    });
    return loading;
  }

  // A restored tab can need a real gesture before the browser will resume audio.
  async function unlock() {
    if (!enabled || document.hidden) return false;
    if (clips && context.state === 'running') return true;
    if (unlocking) return unlocking;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return false;
      if (!context) context = new Audio();
      // Resume in the input gesture before loading the optional clip data.
      const resume = context.state === 'running' ? Promise.resolve() : context.resume();
      let timeout;
      unlocking = Promise.race([
        Promise.all([resume, loadClips()]).then(() => context.state === 'running'),
        new Promise(resolve => { timeout = setTimeout(() => resolve(false), 900); })
      ]).catch(() => false).finally(() => { clearTimeout(timeout); unlocking = null; });
      return await unlocking;
    } catch { return false; }
  }

  function stop() {
    generation++;
    for (const cancel of playing.values()) cancel();
    nextStart = 0;
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    if (!enabled) stop();
  }

  async function play(event, {isCurrent} = {}) {
    const move = event.action;
    const wager = move === 'call' || move === 'bet' || move === 'raise';
    const word = wager && event.stack === 0 ? 'allIn' : move;
    if (!enabled || document.hidden || !context) return false;
    const token = generation;
    if (!clips || context.state !== 'running') {
      if (!unlocking || !await unlocking) return false;
    }
    if (token !== generation || !enabled || document.hidden || context.state !== 'running' ||
        !Object.hasOwn(clips.cues, word)) return false;

    // Reserve separate slots on the audio clock if the player responds immediately.
    const [offset, duration] = clips.cues[word];
    const when = Math.max(context.currentTime, nextStart);
    // Fast Classic actions keep the soundtrack in sync by omitting queued
    // words or a cue which became stale while the audio device was unlocking.
    if (isCurrent && (!isCurrent() || when > context.currentTime)) return false;
    return new Promise(resolve => {
      let source, watchdog;
      function finish(completed) {
        if (!source || !playing.delete(source)) return;
        clearTimeout(watchdog);
        source.onended = null;
        if (!completed) {
          try { source.stop(); } catch { /* The audio device may have closed. */ }
        }
        source.disconnect();
        resolve(completed);
      }
      try {
        source = context.createBufferSource();
        source.buffer = clips.buffer;
        source.connect(context.destination);
        playing.set(source, () => finish(false));
        source.onended = () => finish(true);
        source.start(when, offset, duration);
        nextStart = when + duration + 0.06;
        // A disconnected device must not hold the next computer action indefinitely.
        watchdog = setTimeout(() => finish(false), (when - context.currentTime + duration) * 1000 + 650);
      } catch {
        finish(false);
        resolve(false);
      }
    });
  }

  window.ActionVoice = Object.freeze({unlock, play, setEnabled, stop});
})();
