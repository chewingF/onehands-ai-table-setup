(() => {
  'use strict';

  const input = document.getElementById('practice-hands');
  const field = input.parentElement;
  const range = ScenarioHandRange;
  const ranks = range.ranks;
  const allowed = new Set(Hand.scenarioHands);
  const rankLabel = rank => rank === 'T' ? '10' : rank;
  const lockDelay = 500;
  const moveTolerance = 8;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = 'practice-hand-choose';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'practice-card-picker');
  trigger.innerHTML = '<span class="hand-pick-mini" aria-hidden="true"><i></i><i></i></span>' +
    '<span class="hand-pick-current"></span><span class="hand-pick-link">选起手牌 <b aria-hidden="true">›</b></span>';

  const textEntry = document.createElement('details');
  textEntry.className = 'hand-pick-text';
  textEntry.innerHTML = '<summary>按代号输入</summary>';
  input.setAttribute('aria-label', '起手牌代号');
  const fieldLabel = field.querySelector('label[for="practice-hands"]');
  if (fieldLabel) fieldLabel.htmlFor = trigger.id;
  input.before(trigger, textEntry);
  textEntry.append(input);
  const textHint = document.getElementById('practice-hands-hint');
  if (textHint) textEntry.append(textHint);

  const dialog = document.createElement('dialog');
  dialog.id = 'practice-card-picker';
  dialog.setAttribute('aria-labelledby', 'practice-card-picker-title');
  dialog.innerHTML = `<header class="hand-pick-header">
    <h2 id="practice-card-picker-title">选起手牌</h2>
    <button type="button" id="practice-hand-close" aria-label="关闭起手牌选择">×</button>
  </header>
  <div class="hand-pick-scroll">
    <div class="hand-pick-board">
      <div class="hand-pick-rank-head">
        <div class="hand-pick-rank-copy">
          <h3 id="practice-hand-rank-label">点数</h3>
          <small id="practice-hand-rank-hint">可多选，长按点数锁定或解锁</small>
        </div>
        <button type="button" id="practice-hand-select-all">全选</button>
        <button type="button" id="practice-hand-reset">清空</button>
      </div>
      <div class="hand-pick-ranks" role="group" aria-labelledby="practice-hand-rank-label" aria-describedby="practice-hand-rank-hint">
        ${[...ranks].map(rank => `<button type="button" data-hand-rank="${rank}" aria-keyshortcuts="Shift+Enter Shift+Space"><span>${rankLabel(rank)}</span></button>`).join('')}
      </div>
      <p class="sr" id="practice-hand-lock-status" role="status"></p>
      <div class="hand-pick-filters" hidden>
        <div class="hand-pick-filter-row" role="group" aria-labelledby="practice-hand-pair-label">
          <h3 id="practice-hand-pair-label">对子</h3>
          <button type="button" data-hand-pair="all">不限</button>
          <button type="button" data-hand-pair="pairs">只练对子</button>
          <button type="button" data-hand-pair="nonpairs">排除对子</button>
        </div>
        <div class="hand-pick-filter-row" id="practice-hand-suit-filter" role="group" aria-labelledby="practice-hand-suit-label">
          <h3 id="practice-hand-suit-label">非对子花色</h3>
          <button type="button" data-hand-suit="all">不限</button>
          <button type="button" data-hand-suit="suited">同花</button>
          <button type="button" data-hand-suit="offsuit">不同花</button>
        </div>
      </div>
    </div>
    <section class="hand-pick-choices" aria-labelledby="practice-hand-preview-label">
      <div class="hand-pick-choices-head">
        <h3 id="practice-hand-preview-label">可发牌型</h3>
        <span id="practice-hand-count" role="status"></span>
      </div>
      <p class="hand-pick-note" id="practice-hand-note" hidden></p>
      <div id="practice-card-list"></div>
    </section>
  </div>
  <footer><button class="primary" type="button" id="practice-hand-done">应用范围</button></footer>`;
  document.body.append(dialog);

  const byId = id => document.getElementById(id);
  const rankKeys = [...dialog.querySelectorAll('[data-hand-rank]')];
  const pairKeys = [...dialog.querySelectorAll('[data-hand-pair]')];
  const suitKeys = [...dialog.querySelectorAll('[data-hand-suit]')];
  const filters = dialog.querySelector('.hand-pick-filters');
  const suitFilter = byId('practice-hand-suit-filter');
  const selectAll = byId('practice-hand-select-all');
  const reset = byId('practice-hand-reset');
  const done = byId('practice-hand-done');
  const previewList = byId('practice-card-list');
  const previewCount = byId('practice-hand-count');
  const note = byId('practice-hand-note');
  const lockStatus = byId('practice-hand-lock-status');
  const groups = [
    ['pairs', '口袋对子'],
    ['suited', '同花'],
    ['offsuit', '非对子不同花']
  ];
  let selectedRanks = new Set();
  let lockedRank = null;
  let pairMode = 'all';
  let suitMode = 'all';
  let originalKeys = [];
  let retained = null;
  let appliedSelection = null;
  let rankPress = null;
  let suppressedClick = null;

  function inputTokens() {
    return [...new Set(input.value.normalize('NFKC').split(/[\s,、，]+/).filter(Boolean)
      .map(token => token.slice(0, 2).toUpperCase() + token.slice(2).toLowerCase()))];
  }

  const sameKeys = (left, right) => left.length === right.length && left.every(key => right.includes(key));

  function setSelection(selection) {
    appliedSelection = selection ?? null;
    refresh();
  }

  function selectionSignature(selection) {
    return selection ? [selection.ranks.join(''), selection.pairMode, selection.suitMode, selection.lockedRank].join('/') : '';
  }

  function refresh() {
    const tokens = inputTokens();
    const values = tokens.filter(token => allowed.has(token));
    const preview = trigger.querySelector('.hand-pick-current');
    const count = values.length;
    const description = count > 2 ? values.slice(0, 2).join(' · ') + ' 等 ' + count + ' 种' :
      count ? values.join(' · ') : '随机底牌';
    const locked = appliedSelection ? '锁定 ' + rankLabel(appliedSelection.lockedRank) + ' · ' : '';
    preview.textContent = tokens.length !== count ? '检查手牌代号' : locked + description;

    const sample = values[0] || '';
    trigger.querySelectorAll('.hand-pick-mini i').forEach((card, index) => {
      card.textContent = sample ? rankLabel(sample[index]) : '♠';
      card.toggleAttribute('data-empty', !sample);
    });
  }

  function preview() {
    return retained ?? range.expandSelection(selectedRanks, pairMode, suitMode, lockedRank);
  }

  function showPreview(keys) {
    const grouped = {pairs:[], suited:[], offsuit:[]};
    for (const key of keys) {
      const type = key.length === 2 ? 'pairs' : key.endsWith('s') ? 'suited' : 'offsuit';
      grouped[type].push(key);
    }
    const sections = [];
    for (const [type, title] of groups) {
      if (!grouped[type].length) continue;
      const section = document.createElement('div');
      section.dataset.handGroup = type;
      const name = document.createElement('h4');
      name.textContent = title;
      const list = document.createElement('ul');
      for (const key of grouped[type]) {
        const item = document.createElement('li');
        item.dataset.handType = key;
        item.textContent = key;
        list.append(item);
      }
      section.append(name, list);
      sections.push(section);
    }
    previewList.replaceChildren(...sections);
  }

  function renderPicker() {
    const rankCount = selectedRanks.size;
    const filtered = pairMode !== 'all' || suitMode !== 'all';
    filters.hidden = rankCount < 2 && pairMode === 'all';
    suitFilter.hidden = rankCount < 2 || pairMode === 'pairs';
    selectAll.disabled = !retained && rankCount === ranks.length;
    reset.disabled = !retained && !rankCount && !filtered;
    for (const button of rankKeys) {
      const rank = button.dataset.handRank;
      const locked = rank === lockedRank;
      button.setAttribute('aria-pressed', String(selectedRanks.has(rank)));
      button.setAttribute('aria-label', rankLabel(rank) + (locked ? '，锁定' : ''));
      button.toggleAttribute('data-locked', locked);
    }
    for (const button of pairKeys) {
      button.setAttribute('aria-pressed', String(!retained && pairMode === button.dataset.handPair));
    }
    for (const button of suitKeys) {
      button.setAttribute('aria-pressed', String(!retained && suitMode === button.dataset.handSuit));
    }
    const keys = preview();
    const blocked = !retained && filtered && !keys.length;
    done.disabled = blocked;
    if (blocked) done.setAttribute('aria-describedby', note.id);
    else done.removeAttribute('aria-describedby');
    previewCount.textContent = keys.length || blocked ? keys.length + ' 种' : retained ? '当前范围' : '随机底牌';
    let message = '';
    if (retained) {
      message = originalKeys.some(key => !allowed.has(key))
        ? '当前输入有无效代号。可返回检查，或在这里重新选牌。'
        : '已保留当前范围。调整点数或组合条件后会重新生成。';
    } else if (blocked) {
      message = pairMode === 'nonpairs' ? '排除对子需要至少选两个点数。' :
        pairMode === 'pairs' ? '只练对子需要至少选一个点数。' : '请选点数，或清空条件以随机发牌。';
    } else if (!rankCount) {
      message = '未选点数时，从全副牌随机发牌。';
    }
    note.hidden = !message;
    note.toggleAttribute('data-invalid', blocked);
    note.textContent = message;
    byId('practice-hand-rank-hint').textContent = lockedRank
      ? '每手至少一张 ' + rankLabel(lockedRank) + '，长按解锁' : '可多选，长按点数锁定或解锁';
    showPreview(keys);
  }

  function openPicker() {
    originalKeys = inputTokens();
    const known = appliedSelection ?? range.recognizeSelection(originalKeys);
    retained = known ? null : originalKeys.filter(key => allowed.has(key));
    selectedRanks = new Set(known?.ranks ?? retained.flatMap(key => [key[0], key[1]]));
    pairMode = known?.pairMode ?? 'all';
    suitMode = known?.suitMode ?? 'all';
    lockedRank = known?.lockedRank ?? null;
    lockStatus.textContent = '';
    renderPicker();
    dialog.showModal();
    dialog.querySelectorAll('.hand-pick-scroll, .hand-pick-board, .hand-pick-choices')
      .forEach(region => { region.scrollTop = 0; });
    (rankKeys.find(button => selectedRanks.has(button.dataset.handRank)) ?? rankKeys[0]).focus({preventScroll:true});
  }

  function showTextInput() {
    textEntry.open = true;
    input.focus();
  }

  trigger.addEventListener('click', openPicker);
  byId('practice-hand-close').addEventListener('click', () => dialog.close());
  done.addEventListener('click', () => {
    const keys = retained ? originalKeys : preview();
    const selection = lockedRank ? {
      ranks:[...ranks].filter(rank => selectedRanks.has(rank)), pairMode, suitMode, lockedRank
    } : null;
    const keysChanged = !sameKeys(originalKeys, keys);
    if (keysChanged || selectionSignature(selection) !== selectionSignature(appliedSelection)) {
      appliedSelection = selection;
      if (keysChanged) input.value = keys.join(', ');
      input.dispatchEvent(new Event('input', {bubbles:true}));
    }
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    cancelRankPress();
    suppressedClick = null;
    trigger.focus({preventScroll:true});
  });

  function cancelRankPress() {
    if (rankPress) {
      clearTimeout(rankPress.timeout);
      rankPress.button.removeAttribute('data-pressing');
    }
    rankPress = null;
  }

  function toggleRankLock(rank) {
    retained = null;
    if (lockedRank === rank) {
      lockedRank = null;
      lockStatus.textContent = '已解除 ' + rankLabel(rank) + ' 的锁定。';
    } else {
      lockedRank = rank;
      selectedRanks.add(rank);
      lockStatus.textContent = '已锁定 ' + rankLabel(rank) + '，每手至少发一张。';
    }
    renderPicker();
  }

  for (const button of rankKeys) {
    const rank = button.dataset.handRank;
    button.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      cancelRankPress();
      suppressedClick = null;
      const press = {button, id:event.pointerId, x:event.clientX, y:event.clientY};
      button.style.setProperty('--lock-delay', lockDelay + 'ms');
      button.toggleAttribute('data-pressing', true);
      press.timeout = setTimeout(() => {
        if (rankPress !== press || !dialog.open) return;
        suppressedClick = button;
        toggleRankLock(rank);
      }, lockDelay);
      rankPress = press;
    });
    button.addEventListener('pointermove', event => {
      if (rankPress?.id !== event.pointerId) return;
      const {clientX:x, clientY:y} = event;
      const bounds = button.getBoundingClientRect();
      const outside = x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom;
      if (!outside && Math.hypot(x - rankPress.x, y - rankPress.y) <= moveTolerance) return;
      suppressedClick = button;
      cancelRankPress();
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      button.addEventListener(type, event => {
        if (rankPress?.id === event.pointerId) cancelRankPress();
      });
    }
    button.addEventListener('contextmenu', event => { event.preventDefault(); });
    button.addEventListener('keydown', event => {
      if (!event.shiftKey || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      if (!event.repeat) toggleRankLock(rank);
    });
    button.addEventListener('click', event => {
      if (event.detail && suppressedClick === button) {
        suppressedClick = null;
        return;
      }
      if (lockedRank === rank) return;
      if (!selectedRanks.delete(rank)) selectedRanks.add(rank);
      retained = null;
      renderPicker();
    });
  }
  for (const button of pairKeys) {
    button.addEventListener('click', () => {
      pairMode = button.dataset.handPair;
      retained = null;
      renderPicker();
    });
  }
  for (const button of suitKeys) {
    button.addEventListener('click', () => {
      suitMode = button.dataset.handSuit;
      retained = null;
      renderPicker();
    });
  }
  selectAll.addEventListener('click', () => {
    selectedRanks = new Set(ranks);
    retained = null;
    renderPicker();
    rankKeys[0].focus();
  });
  reset.addEventListener('click', () => {
    selectedRanks.clear();
    lockedRank = null;
    lockStatus.textContent = '';
    pairMode = 'all';
    suitMode = 'all';
    retained = null;
    renderPicker();
    rankKeys[0].focus();
  });

  input.addEventListener('input', () => {
    if (appliedSelection) {
      const {ranks, pairMode, suitMode, lockedRank} = appliedSelection;
      if (!sameKeys(inputTokens(), range.expandSelection(ranks, pairMode, suitMode, lockedRank))) appliedSelection = null;
    }
    refresh();
  });
  window.addEventListener('blur', cancelRankPress);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelRankPress(); });
  new MutationObserver(() => {
    if (input.getAttribute('aria-invalid') === 'true') textEntry.open = true;
  }).observe(input, {attributes:true, attributeFilter:['aria-invalid']});

  refresh();
  globalThis.ScenarioCardPicker = Object.freeze({getSelection:() => appliedSelection, setSelection, showTextInput});
})();
