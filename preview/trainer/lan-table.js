(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const table = byId('table');
  const commands = byId('commands');
  const status = byId('lan-table-message');
  const decisions = new Set(['fold','check','call','bet','raise']);
  const streets = {preflop:'翻前', flop:'翻牌', turn:'转牌', river:'河牌'};
  let ui;
  let room;
  let handlers;
  let connection;
  let deadline;
  let clockTimer;
  let sending = false;
  let draftTurn = null;
  let dealing = false;
  // A refresh can reconnect before the first action. Replaying the deal
  // would also flip a pair the player has already covered.
  const presentedKey = 'onehands.lan.last-presented-hand';
  let lastPresentedHand;
  try { lastPresentedHand = sessionStorage.getItem(presentedKey); } catch {}

  const turnKey = hand => hand.handId + ':' + hand.events.length;
  const active = () => Boolean(handlers);
  const connected = () => connection.connected;
  const busy = () => connection.busy || sending;
  const expired = () => deadline !== null && performance.now() >= deadline;
  const presenting = () => dealing || HandMotion.isRevealing(table) || ChipMotion.isAwarding(table);
  const ready = () => room && connected() && !busy() && !expired() && !presenting();

  function syncClock() {
    clearTimeout(clockTimer);
    if (!active() || !connected() || deadline === null || !room.legal || document.hidden) {
      ui.showTime(null);
      return;
    }
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      dismissSize();
      ui.showTime(0);
      renderPad();
      return;
    }
    const seconds = Math.ceil(remaining / 1000);
    ui.showTime(seconds);
    clockTimer = setTimeout(syncClock, remaining - (seconds - 1) * 1000);
  }

  function dismissSize() {
    if (draftTurn === null) return;
    draftTurn = null;
    ui.discardDraft();
  }

  function renderPad() {
    if (!active() || !room) return;

    const {hand, legal, canNext, host} = room;
    const motion = presenting();
    const amounts = HandPreferences.amounts(hand.config);
    const result = PayoutView.describe(hand, amounts.format);
    const settled = result && !motion;
    const actor = hand.seats[hand.actor];
    const [title, detail] = dealing ? ['正在发底牌', ''] :
      HandMotion.isRevealing(table) ? [result ? '正在摊牌' : '正在发' + streets[hand.street], ''] :
      ChipMotion.isAwarding(table) ? ['正在派彩', ''] :
      result ? [result.title, result.detail] :
      actor?.connected === false && !actor.departed ? ['等待 ' + actor.name + ' 重连', ''] :
      ui.describe(hand, legal, amounts);
    const turn = byId('turn');
    const timeout = expired() && legal;
    const turnText = timeout ? '等待服务器确认' : title;
    document.body.dataset.phase = motion ? 'dealing' : timeout ? 'deal' : hand.phase;
    if (turn.textContent !== turnText) {
      turn.textContent = turnText;
      turn.title = turnText;
    }
    if (byId('street').textContent !== streets[hand.street]) byId('street').textContent = streets[hand.street];

    if (timeout) Club.closeLog();
    Club.render(hand, hand.events, amounts, {settled, presenting:motion});
    const message = connection.message || (!connected() ? '连接中断，正在重连…' : '');
    if (status.textContent !== message) status.textContent = message;
    status.hidden = !message;
    const feedback = ui.currentAction();
    const spoken = feedback ? hand.seats[feedback.seat].name + '，' + amounts.formatEvent(feedback) + '。' : '';
    const announcement = spoken + streets[hand.street] + '。' + turnText + '。' + detail;
    if (byId('announce').textContent !== announcement) byId('announce').textContent = announcement;

    const buttons = [];
    const command = ui.command;
    if (legal && !motion) {
      const hero = hand.seats[hand.hero];
      if (legal.fold) buttons.push(command('fold','弃牌'));
      if (legal.check) buttons.push(command('check','过牌',true));
      if (legal.call) buttons.push(command('call', legal.callAmount === hero.stack ? '全下跟注' : '跟注', true, amounts.format(legal.callAmount)));
      if (legal.bet || legal.raise) buttons.push(ui.sizeCommand(hand, legal, amounts));
    } else if (settled && canNext) {
      buttons.push(command('next','下一手',true));
    }
    for (const button of buttons) button.disabled = !connected() || busy() || Boolean(timeout);
    if (buttons.length === 0 && settled) {
      const waiting = document.createElement('p');
      waiting.className = 'lan-next-status';
      waiting.textContent = host ? '正在同步桌况…' : '等待房主开始下一手';
      buttons.push(waiting);
    }
    if (buttons.length !== commands.childElementCount || !buttons.every((node, i) => node.isEqualNode(commands.children[i]))) {
      const focused = commands.contains(document.activeElement) && document.activeElement.dataset.action;
      commands.replaceChildren(...buttons);
      if (focused) commands.querySelector('[data-action="' + focused + '"]')?.focus({preventScroll:true});
    }

    const settlement = byId('settlement');
    settlement.hidden = !settled;
  }

  function renderTable(previous) {
    const {hand} = room;
    const owner = handlers;
    const current = () => owner === handlers && room?.hand.handId === hand.handId;
    const sameHand = previous?.handId === hand.handId;
    const events = sameHand ? hand.events.slice(previous.events.length) : [];
    const amounts = HandPreferences.amounts(hand.config);
    const resultInfo = PayoutView.describe(hand, amounts.format);
    if (events.length || !sameHand) {
      ui.clearFeedback();
      ui.playFeedback(events.findLast(event => decisions.has(event.action)), hand.seats);
    }
    if (!sameHand) {
      // Don't wait for a second opening deal when resuming the same two blinds.
      dealing = hand.handId !== lastPresentedHand && !document.hidden && hand.events.length === 2 && !hand.outcome;
      lastPresentedHand = hand.handId;
      try { sessionStorage.setItem(presentedKey, lastPresentedHand); } catch {}
    } else if (events.length) dealing = false;
    const afterMotion = () => queueMicrotask(() => {
      if (current()) renderPad();
    });
    TableView.render(table, hand, {
      actionEvent:ui.currentAction(), amounts, resultInfo, handId:hand.handId,
      previousState:sameHand ? previous : undefined, publicHistory:hand.events, events, deal:dealing,
      onDealComplete() {
        if (!current()) return;
        dealing = false;
        afterMotion();
      },
      onRevealComplete() {
        if (!current()) return;
        ChipMotion.revealComplete(table);
        afterMotion();
      },
      onAwardsComplete:afterMotion
    });
    const {seatCount, smallBlind, bigBlind} = hand.config;
    byId('table-title').textContent = '同 Wi-Fi 联机 · ' + seatCount + ' 人桌';
    byId('hand-meta').textContent = '第 ' + hand.handNumber + ' 手 · 盲注 ' + smallBlind + ' / ' + bigBlind + ' 筹码';
    if (resultInfo) {
      byId('settlement-total').textContent = '总底池 ' + amounts.format(hand.outcome.pot);
      const pots = byId('settlement-pots');
      PayoutView.renderPots(pots, hand, resultInfo, amounts.format);
      if (!previous?.outcome) pots.scrollTop = 0;
    }
  }

  function update(snapshot, {connected = true, busy = false, message = ''} = {}) {
    if (!active()) return;
    connection = {connected, busy, message};
    const previous = room;
    if (snapshot !== previous && snapshot?.hand && (!previous || snapshot.revision > previous.revision ||
        (snapshot.revision === previous.revision && snapshot.serverNow >= previous.serverNow))) {
      room = snapshot;
      deadline = Number.isFinite(room.deadline) && Number.isFinite(room.serverNow) ?
        performance.now() + room.deadline - room.serverNow : null;
    }
    if (!room) return;
    if (!connected || !room.legal || draftTurn !== turnKey(room.hand)) dismissSize();
    const handChanged = !previous || previous.hand.handId !== room.hand.handId ||
      previous.hand.events.length !== room.hand.events.length;
    const presenceChanged = previous?.hand.seats.some((before, index) => {
      const after = room.hand.seats[index];
      return before.connected !== after.connected || before.departed !== after.departed;
    });
    if (handChanged || presenceChanged) {
      renderTable(previous?.hand);
    }
    renderPad();
    syncClock();
  }

  function open(snapshot, callbacks) {
    if (!snapshot?.hand) return;
    if (!active()) {
      handlers = {...callbacks};
      ui.enter();
    }
    update(snapshot);
  }

  function close() {
    if (!active()) return;
    clearTimeout(clockTimer);
    dismissSize();
    handlers = null;
    room = null;
    sending = false;
    dealing = false;
    status.hidden = true;
    ui.exit();
  }

  async function send(callback, ...args) {
    if (busy()) return;
    const expected = handlers;
    sending = true;
    renderPad();
    try {
      await callback(...args);
    } catch {
      if (handlers === expected) connection.message = '操作未完成，请重试。';
    } finally {
      if (handlers === expected) {
        sending = false;
        renderPad();
      }
    }
  }

  function sizeTurn() {
    const legal = room?.legal;
    if (document.hidden || (!legal?.bet && !legal?.raise) || !ready()) return null;
    return turnKey(room.hand);
  }

  function command(action) {
    if (action === 'size') {
      const source = sizeTurn();
      if (source === null) return;
      draftTurn = source;
      ui.openSize(room.hand, room.legal, source);
      return;
    }
    if (!ready()) return;
    if (action === 'next' && room.canNext) {
      send(handlers.onNext);
      return;
    }
    if (room.legal?.[action] && decisions.has(action)) {
      send(handlers.onAction, action);
    }
  }

  function submitSize(source, value) {
    const current = sizeTurn();
    if (current === null || source !== current) return false;
    const {raise, minTo, maxTo} = room.legal;
    if (!Number.isFinite(value) || !Number.isSafeInteger(value * 2) || value < minTo || value > maxTo) return false;
    dismissSize();
    send(handlers.onAction, raise ? 'raise' : 'bet', value);
    return true;
  }

  HandPreferences.subscribe((next, previous) => {
    if (!active() || next.amountUnit === previous.amountUnit) return;
    ui.refreshSizeAmounts();
    renderTable(room.hand);
    renderPad();
  });
  document.addEventListener('visibilitychange', () => {
    if (!active()) return;
    if (document.hidden) {
      dealing = false;
      ui.finishPresentation();
      ui.clearFeedback();
      ActionVoice.stop();
    }
    syncClock();
    if (!document.hidden) renderPad();
  });

  window.LanTable = Object.freeze({
    attach(controls) { ui = controls; },
    active, open, update, close, command, sizeTurn, submitSize,
    leave() { if (active()) send(handlers.onLeave); }
  });
})();
