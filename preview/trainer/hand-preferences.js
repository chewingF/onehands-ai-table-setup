(() => {
  'use strict';

  const storageKey = 'onehands.table.hand-preferences';
  const defaults = Object.freeze({
    followCamera:true, tableEffects:true, allowSplit:false, keepOpenStack:true, allowClose:true, amountUnit:'bb', faceStyle:'closeup', openPose:'upright',
    autoOpenHand:false, showAiStyle:false, showAiCards:false
  });
  const keys = Object.keys(defaults);
  const dialog = document.getElementById('hand-preference-dialog');
  const opener = document.getElementById('hand-preferences');
  const inputs = dialog.querySelectorAll('.hand-preference-options [name]');
  const listeners = new Set();
  let settings = read();

  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      const toggle = key => typeof saved?.[key] === 'boolean' ? saved[key] : defaults[key];
      return Object.freeze({
        followCamera:toggle('followCamera'), tableEffects:toggle('tableEffects'), allowSplit:defaults.allowSplit, keepOpenStack:toggle('keepOpenStack'), allowClose:defaults.allowClose,
        amountUnit:saved?.amountUnit === 'chips' ? 'chips' : defaults.amountUnit,
        faceStyle:saved?.faceStyle === 'real' ? 'real' : defaults.faceStyle,
        openPose:saved?.openPose === 'flat' ? 'flat' : defaults.openPose,
        autoOpenHand:toggle('autoOpenHand'), showAiStyle:toggle('showAiStyle'), showAiCards:toggle('showAiCards')
      });
    } catch {
      return defaults;
    }
  }

  function syncControls() {
    for (const input of inputs) {
      if (input.type === 'checkbox') input.checked = settings[input.name];
      else input.value = settings[input.name];
    }
  }

  function update(next) {
    if (keys.every(key => next[key] === settings[key])) return;
    const previous = settings;
    settings = next;
    syncControls();
    listeners.forEach(listener => listener(settings, previous));
  }

  syncControls();
  for (const input of inputs) {
    input.addEventListener('change', () => {
      const next = Object.freeze({...settings, [input.name]:input.type === 'checkbox' ? input.checked : input.value});
      try { localStorage.setItem(storageKey, JSON.stringify(next)); }
      catch { /* Keep the choice for this page if storage is unavailable. */ }
      update(next);
    });
  }
  opener.addEventListener('click', () => { if (!dialog.open) dialog.showModal(); });
  window.addEventListener('hashchange', () => {
    if (dialog.open && !location.hash.startsWith('#table')) dialog.close();
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) update(read());
  });

  function amounts({bigBlind = 1} = {}) {
    const chips = settings.amountUnit === 'chips';
    const unit = chips ? '筹码' : 'BB';
    function value(bb) {
      if (!chips) return bb;
      const scaled = bb * bigBlind;
      // Remove floating-point noise for saved tables with decimal blinds.
      return Number.isInteger(scaled) ? scaled : Number(scaled.toPrecision(15));
    }
    const format = bb => value(bb) + ' ' + unit;
    function toBB(display) {
      if (!chips) return display;
      const bb = display / bigBlind;
      const halfStep = Math.round(bb * 2) / 2;
      return value(halfStep) === display ? halfStep : bb;
    }
    const formatEvent = event => chips ?
      event.text.replace(/ (\d+(?:\.\d+)?) BB$/, (_, bb) => ' ' + format(Number(bb))) : event.text;
    return {unit, value, format, toBB, formatEvent};
  }

  window.HandPreferences = Object.freeze({
    current: () => settings,
    setFreeMode(free) {
      for (const row of dialog.querySelectorAll('[data-free-only]')) row.hidden = !free;
    },
    amounts,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  });
})();
