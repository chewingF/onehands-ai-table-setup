(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const lobby = byId('lobby');
  const setup = byId('standard-format');
  const { presets, labels } = OpponentStyles;
  const styleIds = ['灰鸮', '青鹤', '灰狼', '赤狐', '岩羊', 'GTO'];
  const footprint = '<path d="M4.7 14.2c-.7-1.5-.7-4.3.3-5.9.8-1.2 2.7-1.4 3.5.2.8 1.6.6 4.1-.2 5.7z" fill="currentColor" stroke="none"/>' +
    '<path d="M4.9 16.1h3.6v2.1a1.8 1.8 0 1 1-3.6 0z" fill="currentColor" stroke="none"/>';
  const styleMarks = {
    灰鸮: '<path d="M12 3.5V20M8.5 20h7M4 7h16M6 7l-3 7h6L6 7zm12 0-3 7h6l-3-7zM3 14a3 3 0 0 0 6 0m6 0a3 3 0 0 0 6 0"/>',
    青鹤: `<g transform="rotate(-20 7.2 14)">${footprint}</g><g transform="translate(8 -4) rotate(16 7 12)">${footprint}</g>`,
    灰狼: '<path d="M13 2.7c.7 4.1-2.8 5.2-2.2 8.5 1.6-.8 2.7-2.1 2.9-3.7 3 .9 5.4 4.4 5.4 7.3a7.1 7.1 0 0 1-14.2 0c0-4.5 3.3-7.6 8.1-12.1z"/><path d="M12.2 14.2c.3 1.6 2 2.8 2 4.1a2.3 2.3 0 0 1-4.6 0c0-1.3 1.1-2.7 2.6-4.1z"/>',
    赤狐: '<path d="M2.5 7.5c3.4.4 6.1.2 9.5-1.3 3.4 1.5 6.1 1.7 9.5 1.3l-.9 6.6c-.6 3.9-5.1 5.4-7.5 2.4L12 15.1l-1.1 1.4c-2.4 3-6.9 1.5-7.5-2.4z"/><path d="m6.2 11.1 3.1 1.1m5.4 0 3.1-1.1"/>',
    岩羊: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>',
    GTO: '<path d="M12 7.2v4.2m-7.6 4.8v-4.8h15.2v4.8M12 11.4v4.8"/><rect x="9.4" y="2.8" width="5.2" height="4.4" rx="1"/>' +
      '<rect x="2.3" y="16.3" width="4.2" height="4.2" rx=".65"/><rect x="9.9" y="16.3" width="4.2" height="4.2" rx=".65"/><rect x="17.5" y="16.3" width="4.2" height="4.2" rx=".65"/>'
  };
  const modes = { preset: '预设牌局', counts: '按配置随机', seats: '按座位指定' };
  const spots = {
    6: [[16,65], [21,29], [50,12], [79,29], [84,65]],
    7: [[15,69], [13,43], [32,17], [68,17], [87,43], [85,69]],
    8: [[16,72], [12,48], [24,24], [50,11], [76,24], [88,48], [84,72]],
    9: [[17,73], [12,51], [17,30], [38,12], [62,12], [83,30], [88,51], [83,73]]
  };

  function button(text) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    return el;
  }

  function setStyleLabel(element, id, text = labels[id]) {
    element.innerHTML = '<svg class="style-mark" aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + styleMarks[id] + '</svg>';
    element.append(text);
  }

  function options(values, label) {
    return values.map(value => '<option value="' + value + '">' + label(value) + '</option>').join('');
  }
  const rebuyLabel = below => below === 0 ? '不可补码' : '低于 ' + below + ' BB';

  setup.innerHTML = `
    <button type="button" id="setup-summary" aria-expanded="false" aria-controls="setup-details">
      <span id="desk-summary"></span><span class="setup-edit">桌况设置</span><span class="setup-chevron" aria-hidden="true"></span>
      <span class="club-stakes" aria-hidden="true"><b id="club-seats"></b><b id="club-blind"></b><b id="club-stack"></b></span>
    </button>
    <div id="setup-details" hidden>
      <div class="setup-side">
        <div class="setup-stakes">
          <label>牌桌人数<select id="seat-count">${options([6,7,8,9], n => n + ' 人')}</select></label>
          <label>盲注<select id="blind-level">${options([1,2,4,10,20,50,100], big => big / 2 + ' / ' + big)}</select></label>
          <label>起始筹码<select id="starting-bb" aria-describedby="stack-depth">${options([100,200,500,1000], n => n + ' BB')}</select></label>
          <label>AI 自动补码<select id="ai-rebuy-below" aria-describedby="ai-rebuy-hint">${options(Hand.aiRebuyOptions, rebuyLabel)}</select></label>
          <p id="stack-depth" aria-live="polite">每人 <b data-chips></b> 筹码</p>
          <p id="ai-rebuy-hint"></p>
        </div>
      </div>
      <fieldset class="setup-opponents">
        <legend class="sr">对手牌风</legend>
        <div class="setup-modes" role="group" aria-label="分配方式"></div>
        <div id="preset-setup">
          <div id="preset-options" role="region" aria-label="预设牌局列表" tabindex="0">
            <div id="plan-library">
              <div id="last-list" class="setup-presets plan-list" hidden></div>
              <div id="personal-heading" class="plan-subhead" hidden><span class="plan-heading">个人方案</span>
                <button type="button" id="preset-manage" data-manage-plans>管理个人方案</button></div>
              <div id="personal-list" class="setup-presets plan-list" hidden></div>
            </div>
            <div id="builtin-heading" class="plan-heading" hidden>内置预设</div>
            <div id="builtin-plans" class="setup-presets"></div>
          </div>
          <ul id="preset-recipe" aria-label="本桌牌风配置" aria-live="polite" aria-atomic="true"></ul>
        </div>
        <div id="count-setup" hidden>
          <p id="count-status" role="status" aria-atomic="true">
            <span class="count-total">已分配 <strong id="count-total"></strong> / <b id="count-capacity"></b> 位对手</span>
            <span class="count-state"><i aria-hidden="true"></i><span id="count-message"></span></span>
          </p>
          <div class="setup-meter" aria-hidden="true"></div>
          <details id="count-roster">
            <summary><span>选择自定义牌手</span><span id="count-roster-total"></span></summary>
            <p id="count-roster-hint">每位自定义牌手占一个对手名额，剩余名额按普通牌风分配。</p>
            <p id="count-roster-empty" hidden>还没有可选的自定义牌手。</p>
            <div id="count-roster-list" role="group" aria-label="选择参与配置随机的自定义牌手" aria-describedby="count-roster-hint"></div>
            <button type="button" id="edit-roster" aria-haspopup="dialog" aria-controls="profiles-dialog">管理自定义牌手</button>
          </details>
          <p id="count-roster-notice" role="status"></p>
          <p id="count-style-heading">普通牌风</p>
          <div id="style-counts" role="group" aria-labelledby="count-style-heading"></div>
        </div>
        <div id="seat-styles" role="group" aria-label="按座位选择对手" hidden>
          <div id="setup-hero"></div>
        </div>
        <div id="plan-controls" class="plan-save-controls" hidden>
          <div class="plan-save-line"><span id="plan-save-note" role="status"></span><span id="plan-capacity"></span></div>
          <div class="plan-save-row"><button type="button" id="plan-save" data-save-plan>保存为个人方案</button>
            <button type="button" id="editor-manage" data-manage-plans hidden>管理个人方案</button></div>
        </div>
      </fieldset>
    </div>`;

  const seats = byId('seat-count');
  const blind = byId('blind-level');
  const stack = byId('starting-bb');
  const rebuy = byId('ai-rebuy-below');
  const gameModePicker = byId('game-mode');
  const summary = byId('setup-summary');
  const details = byId('setup-details');
  const arena = byId('seat-styles');
  const hero = byId('setup-hero');
  const roster = byId('count-roster');
  const rosterList = byId('count-roster-list');
  const rosterNotice = byId('count-roster-notice');
  byId('edit-roster').onclick = event => event.currentTarget.dispatchEvent(new Event('editroster', {bubbles:true}));
  const menu = document.createElement('div');
  menu.id = 'seat-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '选择座位对手');
  menu.hidden = true;
  document.body.append(menu);
  const customGroup = document.createElement('div');
  customGroup.className = 'seat-custom-options';
  customGroup.setAttribute('role', 'group');
  customGroup.setAttribute('aria-label', '自定义牌手');
  menu.append(customGroup);
  const feedbackLine = document.createElement('p');
  feedbackLine.id = 'plan-feedback';
  feedbackLine.className = 'plan-feedback';
  feedbackLine.setAttribute('role','status');
  feedbackLine.hidden = true;
  const shareActions = document.createElement('div');
  shareActions.className = 'plan-share-actions';
  shareActions.hidden = true;
  const shareCurrent = button('分享当前配置');
  const importConfig = button('导入配置');
  for (const control of [shareCurrent, importConfig]) control.setAttribute('aria-haspopup','dialog');
  shareActions.append(shareCurrent,importConfig);
  details.querySelector('.setup-side').append(shareActions,feedbackLine);

  let count = 6;
  let gameMode = 'training';
  let mode = 'preset';
  let preset = 'beginner';
  let library = {last:null, plans:[]};
  let lastRoster;
  let selected = {kind:'builtin',id:'beginner',name:presets.beginner.label};
  let transientLast = null;
  let feedback = '';
  let pickedPreset = false;
  const planRows = new Map();
  let openSeat = null;
  const countDrafts = new Map();
  const seatDrafts = new Map();
  const customIdsBySeat = new Map();
  const countCustomIds = new Set();

  function styleCounts(styles) {
    return Object.fromEntries(styleIds.map(id => [id,styles.filter(style => style === id).length]));
  }
  function countsWithStyles(allocation, extraStyles) {
    const counts = {...allocation};
    for (const style of extraStyles) counts[style]++;
    return counts;
  }
  function savedCustomSeats(config) {
    const seats = lastRoster && Hand.sameConfig(lastRoster.config, config) ? lastRoster.seats : [];
    const fallback = presets[preset].styles;
    return Array.from({length:config.customCount ?? 0}, (_, i) => seats[i] ?? {style:fallback[i]});
  }
  function portableCounts(config) {
    return countsWithStyles(config.counts, savedCustomSeats(config).map(seat => seat.style));
  }
  // For a stored mix, round its proportions to a full table of the requested size.
  function scaleCounts(original, capacity) {
    const total = Object.values(original).reduce((a,b) => a+b,0);
    if (!total) return {...original};
    const result = {};
    const ranked = styleIds.map(id => {
      const exact = (original[id] || 0) * capacity / total;
      result[id] = Math.floor(exact);
      return {id, fraction:exact - result[id]};
    }).sort((a,b) => b.fraction - a.fraction);
    const extra = capacity - Object.values(result).reduce((a,b) => a+b,0);
    for (const {id} of ranked.slice(0,extra)) result[id]++;
    return result;
  }
  function presetLineup() {
    const src = selected.config;
    const fallback = presets[preset].styles.slice(0,count-1);
    if (!src || src.mode === 'preset') return fallback;
    if (src.styles) return fallback.map((id,i) => src.styles[i] ?? id);
    const mix = scaleCounts(portableCounts(src),count-1);
    return styleIds.flatMap(id => Array(mix[id]).fill(id));
  }
  function presetCounts() {
    return selected.config?.mode === 'counts' ? scaleCounts(portableCounts(selected.config),count-1) : styleCounts(presetLineup());
  }
  function counts() {
    if (countDrafts.has(count)) return countDrafts.get(count);
    if (selected.kind === 'draft' && selected.dealMode === 'seats' && seatDrafts.has(count))
      return styleCounts(seatDrafts.get(count));
    return presetCounts();
  }
  function lineup() {
    if (seatDrafts.has(count)) return seatDrafts.get(count);
    const mix = selected.kind === 'draft' && selected.dealMode === 'counts' && countDrafts.get(count);
    if (mix) {
      const customStyles = customOpponents().map(profile => profile.style);
      const assigned = [...styleIds.flatMap(id => Array(mix[id]).fill(id)), ...customStyles];
      if (assigned.length === count - 1) return assigned;
    }
    return presetLineup();
  }
  function customSeats(opponents = PlayerProfiles.read().opponents) {
    if (dealMode() !== 'seats') return [];
    return Array.from({length:count - 1}, (_, i) => opponents.find(item => item.id === customIdsBySeat.get(i)));
  }
  function rosterSelection(opponents, capacity = count - 1) {
    return Array.from(countCustomIds, id => opponents.find(profile => profile.id === id))
      .filter(Boolean).slice(0, capacity);
  }
  function customOpponents(opponents = PlayerProfiles.read().opponents) {
    return dealMode() === 'counts' ? rosterSelection(opponents) : [];
  }

  // Opening an editor previews another representation. Only an edit changes
  // how a named table will be dealt. Keep its original recipe as the draft seed.
  function dealMode() {
    if (selected.kind === 'builtin') return mode;
    if (selected.kind === 'draft') return selected.dealMode;
    return selected.config ? selected.config.mode ?? 'seats' : mode;
  }
  function markEdited(allocationMode = dealMode()) {
    if (selected.kind === 'builtin') return;
    selected = {kind:'draft',name:'新设置',config:selected.config,dealMode:allocationMode};
    feedback = '';
  }
  function savableConfig() {
    if (mode !== 'preset') return read(mode, true);
    if (selected.kind !== 'draft') return null;
    const deal = dealMode();
    return read(deal === 'preset' ? 'counts' : deal, true);
  }

  function resizeDraft(newCount) {
    const newCapacity = newCount - 1;
    const prior = countDrafts.get(newCount) ?? countDrafts.get(count);
    if (prior) {
      const ordinaryCapacity = newCapacity - rosterSelection(PlayerProfiles.read().opponents, newCapacity).length;
      const total = Object.values(prior).reduce((a,b) => a + b, 0);
      // Keep the selected custom opponents first, then scale the ordinary mix to fit.
      countDrafts.set(newCount, total > ordinaryCapacity ? scaleCounts(prior,ordinaryCapacity) : {...prior});
    }
    if (!seatDrafts.has(newCount) && seatDrafts.has(count)) {
      const old = lineup();
      seatDrafts.set(newCount, presets[preset].styles.slice(0,newCapacity).map((id,i) => old[i] ?? id));
    }
    count = newCount;
  }

  const modeButtons = Object.entries(modes).map(([id,name]) => {
    const b = button(name);
    b.dataset.mode = id;
    b.setAttribute('aria-controls', {preset:'preset-setup',counts:'count-setup',seats:'seat-styles'}[id]);
    b.onclick = () => {
      closeMenu();
      feedback = '';
      mode = id;
      if (id === 'preset') reconcileChoice();
      update();
    };
    setup.querySelector('.setup-modes').append(b);
    return b;
  });

  const presetButtons = Object.entries(presets).map(([id,choice]) => {
    const b = button('');
    b.dataset.preset = id;
    const title = document.createElement('strong');
    const hint = document.createElement('small');
    title.textContent = choice.label;
    hint.textContent = choice.description;
    b.append(title,hint);
    b.onclick = () => {
      pickedPreset = true;
      selectChoice({kind:'builtin',id});
      update();
    };
    byId('builtin-plans').append(b);
    return b;
  });

  const rows = styleIds.map(id => {
    const row = document.createElement('div');
    row.className = 'setup-count-row';
    row.dataset.style = id;
    const name = document.createElement('span');
    name.className = 'count-style-name';
    setStyleLabel(name,id);
    if (id === 'GTO') name.title = OpponentStyles.gtoDescription;
    const value = document.createElement('output');
    value.setAttribute('aria-label', labels[id] + '人数');
    const minus = button('−'), plus = button('+');
    for (const [step,b] of [[-1,minus],[1,plus]]) {
      b.dataset.delta = String(step);
      b.setAttribute('aria-label', (step < 0 ? '减少' : '增加') + labels[id]);
      b.onclick = () => {
        if (b.disabled) return;
        const draft = counts();
        countDrafts.set(count, {...draft, [id]:draft[id] + step});
        markEdited('counts');
        update();
      };
    }
    row.append(name,minus,value,plus);
    byId('style-counts').append(row);
    return {id,value,minus,plus};
  });

  const chairs = Array.from({length:8}, (_,i) => {
    const b = button('');
    b.className = 'setup-seat';
    b.dataset.seat = String(i + 1);
    b.setAttribute('aria-haspopup','menu');
    b.setAttribute('aria-controls',menu.id);
    b.setAttribute('aria-expanded','false');
    const chip = document.createElement('span');
    b.append(chip);
    arena.append(b);
    b.onclick = () => openMenu(i);
    b.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu(i);
      }
    };
    return b;
  });

  const picks = styleIds.map(id => {
    const b = button('');
    setStyleLabel(b,id,labels[id]);
    b.dataset.option = id;
    b.tabIndex = -1;
    b.setAttribute('role','menuitemradio');
    b.onclick = () => {
      if (openSeat === null) return;
      const draft = lineup().slice();
      const removedCustom = customIdsBySeat.delete(openSeat);
      if (draft[openSeat] !== id || removedCustom) {
        draft[openSeat] = id;
        seatDrafts.set(count,draft);
        markEdited('seats');
      }
      closeMenu(true);
      update();
    };
    menu.append(b);
    return b;
  });
  let customPicks = [];

  function showIdentity(container, profile) {
    const avatar = document.createElement('span');
    avatar.className = 'profile-avatar';
    PlayerProfiles.setPortrait(avatar, profile);
    avatar.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'setup-person-name';
    name.dir = 'auto';
    name.textContent = profile.name;
    name.title = profile.name;
    container.replaceChildren(avatar, name);
  }

  function customStyleLabel(opponent) {
    return labels[opponent.style] + (opponent.adjustments ? ' · 已调整' : '');
  }

  function renderCountRoster(opponents, selectedOpponents, allocation, remaining) {
    const selectedIds = new Set(selectedOpponents.map(item => item.id));
    const removed = countCustomIds.size - selectedIds.size;
    if (removed) {
      for (const id of countCustomIds) {
        if (!selectedIds.has(id)) countCustomIds.delete(id);
      }
      rosterNotice.textContent = '已取消 ' + removed + ' 位自定义牌手的选择，因牌手已删除或桌上名额不足。';
    }
    byId('count-roster-total').textContent = '已选 ' + selectedIds.size + ' 位';
    byId('count-roster-empty').hidden = opponents.length > 0;
    rosterList.hidden = opponents.length === 0;
    byId('count-roster-hint').textContent = remaining > 0 || opponents.length === selectedIds.size
      ? '每位自定义牌手占一个对手名额，剩余名额按普通牌风分配。'
      : '每位自定义牌手占一个对手名额。先减少任一普通牌风，或取消一位已选牌手。';

    const focusId = rosterList.contains(document.activeElement) ? document.activeElement.dataset.rosterId : null;
    let focusCheckbox;
    const entries = opponents.map(opponent => {
      const row = document.createElement('label');
      const identity = document.createElement('span');
      identity.className = 'count-roster-identity';
      showIdentity(identity, opponent);
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.rosterId = opponent.id;
      checkbox.checked = selectedIds.has(opponent.id);
      checkbox.disabled = !checkbox.checked && remaining === 0;
      checkbox.onchange = () => {
        if (!countDrafts.has(count)) countDrafts.set(count, {...allocation});
        if (checkbox.checked) countCustomIds.add(opponent.id);
        else countCustomIds.delete(opponent.id);
        rosterNotice.textContent = '';
        markEdited('counts');
        update();
      };
      const style = document.createElement('small');
      style.textContent = customStyleLabel(opponent) + (checkbox.disabled ? ' · 无剩余名额' : '');
      row.append(checkbox, identity, style);
      if (focusId === opponent.id && !checkbox.disabled) focusCheckbox = checkbox;
      return row;
    });
    rosterList.replaceChildren(...entries);
    if (focusId) (focusCheckbox || roster.querySelector('summary')).focus({preventScroll:true});
  }

  function describe(config) {
    const label = config.mode === 'preset' ? presets[config.preset].label : modes[config.mode ?? 'seats'];
    const rule = config.aiRebuyBelow === 0 ? 'AI 不可补码' : 'AI ' + rebuyLabel(config.aiRebuyBelow) + ' 补码';
    const gameLabel = config.gameMode === 'free' ? '自由模式' : '训练模式';
    return gameLabel + ' · ' + label + ' · ' + config.seatCount + ' 人桌 · ' + config.smallBlind + ' / ' + config.bigBlind + ' · ' + config.startingStack + ' BB · ' + rule;
  }
  function renderRecipe(container, config, showSeats = false) {
    const distribution = config.counts ?? styleCounts(config.styles);
    const lineup = showSeats && config.styles
      ? config.styles.map((id,i) => [id,'座位 ' + (i + 1) + ' · ' + labels[id]])
      : styleIds.filter(id => distribution[id]).map(id => [id,labels[id] + ' × ' + distribution[id]]);
    const items = lineup.map(([id,label]) => {
      const li = document.createElement('li');
      li.dataset.style = id;
      setStyleLabel(li,id,label);
      return li;
    });
    if (config.customCount) {
      const custom = document.createElement('li');
      custom.textContent = '自定义牌手 × ' + config.customCount;
      items.push(custom);
    }
    container.replaceChildren(...items);
  }
  function clearCustomSelection() {
    customIdsBySeat.clear();
    countCustomIds.clear();
    roster.open = false;
    rosterNotice.textContent = '';
  }
  function selectChoice(choice) {
    let name = '上次对局';
    if (choice.kind === 'builtin') name = presets[choice.id].label;
    if (choice.kind === 'plan') name = library.plans.find(plan => plan.id === choice.id).name;
    // Built-in choices keep the current stakes when selected manually.
    if (choice.config) loadStakes(choice.config);
    // Switching between the built-in recipes changes the default mix for unedited
    // tables. Applying a saved table starts the two editors from its own recipe.
    if (choice.kind !== 'builtin' || selected.kind !== 'builtin') {
      countDrafts.clear();
      seatDrafts.clear();
    }
    clearCustomSelection();
    selected = {kind:choice.kind,id:choice.id,name,config:choice.config};
    preset = choice.kind === 'builtin' ? choice.id : choice.config.preset ?? 'beginner';
    if (choice.kind === 'last' && choice.config.customCount) {
      const available = new Set(PlayerProfiles.read().opponents.map(profile => profile.id));
      const ordinary = {...choice.config.counts};
      for (const seat of savedCustomSeats(choice.config)) {
        if (available.has(seat.customId)) countCustomIds.add(seat.customId);
        else ordinary[seat.style]++;
      }
      countDrafts.set(count, ordinary);
    }
    mode = 'preset';
    feedback = '';
  }
  function choiceExists() {
    if (selected.kind === 'last') return Boolean(library.last);
    return selected.kind !== 'plan' || library.plans.some(plan => plan.id === selected.id);
  }
  function reconcileChoice() {
    if (selected.kind === 'draft') return;
    if (!choiceExists()) pickedPreset = false;
    if (!pickedPreset) {
      const next = TablePlans.defaultChoice(library);
      const same = selected.kind === next.kind && selected.id === next.id &&
        (next.kind === 'builtin' || Hand.sameConfig(selected.config,next.config));
      if (!same) selectChoice(next);
    } else if (selected.kind === 'last' && !Hand.sameConfig(selected.config,library.last) &&
        Hand.sameConfig(read(),selected.config)) {
      selectChoice({kind:'last',id:'last',config:library.last});
    }
  }
  function renderStoredRow(kind, id, name, config) {
    const key = kind + ':' + id;
    let row = planRows.get(key);
    if (!row) {
      row = button('');
      if (kind === 'last') { row.id = 'last-plan'; row.dataset.plan = 'last'; }
      else row.dataset.personalId = id;
      row.append(document.createElement('strong'),document.createElement('small'));
      row.onclick = () => {
        const current = kind === 'last' ? library.last : library.plans.find(plan => plan.id === id)?.config;
        if (!current) return;
        pickedPreset = true;
        selectChoice({kind,id,config:current});
        update();
      };
      planRows.set(key,row);
    }
    row.firstElementChild.textContent = name;
    row.lastElementChild.textContent = describe(config);
    row.setAttribute('aria-pressed',String(selected.kind === kind && selected.id === id));
    return row;
  }
  function renderLibrary() {
    const {last,plans} = library;
    const lastList = byId('last-list');
    lastList.hidden = !last;
    if (last) {
      const row = renderStoredRow('last','last','上次对局',last);
      if (!row.isConnected) lastList.append(row);
    }
    const list = byId('personal-list');
    list.hidden = byId('personal-heading').hidden = !plans.length;
    byId('builtin-heading').hidden = !last && !plans.length;
    for (const [i,plan] of plans.entries()) {
      const row = renderStoredRow('plan',plan.id,plan.name,plan.config);
      if (list.children[i] !== row) list.insertBefore(row,list.children[i] ?? null);
    }
    const activeIds = new Set(plans.map(plan => 'plan:' + plan.id));
    if (last) activeIds.add('last:last');
    for (const [key,row] of planRows) {
      if (!activeIds.has(key)) { row.remove(); planRows.delete(key); }
    }
    const showSave = mode !== 'preset' || selected.kind === 'draft';
    byId('plan-controls').hidden = !showSave;
    byId('plan-capacity').textContent = plans.length + ' / ' + TablePlans.LIMIT + (plans.length >= TablePlans.LIMIT ? ' · 已满' : '');
    byId('plan-save').disabled = plans.length >= TablePlans.LIMIT || !savableConfig();
    byId('editor-manage').hidden = !plans.length;
    const note = byId('plan-save-note');
    note.textContent = feedback || '个人方案';
    note.classList.toggle('plan-feedback',Boolean(feedback));
    feedbackLine.hidden = showSave || !feedback;
    feedbackLine.textContent = feedbackLine.hidden ? '' : feedback;
  }

  function render() {
    gameModePicker.querySelector(`[value="${gameMode}"]`).checked = true;
    const {player, opponents} = PlayerProfiles.read();
    const assigned = customSeats(opponents);
    showIdentity(hero, player);
    const allocation = counts();
    const selectedOpponents = rosterSelection(opponents);
    const total = Object.values(allocation).reduce((a,b) => a + b, selectedOpponents.length);
    const remaining = count - 1 - total;
    const currentLineup = lineup();
    seats.value = String(count);
    const deal = dealMode();
    const last = deal === 'counts' ? lastCountConfig() : null;
    shareCurrent.disabled = !read();
    const customCount = deal === 'counts' ? last?.customCount ?? selectedOpponents.length : assigned.filter(Boolean).length;
    const name = selected.kind !== 'builtin' || mode === 'preset' ? selected.name : modes[mode];
    const suffix = (deal === 'counts' && !last && remaining ? ' · 还差 ' + remaining + ' 位' : '') +
      (customCount ? ' · ' + customCount + ' 位自定义' : '');
    byId('desk-summary').textContent = count + ' 人桌 · ' + name + ' · ' + stack.value + ' BB' + suffix;
    byId('desk-summary').dataset.plan = name + suffix;
    byId('club-seats').textContent = count + ' 人';
    byId('club-blind').textContent = (Number(blind.value) / 2) + ' / ' + blind.value;
    byId('club-stack').textContent = stack.value + ' BB';
    byId('stack-depth').querySelector('b').textContent = (Number(stack.value) * Number(blind.value)).toLocaleString('zh-CN');
    byId('ai-rebuy-hint').textContent = Number(rebuy.value) === 0 ? 'AI 筹码归零后停打。' : '下一手发牌前补至起始筹码。';
    for (const b of modeButtons) b.setAttribute('aria-pressed',String(b.dataset.mode === mode));
    byId('preset-setup').hidden = mode !== 'preset';
    byId('count-setup').hidden = mode !== 'counts';
    arena.hidden = mode !== 'seats';
    for (const b of presetButtons) b.setAttribute('aria-pressed',String(selected.kind === 'builtin' && b.dataset.preset === preset));
    const recipe = deal === 'counts' ? last?.counts ?? allocation : deal === 'seats' ? styleCounts(currentLineup) : presetCounts();
    renderRecipe(byId('preset-recipe'),{counts:recipe,customCount:deal === 'counts' ? customCount : 0});
    renderLibrary();
    byId('count-setup').dataset.full = String(remaining === 0);
    byId('count-total').textContent = total;
    byId('count-capacity').textContent = count - 1;
    byId('count-message').textContent = remaining ? '还差 ' + remaining + ' 位' : '已满';
    const bars = Array.from({length:count - 1}, (_,i) => {
      const bar = document.createElement('i');
      bar.className = i < total ? 'filled' : '';
      return bar;
    });
    setup.querySelector('.setup-meter').replaceChildren(...bars);
    renderCountRoster(opponents, selectedOpponents, allocation, remaining);
    for (const {id,value,minus,plus} of rows) {
      value.value = allocation[id];
      const empty = allocation[id] === 0;
      value.classList.toggle('unassigned', empty);
      minus.disabled = empty;
      plus.disabled = remaining === 0;
    }
    chairs.forEach((b,i) => {
      b.hidden = i >= count - 1;
      if (b.hidden) return;
      const [x,y] = spots[count][i];
      b.style.left = x + '%';
      b.style.top = y + '%';
      const opponent = assigned[i];
      if (opponent) {
        showIdentity(b.firstElementChild, opponent);
        b.dataset.custom = opponent.id;
        b.setAttribute('aria-label', '从我顺时针第 ' + (i + 1) + ' 个对手座位，' + opponent.name + '，' +
          customStyleLabel(opponent) + '，选择对手');
        return;
      }
      const id = currentLineup[i];
      if (b.dataset.style !== id || b.dataset.custom) {
        delete b.dataset.custom;
        setStyleLabel(b.firstElementChild,id);
        b.dataset.style = id;
        b.setAttribute('aria-label','从我顺时针第 ' + (i + 1) + ' 个对手座位，当前' + labels[id] + '，选择牌风');
      }
    });
  }
  function update() {
    render();
    setup.dispatchEvent(new Event('setupchange'));
  }

  function closeMenu(focusTrigger = false) {
    if (openSeat === null) return;
    const trigger = chairs[openSeat];
    openSeat = null;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded','false');
    if (focusTrigger) trigger.focus({preventScroll:true});
  }

  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
  function placeMenu() {
    if (openSeat === null) return;
    const anchor = chairs[openSeat].getBoundingClientRect();
    const me = hero.getBoundingClientRect();
    const gap = 4, pad = 6;
    const panel = details.getBoundingClientRect();
    const viewport = {left:pad, top:pad, right:panel.right - pad, bottom:Math.min(innerHeight,panel.bottom) - pad};
    if (anchor.bottom < panel.top || anchor.top > viewport.bottom) {
      closeMenu();
      return;
    }
    // Each rectangle leaves the player marker clear. Compare space immediately above,
    // below and beside the tapped chair; the list scrolls when a full menu cannot fit.
    const spaces = [
      {...viewport, bottom:Math.min(viewport.bottom,me.top - gap)},
      {...viewport, right:Math.min(viewport.right,me.left - gap)},
      {...viewport, left:Math.max(viewport.left,me.right + gap)},
      {...viewport, top:Math.max(viewport.top,me.bottom + gap)}
    ];
    const width = menu.offsetWidth;
    const fullHeight = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
    const candidates = [];
    for (const s of spaces) {
      if (s.right - s.left < width || s.bottom <= s.top) continue;
      const left = clamp(anchor.left,s.left,s.right - width);
      if (left < anchor.right - gap && left + width > anchor.left + gap) {
        const down = anchor.bottom + gap, up = anchor.top - gap;
        if (down >= s.top && down < s.bottom)
          candidates.push({left,top:down,height:Math.min(fullHeight,s.bottom - down),order:0});
        if (up > s.top && up <= s.bottom) {
          const height = Math.min(fullHeight,up - s.top);
          candidates.push({left,top:up - height,height,order:1});
        }
      }
      const height = Math.min(fullHeight,s.bottom - s.top);
      const top = clamp(anchor.top,s.top,s.bottom - height);
      if (top >= anchor.bottom - gap || top + height <= anchor.top + gap) continue;
      const rightOf = anchor.right + gap, leftOf = anchor.left - gap - width;
      for (const side of [rightOf,leftOf]) {
        if (side >= s.left && side + width <= s.right) candidates.push({left:side,top,height,order:2});
      }
    }
    const best = candidates.sort((a,b) => b.height - a.height || a.order - b.order)[0];
    if (!best || best.height < 44) {
      closeMenu(true);
      return;
    }
    menu.style.left = best.left + 'px';
    menu.style.top = best.top + 'px';
    menu.style.maxHeight = best.height + 'px';
  }

  function openMenu(i) {
    if (openSeat === i) {
      closeMenu(true);
      return;
    }
    closeMenu();
    const panel = details.getBoundingClientRect();
    const missed = hero.getBoundingClientRect().bottom - panel.bottom + 6;
    const room = chairs[i].getBoundingClientRect().top - panel.top;
    if (missed > 0 && room > 0) details.scrollTop += Math.min(missed, room);
    openSeat = i;
    chairs[i].setAttribute('aria-expanded','true');
    const {opponents} = PlayerProfiles.read();
    const currentCustom = customSeats(opponents)[i];
    const occupied = new Set(customSeats(opponents).map(item => item?.id));
    customPicks = opponents.filter(item => !occupied.has(item.id) || item.id === currentCustom?.id).map(opponent => {
      const pick = button('');
      showIdentity(pick, opponent);
      const style = document.createElement('small');
      style.textContent = customStyleLabel(opponent);
      pick.append(style);
      pick.dataset.customId = opponent.id;
      pick.tabIndex = -1;
      pick.setAttribute('role', 'menuitemradio');
      pick.setAttribute('aria-checked', String(opponent.id === currentCustom?.id));
      pick.onclick = () => {
        if (openSeat === null) return;
        customIdsBySeat.set(openSeat, opponent.id);
        markEdited('seats');
        closeMenu(true);
        update();
      };
      return pick;
    });
    customGroup.replaceChildren(...customPicks);
    customGroup.hidden = !customPicks.length;
    const currentStyle = lineup()[i];
    for (const b of picks) b.setAttribute('aria-checked',String(!currentCustom && b.dataset.option === currentStyle));
    menu.hidden = false;
    menu.style.maxHeight = '';
    placeMenu();
    if (openSeat === null) return;
    const current = customPicks.find(pick => pick.dataset.customId === currentCustom?.id) ?? picks[styleIds.indexOf(currentStyle)];
    menu.scrollTop = current.offsetTop - (menu.clientHeight - current.offsetHeight) / 2;
    current.focus({preventScroll:true});
  }
  menu.onkeydown = e => {
    if (e.key === 'Tab' || e.key === 'Escape') {
      if (e.key === 'Escape') e.preventDefault();
      closeMenu(true);
      return;
    }
    const items = [...customPicks, ...picks];
    const i = items.indexOf(document.activeElement);
    const next = {ArrowDown:(i + 1) % items.length, ArrowUp:(i + items.length - 1) % items.length, Home:0, End:items.length - 1}[e.key];
    if (next !== undefined) {
      e.preventDefault();
      const item = items[next];
      item.focus({preventScroll:true});
      if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
      if (item.offsetTop + item.offsetHeight > menu.scrollTop + menu.clientHeight)
        menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
    }
  };
  function outside(e) {
    if (openSeat !== null && !menu.contains(e.target) && !arena.contains(e.target.closest?.('.setup-seat'))) closeMenu();
  }
  document.addEventListener('pointerdown',outside);
  document.addEventListener('focusin',outside);
  window.addEventListener('blur',() => closeMenu());
  window.addEventListener('resize',placeMenu);
  document.addEventListener('scroll',e => { if (!menu.contains(e.target)) placeMenu(); },true);

  function expand(open) {
    closeMenu();
    const opening = open && details.hidden;
    details.hidden = !open;
    shareActions.hidden = !open;
    lobby.dataset.expanded = String(open);
    summary.setAttribute('aria-expanded',String(open));
    if (opening) details.scrollTop = 0;
  }
  summary.onclick = () => {
    expand(details.hidden);
    summary.scrollIntoView({block:'nearest'});
  };
  lobby.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || details.hidden || openSeat !== null || event.defaultPrevented ||
        byId('standard-page').inert || event.target.tagName === 'SELECT') return;
    expand(false);
    summary.focus();
  });
  gameModePicker.onchange = event => {
    gameMode = event.target.value;
    // Only a saved count recipe can change its roster when leaving the saved mode.
    if (selected.kind === 'last' && selected.config.mode === 'counts') render();
    setup.dispatchEvent(new Event('setupchange'));
  };
  seats.onchange = () => {
    closeMenu();
    if (count !== Number(seats.value)) {
      resizeDraft(Number(seats.value));
      markEdited();
    }
    update();
  };
  blind.onchange = stack.onchange = rebuy.onchange = () => {
    closeMenu();
    if (selected.config && (selected.config.bigBlind !== Number(blind.value) ||
        selected.config.startingStack !== Number(stack.value) || selected.config.aiRebuyBelow !== Number(rebuy.value))) markEdited();
    update();
  };

  function lastCountConfig() {
    return selected.kind === 'last' && selected.config.mode === 'counts' &&
      gameMode === (selected.config.gameMode ?? 'training') ? selected.config : null;
  }

  function read(allocationMode = dealMode(), includeCustomStyles = false) {
    const common = {seatCount:count, bigBlind:Number(blind.value), smallBlind:Number(blind.value)/2,
      startingStack:Number(stack.value), aiRebuyBelow:Number(rebuy.value), gameMode};
    if (!Number.isSafeInteger(common.startingStack * 2 * count)) return null;
    if (allocationMode === 'preset') return Hand.config({...common,mode:'preset',preset});
    if (allocationMode === 'seats') {
      const assigned = includeCustomStyles ? customSeats() : [];
      return Hand.config({...common,mode:'seats',styles:lineup().map((style, i) => assigned[i]?.style ?? style)});
    }
    const last = lastCountConfig();
    if (last) return includeCustomStyles ? Hand.config({...common,mode:'counts',counts:portableCounts(last)}) : last;
    const allocation = counts();
    const custom = rosterSelection(PlayerProfiles.read().opponents);
    if (Object.values(allocation).reduce((a,b) => a + b,custom.length) !== count - 1) return null;
    if (includeCustomStyles) {
      const portable = countsWithStyles(allocation, custom.map(profile => profile.style));
      return Hand.config({...common,mode:'counts',counts:portable});
    }
    return Hand.config({...common,mode:'counts',counts:allocation,customCount:custom.length});
  }
  function offerDepths(depths, bigBlinds = []) {
    for (const depth of depths) {
      if (typeof depth === 'number' && depth >= 1 && Number.isSafeInteger(depth * 2) &&
          !Array.from(stack.options).some(o => o.value === String(depth))) stack.add(new Option(depth + ' BB',String(depth)));
    }
    for (const big of bigBlinds) {
      if (typeof big === 'number' && Number.isFinite(big) && big > 0 &&
          !Array.from(blind.options).some(o => o.value === String(big))) blind.add(new Option(big / 2 + ' / ' + big,String(big)));
    }
  }
  function loadStakes(config) {
    gameMode = config.gameMode ?? 'training';
    count = config.seatCount;
    offerDepths([config.startingStack],[config.bigBlind]);
    stack.value = String(config.startingStack);
    blind.value = String(config.bigBlind);
    rebuy.value = String(config.aiRebuyBelow ?? Hand.config().aiRebuyBelow);
  }
  function set(config) {
    expand(false);
    countDrafts.clear();
    seatDrafts.clear();
    loadStakes(config);
    selectChoice({kind:'builtin',id:config.preset ?? 'beginner'});
    mode = config.mode ?? 'seats';
    if (mode === 'counts') countDrafts.set(count,portableCounts(config));
    if (mode === 'seats') seatDrafts.set(count,config.styles.slice());
    render();
  }

  function readLibrary() {
    const state = TablePlans.getState();
    library = transientLast ? {...state,last:transientLast} : state;
  }
  function syncLibrary() {
    const previousFocus = document.activeElement;
    const wasInPlans = byId('preset-setup').contains(previousFocus);
    readLibrary();
    if (mode === 'preset') reconcileChoice();
    else if (!choiceExists()) markEdited();
    else if (selected.kind === 'last' && library.last && !Hand.sameConfig(selected.config,library.last)) {
      const editor = mode;
      selectChoice({kind:'last',id:'last',config:library.last});
      mode = editor;
    }
    render();
    setup.dispatchEvent(new Event('setupchange'));
    if (wasInPlans && (previousFocus.offsetParent === null || document.activeElement !== previousFocus)) {
      const target = previousFocus.offsetParent !== null ? previousFocus : byId('preset-setup').querySelector('[aria-pressed="true"]');
      target?.focus({preventScroll:true});
    }
  }
  function rememberRoster(config, seats) {
    lastRoster = config?.customCount && Array.isArray(seats) ? {
      config, seats:seats.filter(seat => seat.customId).map(({customId, style}) => ({customId, style}))
    } : null;
  }
  function entered(config, seats) {
    rememberRoster(config, seats);
    try {
      TablePlans.remember(config);
      transientLast = null;
    } catch { transientLast = config; }
  }
  function home() {
    readLibrary();
    gameMode = 'training';
    pickedPreset = false;
    countDrafts.clear();
    seatDrafts.clear();
    selectChoice(TablePlans.defaultChoice(library));
    expand(false);
    render();
    setup.dispatchEvent(new Event('setupchange'));
  }
  function boot(legacyConfig, seats) {
    if (legacyConfig && !TablePlans.getState().last) entered(legacyConfig, seats);
    else rememberRoster(legacyConfig, seats);
    home();
  }
  function openSharedConfig(input = '', trigger) {
    return PlanDialog.openImport({input,trigger,describe,renderRecipe,onApply:config => {
      countDrafts.clear();
      seatDrafts.clear();
      clearCustomSelection();
      loadStakes(config);
      preset = config.preset ?? 'beginner';
      mode = config.mode ?? 'seats';
      selected = {kind:'draft',name:'导入配置',config,dealMode:mode};
      feedback = '已应用导入的配置';
      expand(true);
      update();
    }});
  }
  shareCurrent.onclick = e => {
    const config = read(dealMode(), true);
    if (!config) return;
    const code = TablePlans.encodeShare(config);
    const link = 'https://chewingf.github.io/onehands-ai-table-setup/#plan=' + encodeURIComponent(code);
    PlanDialog.openShare({code,link,config,describe,renderRecipe,trigger:e.currentTarget});
  };
  importConfig.onclick = e => openSharedConfig('',e.currentTarget);
  byId('plan-save').onclick = e => {
    const config = savableConfig();
    if (!config) return;
    PlanDialog.openSave({config,describe,renderRecipe,trigger:e.currentTarget,onSave:async name => {
      try { await TablePlans.save(name,config); }
      finally { syncLibrary(); }
      feedback = '已保存「' + name.trim() + '」';
      render();
    }});
  };
  function openManage(e) {
    PlanDialog.openManage({trigger:e.currentTarget,describe,getPlans:() => TablePlans.getState().plans,onRemove:async id => {
      const plan = TablePlans.getState().plans.find(item => item.id === id);
      let removed;
      try { removed = await TablePlans.remove(id); }
      finally { syncLibrary(); }
      if (!removed) feedback = '这条个人方案已被删除。';
      else feedback = library.plans.length && plan ? '已删除「' + plan.name + '」' : '已删除最后一条个人方案';
      render();
      return removed;
    }});
  }
  byId('preset-manage').onclick = byId('editor-manage').onclick = openManage;
  document.addEventListener('profileschange', () => {
    closeMenu();
    update();
  });
  window.addEventListener('storage',e => { if (e.key === null || TablePlans.isStorageKey(e.key)) syncLibrary(); });
  globalThis.LobbySetup = Object.freeze({
    read,set,offerDepths,boot,home,entered,openSharedConfig,customSeats,customOpponents,
    selectedLastConfig:() => selected.kind === 'last' ? selected.config : null,
    isLastGame:() => selected.kind === 'last' && gameMode === (selected.config.gameMode ?? 'training')
  });
})();
