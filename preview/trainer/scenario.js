(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const form = byId('practice-form');
  const hands = byId('practice-hands');
  const seats = byId('practice-seats');
  const positions = byId('practice-positions');
  const depthSlider = byId('practice-depths');
  const extraDepths = byId('practice-previous-depths');
  const customDepthButton = byId('practice-custom-depth');
  const quickDepths = [...form.querySelectorAll('[data-depth]')];
  const modeButtons = [...document.querySelectorAll('[data-practice]')];
  const modeDescriptions = {
    aces:'每手拿到一对 A',
    dealer:'每手都坐在庄位',
    custom:'自己指定底牌、座位和筹码'
  };
  for (const button of modeButtons) {
    const caption = document.createElement('small');
    caption.textContent = modeDescriptions[button.dataset.practice];
    button.append(caption);
  }
  const historyIcon = byId('hand-history-button').querySelector('svg');
  if (historyIcon) byId('practice-history').prepend(historyIcon.cloneNode(true));
  const libraryDialog = byId('practice-library-dialog');
  const savedButton = byId('practice-saved');
  const saveButton = byId('practice-save');
  const defaultDepths = [50, 100, 200];
  const unrestrictedSeats = [6, 7, 8, 9];
  const unrestrictedPositions = ['BTN', 'SB', 'BB'];
  const blankScenario = {hands:[], positions:[], depths:[], seatCounts:unrestrictedSeats};
  const modes = {
    aces: {...blankScenario, hands:['AA']},
    dealer: {...blankScenario, positions:['BTN']},
    custom: blankScenario
  };
  const positionLabels = {
    BTN:'庄位', SB:'小盲位', BB:'大盲位', UTG:'枪口位', 'UTG+1':'枪口后一位',
    MP:'中间位', LJ:'LJ 位', HJ:'HJ 位', CO:'关煞位'
  };
  let selectedPositions = new Set();
  let selectedDepths = new Set();
  let previousDepths = new Set();
  let customDepth = false;
  let selectedMode = 'aces';
  let saved = ScenarioPlans.list();
  let confirmingDelete = null;
  let draftInitialized = false;
  let handSignature = '';

  const split = value => value.normalize('NFKC').split(/[\s,、，]+/).filter(Boolean);
  const handTokens = () => [...new Set(split(hands.value)
    .map(token => token.slice(0, 2).toUpperCase() + token.slice(2).toLowerCase()))];
  const compact = values => values.length <= 3 ? values.join(' / ') :
    values.slice(0, 2).join(' / ') + ' 等 ' + values.length + ' 项';
  const isDefaultDepths = values => values.length === defaultDepths.length &&
    defaultDepths.every(depth => values.includes(depth));
  const isUnrestricted = scenario => Boolean(scenario.seatCounts?.length);
  const currentHandSignature = () => JSON.stringify([handTokens().sort(), ScenarioCardPicker.getSelection()]);

  function readFields() {
    const handList = handTokens();
    const handError = handList.find(token => !Hand.scenarioHands.includes(token));
    const depthList = new Set([...selectedDepths, ...previousDepths]);
    if (customDepth) depthList.add(depthSlider.valueAsNumber);
    const handSelection = ScenarioCardPicker.getSelection();
    const scenario = {
      hands:handList, positions:[...selectedPositions], depths:[...depthList].sort((a,b) => a-b),
      ...(handSelection ? {handSelection} : {}),
      ...(seats.value === 'any' ? {seatCounts:unrestrictedSeats} : {})
    };
    return {seatCount:seats.value === 'any' ? 6 : Number(seats.value), scenario, handError};
  }

  function handSummary(scenario) {
    const lockedRank = scenario.handSelection?.lockedRank;
    const summary = scenario.hands.length ? compact(scenario.hands) : '底牌随机';
    return lockedRank ? '锁定 ' + (lockedRank === 'T' ? '10' : lockedRank) + ' · ' + summary : summary;
  }

  function describe({seatCount, scenario}) {
    const {positions:positionList, depths:depthList} = scenario;
    return [
      isUnrestricted(scenario) ? '不限人数' : seatCount + ' 人桌',
      handSummary(scenario),
      positionList.length === 1 ? positionLabels[positionList[0]] : positionList.length ? compact(positionList) : '位置随机',
      depthList.length && !isDefaultDepths(depthList) ? compact(depthList.map(depth => depth + ' BB')) : '深度随机'
    ].join(' · ');
  }

  function makeConfig(seatCount, scenario) {
    return Hand.config({
      seatCount, smallBlind:1, bigBlind:2, startingStack:100,
      gameMode:'scenario', mode:'preset', preset:'beginner',
      scenario:{...scenario, depths:scenario.depths.length ? scenario.depths : defaultDepths}
    });
  }

  function renderMode() {
    for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.practice === selectedMode));
    const plan = saved.find(item => item.id === selectedMode);
    savedButton.toggleAttribute('data-selected', Boolean(plan));
    byId('practice-saved-state').textContent = plan ? plan.name : saved.length ? String(saved.length) : '';
    saveButton.hidden = selectedMode !== 'custom';
  }

  function render({validate = false} = {}) {
    const {seatCount, scenario, handError} = readFields();
    const error = byId('practice-hands-error');
    const showError = Boolean(handError && (validate || hands.dataset.checked));
    error.hidden = !showError;
    error.textContent = showError ? '无法识别「' + handError + '」。请输入 AA、AKs、AKo 等牌型。' : '';
    if (showError) hands.setAttribute('aria-invalid', 'true');
    else hands.removeAttribute('aria-invalid');
    for (const button of positions.querySelectorAll('[data-position]')) {
      const value = button.dataset.position;
      button.setAttribute('aria-pressed', String(value ? selectedPositions.has(value) : !selectedPositions.size));
    }
    for (const button of quickDepths) {
      const value = button.dataset.depth;
      button.setAttribute('aria-pressed', String(value ? selectedDepths.has(Number(value)) : !scenario.depths.length));
    }
    customDepthButton.setAttribute('aria-pressed', String(customDepth));
    byId('practice-depth-slider').hidden = !customDepth;
    const sliderValue = depthSlider.value + ' BB';
    byId('practice-depth-value').textContent = sliderValue;
    depthSlider.setAttribute('aria-valuetext', sliderValue);
    byId('practice-summary').textContent = handError ? '检查起手牌后，即可开始。' : describe({seatCount, scenario});
    renderMode();
  }

  function renderPositions() {
    const available = seats.value === 'any' ? unrestrictedPositions : Hand.scenarioPositions(Number(seats.value));
    const removed = [...selectedPositions].filter(position => !available.includes(position));
    selectedPositions = new Set([...selectedPositions].filter(position => available.includes(position)));
    byId('practice-position-status').textContent = removed.length
      ? '已移除 ' + removed.join('、') + (selectedPositions.size ? '。' : '，位置已改为随机。') : '';
    positions.replaceChildren(...['', ...available].map(value => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.position = value;
      button.textContent = value || '随机';
      if (value) {
        button.title = positionLabels[value];
        button.setAttribute('aria-label', value + ' · ' + button.title);
      }
      return button;
    }));
  }

  function renderPreviousDepths() {
    extraDepths.hidden = !previousDepths.size;
    extraDepths.replaceChildren(...Array.from(previousDepths, depth => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = depth + ' BB ×';
      button.setAttribute('aria-label', '移除已保留的 ' + depth + ' BB');
      button.addEventListener('click', () => {
        previousDepths.delete(depth);
        markCustom();
        renderPreviousDepths();
        render();
        customDepthButton.focus();
      });
      return button;
    }));
  }

  function setDraft(seatCount, scenario) {
    delete hands.dataset.checked;
    seats.value = isUnrestricted(scenario) ? 'any' : String(seatCount);
    hands.value = scenario.hands.join('、');
    ScenarioCardPicker.setSelection(scenario.handSelection);
    handSignature = currentHandSignature();
    selectedPositions = new Set(scenario.positions);
    const chosen = isDefaultDepths(scenario.depths) ? [] : scenario.depths;
    selectedDepths = new Set(chosen.filter(depth => defaultDepths.includes(depth)));
    const extra = chosen.filter(depth => !selectedDepths.has(depth));
    const sliderChoice = extra.find(depth => depth >= 20 && depth <= 300 && depth % 5 === 0);
    customDepth = sliderChoice !== undefined;
    depthSlider.value = sliderChoice ?? 150;
    previousDepths = new Set(extra.filter(depth => depth !== sliderChoice));
    renderPositions();
    renderPreviousDepths();
    render();
  }

  function markCustom() {
    draftInitialized = true;
    if (selectedMode !== 'custom') {
      selectedMode = 'custom';
      byId('practice-mode-status').textContent = '已切换到新自定义。';
    }
  }

  function read() {
    const {seatCount, scenario, handError} = readFields();
    if (handError) {
      render({validate:true});
      ScenarioCardPicker.showTextInput();
      hands.focus();
      return null;
    }
    return makeConfig(seatCount, scenario);
  }

  hands.addEventListener('input', () => {
    const signature = currentHandSignature();
    if (signature !== handSignature) markCustom();
    handSignature = signature;
    render();
  });
  hands.addEventListener('blur', () => { hands.dataset.checked = 'true'; render(); });
  seats.addEventListener('change', () => { markCustom(); renderPositions(); render(); });
  positions.addEventListener('click', event => {
    const button = event.target.closest('[data-position]');
    if (!button) return;
    const value = button.dataset.position;
    if (!value && !selectedPositions.size) return;
    markCustom();
    byId('practice-position-status').textContent = '';
    if (!value) selectedPositions.clear();
    else if (!selectedPositions.delete(value)) selectedPositions.add(value);
    render();
  });
  for (const button of quickDepths) {
    button.addEventListener('click', () => {
      const value = Number(button.dataset.depth);
      if (!value && !selectedDepths.size && !customDepth && !previousDepths.size) return;
      markCustom();
      if (value) {
        if (!selectedDepths.delete(value)) selectedDepths.add(value);
      } else {
        selectedDepths.clear();
        previousDepths.clear();
        customDepth = false;
        renderPreviousDepths();
      }
      render();
    });
  }
  customDepthButton.addEventListener('click', () => {
    customDepth = !customDepth;
    markCustom();
    render();
  });
  depthSlider.addEventListener('input', () => {
    if (!customDepth) return;
    markCustom();
    render();
  });
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      const mode = button.dataset.practice;
      if (mode === selectedMode) return;
      selectedMode = mode;
      draftInitialized = true;
      byId('practice-mode-status').textContent = '';
      setDraft(6, modes[mode]);
    });
  }

  function updateSaved() {
    saved = ScenarioPlans.list();
    if (selectedMode.startsWith('plan-') && !saved.some(plan => plan.id === selectedMode)) markCustom();
    renderMode();
  }

  function optionButton(label, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', handler);
    return button;
  }

  function renderLibrary() {
    byId('practice-library-count').textContent = saved.length + ' / ' + ScenarioPlans.LIMIT;
    byId('practice-library-status').textContent = saved.length ? '' : '还没有保存的情景。';
    const rows = saved.map(plan => {
      const row = document.createElement('li');
      row.dataset.practicePlan = plan.id;
      const use = optionButton('', () => {
        selectedMode = plan.id;
        draftInitialized = true;
        setDraft(plan.config.seatCount, plan.config.scenario);
        byId('practice-mode-status').textContent = '已应用「' + plan.name + '」。';
        libraryDialog.close();
      });
      const name = document.createElement('strong');
      name.textContent = plan.name;
      const detail = document.createElement('small');
      detail.textContent = describe(plan.config);
      use.className = 'practice-plan-use';
      use.append(name, detail);
      use.setAttribute('aria-pressed', String(plan.id === selectedMode));
      const actions = document.createElement('div');
      actions.className = 'practice-plan-actions';
      if (confirmingDelete === plan.id) {
        actions.append(optionButton('确认删除', async () => {
          const controls = [...libraryDialog.querySelectorAll('button')];
          controls.forEach(button => { button.disabled = true; });
          const error = byId('practice-library-error');
          error.hidden = true;
          try {
            await ScenarioPlans.remove(plan.id);
            confirmingDelete = null;
            updateSaved();
            renderLibrary();
            byId('practice-library-status').textContent = '已删除「' + plan.name + '」。';
            (libraryDialog.querySelector('.practice-plan-use') ?? libraryDialog.querySelector('.plan-dismiss')).focus();
          } catch (err) {
            error.hidden = false;
            error.textContent = err.message;
          } finally {
            controls.forEach(button => { button.disabled = false; });
          }
        }), optionButton('取消', () => {
          confirmingDelete = null;
          renderLibrary();
          byId('practice-saved-list').querySelector('[data-practice-plan="' + plan.id + '"] .practice-plan-remove')?.focus();
        }));
      } else {
        const remove = optionButton('删除', () => {
          confirmingDelete = plan.id;
          renderLibrary();
          byId('practice-saved-list').querySelector('[data-practice-plan="' + plan.id + '"] .practice-plan-actions button')?.focus();
        });
        remove.className = 'practice-plan-remove';
        remove.setAttribute('aria-label', '删除「' + plan.name + '」');
        actions.append(remove);
      }
      row.append(use, actions);
      return row;
    });
    byId('practice-saved-list').replaceChildren(...rows);
  }

  savedButton.addEventListener('click', () => {
    updateSaved();
    confirmingDelete = null;
    byId('practice-library-error').hidden = true;
    renderLibrary();
    libraryDialog.showModal();
  });
  libraryDialog.addEventListener('cancel', event => {
    if (libraryDialog.querySelector('button:disabled')) event.preventDefault();
  });
  saveButton.addEventListener('click', () => {
    const config = read();
    if (!config) return;
    PlanDialog.openSave({
      config, describe, trigger:saveButton, title:'保存情景', nameLabel:'情景名称',
      async onSave(name) {
        const plan = await ScenarioPlans.save(name, config);
        selectedMode = plan.id;
        updateSaved();
        byId('practice-mode-status').textContent = '已保存「' + plan.name + '」。';
      }
    });
  });
  window.addEventListener('storage', event => {
    if (!ScenarioPlans.isStorageKey(event.key)) return;
    updateSaved();
    if (libraryDialog.open && !libraryDialog.querySelector('button:disabled')) renderLibrary();
  });

  function showProgress(hand, phase) {
    const resume = byId('practice-resume');
    const start = byId('practice-start');
    resume.hidden = byId('practice-previous').hidden = !hand;
    const replacesActive = Boolean(hand && hand.phase !== 'result');
    byId('practice-replace').hidden = !replacesActive;
    if (replacesActive) start.setAttribute('aria-describedby', 'practice-replace');
    else start.removeAttribute('aria-describedby');
    start.firstElementChild.textContent = hand ? '开始新训练' : '开始训练';
    if (!hand) return;
    byId('practice-resume-hand').textContent = '第 ' + hand.handNumber + ' 手 · ' + phase;
    byId('practice-resume-progress').textContent = describe(hand.config);
  }

  function showHand(hand) {
    const config = hand.config;
    const hero = hand.seats[hand.hero];
    byId('practice-hand-number').textContent = '第 ' + hand.handNumber + ' 手';
    const conditions = [
      handSummary(config.scenario),
      positionLabels[hero.position] || hero.position, '开手 ' + hero.startStack + ' BB'
    ];
    if (isUnrestricted(config.scenario)) conditions.unshift(config.seatCount + ' 人桌');
    byId('practice-hand-context').textContent = conditions.join(' · ');
  }

  setDraft(6, modes.aces);
  globalThis.ScenarioSetup = Object.freeze({
    read, describe, showProgress, showHand,
    offerDraft(config) {
      if (draftInitialized || !config) return;
      draftInitialized = true;
      const savedPlan = saved.find(plan => Hand.sameConfig(config, plan.config));
      const preset = ['aces', 'dealer'].find(mode => Hand.sameConfig(config, makeConfig(6, modes[mode])));
      selectedMode = savedPlan?.id ?? preset ?? 'custom';
      setDraft(config.seatCount, config.scenario);
    }
  });
})();
