(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const saveKeys = {standard:'onehands.simulation.v2', scenario:'onehands.scenario.v1'};
  const historyLimit = 20;
  const soundKey = 'onehands.table.sound';
  const decisionTime = 15_000;
  const opponentDelay = 650;
  const betweenStreetsDelay = 400;
  const openingDelay = 120;
  const classicPace = {opening:120, opponent:440, street:220, mutedAction:570, motionScale:.68, motionPadding:32};
  const decisions = new Set(['fold','check','call','bet','raise']);
  const soundSupported = Boolean(window.AudioContext || window.webkitAudioContext);
  const streets = {preflop:'翻前', flop:'翻牌', turn:'转牌', river:'河牌'};
  const nextStreet = {preflop:'翻牌', flop:'转牌', turn:'河牌', river:'摊牌'};
  const suits = {c:'♣', d:'♦', h:'♥', s:'♠'};
  let scope = 'standard';
  const sessionCache = new Map();
  const storageKey = () => saveKeys[scope];
  const isScenario = () => scope === 'scenario';
  const isLanRoute = (hash = location.hash) => /^#lan(?:=|$)/i.test(hash);
  const lobbyRoute = () => isScenario() ? '#practice' : '#lobby';
  const tableRoute = () => isScenario() ? '#practice/table' : '#table';
  const sizeRoute = () => tableRoute() + '/size';
  const isReviewRoute = () => [tableRoute() + '/review', tableRoute() + '/pots'].includes(location.hash);
  const isTimed = hand => (hand.config.gameMode ?? 'training') === 'training';
  const sheet = byId('sizing');
  const historyDialog = byId('hand-history');
  const reviewSheet = byId('hand-review');
  const table = byId('table');
  const clocks = document.querySelectorAll('.decision-clock');
  let game = null;
  let archive = [];
  let completedAtByHandId = {};
  let pausedTables = [];
  let revision = null;
  let inMemory = false;
  let atTable = false;
  let timer;
  let afterRevealAdvance;
  let decisionTimer;
  let decisionFrame;
  let decisionDeadline = null;
  let timeoutMessage = '';
  let draft = null;
  let sizeHold = null;
  let focusAmountButton = false;
  let drawnGame = null;
  let drawnAmountUnit;
  let drawnAiCards = false;
  let queuedFoldHandId = null;
  let actionEvent = null;
  let reviewOnClose;
  let reviewedHand;
  let actionTimeout;
  let soundEnabled = true;
  let soundReady = false;
  let voiceFinished = Promise.resolve();
  let scheduleId = 0;
  let researchHandId;
  let researchStartup;
  let dealingGame = null;
  let motionUntil = 0;
  let presentationGeneration = 0;

  function finishPresentation() {
    presentationGeneration++;
    dealingGame = null;
    motionUntil = 0;
    HandMotion.finish(table);
    ChipMotion.finish(table);
  }

  function updateSoundButton() {
    const button = byId('sound');
    const label = !soundSupported ? '语音不可用' : !soundEnabled ? '已静音' : soundReady ? '语音开' : '启用语音';
    byId('sound-state').textContent = label;
    button.disabled = !soundSupported;
    button.setAttribute('aria-pressed', String(soundSupported && soundEnabled && soundReady));
    button.title = soundEnabled && soundReady ? '关闭英语动作语音' : '开启英语动作语音';
  }
  async function unlockSound() {
    if (!soundEnabled || !soundSupported) return;
    if (HandPreferences.current().tableEffects) ActionAudio.unlock();
    soundReady = await ActionVoice.unlock();
    updateSoundButton();
  }
  function applySoundPreference(enabled) {
    soundEnabled = enabled;
    soundReady = false;
    ActionVoice.setEnabled(enabled);
    ActionAudio.setEnabled(enabled && HandPreferences.current().tableEffects);
    updateSoundButton();
  }
  function clearFeedback() {
    clearTimeout(actionTimeout);
    actionEvent = null;
    TableView.clearAction(byId('table'));
  }

  function notice(message) {
    byId('notice').textContent = message;
    byId('notice').hidden = !message;
  }
  function historyCompletionTimes(hands, timestamps) {
    return Object.fromEntries(hands.flatMap(({handId}) => {
      const completedAt = timestamps?.[handId];
      return Number.isSafeInteger(completedAt) && completedAt > 0 ? [[handId, completedAt]] : [];
    }));
  }
  function readSave(raw) {
    const save = JSON.parse(raw);
    if (save.version !== 2 || !Array.isArray(save.hands) || typeof save.revision !== 'string') throw Error('save');
    // In older saves the active hand could be the final entry of the unfiltered archive.
    const active = save.current ?? save.hands.at(-1);
    const current = Hand.restore(active);
    if ((current.config.gameMode === 'scenario') !== isScenario()) throw Error('save');
    const archiveMode = isScenario() ? 'scenario' : 'training';
    const hands = save.hands.filter(hand => hand?.phase === 'result' && (hand.config?.gameMode ?? 'training') === archiveMode &&
      typeof hand.handId === 'string' && Number.isFinite(hand.outcome?.net) &&
      Array.isArray(hand.seats?.[hand.hero]?.holeCards)).slice(-historyLimit);
    const completionTimes = historyCompletionTimes(hands, save.completedAtByHandId);
    if (hands.length !== save.hands.length) {
      try {
        if (localStorage.getItem(storageKey()) === raw) {
          const activeInHistory = active.phase === 'result' && hands.at(-1)?.handId === active.handId;
          localStorage.setItem(storageKey(), JSON.stringify({...save, current:activeInHistory ? null : active, hands,
            completedAtByHandId:completionTimes}));
        }
      } catch { /* The filtered history still works in this page. */ }
    }
    return {...save, current, hands, completedAtByHandId:completionTimes};
  }
  function validDeadline(hand, deadline) {
    return hand.phase === 'hero' && isTimed(hand) && Number.isSafeInteger(deadline) && deadline > 0 ? deadline : null;
  }
  function adopt(save) {
    finishPresentation();
    clearFeedback();
    ActionVoice.stop();
    ActionAudio.stop();
    queuedFoldHandId = null;
    game = save.current;
    decisionDeadline = validDeadline(game, save.decisionDeadline);
    timeoutMessage = '';
    archive = save.hands;
    completedAtByHandId = save.completedAtByHandId;
    pausedTables = Array.isArray(save.pausedTables) ? save.pausedTables : [];
    if (!isScenario()) {
      const savedConfigs = [game.config, ...pausedTables.map(hand => hand?.config)];
      LobbySetup.offerDepths(savedConfigs.map(config => config?.startingStack), savedConfigs.map(config => config?.bigBlind));
    }
    revision = save.revision;
  }
  function boot() {
    try { soundEnabled = localStorage.getItem(soundKey) !== 'off'; }
    catch { /* The preference still works for this visit. */ }
    applySoundPreference(soundEnabled);
    loadSave();
  }
  function loadSave() {
    let raw;
    try { raw = localStorage.getItem(storageKey()); }
    catch { inMemory = true; }
    if (!raw) return;
    try { adopt(readSave(raw)); }
    catch { notice(isScenario() ? '上次训练的进度无法读取，可以开始新训练。' : '上次牌桌的数据无法读取，可以开始新桌。'); }
  }
  function selectScope(nextScope) {
    if (nextScope === scope) return;
    leaveTable();
    sessionCache.set(scope, {game, archive, completedAtByHandId, pausedTables, revision, decisionDeadline, inMemory});
    scope = nextScope;
    const cached = sessionCache.get(scope);
    game = cached?.game ?? null;
    archive = cached?.archive ?? [];
    completedAtByHandId = cached?.completedAtByHandId ?? {};
    pausedTables = cached?.pausedTables ?? [];
    revision = cached?.revision ?? null;
    decisionDeadline = cached?.decisionDeadline ?? null;
    inMemory = cached?.inMemory ?? false;
    timeoutMessage = '';
    notice('');
    if (!inMemory) loadSave();
    else if (game) notice('本次对局保存在当前页面。');
  }
  function newerTable() {
    if (inMemory) return false;
    try {
      const raw = localStorage.getItem(storageKey());
      if (!raw) return false;
      const save = JSON.parse(raw);
      if (save.revision === revision) return false;
      adopt(readSave(raw));
      discardDraft();
      if (!atTable) updateLobbyProgress();
      render();
      return true;
    } catch { return false; }
  }
  function save(next, deadline = next === game ? decisionDeadline : null) {
    const finishedPracticeHand = game?.handId === next.handId && game.phase !== 'result' &&
      next.phase === 'result' && next.config.gameMode !== 'free';
    if (next.handId !== game?.handId || next.phase === 'result' || next.seats[next.hero].folded) queuedFoldHandId = null;
    if (next !== game) timeoutMessage = '';
    game = next;
    decisionDeadline = validDeadline(game, deadline);
    const record = Hand.record(game);
    const now = Date.now();
    if (finishedPracticeHand && !archive.some(hand => hand.handId === record.handId)) {
      archive = [...archive, record].slice(-historyLimit);
      completedAtByHandId = historyCompletionTimes(archive, {...completedAtByHandId, [record.handId]:now});
    }
    revision = String(now) + '-' + Math.random().toString(36).slice(2);
    if (!inMemory) {
      try {
        const current = game.phase === 'result' && archive.at(-1)?.handId === game.handId ? null : record;
        localStorage.setItem(storageKey(), JSON.stringify({version:2, revision, current, hands:archive, completedAtByHandId,
          pausedTables, decisionDeadline}));
        notice('');
      }
      catch { inMemory = true; }
    }
    if (inMemory) notice('本次对局保存在当前页面。');
  }
  function stopTimer() {
    clearTimeout(timer);
    timer = undefined;
    afterRevealAdvance = undefined;
    scheduleId++;
  }
  function commitStep(next, timedOut = false) {
    // A fold can write a refund and an award immediately after the player's decision.
    const previousState = Hand.view(game, {showAiCards:drawnAiCards});
    const events = next.events.slice(game.events.length);
    const first = events[0];
    clearFeedback();
    save(next);
    if (timedOut) timeoutMessage = first.action === 'check' ? '超时，已自动过牌' : '超时，已自动弃牌';
    if (atTable) playFeedback(first, next.seats);
    render({previousState, events});
  }
  function playFeedback(event, seats) {
    if (!event || !decisions.has(event.action) || document.hidden) return;
    actionEvent = event;
    ActionAudio.play(event);
    const readyOnly = !TableMode.is3D() && !LanTable.active();
    const voice = PlayerProfiles.voiceOf(seats[event.seat]);
    const completed = voiceFinished = ActionVoice.play(event, {readyOnly, voice});
    actionTimeout = setTimeout(async () => {
      await completed;
      if (actionEvent === event) clearFeedback();
    }, 1450);
  }
  function showTime(seconds) {
    for (const clock of clocks) {
      clock.hidden = seconds === null;
      if (clock.hidden) continue;
      clock.textContent = seconds + ' 秒';
      clock.dataset.urgent = String(seconds <= 5);
    }
  }
  function hideDecisionClock() {
    clearTimeout(decisionTimer);
    cancelAnimationFrame(decisionFrame);
    showTime(null);
  }
  function timeoutAction(options) {
    return options.check ? 'check' : 'fold';
  }
  function expireDecision(now = Date.now()) {
    if (decisionDeadline === null || now < decisionDeadline) return false;
    if (location.hash === sizeRoute()) closeSize(false);
    else discardDraft();
    byId('hand-preference-dialog').close();
    Club.closeLog();
    commitStep(Hand.act(game, timeoutAction(Hand.legal(game))), true);
    byId('turn').focus({preventScroll:true});
    return true;
  }
  function updateDecisionClock(active) {
    if (!active || document.hidden) {
      hideDecisionClock();
      return false;
    }
    clearTimeout(decisionTimer);
    cancelAnimationFrame(decisionFrame);
    if (decisionDeadline === null) save(game, Date.now() + decisionTime);
    const expected = game;
    function tick() {
      if (game !== expected || !atTable || document.hidden) return false;
      const now = Date.now();
      const remaining = decisionDeadline - now;
      if (remaining <= 0) return newerTable() || expireDecision(now);
      const seconds = Math.ceil(remaining / 1000);
      showTime(seconds);
      decisionTimer = setTimeout(tick, remaining - (seconds - 1) * 1000);
      return false;
    }
    if (tick()) return true;
    const progressStyle = byId('commands').style;
    function fill() {
      const remaining = decisionDeadline - Date.now();
      const progress = Math.max(0, Math.min(1, 1 - remaining / decisionTime));
      progressStyle.setProperty('--decision-progress', progress);
      if (remaining > 0) decisionFrame = requestAnimationFrame(fill);
    }
    fill();
    return false;
  }
  function schedule(afterOpeningDeal) {
    stopTimer();
    if (!atTable || document.hidden || !game || dealingGame || !['opponent','deal'].includes(game.phase)) return;
    const expected = game;
    const id = scheduleId;
    const classic = !TableMode.is3D();
    const acting = !classic && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = classic
      ? afterOpeningDeal ? classicPace.opening : game.phase === 'deal' ? classicPace.street : classicPace.opponent
      : afterOpeningDeal ? (acting ? 1260 : openingDelay) :
        acting && game.phase === 'opponent' ? 1150 :
        game.phase === 'deal' && !actionEvent ? betweenStreetsDelay : opponentDelay;
    // Leave time to read a muted action, as when its spoken cue is playing.
    const mutedPause = classic && !soundEnabled && actionEvent ? classicPace.mutedAction : 0;
    async function advance() {
      if (id !== scheduleId || !atTable || document.hidden || game !== expected || newerTable()) return;
      timer = undefined;
      if (HandMotion.isRevealing(table)) {
        afterRevealAdvance = advance;
        return;
      }
      let researchAvailable = true;
      if (expected.seats[expected.actor]?.component !== undefined) {
        researchAvailable = await prepareResearchPolicy(expected);
        if (id !== scheduleId || !atTable || document.hidden || game !== expected || newerTable()) return;
      }
      commitStep(Hand.advance(game, undefined, {researchAvailable}));
    }
    const spoken = voiceFinished;
    timer = setTimeout(async () => {
      // The pace and the cue run together. Classic only plays already loaded cues.
      await spoken;
      advance();
    }, Math.max(delay, mutedPause, motionUntil - performance.now()));
  }
  function prepareResearchPolicy(hand) {
    if (researchHandId !== hand.handId) {
      researchHandId = hand.handId;
      // Use the existing single-street policy if this browser cannot initialize
      // WASM. A later eligible hand can retry without interrupting play.
      researchStartup = FrozenPolicy.ready().then(() => true, () => false);
    }
    return researchStartup;
  }
  function go(route, replace = false) {
    if (location.hash !== route) {
      history[replace ? 'replaceState' : 'pushState']({from:location.hash}, '', route);
    }
  }
  function discardDraft() {
    cancelSlide();
    stopSizeHold();
    draft = null;
    if (sheet.open) sheet.close();
  }
  function leaveTable() {
    atTable = false;
    Club.closeLog();
    byId('hand-preference-dialog').close();
    stopTimer();
    hideDecisionClock();
    finishPresentation();
    TableCard3D.finish(table);
    clearFeedback();
    TableView.release(table);
    table.replaceChildren();
    ActionVoice.stop();
    ActionAudio.stop();
    drawnGame = null;
    queuedFoldHandId = null;
    focusAmountButton = false;
    discardDraft();
    dismissReview();
    reviewOnClose = undefined;
    byId('work').hidden = true;
    byId('announce').textContent = '';
  }
  function resumableTable(config) {
    if (Hand.sameConfig(config, game?.config)) return game;
    const paused = pausedTables.find(hand => Hand.sameConfig(config, hand?.config));
    if (!paused) return null;
    const record = {...paused};
    delete record.decisionDeadline;
    try { return Hand.restore(record); }
    catch { return null; }
  }
  function updateStartButton() {
    const config = LobbySetup.read();
    const previous = LobbySetup.selectedLastConfig();
    const last = LobbySetup.isLastGame();
    const resume = previous && resumableTable(last ? config : previous);
    const start = byId('start');
    const progress = byId('resume-info');
    const reminder = byId('previous-game');
    start.dataset.action = last ? 'continue' : 'start';
    start.disabled = last ? !resume : !config;
    byId('start-label').textContent = last ? '继续对局' : '开始对局';
    byId('restart').hidden = !last;
    progress.hidden = !previous;
    reminder.hidden = !previous || last;
    if (!previous) {
      progress.textContent = '';
      return;
    }
    const handInfo = resume ? '第 ' + resume.handNumber + ' 手 · ' +
      (resume.phase === 'result' ? '结算中' : streets[resume.street]) : '暂无可恢复进度';
    if (last) {
      progress.textContent = handInfo;
    } else {
      progress.textContent = config ? '起始 ' + (config.startingStack * config.bigBlind).toLocaleString('zh-CN') + ' 筹码' : '请补全桌况';
      reminder.firstElementChild.textContent = previous.gameMode === 'free' ? '上次自由局' : '上次训练';
      reminder.lastElementChild.textContent = handInfo;
    }
  }
  function switchTable(next) {
    if (next === game) return;
    const config = next.config;
    const deadline = pausedTables.find(hand => hand?.handId === next.handId)?.decisionDeadline;
    pausedTables = pausedTables.filter(hand => !Hand.sameConfig(config, hand?.config) && !Hand.sameConfig(game?.config, hand?.config));
    if (game && !Hand.sameConfig(config, game.config)) {
      const record = Hand.record(game);
      if (decisionDeadline !== null) record.decisionDeadline = decisionDeadline;
      pausedTables.push(record);
    }
    save(next, deadline);
  }
  function updateLobbyProgress() {
    if (isScenario()) {
      ScenarioSetup.offerDraft(game?.config);
      ScenarioSetup.showProgress(game, game?.phase === 'result' ? '结算中' : streets[game?.street]);
      return;
    }
    updateStartButton();
  }
  function showLobby({lan = false} = {}) {
    const switching = document.body.dataset.phase === 'lobby' && !byId('lobby').hidden;
    if (atTable && !isScenario()) LobbySetup.home();
    leaveTable();
    GtoTable.close();
    document.body.dataset.phase = 'lobby';
    document.body.dataset.mode = lan ? 'lan' : scope;
    byId('profile-tools').hidden = false;
    byId('table-tools').hidden = true;
    byId('lobby').hidden = false;
    Club.selectMode(lan ? 'choose-lan' : isScenario() ? 'choose-scenario' : 'choose-standard', switching);
    if (!lan) updateLobbyProgress();
  }
  function route() {
    routeSession();
    window.LanClient?.route();
  }
  let roomRoute;
  function waitForRoom(path) {
    if (!TableMode.needsRoom()) return false;
    if (roomRoute?.path !== path) {
      const pending = roomRoute = {path};
      TableMode.prepare().then(() => {
        if (roomRoute !== pending) return;
        roomRoute = null;
        if (location.hash !== path) return;
        route();
        if (atTable) byId('turn').focus({preventScroll:true});
      });
    }
    return true;
  }
  function routeSession() {
    const shared = location.hash;
    if (roomRoute?.path !== shared) roomRoute = null;
    if (historyDialog.open) historyDialog.close();
    if (isLanRoute()) {
      if (!LanTable.active()) {
        selectScope('standard');
        showLobby({lan:true});
      }
      return;
    }
    LanTable.close();
    selectScope(shared === '#practice' || shared.startsWith('#practice/') ? 'scenario' : 'standard');
    if (shared.startsWith('#plan=')) {
      const dialog = document.querySelector('.plan-dialog[open]');
      if (dialog) {
        dialog.addEventListener('close', () => {
          if (location.hash === shared) route();
        }, {once:true});
        return;
      }
      go('#lobby', true);
      showLobby();
      LobbySetup.openSharedConfig(shared);
      return;
    }
    if (location.hash === '#gto') {
      if (waitForRoom(shared)) return;
      leaveTable();
      document.body.dataset.phase = 'gto';
      byId('lobby').hidden = true;
      byId('profile-tools').hidden = true;
      byId('table-tools').hidden = false;
      byId('sound').hidden = true;
      GtoTable.open();
      return;
    }
    if (!game || !(shared === tableRoute() || shared === sizeRoute() || isReviewRoute())) {
      go(lobbyRoute(), true);
      showLobby();
      return;
    }
    if (waitForRoom(shared)) return;
    GtoTable.close();
    byId('profile-tools').hidden = true;
    byId('sound').hidden = false;
    const entering = !atTable;
    atTable = true;
    if (shared === sizeRoute() && !draft) go(tableRoute(), true);
    const fromSize = draft !== null && location.hash !== sizeRoute();
    if (location.hash !== sizeRoute()) discardDraft();
    render();
    if (entering && !isScenario()) LobbySetup.entered(game.config, game.seats);
    if (fromSize || focusAmountButton) {
      byId('commands').querySelector('[data-action="size"]')?.focus({preventScroll:true});
      focusAmountButton = false;
    }
  }
  function command(action, label, primary = false, cost = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.action = action;
    if (primary) button.className = 'primary';
    if (cost) {
      const amount = document.createElement('small');
      amount.textContent = cost;
      button.append(amount);
    }
    return button;
  }
  function describe(state, options, amounts) {
    const me = state.seats[state.hero];
    if (state.phase === 'hero') {
      const detail = options.call ? '跟注需再投入 ' + amounts.format(options.callAmount) + '。' : '你可以免费过牌。';
      return ['轮到你行动', detail + ' 你剩余 ' + amounts.format(me.stack) + '。'];
    }
    if (state.phase === 'deal') {
      return [state.street === 'river' ? '准备结算' : '即将发' + nextStreet[state.street],
        '本轮下注结束，底池 ' + amounts.format(state.pot) + '。'];
    }
    const actor = state.seats[state.actor];
    const last = state.lastEvent;
    let detail = '底池 ' + amounts.format(state.pot);
    if (last && Number.isInteger(last.seat) && last.text) detail = state.seats[last.seat].name + ' · ' + amounts.formatEvent(last);
    return [actor.name + '行动中', me.folded ? '你已弃牌。' + detail : detail];
  }
  function render({keepSchedule = false, afterOpeningDeal = false, ...transition} = {}) {
    if (!atTable || !game) return;
    const dealing = dealingGame === game;
    const gameChanged = drawnGame !== game;
    const freeMode = game.config.gameMode === 'free';
    const preferences = HandPreferences.current();
    const finishingMotion = !gameChanged && (HandMotion.isRevealing(table) || ChipMotion.isAwarding(table));
    const showAiCards = freeMode && !dealing && (finishingMotion ? drawnAiCards : preferences.showAiCards);
    const state = Hand.view(game, {showAiCards});
    const amounts = HandPreferences.amounts(state.config);
    const amountUnitChanged = drawnAmountUnit !== amounts.unit;
    const resultInfo = PayoutView.describe(state, amounts.format);
    byId('lobby').hidden = true;
    byId('work').hidden = false;
    byId('work').setAttribute('aria-label', isScenario() ? '情景训练' : '标准对局');
    byId('table-tools').hidden = false;
    document.body.dataset.mode = scope;
    const {seatCount, smallBlind, bigBlind} = state.config;
    byId('table-title').textContent = (isScenario() ? '情景训练' : freeMode ? '自由模式' : '训练模式') + ' · ' + seatCount + ' 人桌';
    byId('hand-meta').textContent = '第 ' + state.handNumber + ' 手 · 盲注 ' + smallBlind + ' / ' + bigBlind + ' 筹码';
    byId('practice-table-meta').hidden = !isScenario();
    if (isScenario()) ScenarioSetup.showHand(game);
    HandPreferences.setFreeMode(freeMode);
    if (gameChanged || amountUnitChanged || drawnAiCards !== showAiCards) {
      drawnGame = game;
      drawnAmountUnit = amounts.unit;
      drawnAiCards = showAiCards;
      const expected = game;
      const generation = presentationGeneration;
      const classic = !TableMode.is3D();
      const duration = TableView.render(table, state, {
        ...transition, actionEvent, resultInfo, amounts, handId:game.handId, deal:dealing, publicHistory:game.events,
        motionScale:classic ? classicPace.motionScale : 1,
        tells:!classic && transition.events?.length ? PlayerMind.project(game) : undefined,
        rechecks:!classic && transition.events?.length ? PlayerMind.rechecks(game) : undefined,
        showAiStyle:freeMode && preferences.showAiStyle,
        onDealComplete:() => queueMicrotask(() => {
          if (dealingGame !== expected) return;
          dealingGame = null;
          render({afterOpeningDeal:true});
        }),
        onAwardsComplete:() => queueMicrotask(() => {
          if (!atTable || document.hidden || game !== expected || generation !== presentationGeneration) return;
          render({keepSchedule:true});
        }),
        onRevealComplete:() => queueMicrotask(() => {
          if (!atTable || document.hidden || game !== expected || generation !== presentationGeneration ||
              HandMotion.isRevealing(table)) return;
          ChipMotion.revealComplete(table);
          const advance = afterRevealAdvance;
          afterRevealAdvance = undefined;
          if (advance) advance();
          else render({keepSchedule:true});
        })
      });
      if (gameChanged) motionUntil = performance.now() + (duration || 0) + (classic ? classicPace.motionPadding : 100);
    }
    const revealing = HandMotion.isRevealing(table);
    const paying = ChipMotion.isAwarding(table);
    const presenting = dealing || revealing || paying;
    document.body.dataset.phase = presenting ? 'dealing' : state.phase;
    const options = !presenting && state.phase === 'hero' ? Hand.legal(game) : null;
    const foldQueued = queuedFoldHandId === game.handId;
    const hero = state.seats[state.hero];
    const actions = byId('commands');
    const focusedAction = actions.contains(document.activeElement) ? document.activeElement.dataset.action : null;
    if (options && foldQueued && !document.hidden) {
      queuedFoldHandId = null;
      commitStep(Hand.act(game, 'fold'));
      if (focusedAction === 'queue-fold') byId('turn').focus({preventScroll:true});
      return;
    }
    const automaticAction = options && isTimed(game) ? timeoutAction(options) : null;
    if (updateDecisionClock(automaticAction !== null)) return;
    const settled = !presenting && Boolean(resultInfo);
    const tableFinished = settled && !Hand.canNext(game);
    const [title, resultDetail] = dealing ? ['正在发底牌', '向在座牌手依次发两张底牌。'] :
      revealing ? [state.outcome ? '正在摊牌' : '正在发' + streets[state.street], ''] :
      paying ? ['正在派彩', '筹码正在发给获池牌手。'] :
      resultInfo ? [resultInfo.title, resultInfo.detail] : describe(state, options, amounts);
    const detail = tableFinished ? resultDetail + ' 所有对手筹码已用完，本桌结束。' : resultDetail;
    byId('street').textContent = streets[state.street];
    const turn = byId('turn');
    turn.textContent = resultInfo && !presenting ? title : timeoutMessage || title;
    turn.title = turn.textContent;
    Club.render(state, game.events, amounts, {settled, presenting, handId:game.handId});
    const spokenAction = actionEvent ? state.seats[actionEvent.seat].name + '，' + amounts.formatEvent(actionEvent) + '。' : '';
    byId('announce').textContent = spokenAction + (timeoutMessage ? timeoutMessage + '。' : '') + streets[state.street] + '。' + title + '。' + detail +
      (automaticAction ? '每次行动限时 ' + decisionTime / 1000 + ' 秒，超时自动' +
        (automaticAction === 'check' ? '过牌。' : '弃牌。') : '') +
      (foldQueued ? '已预约在轮到你时弃牌。' : '');
    const settlement = byId('settlement');
    if (settled && (settlement.hidden || gameChanged || amountUnitChanged)) {
      byId('settlement-total').textContent = '总底池 ' + amounts.format(state.outcome.pot);
      const pots = byId('settlement-pots');
      PayoutView.renderPots(pots, state, resultInfo, amounts.format);
      if (settlement.hidden || gameChanged) pots.scrollTop = 0;
    }
    settlement.hidden = !settled;
    const commands = [];
    if (options) {
      if (options.fold) commands.push(command('fold','弃牌'));
      if (options.check) commands.push(command('check','过牌',true));
      if (options.call) commands.push(command('call', options.callAmount === hero.stack ? '全下跟注' : '跟注',
        true, amounts.format(options.callAmount)));
      if (options.bet || options.raise) commands.push(sizeCommand(state, options, amounts));
      if (automaticAction) commands.find(button => button.dataset.action === automaticAction).dataset.timeoutDefault = '';
    } else if (settled) {
      const review = command('review','本局回顾');
      review.setAttribute('aria-haspopup', 'dialog');
      review.setAttribute('aria-controls', 'hand-review');
      commands.push(review, tableFinished ? command('lobby','返回开桌',true) : command('next','下一手',true));
    } else if (freeMode && hero.folded) {
      commands.push(command('skip','跳到下一手',true));
    } else if (state.phase !== 'result' && !hero.folded && hero.stack > 0) {
      const earlyFold = command('queue-fold', foldQueued ? '取消提前弃牌' : '提前弃牌');
      earlyFold.dataset.queued = String(foldQueued);
      commands.push(earlyFold);
      if (freeMode && foldQueued) commands.push(command('skip','跳到下一手',true));
    } else {
      const indicator = document.createElement('span');
      indicator.className = 'auto-progress';
      indicator.setAttribute('aria-hidden','true');
      indicator.innerHTML = '<i></i><i></i><i></i>';
      commands.push(indicator);
    }
    // Keep waiting-phase controls under the pointer while opponents act.
    if (commands.length !== actions.childElementCount || !commands.every((node, i) => node.isEqualNode(actions.children[i]))) {
      actions.replaceChildren(...commands);
      if (focusedAction) actions.querySelector(`[data-action="${focusedAction}"]`)?.focus({preventScroll:true});
    }
    if (!resultInfo && isReviewRoute()) go(tableRoute(), true);
    if (settled && isReviewRoute()) {
      showHandReview(game);
    } else if (reviewSheet.open) {
      dismissReview();
      // Fragment navigation can move focus to the table after popstate returns.
      requestAnimationFrame(() => {
        if (atTable && location.hash === tableRoute() && !reviewSheet.open)
          actions.querySelector('[data-action="review"]')?.focus({preventScroll:true});
      });
    }
    if (!keepSchedule || timer === undefined) schedule(afterOpeningDeal);
  }

  function textNode(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }
  function reviewCardFaces(cards, slots = cards.length) {
    const faces = textNode('span', '', 'review-card-faces');
    faces.append(...cards.map(TableView.createCard));
    for (let i = cards.length; i < slots; i++) {
      const slot = textNode('span', '', 'oh-slot oh-slot-empty');
      slot.setAttribute('aria-hidden', 'true');
      faces.append(slot);
    }
    return faces;
  }
  function showHandReview(hand, {onClose} = {}) {
    const state = Hand.view(hand);
    const amounts = HandPreferences.amounts(state.config);
    const resultInfo = PayoutView.describe(state, amounts.format);
    if (!resultInfo) return;
    if (reviewedHand?.handId !== hand.handId) {
      HandReplayView.close();
      byId('replay-error').hidden = true;
    }
    if (reviewedHand !== hand) {
      DecisionReview.render(byId('decision-review'), Hand.decisionHistory(hand), state.seats);
    }
    reviewedHand = hand;
    const scenarioHand = state.config.gameMode === 'scenario';
    byId('review-meta').textContent = scenarioHand ? ScenarioSetup.describe(state.config) + ' · 本手开手 ' +
      hand.seats[hand.hero].startStack + ' BB' : state.config.seatCount + ' 人桌';
    byId('review-result').textContent = resultInfo.title + ' · ' + resultInfo.detail;
    byId('review-total').textContent = '总底池 ' + amounts.format(state.outcome.pot);
    PayoutView.renderPots(byId('review-pots'), state, resultInfo, amounts.format);
    const actions = document.createElement('table');
    actions.setAttribute('aria-label', '逐街行动');
    const headers = actions.createTHead().insertRow();
    for (const title of ['牌手', '行动前底池', '行动']) {
      const header = textNode('th', title);
      header.scope = 'col';
      headers.append(header);
    }
    const board = [];
    for (const [street, label] of Object.entries(streets)) {
      const events = hand.events.filter(event => event.street === street &&
        (decisions.has(event.action) || ['sb','bb','deal'].includes(event.action)));
      if (!events.length) continue;
      const deal = events.find(event => event.action === 'deal');
      if (deal) board.push(...deal.cards);
      const group = actions.createTBody();
      const streetHeading = document.createElement('th');
      streetHeading.scope = 'rowgroup';
      streetHeading.colSpan = 3;
      const heading = textNode('span', '', 'review-street-heading');
      const boardFaces = reviewCardFaces(board, 5);
      boardFaces.setAttribute('role', 'group');
      boardFaces.setAttribute('aria-label', board.length ? '公共牌' : '未发公牌');
      heading.append(textNode('span', label), boardFaces);
      streetHeading.append(heading);
      group.insertRow().append(streetHeading);
      for (const event of events) {
        if (event.action === 'deal') continue;
        const seat = hand.seats[event.seat];
        const player = textNode('span', '', 'review-player');
        const name = textNode('span', seat.name, 'review-player-name');
        name.append(textNode('small', seat.position));
        player.append(name, reviewCardFaces(seat.cards));
        const playerCell = document.createElement('td');
        playerCell.append(player);
        // The preceding event holds the balance before this action, even for hidden refunds.
        const potBefore = hand.events[event.seq - 1]?.pot ?? 0;
        const row = group.insertRow();
        row.dataset.seat = seat.id;
        row.dataset.action = event.action;
        row.append(playerCell, textNode('td', amounts.format(potBefore)), textNode('td', amounts.formatEvent(event)));
      }
    }
    byId('review-streets').replaceChildren(actions);
    if (!reviewSheet.open) {
      reviewOnClose = onClose;
      reviewSheet.showModal();
      reviewSheet.scrollTop = 0;
      byId('close-review').focus({preventScroll:true});
    }
  }
  function dismissReview() {
    HandReplayView.close();
    if (reviewSheet.open) reviewSheet.close();
    reviewedHand = undefined;
  }
  function closeHandReview() {
    if (!isReviewRoute()) {
      dismissReview();
      const onClose = reviewOnClose;
      reviewOnClose = undefined;
      onClose?.();
      return;
    }
    if (history.state?.from === tableRoute()) history.back();
    else {
      go(tableRoute(), true);
      route();
    }
  }
  function openHandHistory(selectedHand) {
    const list = byId('hand-history-list');
    const error = byId('hand-history-error');
    error.hidden = true;
    byId('hand-history-empty').hidden = archive.length > 0;
    let selected;
    const rows = archive.slice().reverse().map(hand => {
      const {net} = hand.outcome;
      const hero = hand.seats[hand.hero];
      const {format} = HandPreferences.amounts(hand.config ?? hand);
      const amount = (net > 0 ? '+' : net < 0 ? '−' : '') + format(Math.abs(net));
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.handId = hand.handId;
      button.dataset.net = Math.sign(net);
      button.setAttribute('aria-haspopup', 'dialog');
      const cards = textNode('span', '', 'history-cards');
      cards.append(...hero.holeCards.slice(0, 2).map(TableView.createCard).filter(Boolean));
      const details = textNode('span', '', 'history-details');
      const context = isScenario() ? '第 ' + hand.handNumber + ' 手 · 开手 ' + hero.startStack + ' BB' :
        '第 ' + hand.handNumber + ' 手 · 盲注 ' + hand.smallBlind + ' / ' + hand.bigBlind;
      details.append(textNode('strong', hero.position), textNode('small', context));
      button.append(cards, details, textNode('span', amount, 'history-net'));
      row.append(button);
      if (selectedHand === hand.handId) selected = button;
      return row;
    });
    list.replaceChildren(...rows);
    list.hidden = rows.length === 0;
    if (!historyDialog.open) historyDialog.showModal();
    if (selected) selected.focus();
    else historyDialog.scrollTop = 0;
  }
  function showHistory() {
    newerTable();
    openHandHistory();
  }
  byId('hand-history-button').addEventListener('click', showHistory);
  byId('practice-history').addEventListener('click', showHistory);
  byId('hand-history-list').addEventListener('click', event => {
    const id = event.target.closest('[data-hand-id]')?.dataset.handId;
    if (!id) return;
    const saved = archive.find(hand => hand.handId === id);
    let hand;
    try { hand = Hand.restore(saved); }
    catch {
      const error = byId('hand-history-error');
      error.textContent = '这手牌的记录无法读取。';
      error.hidden = false;
      return;
    }
    historyDialog.close();
    showHandReview(hand, {onClose:() => {
      if (!atTable && location.hash === lobbyRoute()) openHandHistory(id);
    }});
  });
  function updateAmount(value, write = true) {
    if (!draft) return;
    const {options, seat, kind, amounts} = draft;
    const {format} = amounts;
    const input = byId('amount');
    const range = byId('size-range');
    const confirm = byId('confirm-size');
    const valid = validSize(value, options);
    draft.value = valid ? value : null;
    if (write) input.value = valid ? amounts.value(value) : '';
    input.setAttribute('aria-invalid', String(!valid));
    confirm.disabled = !valid;
    const allIn = valid && value === seat.inStreet + seat.stack;
    confirm.textContent = allIn ? '确认全下' : kind === 'raise' ? '确认加注' : '确认下注';
    if (valid) range.value = value;
    range.setAttribute('aria-valuetext', format(Number(range.value)));
    const preview = byId('price-pot');
    const detail = byId('price-preview');
    detail.dataset.invalid = !valid;
    preview.parentElement.hidden = !TableMode.is3D();
    preview.parentElement.style.visibility = valid ? '' : 'hidden';
    if (valid) {
      const cost = value - seat.inStreet;
      const span = options.maxTo - options.minTo;
      range.style.setProperty('--progress', (span ? 100 * (value - options.minTo) / span : 50) + '%');
      preview.parentElement.style.setProperty('--cost', (100 * cost / seat.stack) + '%');
      preview.textContent = '投入后底池暂计 ' + format(draft.state.pot + cost);
      detail.replaceChildren(textNode('span', '本次再投入 ' + format(cost)), '，提交后剩余 ' + format(seat.stack - cost) + '。');
    } else {
      detail.textContent = '请输入 ' + amounts.value(options.minTo) + ' 至 ' + format(options.maxTo) + '，按 ' + format(0.5) + ' 递增。';
    }
    for (const button of byId('presets').children) button.setAttribute('aria-pressed', String(valid && Number(button.value) === value));
  }
  function refreshSizeAmounts() {
    if (!draft) return;
    const {state, options, seat} = draft;
    const amounts = HandPreferences.amounts(state.config);
    if (draft.amounts?.unit === amounts.unit) return;
    draft.amounts = amounts;
    const {format} = amounts;
    byId('size-unit').textContent = amounts.unit;
    byId('size-context').textContent = '底池 ' + format(state.pot) + ' · 当前跟注 ' + format(options.callAmount);
    byId('min-amount').textContent = '最低 ' + format(options.minTo);
    byId('max-amount').textContent = '最高 ' + format(options.maxTo);
    byId('less').setAttribute('aria-label', '减少 ' + format(0.5));
    byId('more').setAttribute('aria-label', '增加 ' + format(0.5));
    for (const button of byId('presets').children) {
      const value = Number(button.value);
      button.textContent = value === seat.stack + seat.inStreet ? '全下' : format(value);
    }
    // Keep the validated BB amount through a unit change. A raw invalid edit has no safe conversion.
    updateAmount(draft.value);
  }
  function formatCard(card) {
    const [rank, suit] = card;
    return (rank === 'T' ? '10' : rank) + suits[suit];
  }

  function validSize(value, {minTo, maxTo}) {
    return Number.isFinite(value) && Number.isSafeInteger(value * 2) && value >= minTo && value <= maxTo;
  }

  // Pot fractions are raise increments after matching the current bet.
  function sizeStops(state, options) {
    const {minTo, maxTo, callAmount} = options;
    const alreadyPaid = state.seats[state.hero].inStreet + callAmount;
    const afterCall = state.pot + callAmount;
    const stops = new Map();
    for (const [fraction, label] of [[1/3, '1/3 池'], [1/2, '半池'], [2/3, '2/3 池'], [1, '满池']]) {
      const rounded = Math.round((alreadyPaid + afterCall * fraction) * 2) / 2;
      const value = Math.max(minTo, Math.min(maxTo, rounded));
      if (!stops.has(value)) stops.set(value, {value, label:value === maxTo ? '全下' : rounded < minTo ? '最低' : label});
    }
    return [...stops.values()];
  }

  function sizeCommand(state, options, amounts) {
    const label = options.raise ? '加注' : '下注';
    const button = command('size', label);
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'sizing');
    button.title = '点按打开金额面板。上滑选择金额，松手直接' + label;
    button.dataset.levels = JSON.stringify(sizeStops(state, options).map(stop => ({
      ...stop, total:amounts.format(stop.value)
    })));
    return button;
  }

  const ladder = byId('size-ladder');
  let slide, ignoreSlideClick = false;
  function stopSlide() {
    slide = null;
    ladder.hidden = true;
  }
  function cancelSlide() {
    if (slide) ignoreSlideClick = true;
    stopSlide();
  }
  function slideTo(event) {
    if (!slide || slide.id !== event.pointerId) return;
    const dy = slide.y - event.clientY;
    if (ladder.hidden) {
      const dx = Math.abs(slide.x - event.clientX);
      if (dy <= -14 || (dx >= 14 && dx >= dy)) {
        cancelSlide();
        return;
      }
      if (dy < 14) return;
      ignoreSlideClick = true;
      slide.step = Math.min(44, Math.max(20, Math.floor((slide.y - 34) / slide.levels.length)));
      ladder.style.setProperty('--size-ladder-step', slide.step + 'px');
      const rows = slide.levels.map(({label, total}) => {
        const row = document.createElement('div');
        row.toggleAttribute('data-all-in', label === '全下');
        row.append(textNode('span', label), textNode('b', total));
        return row;
      });
      ladder.replaceChildren(...rows);
      ladder.hidden = false;
      const offset = event.pointerType === 'touch' ? ladder.offsetWidth + 24 : ladder.offsetWidth / 2;
      const x = Math.min(innerWidth - ladder.offsetWidth - 8, Math.max(8, slide.x - offset));
      ladder.style.left = x + 'px';
      ladder.style.top = Math.max(4, slide.y - ladder.offsetHeight) + 'px';
    }
    slide.index = dy < 14 ? -1 : Math.min(slide.levels.length - 1, Math.floor(dy / slide.step));
    ladder.dataset.cancel = slide.index < 0;
    for (const [i, row] of [...ladder.children].entries()) row.classList.toggle('selected', i === slide.index);
  }
  const commands = byId('commands');
  commands.addEventListener('pointerdown', event => {
    if (slide) return;
    if (event.button !== 0 || !event.isPrimary) return;
    ignoreSlideClick = false;
    const button = event.target.closest('[data-action="size"][data-levels]:enabled');
    if (!button) return;
    const source = LanTable.active() ? LanTable.sizeTurn() : game;
    if (!source) return;
    button.setPointerCapture(event.pointerId);
    slide = {button, source, id:event.pointerId, x:event.clientX, y:event.clientY, levels:JSON.parse(button.dataset.levels)};
  });
  document.addEventListener('pointerdown', event => {
    if (slide && event.pointerId !== slide.id) cancelSlide();
  });
  commands.addEventListener('pointermove', slideTo);
  commands.addEventListener('pointerup', event => {
    if (!slide || slide.id !== event.pointerId) return;
    slideTo(event);
    if (!slide) return;
    const {button, source, levels, index} = slide;
    stopSlide();
    if (!levels[index] || !button.isConnected || button.disabled) return;
    submitSize(source, levels[index].value);
  });
  commands.addEventListener('contextmenu', event => {
    if (event.target.closest('[data-action="size"][data-levels]')) event.preventDefault();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    document.addEventListener(type, event => {
      if (slide?.id === event.pointerId) cancelSlide();
    });
  }
  window.addEventListener('blur', cancelSlide);
  window.addEventListener('resize', cancelSlide);
  window.addEventListener('pagehide', cancelSlide);
  document.addEventListener('visibilitychange', cancelSlide);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancelSlide();
  });

  function openSize(state = Hand.view(game), options = Hand.legal(game), source = game) {
    if (!options.bet && !options.raise) return;
    const seat = state.seats[state.hero];
    const kind = options.raise ? 'raise' : 'bet';
    const stops = sizeStops(state, options);
    draft = {source, state, options, seat, kind, value:options.minTo};
    byId('size-title').textContent = (options.raise ? '加注至' : '下注至') + ' · 本轮总额';
    byId('size-board').textContent = state.board.map(formatCard).join(' ');
    byId('size-range').min = options.minTo;
    byId('size-range').max = options.maxTo;
    const presets = byId('presets');
    presets.replaceChildren();
    for (const {value, label} of stops) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.value = value;
      btn.dataset.scale = label;
      presets.append(btn);
    }
    refreshSizeAmounts();
    if (!LanTable.active()) go(sizeRoute());
    sheet.showModal();
    byId('close-size').focus({preventScroll:true});
  }
  function closeSize(focusTrigger = true) {
    if (LanTable.active()) {
      discardDraft();
      if (focusTrigger !== false) byId('commands').querySelector('[data-action="size"]')?.focus({preventScroll:true});
      return;
    }
    focusAmountButton = focusTrigger !== false;
    discardDraft();
    if (location.hash === sizeRoute()) history.back();
  }
  function adjust(amount) {
    if (!draft) return false;
    const {minTo,maxTo} = draft.options;
    const value = draft.value ?? draft.amounts.toBB(Number(byId('amount').value));
    const base = Number.isFinite(value) ? Math.round(value * 2) / 2 : minTo;
    const next = Math.max(minTo, Math.min(maxTo, base + amount));
    if (next !== draft.value) updateAmount(next);
    return next !== (amount > 0 ? maxTo : minTo);
  }
  function stopSizeHold() {
    clearTimeout(sizeHold?.timer);
    sizeHold = null;
  }
  function bindSizeStep(button, step) {
    let repeated = false;
    button.addEventListener('pointerdown', event => {
      if (!draft || event.button !== 0 || !event.isPrimary) return;
      stopSizeHold();
      repeated = false;
      const start = performance.now();
      const hold = {button, pointer:event.pointerId};
      function repeat() {
        if (sizeHold !== hold || !sheet.open) return;
        repeated = true;
        const duration = performance.now() - start;
        const multiplier = duration >= 1800 ? 10 : duration >= 900 ? 4 : 1;
        if (adjust(step * multiplier)) hold.timer = setTimeout(repeat, 80);
      }
      button.setPointerCapture(hold.pointer);
      hold.timer = setTimeout(repeat, 350);
      sizeHold = hold;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {
        if (sizeHold?.button === button && sizeHold.pointer === event.pointerId) stopSizeHold();
      });
    }
    button.addEventListener('contextmenu', event => event.preventDefault());
    button.addEventListener('click', event => {
      if (!repeated || event.detail === 0) adjust(step);
      repeated = false;
    });
  }
  byId('standard-format').addEventListener('setupchange', updateStartButton);
  function restartRoster(previous, opponents) {
    if (previous.config.mode === 'counts' ||
        (previous.config.mode === 'preset' && previous.seats.some(seat => seat.customId))) {
      return Hand.restartCounts(previous.config, previous.seats, opponents);
    }
    return {customSeats:previous.seats.slice(1).map(seat => opponents.find(profile => profile.id === seat.customId))};
  }

  function startTable(action) {
    if (atTable || roomRoute || isScenario()) return;
    newerTable();
    const config = LobbySetup.read();
    const lastGameAction = action === 'continue' || action === 'restart';
    if (!config || lastGameAction !== LobbySetup.isLastGame()) return;
    const previous = lastGameAction ? resumableTable(config) : null;
    let next = previous;
    if (action !== 'continue') {
      const {player, opponents} = PlayerProfiles.read();
      const roster = previous ? restartRoster(previous, opponents) : lastGameAction && config.customCount ? Hand.restartCounts(config) : {
        customSeats:LobbySetup.customSeats(opponents),
        customOpponents:LobbySetup.customOpponents(opponents)
      };
      next = Hand.create({config, player, ...roster});
    }
    if (!next) {
      updateStartButton();
      return;
    }
    switchTable(next);
    if (action !== 'continue') dealingGame = next;
    unlockSound();
    go(tableRoute());
    route();
    byId('turn').focus({preventScroll:true});
  }
  byId('start').addEventListener('click', event => startTable(event.currentTarget.dataset.action));
  byId('restart').addEventListener('click', () => startTable('restart'));
  function startScenario(resume) {
    if (atTable || roomRoute || !isScenario()) return;
    if (newerTable()) return;
    if (!resume) {
      const config = ScenarioSetup.read();
      if (!config) return;
      const {player} = PlayerProfiles.read();
      save(Hand.create({config, player}));
      dealingGame = game;
    }
    if (!game) return;
    unlockSound();
    go(tableRoute());
    route();
    byId('turn').focus({preventScroll:true});
  }
  byId('practice-form').addEventListener('submit', event => {
    event.preventDefault();
    startScenario(false);
  });
  byId('practice-resume').addEventListener('click', () => startScenario(true));
  for (const link of document.querySelectorAll('.lobby-modes a')) {
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.hash === location.hash) return;
      go(link.hash);
      route();
    });
  }
  byId('sound').addEventListener('click', () => {
    const enable = !soundEnabled || !soundReady;
    applySoundPreference(enable);
    try { localStorage.setItem(soundKey, enable ? 'on' : 'off'); }
    catch { /* Use the in-memory preference. */ }
    if (enable) unlockSound();
  });
  // On a restored or resumed table the browser may require a fresh user gesture.
  function unlockAtTable(event) {
    if ((atTable || isLanRoute()) && !event.target.closest('#sound,#hand-replay')) unlockSound();
  }
  document.addEventListener('pointerdown', unlockAtTable, {passive:true});
  document.addEventListener('keydown', unlockAtTable);
  function returnToLobby() {
    go(lobbyRoute());
    showLobby();
    const next = isScenario() ? byId('practice-resume') : byId('start').disabled ? byId('restart') : byId('start');
    next.focus({preventScroll:true});
  }
  byId('leave').addEventListener('click', () => {
    if (LanTable.active()) LanTable.leave();
    else returnToLobby();
  });
  function beginNextHand({skip = false} = {}) {
    stopTimer();
    finishPresentation();
    clearFeedback();
    if (skip || TableMode.is3D()) ActionVoice.stop();
    ActionAudio.stop();
    save(Hand.next(game));
    dealingGame = game;
    render();
  }
  commands.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button || event.detail > 1 || (event.detail && ignoreSlideClick)) return;
    const action = button.dataset.action;
    if (LanTable.active()) {
      LanTable.command(action);
      return;
    }
    if (!atTable || newerTable() || expireDecision()) return;
    const foldQueued = queuedFoldHandId === game.handId;
    if (action === 'queue-fold') {
      queuedFoldHandId = foldQueued ? null : game.handId;
      render({keepSchedule:true});
      return;
    }
    if (action === 'skip' && game.config.gameMode === 'free' && (game.seats[game.hero].folded || foldQueued)) {
      // Settle through the ordinary rules before dealing again.
      let researchAvailable = true;
      if (game.phase !== 'result' && game.seats.some(p => !p.folded && p.component !== undefined)) {
        stopTimer();
        const expected = game;
        const id = scheduleId;
        researchAvailable = await prepareResearchPolicy(expected);
        if (id !== scheduleId || !atTable || document.hidden || game !== expected || newerTable()) return;
      }
      if (game.phase !== 'result') save(Hand.finishFolded(game, {foldOnTurn:foldQueued, researchAvailable}));
      if (Hand.canNext(game)) beginNextHand({skip:true});
      else render();
      byId('turn').focus({preventScroll:true});
      return;
    }
    if (dealingGame || HandMotion.isRevealing(table) || ChipMotion.isAwarding(table)) return;
    if (action === 'lobby') return returnToLobby();
    if (action === 'size') return openSize();
    if (action === 'review' && game.phase === 'result') {
      go(tableRoute() + '/review');
      route();
      return;
    }
    if (action === 'next' && Hand.canNext(game)) beginNextHand();
    else if (game.phase === 'hero' && Hand.legal(game)[action]) commitStep(Hand.act(game, action));
    else return;
    byId('turn').focus({preventScroll:true});
  });
  byId('presets').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) updateAmount(Number(button.value));
  });
  bindSizeStep(byId('more'), 0.5);
  bindSizeStep(byId('less'), -0.5);
  window.addEventListener('blur', stopSizeHold);
  byId('size-range').addEventListener('input', event => updateAmount(event.target.valueAsNumber));
  byId('amount').addEventListener('input', event => {
    if (!draft) return;
    const raw = event.target.value.trim();
    updateAmount(/^\d+(?:\.\d+)?$/.test(raw) ? draft.amounts.toBB(Number(raw)) : NaN, false);
  });
  byId('close-size').addEventListener('click', closeSize);
  byId('cancel-size').addEventListener('click', closeSize);
  sheet.addEventListener('cancel', event => {event.preventDefault();closeSize();});
  byId('close-review').addEventListener('click', closeHandReview);
  reviewSheet.addEventListener('cancel', event => {event.preventDefault();closeHandReview();});
  byId('open-replay').addEventListener('click', async () => {
    const error = byId('replay-error');
    error.hidden = true;
    const hand = reviewedHand;
    if (TableMode.needsRoom()) await TableMode.prepare();
    if (!reviewSheet.open || reviewedHand !== hand) return;
    try { HandReplayView.open(hand); }
    catch {
      HandReplayView.close();
      error.hidden = false;
    }
  });
  function submitSize(source, value) {
    if (LanTable.active()) {
      LanTable.submitSize(source, value);
      return;
    }
    if (!atTable || document.hidden || newerTable() || game !== source || game?.phase !== 'hero' || expireDecision() ||
        dealingGame || HandMotion.isRevealing(table) || ChipMotion.isAwarding(table)) return;
    const options = Hand.legal(game);
    const kind = options.raise ? 'raise' : 'bet';
    if (!options[kind] || !validSize(value, options)) return;
    const next = Hand.act(game, kind, value);
    if (sheet.open) closeSize(false);
    commitStep(next);
    byId('turn').focus({preventScroll:true});
  }
  byId('size-form').addEventListener('submit', event => {
    event.preventDefault();
    if (draft && draft.value !== null) submitSize(draft.source, draft.value);
  });
  window.addEventListener('popstate', route);
  window.addEventListener('tableviewchange', () => {
    if (!roomRoute || TableMode.needsRoom()) return;
    roomRoute = null;
    route();
  });
  window.addEventListener('hashchange', event => {
    if (location.hash.startsWith('#plan=') || isLanRoute() || (event.oldURL && isLanRoute(new URL(event.oldURL).hash))) route();
  });
  function pauseTable() {
    if (LanTable.active()) return;
    stopTimer();
    hideDecisionClock();
    stopSizeHold();
    finishPresentation();
    drawnGame = null;
    clearFeedback();
    ActionVoice.stop();
    ActionAudio.stop();
  }
  window.addEventListener('pagehide', pauseTable);
  window.addEventListener('pageshow', event => { if (event.persisted) render(); });
  document.addEventListener('visibilitychange', () => {
    if (LanTable.active()) return;
    if (document.hidden) pauseTable();
    else if (!newerTable()) render();
  });
  window.addEventListener('storage', event => {
    if (event.key === soundKey) {
      applySoundPreference(event.newValue !== 'off');
      if (soundEnabled) unlockSound();
    }
    if (!LanTable.active() && event.key === storageKey() && newerTable() && location.hash === sizeRoute()) go(tableRoute(), true);
  });
  HandPreferences.subscribe((next, previous) => {
    if (next.tableEffects !== previous.tableEffects) {
      ActionAudio.setEnabled(soundEnabled && next.tableEffects);
      if (soundEnabled && next.tableEffects) ActionAudio.unlock();
    }
    if (!atTable) return;
    const freeMode = game.config.gameMode === 'free';
    if (next.showAiStyle !== previous.showAiStyle) TableView.setShowAiStyle(table, freeMode && next.showAiStyle);
    if (next.amountUnit !== previous.amountUnit) refreshSizeAmounts();
    if (next.amountUnit !== previous.amountUnit || (freeMode && next.showAiCards !== previous.showAiCards))
      render({keepSchedule:true});
  });
  LanTable.attach({
    command, sizeCommand, describe, openSize, discardDraft, refreshSizeAmounts, showTime, clearFeedback, playFeedback,
    finishPresentation, currentAction:() => actionEvent,
    enter() {
      leaveTable();
      GtoTable.close();
      byId('lobby').hidden = true;
      byId('profile-tools').hidden = true;
      byId('sound').hidden = false;
      byId('table-tools').hidden = false;
      byId('practice-table-meta').hidden = true;
      byId('work').hidden = false;
      byId('work').setAttribute('aria-label', '同 Wi-Fi 联机对局');
      document.body.dataset.mode = 'lan';
      HandPreferences.setFreeMode(false);
    },
    exit() {
      showLobby({lan:isLanRoute()});
    }
  });
  boot();
  LobbySetup.boot(game?.config, game?.seats);
  route();
})();
