(() => {
  'use strict';
  const female = {}, male = {};
  const playing = new Map();
  let enabled = true;
  let context;
  let unlocking;
  let nextStart = 0;
  let generation = 0;
  let previewGeneration = 0;
  let cancelPreview;

  async function loadClips() {
    // On the web both scripts are deferred. The standalone trainer embeds
    // them later in the document, so read the globals only after a gesture.
    if (!window.OneHandsEnglish || !window.OneHandsEnglishMale) await window.FeatureAssets?.load('voice');
    await Promise.all([decode(female, window.OneHandsEnglish), decode(male, window.OneHandsEnglishMale)]);
  }

  async function decode(bank, clips) {
    if (bank.buffer || !clips) return;
    bank.clips = clips;
    if (!bank.loading) {
      const bytes = Uint8Array.from(atob(bank.clips.audio), char => char.charCodeAt(0));
      bank.loading = context.decodeAudioData(bytes.buffer);
    }
    try { bank.buffer = await bank.loading; }
    catch { bank.loading = null; }
  }

  // A restored tab can need a real gesture before the browser will resume audio.
  async function unlock() {
    if (!enabled || document.hidden) return false;
    if (female.buffer && male.buffer && context.state === 'running') return true;
    if (unlocking) return unlocking;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return false;
      if (!context) context = new Audio();
      const resume = context.state === 'running' ? Promise.resolve() : context.resume();
      let timeout;
      unlocking = Promise.race([
        Promise.all([resume, loadClips()])
          .then(() => context.state === 'running' && Boolean(female.buffer || male.buffer)),
        new Promise(resolve => { timeout = setTimeout(() => resolve(false), 900); })
      ]).catch(() => false).finally(() => { clearTimeout(timeout); unlocking = null; });
      return await unlocking;
    } catch { return false; }
  }

  function stopPreview() {
    previewGeneration++;
    cancelPreview?.();
  }

  function stop() {
    generation++;
    stopPreview();
    for (const cancel of playing.values()) cancel();
    nextStart = 0;
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    if (!enabled) stop();
  }

  async function play(event, {voice = 'female', readyOnly = false} = {}) {
    const move = event.action;
    const wager = move === 'call' || move === 'bet' || move === 'raise';
    const word = wager && event.stack === 0 ? 'allIn' : move;
    const bank = voice === 'male' ? male : female;
    if (!enabled || document.hidden || !context) return false;
    stopPreview();
    const token = generation;
    if (!bank.buffer || context.state !== 'running') {
      if (readyOnly || !unlocking || !await unlocking) return false;
    }
    if (token !== generation || !bank.buffer || !enabled || document.hidden || context.state !== 'running') return false;
    if (!Object.hasOwn(bank.clips.cues, word)) return false;
    return speak(bank, word, false);
  }

  // Called directly from a preview button. A new sample supersedes an
  // earlier sample but never interrupts or reserves time ahead of gameplay.
  async function preview(voice) {
    stopPreview();
    const token = previewGeneration;
    const bank = voice === 'male' ? male : female;
    if (playing.size || !await unlock()) return false;
    if (token !== previewGeneration || playing.size || !bank.buffer || document.hidden) return false;
    return speak(bank, 'raise', true);
  }

  function speak(bank, word, sample) {
    // Reserve separate slots on the audio clock if the player responds immediately.
    const [offset, duration] = bank.clips.cues[word];
    const when = sample ? context.currentTime : Math.max(context.currentTime, nextStart);
    return new Promise(resolve => {
      let source, watchdog;
      function finish(completed) {
        if (!source || !playing.delete(source)) return;
        if (sample) cancelPreview = null;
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
        source.buffer = bank.buffer;
        source.connect(context.destination);
        playing.set(source, () => finish(false));
        source.onended = () => finish(true);
        source.start(when, offset, duration);
        if (sample) cancelPreview = playing.get(source);
        else nextStart = when + duration + 0.06;
        // A disconnected device must not hold the next computer action indefinitely.
        watchdog = setTimeout(() => finish(false), (when - context.currentTime + duration) * 1000 + 650);
      } catch {
        finish(false);
        resolve(false);
      }
    });
  }

  window.ActionVoice = Object.freeze({unlock, play, preview, stopPreview, setEnabled, stop, get enabled() { return enabled; }});
})();
