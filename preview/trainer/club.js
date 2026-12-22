(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const modes = [...document.querySelectorAll('.lobby-modes a[aria-controls]')];
  const pages = modes.map(link => byId(link.getAttribute('aria-controls')));
  const panels = byId('lobby-panels');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function selectMode(id, switching) {
    const to = modes.findIndex(link => link.id === id);
    const from = pages.findIndex(page => !page.inert);
    if (switching && from === to) return;

    // Sample an interrupted slide before cancelling it. Every visible page
    // travels the same distance, including when a third tab is tapped.
    const visible = new Map();
    if (switching && !reducedMotion.matches && !document.hidden) {
      const view = panels.getBoundingClientRect();
      for (const page of pages) {
        if (getComputedStyle(page).visibility !== 'visible') continue;
        const offset = (page.getBoundingClientRect().left - view.left) / view.width;
        if (Math.abs(offset) < 1) visible.set(page, offset);
      }
    }
    pages.forEach((page, index) => {
      for (const animation of page.getAnimations()) animation.cancel();
      page.inert = index !== to;
      if (index === to) modes[index].setAttribute('aria-current', 'page');
      else modes[index].removeAttribute('aria-current');
    });
    if (!visible.size) return;

    const next = pages[to];
    if (!visible.has(next)) {
      const edge = to > from ? Math.max(...visible.values()) + 1 : Math.min(...visible.values()) - 1;
      visible.set(next, edge);
    }
    const distance = visible.get(next);
    const frame = x => ({visibility:'visible', transform:'translateX(' + x * 100 + '%)'});
    for (const [page, offset] of visible) {
      page.animate([frame(offset), frame(offset - distance)], {
        duration:250, easing:'cubic-bezier(.3,.1,.2,1)'
      });
    }
  }

  const stars = document.querySelector('.club-starfield');
  // Fixed highlights avoid consuming random draws used by the table.
  for (const [x,y,size] of [[8,58,15],[63,20,14],[14,6,21],[81,32,23],[22,25,17],[49,37,16],[64,77,18]]) {
    const star = document.createElement('i');
    star.style.cssText = 'left:' + x + '%;top:' + y + '%;--size:' + size + 'px;--delay:-' + x/10 + 's';
    stars.append(star);
  }

  function text(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }

  const guide = byId('peek-guide');
  const guideKey = 'onehands.peek.seen';
  let learned = false;
  try { learned = localStorage.getItem(guideKey) === '1'; }
  catch { /* The hint can still be dismissed for this session. */ }
  function dismissGuide(event) {
    if (learned || !event.target.closest('.hm-hand')) return;
    learned = true;
    guide.hidden = true;
    try { localStorage.setItem(guideKey, '1'); }
    catch { /* No persistent storage available. */ }
  }
  byId('table').addEventListener('pointerdown', dismissGuide, true);
  byId('table').addEventListener('click', dismissGuide, true);

  function spotlight(seat, amounts, label) {
    const portrait = byId('focus-player');
    const avatar = seat.avatar || PlayerProfiles.AVATARS[seat.id]?.id;
    if (portrait.dataset.avatar !== avatar || portrait.dataset.gender !== seat.gender) {
      PlayerProfiles.setPortrait(portrait, {avatar, gender:seat.gender});
      const picture = document.createElement('div');
      picture.className = 'profile-avatar';
      PlayerProfiles.setPortrait(picture, {avatar, gender:seat.gender});
      portrait.replaceChildren(picture);
    }
    byId('focus-name').textContent = label + seat.name;
    byId('focus-info').textContent = seat.position + '  /  ' + amounts.format(seat.stack);
  }

  const log = byId('live-log');
  const list = byId('log-events');
  const streetEvents = byId('street-events');
  const streets = {preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌'};
  let rows = [];
  let handKey;

  function drawRows(compact) {
    const fragment = document.createDocumentFragment();
    let street;
    for (const entry of rows) {
      if (entry.street !== street) {
        street = entry.street;
        fragment.append(text(compact ? 'h4' : 'h3', streets[street]));
      }
      if (!entry.kind) continue;
      const row = document.createElement('div');
      if (compact) {
        row.dataset.kind = entry.kind;
        row.append(text('small', entry.position), text('span', entry.name), text('b', entry.action));
      } else {
        row.append(text('span', entry.position + ' · ' + entry.name), text('b', entry.action), text('span', entry.pot));
      }
      fragment.append(row);
    }
    return fragment;
  }

  function drawLog(opening = false) {
    const bottom = opening || list.scrollHeight - list.clientHeight - list.scrollTop < 16;
    list.replaceChildren(drawRows(false));
    if (bottom) list.scrollTop = list.scrollHeight;
  }

  function openLog() {
    log.showModal();
    drawLog(true);
  }
  byId('table-caption').addEventListener('click', openLog);
  byId('feed-open').addEventListener('click', openLog);

  function updateLog(state, events, amounts) {
    byId('log-state').textContent = byId('turn').textContent;
    // Cache just the public labels. The dialog never receives cards, traces or a deck.
    rows = events.flatMap(event => {
      if (event.action === 'deal') return [{street:event.street}];
      if (event.seat == null || ['award','show'].includes(event.action)) return [];
      const seat = state.seats[event.seat];
      return [{street:event.street, name:seat.name, position:seat.position, kind:event.action,
        action:amounts.formatEvent(event), pot:amounts.format(event.pot)}];
    });
    if (log.open) drawLog();
    if (TableMode.is3D()) streetEvents.replaceChildren(drawRows(true));
  }

  function closeLog() {
    log.close();
    rows = [];
  }

  const toggle = byId('pad-toggle');
  const showDetails = bindDetails(toggle, byId('pad-details'), '#payout-stack, #settlement-heading, #practice-table-meta');
  bindDetails(byId('replay-toggle'), byId('replay-settlement'), 'h3');

  function bindDetails(toggle, details, handle) {
    const expanded = () => toggle.getAttribute('aria-expanded') === 'true';
    let swipe;
    function showDetails(open) {
      swipe = undefined;
      toggle.setAttribute('aria-expanded', String(open));
    }
    function closeDetails() {
      if (!expanded() || !toggle.getClientRects().length) return;
      showDetails(false);
      toggle.focus({preventScroll:true});
    }
    toggle.addEventListener('click', () => showDetails(!expanded()));
    function dismissDetails(event) {
      if (event.key === 'Escape' && expanded() && toggle.getClientRects().length) {
        event.preventDefault();
        closeDetails();
      }
    }
    toggle.addEventListener('keydown', dismissDetails);
    details.addEventListener('keydown', dismissDetails);

    // Capture only the summary strip. The payout list owns its native scrolling.
    details.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || !toggle.getClientRects().length ||
          !event.target.closest(handle)) return;
      details.setPointerCapture(event.pointerId);
      swipe = {id:event.pointerId, x:event.clientX, y:event.clientY};
    });
    details.addEventListener('pointerup', event => {
      if (event.pointerId !== swipe?.id) return;
      const dx = event.clientX - swipe.x;
      const dy = event.clientY - swipe.y;
      swipe = undefined;
      if (dy >= 28 && dy > Math.abs(dx)) closeDetails();
    });
    function cancelSwipe(event) {
      if (event.pointerId === swipe?.id) swipe = undefined;
    }
    details.addEventListener('pointercancel', cancelSwipe);
    details.addEventListener('lostpointercapture', cancelSwipe);
    return showDetails;
  }

  function render(state, events, amounts, {settled, presenting, handId = state.handId}) {
    const {hero, actor, seats, config, outcome, street, handNumber} = state;
    const caption = byId('table-caption');
    const mode = document.body.dataset.mode;
    const current = mode + '/' + handId;
    const newHand = current !== handKey;
    if (newHand) {
      log.close();
      streetEvents.parentElement.scrollTop = 0;
    }
    handKey = current;
    updateLog(state, events, amounts);

    // The game owns #settlement.hidden. Only reset the player's choice when
    // starting a hand or first switching from play to the paid result.
    const justPaid = settled && byId('settlement').hidden;
    if (newHand || justPaid) showDetails(Boolean(settled));
    toggle.hidden = !settled && mode !== 'scenario';
    toggle.querySelector('span').textContent = settled ? '明细' : '训练条件';
    const delta = toggle.querySelector('strong');
    delta.hidden = !settled;
    if (!settled) toggle.removeAttribute('aria-label');
    const kind = mode === 'lan' ? '本地联机' : mode === 'scenario' ? '情景训练' :
      config.gameMode === 'free' ? '自由模式' : '训练模式';
    caption.replaceChildren(text('span', kind), text('b', '#' + String(handNumber).padStart(2,'0')),
      text('small', seats.length + ' 人桌　/　盲注 ' + config.smallBlind + ' / ' + config.bigBlind));
    guide.hidden = learned || presenting || !!outcome || seats[hero].folded ||
      !!byId('table').querySelector('.hm-hand[data-open="true"]');

    if (TableMode.is3D()) {
      const me = seats[hero];
      byId('bank-name').textContent = '位置 ' + me.position;
      const stack = text('b', amounts.value(me.stack));
      stack.toggleAttribute('data-long', stack.textContent.length > 4);
      byId('player-stack').replaceChildren(stack, ' ', text('small', amounts.unit));
      byId('player-in').textContent = amounts.format(me.totalIn);
      byId('bank-info').hidden = Boolean(outcome);
      byId('bank-player').hidden = Boolean(outcome) && !settled;
    } else {
      // A settled hand may have multiple winners. Only feature a sole winner.
      const winner = settled && outcome.winners.length === 1 ? outcome.winners[0] : null;
      spotlight(seats[winner ?? actor ?? hero], amounts, winner == null ? '' : '获池 · ');
    }
    if (settled) {
      const balance = byId('hand-balance');
      const net = (outcome.net > 0 ? '+' : '') + amounts.format(outcome.net);
      toggle.dataset.net = balance.dataset.net = Math.sign(outcome.net);
      balance.querySelector('strong').textContent = delta.textContent = net;
      toggle.setAttribute('aria-label', '本手净变化 ' + net + '，分池明细');
      byId('pot-count').textContent = outcome.pots.length > 1 ? '共 ' + outcome.pots.length + ' 池' : '';
      const stack = byId('payout-stack');
      PlayerProfiles.setPortrait(stack.querySelector('.profile-avatar'), {
        avatar:seats[hero].avatar || PlayerProfiles.AVATARS[hero]?.id, gender:seats[hero].gender
      });
      stack.querySelector('strong').textContent = amounts.format(seats[hero].stack);
    }
    if (TableMode.is3D()) return;
    const feed = byId('hand-feed');
    feed.hidden = Boolean(outcome);
    if (!outcome) {
      // Only already announced betting events. No cards or decision traces.
      const current = events.filter(e => e.street === street && e.seat != null).slice(-3);
      const rows = current.map(e => {
        const seat = seats[e.seat];
        const row = document.createElement('div');
        row.append(text('small', seat.position), text('span', seat.name), text('b', amounts.formatEvent(e)));
        return row;
      });
      feed.replaceChildren(...rows);
      if (!rows.length) feed.append(text('p', presenting ? '正在发牌' : '本轮尚未行动'));
    }
  }

  window.Club = Object.freeze({render, closeLog, selectMode});
})();
