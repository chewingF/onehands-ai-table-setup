(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const dialog = byId('hand-replay');
  const table = byId('replay-table');
  const reveal = byId('replay-reveal');
  const timeline = byId('replay-position');
  const count = byId('replay-count');
  const status = byId('replay-status');
  const street = byId('replay-street');
  const settlement = byId('replay-settlement');
  const toggle = byId('replay-toggle');
  const pots = byId('replay-pots');
  const previous = byId('replay-previous');
  const play = byId('replay-play');
  const next = byId('replay-next');
  const streets = {preflop:'翻前', flop:'翻牌', turn:'转牌', river:'河牌'};
  let playback;
  let timer;

  function updateTransport() {
    const {position, frames, playing} = playback;
    const last = position === frames.length - 1;
    previous.disabled = position === 0;
    next.disabled = last;
    play.textContent = playing ? '暂停' : last ? '重播' : '播放';
  }

  function pause() {
    clearTimeout(timer);
    timer = undefined;
    if (!playback) return;
    playback.playing = false;
    updateTransport();
  }

  function finishFrame() {
    ChipMotion.finish(table);
    HandMotion.finish(table);
  }

  function render(animate = false) {
    const {position, frames, handId} = playback;
    const {state, kind, event, events} = frames[position];
    const amounts = HandPreferences.amounts(state.config);
    const result = PayoutView.describe(state, amounts.format);
    const actionEvent = event?.seat != null ? event : null;
    const label = result?.title ?? (kind === 'opening' ? '发出底牌' : kind === 'deal' ? '发出公共牌' :
      state.seats[event.seat].name + ' · ' + amounts.formatEvent(event));
    const stage = result ? '结算' : streets[state.street];
    street.textContent = stage;
    status.textContent = label;
    status.scrollTop = 0;
    toggle.hidden = !result;
    if (!result) toggle.setAttribute('aria-expanded', 'false');
    settlement.hidden = !result;
    if (result) {
      PayoutView.renderPots(pots, state, result, amounts.format);
      pots.scrollTop = 0;
    }
    dialog.querySelector('.replay-overview').scrollTop = 0;

    timeline.max = frames.length;
    timeline.value = position + 1;
    count.textContent = (position + 1) + ' / ' + frames.length;
    timeline.setAttribute('aria-valuetext', '第 ' + (position + 1) + ' 步，共 ' + frames.length + ' 步，' + stage + '，' + label);
    updateTransport();
    const motion = animate ? {
      previousState:frames[position - 1].state,
      events,
      onRevealComplete:() => ChipMotion.revealComplete(table)
    } : {};
    if (TableMode.is3D()) {
      motion.publicHistory = frames.slice(0, position + 1).flatMap(frame => frame.events);
      motion.tells = PlayerMind.project(playback.saved, state, motion.publicHistory);
      if (animate) motion.rechecks = PlayerMind.rechecks(playback.saved, state, motion.publicHistory);
    }
    return TableView.render(table, state, {...motion, handId, actionEvent, amounts, resultInfo:result, readOnly:true});
  }

  function seek(position) {
    pause();
    playback.position = position;
    render();
  }

  function advance() {
    if (!playback?.playing || !dialog.open || document.hidden) return;
    playback.position++;
    const duration = render(true);
    if (playback.position === playback.frames.length - 1) pause();
    else timer = setTimeout(advance, Math.max(1000, duration + 400));
  }

  function togglePlayback() {
    if (playback.playing) return pause();
    if (playback.position === playback.frames.length - 1) seek(0);
    playback.playing = true;
    updateTransport();
    timer = setTimeout(advance, 500);
  }

  function close() {
    if (!playback) return;
    pause();
    playback = undefined;
    finishFrame();
    TableCard3D.finish(table);
    TableView.release(table);
    table.replaceChildren();
    pots.replaceChildren();
    if (dialog.open) dialog.close();
  }

  function open(hand) {
    const saved = Hand.record(hand);
    const {handId, frames} = Hand.replay(saved);
    const {seatCount, smallBlind, bigBlind} = frames[0].state.config;
    playback = {saved, handId, concealed:frames, frames, position:0, playing:false};
    reveal.checked = false;
    byId('replay-meta').textContent = seatCount + ' 人桌 · 盲注 ' + smallBlind + ' / ' + bigBlind + ' 筹码';
    dialog.showModal();
    dialog.scrollTop = 0;
    render();
  }

  byId('close-replay').addEventListener('click', close);
  dialog.addEventListener('cancel', event => {event.preventDefault();close();});
  dialog.addEventListener('close', () => {if (!dialog.open) close();});
  previous.addEventListener('click', () => seek(playback.position - 1));
  next.addEventListener('click', () => seek(playback.position + 1));
  play.addEventListener('click', togglePlayback);
  timeline.addEventListener('input', () => seek(timeline.valueAsNumber - 1));
  reveal.addEventListener('change', () => {
    if (reveal.checked) playback.revealed ??= Hand.replay(playback.saved, {showAiCards:true}).frames;
    playback.frames = reveal.checked ? playback.revealed : playback.concealed;
    seek(playback.position);
  });
  HandPreferences.subscribe((current, last) => {
    if (dialog.open && current.amountUnit !== last.amountUnit) render();
  });
  function pausePresentation() {
    if (!dialog.open) return;
    pause();
    finishFrame();
  }

  window.addEventListener('pagehide', pausePresentation);
  window.addEventListener('pageshow', event => {if (event.persisted && dialog.open) render();});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pausePresentation();
    else if (dialog.open) render();
  });

  window.HandReplayView = {open, close};
})();
