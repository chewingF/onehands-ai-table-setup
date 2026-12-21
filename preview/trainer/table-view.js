(() => {
  'use strict';

  const streetNames = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' };
  const suits = { c: ['♣', '梅花'], d: ['♦', '方块'], h: ['♥', '红桃'], s: ['♠', '黑桃'] };
  const avatars = ['panther', 'ram', 'owl', 'crane', 'fox', 'wolf'];
  // Clockwise from the hero, keeping the centre free for all five community cards.
  const opponentSpots = {
    7: ['left-low', 'left-high', 'top-left', 'top-right', 'right-high', 'right-low'],
    8: ['left-low', 'left-mid', 'left-high', 'top-center', 'right-high', 'right-mid', 'right-low'],
    9: ['left-low', 'left-mid', 'left-high', 'top-left', 'top-right', 'right-high', 'right-mid', 'right-low']
  };
  const actions = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注', sb: '小盲', bb: '大盲' };
  // Standard pip positions, on a three-column, seven-row grid.
  const pipLayout = {
    2: [[1,0],[1,6]],
    3: [[1,0],[1,3],[1,6]],
    4: [[0,0],[2,0],[0,6],[2,6]],
    5: [[0,0],[2,0],[1,3],[0,6],[2,6]],
    6: [[0,0],[2,0],[0,3],[2,3],[0,6],[2,6]],
    7: [[0,0],[2,0],[1,1.5],[0,3],[2,3],[0,6],[2,6]],
    8: [[0,0],[2,0],[1,1.5],[0,3],[2,3],[1,4.5],[0,6],[2,6]],
    9: [[0,0],[2,0],[0,2],[2,2],[1,3],[0,4],[2,4],[0,6],[2,6]],
    T: [[0,0],[2,0],[1,1],[0,2],[2,2],[0,4],[2,4],[1,5],[0,6],[2,6]]
  };

  function escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  }

  function card(code) {
    const [rank, suit] = code;
    const [symbol, name] = suits[suit];
    const label = rank === 'T' ? '10' : rank;
    const index = '<b>' + label + '</b><i>' + symbol + '</i>';
    let artwork;
    if (pipLayout[rank]) {
      const pips = pipLayout[rank].map(([col,row]) =>
        '<i style="left:' + (col * 31 + 19) + '%;top:' + (row * 12.7 + 12) + '%">' + symbol + '</i>').join('');
      artwork = '<span class="oh-pips">' + pips + '</span>';
    } else if (rank === 'J') {
      artwork = '<span class="jack-face"></span>';
    } else if (rank === 'A' && (suit === 's' || suit === 'c')) {
      artwork = '<span class="big-suit oh-engraved-' + suit + '"></span>';
    } else {
      const frame = rank === 'A' ? 'oh-ace' : 'oh-court';
      artwork = '<span class="' + frame + '">' + symbol + '</span>';
    }
    return '<span class="oh-card' + (suit === 'h' || suit === 'd' ? ' oh-red' : '') +
      '" data-card="' + code + '" role="img" aria-label="' + name + label + '">' +
      '<span class="oh-index" aria-hidden="true">' + index + '</span>' +
      '<span class="oh-index-opposite" aria-hidden="true">' + index + '</span>' +
      '<span class="oh-artwork" aria-hidden="true">' + artwork + '</span></span>';
  }

  function createCard(code) {
    if (typeof code !== 'string' || !/^[2-9TJQKA][cdhs]$/.test(code)) return null;
    const template = document.createElement('template');
    template.innerHTML = card(code);
    return template.content.firstElementChild;
  }

  function speech(event, name, amounts) {
    const label = event.text.replace(/\s+[\d.]+\s+BB$/, '');
    const wager = event.action === 'raise' || event.action === 'bet' ? event.to : event.amount;
    const amount = wager > 0 ? '<span class="oh-speech-amount">' + amounts.value(wager) + ' <small>' + amounts.unit + '</small></span>' : '';
    return '<div class="oh-speech" data-who="' + escape(name) + '" data-kind="' + escape(event.action) + '" aria-label="' +
      escape(name + '，' + amounts.formatEvent(event)) + '"><strong>' + escape(label) + '</strong>' + amount + '</div>';
  }

  function readout(state, readOnly) {
    const me = state.seats[state.hero];
    if (me.folded || (!readOnly && state.config.gameMode !== 'free')) return '';
    const best = HandReadout.bestFive(state.board, me.cards);
    if (!best) return '';
    const faces = best.cards.map(([rank, suit]) => {
      const own = me.cards.includes(rank + suit);
      const label = rank === 'T' ? '10' : rank;
      return '<span data-own="' + own + '" data-suit="' + suit + '" aria-label="' +
        (own ? '底牌' : '公共牌') + suits[suit][1] + label + '">' + label + suits[suit][0] + '</span>';
    }).join('');
    return '<div class="oh-best" aria-label="当前最佳五张" title="当前最佳五张，下划线标出使用的底牌">' +
      '<b>' + best.name + '</b>' + faces + '</div>';
  }

  function seatArt(seat, hero, dealer, showdown, immersive) {
    if (immersive && hero) return '';
    const avatar = seat.avatar || (immersive ? PlayerProfiles.AVATARS[seat.id].id : avatars[seat.id]);
    const gender = seat.gender ? ' data-gender="' + escape(seat.gender) + '"' : '';
    const portrait = avatar ?
      '<div class="oh-avatar' + (immersive ? '' : ' profile-avatar') + '" data-avatar="' + escape(avatar) + '"' + gender + ' aria-hidden="true"></div>' :
      '<div class="oh-avatar oh-monogram" aria-hidden="true">' + escape(seat.name.slice(-1)) + '</div>';
    const wrap = '<div class="oh-portrait-wrap" data-name="' + escape(seat.name) + '">' +
      portrait + (!immersive && !hero ? dealer : '') + '</div>';
    if (hero || !seat.cards.length) return wrap;
    const revealed = wrap + '<div class="oh-showcard" role="group" aria-label="' +
      (showdown ? '摊牌' : 'AI 手牌') + '">' + seat.cards.map(card).join('') + '</div>';
    return immersive ? revealed : '<div class="oh-revealed-player">' + revealed + '</div>';
  }

  function player(state, seat, actionEvent, resultInfo, amounts, readOnly, immersive) {
    const hero = seat.id === state.hero;
    const current = seat.id === state.actor;
    const won = state.outcome?.winners.includes(seat.id);
    const absence = seat.departed ? '已离桌' : seat.connected === false ? '掉线' : '';
    const text = seat.sittingOut ? '停打' : won ? resultInfo.seatLabels[seat.id] : seat.folded ? '弃牌' : state.outcome?.showdown ? (hero ? '摊牌' : '') : seat.allIn ? '全下' :
      absence || (current ? '行动中' : (actions[seat.lastKind] || amounts.formatEvent({text:seat.lastAction || ''})));
    const foldTag = immersive && seat.folded && text === '弃牌';
    const position = foldTag
      ? '<small class="sr">' + escape(seat.position) + '</small><span class="oh-folded-tag">弃牌</span>'
      : '<small>' + escape(seat.position) + '</small>';
    const canShow = seat.cards.length > 0;
    const isDealer = seat.id === state.dealer;
    const dealer = isDealer ? '<b class="oh-dealer" aria-label="庄家"><i aria-hidden="true">D</i><span class="sr">庄</span></b>' : '';
    const playerView = seatArt(seat, hero, dealer, state.outcome?.showdown, immersive);
    const speaking = actionEvent?.seat === seat.id;
    const wagerLabel = '本轮已投入 ' + amounts.format(seat.inStreet);
    const chips = seat.inStreet > 0 && (readOnly || state.phase !== 'deal') && !state.outcome ?
      '<span class="oh-wager" aria-label="' + wagerLabel + '" title="' + wagerLabel + '">' +
      amounts.value(seat.inStreet) + '</span>' : '';
    const committed = immersive && !hero && chips && !canShow ? '<span class="oh-committed" aria-hidden="true">' +
      '<i class="cm-token"></i>'.repeat(ChipMotion.coinCount(seat.inStreet)) + '</span>' : '';
    const hole = hero && canShow ? '<div class="oh-hole" aria-label="你的底牌">' + seat.cards.map(code => card(code)).join('') + '</div>' : '';
    const slot = seat.id - 1;
    const spot = opponentSpots[state.seats.length]?.[slot];
    const placement = immersive ? ' style="--slot:' + slot + ';--seat-facing:' + (seat.id > state.seats.length / 2 ? -1 : 1) + '"' :
      spot ? ' data-spot="' + spot + '"' : '';
    const look = immersive && !hero ? '<span class="oh-look" aria-hidden="true"></span>' : '';
    const style = !hero && globalThis.OpponentStyles?.labels?.[seat.style];
    const styleNote = style ? '<span class="oh-ai-style">' +
      '<span aria-hidden="true">（' + escape(style) + '）</span>' +
      '<span class="sr">牌风：' + escape(style) + '</span></span>' : '';
    return '<div class="oh-seat" data-seat="' + seat.id + '"' + placement +
      ' data-last-kind="' + escape(seat.lastKind ?? '') + '" data-folded="' + seat.folded + '" data-actor="' +
      current + '" data-won="' + Boolean(won) + '" data-dealer="' + isDealer + '" data-speaking="' + speaking + '">' + hole +
      '<div class="oh-player">' + playerView +
      '<div class="oh-identity"><span class="oh-name"><span class="oh-name-label">' +
      '<span class="oh-display-name" dir="auto"' + (seat.name.length > 4 ? ' data-long' : '') + ' title="' + escape(seat.name) + '">' + escape(seat.name) +
      '</span>' + styleNote + '</span> ' + position + (immersive ? dealer : '') + '</span>' +
      '<strong class="oh-stack">' + amounts.value(seat.stack) + ' <small>' + amounts.unit + '</small></strong></div>' +
      (!immersive && hero ? dealer : '') + '</div>' + look +
      '<div class="oh-action">' + (text && !foldTag ? '<span class="oh-status" title="' + escape(text) + '">' + escape(text) + '</span>' : '') +
      chips + '</div>' + committed + (immersive && hero ? readout(state, readOnly) : '') +
      (speaking ? speech(actionEvent, seat.name, amounts) : '') + '</div>';
  }

  // Pick the speaker, then the opponent setting the price or the last live player.
  function followingSeat(state, history) {
    const seats = state.seats;
    const live = id => id > 0 && !seats[id].folded && !seats[id].sittingOut;
    return state.outcome?.winners.find(id => id > 0) || state.actor ||
      history.findLast(e => live(e.seat) && ['raise','bet'].includes(e.action))?.seat ||
      history.findLast(e => live(e.seat))?.seat || seats.find(s => live(s.id))?.id || 1;
  }

  const observers = new WeakMap();
  const renderedTables = new WeakMap();

  function clearAction(element) {
    observers.get(element)?.disconnect();
    observers.delete(element);
    const seat = element.querySelector('.oh-seat[data-speaking="true"]');
    if (seat) {
      seat.dataset.speaking = 'false';
      seat.querySelector('.oh-speech')?.remove();
    }
  }

  // Keep the callout near the speaker without covering the cards or seat information.
  function placeSpeech(element, seat, bubble, cardBounds) {
    if (seat.dataset.seat!=='0' && seat.closest('[data-renderer="three"]')) return;
    const area = element.getBoundingClientRect();
    const parent = seat.getBoundingClientRect();
    const hero = seat.dataset.seat === '0';
    const anchor = seat.querySelector(hero ? '.oh-player' : '.oh-portrait-wrap').getBoundingClientRect();
    const box = bubble.getBoundingClientRect();
    const width = Math.max(box.width, bubble.offsetWidth);
    const height = Math.max(box.height, bubble.offsetHeight);
    const gap = 7;
    const cx = (anchor.left + anchor.right) / 2;
    const cy = anchor.top + Math.min(12, anchor.height / 3);
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    if (!hero && TableMode.is3D()) {
      // Give the face room, then carry the caption with the camera until
      // the speaker leaves the frame. Public action text stays in the lane.
      const right = Number(seat.dataset.seat) <= seat.parentElement.querySelectorAll('.oh-seat').length / 2;
      const offset = Math.min(anchor.width * .30, area.width * .19);
      const x = clamp(cx + (right ? offset : -offset-width), area.left+gap, area.right-width-gap);
      const y = Math.max(area.top+gap, anchor.top-height-gap);
      bubble.style.left = (x-parent.left)+'px';
      bubble.style.top = (y-parent.top)+'px';
      bubble.style.setProperty('--tip',clamp(cx-x,9,width-9)+'px');
      bubble.dataset.tail = 'down';
      bubble.style.opacity = cx < area.left || cx > area.right ? '0' : '1';
      return;
    }
    const cards = hero ? cardBounds ?? HandMotion.heroCardBounds(element) : null;
    const obstacles = [...element.querySelectorAll(
      '.pot,.oh-community,.round-marks,.oh-best,.oh-portrait-wrap,.oh-showcard,.oh-identity,.oh-dealer,.oh-status,.oh-wager,' +
      '.hm-deck,.hm-muck .hm-back,.hm-opponent-rack:not([data-mucked="true"],[data-held]) .hm-back')]
      .filter(node => getComputedStyle(node).visibility === 'visible')
      .map(node => node.getBoundingClientRect())
      .filter(box => box.width > 0 && box.height > 0);
    if (hero) obstacles.push(anchor);
    if (cards?.length) {
      for (const box of cards) {
        obstacles.push(new DOMRect(box.left - gap, box.top - gap, box.width + 2 * gap, box.height + 2 * gap));
      }
    } else {
      const hole = element.querySelector('.oh-hole:not([data-mucked="true"])');
      if (hole) obstacles.push(hole.getBoundingClientRect());
    }
    // Include nearby edges so a long wager can sit exactly between two occupied regions.
    const xs = new Set(), ys = new Set();
    const addX = x => xs.add(clamp(x, area.left + 11, area.right - width - 11));
    const addY = y => ys.add(clamp(y, area.top + 11, area.bottom - height - 11));
    addX(cx - width / 2); addX(anchor.right + gap); addX(anchor.left - width - gap);
    addY(anchor.top - height - gap); addY(cy - height * .65); addY(anchor.bottom + gap);
    for (const box of obstacles) {
      if (box.left > anchor.right + width + 50 || box.right < anchor.left - width - 50 ||
          box.top > anchor.bottom + height + 50 || box.bottom < anchor.top - height - 50) continue;
      addX(box.right + 3); addX(box.left - width - 3);
      addY(box.bottom + 3); addY(box.top - height - 3);
    }
    let best, leastOverlap = Infinity, nearest = Infinity;
    for (const y of ys) for (const x of xs) {
      const dx = Math.max(0, x - anchor.right, anchor.left - x - width);
      const dy = Math.max(0, y - anchor.bottom, anchor.top - y - height);
      const distance = Math.hypot(dx,dy) + Math.abs(x + width / 2 - cx) * .25 +
        Math.abs(y + height + gap - anchor.top) * .4;
      if (leastOverlap === 0 && distance >= nearest) continue;
      let overlap = 0;
      for (const box of obstacles) {
        const overlapX = Math.max(0, Math.min(x + width, box.right) - Math.max(x, box.left));
        const overlapY = Math.max(0, Math.min(y + height, box.bottom) - Math.max(y, box.top));
        overlap += overlapX * overlapY;
      }
      if (overlap < leastOverlap || (overlap === leastOverlap && distance < nearest)) {
        leastOverlap = overlap;
        nearest = distance;
        best = {x, y};
      }
    }
    let tail = 'down';
    if (best.y >= anchor.bottom) tail = 'up';
    else if (best.y + height > anchor.top && best.x >= cx) tail = 'left';
    else if (best.y + height > anchor.top && best.x + width <= cx) tail = 'right';
    bubble.dataset.tail = tail;
    bubble.style.left = (best.x - parent.left) + 'px';
    bubble.style.top = (best.y - parent.top) + 'px';
    const tip = tail === 'down' || tail === 'up' ? clamp(cx - best.x, 9, width - 9) : clamp(cy - best.y, 8, height - 8);
    bubble.style.setProperty('--tip', tip + 'px');
  }

  function setShowAiStyle(element, enabled) {
    const stage = element.querySelector('.oh-stage');
    const show = String(Boolean(enabled));
    if (!stage || stage.dataset.showAiStyle === show) return;
    stage.dataset.showAiStyle = show;
    const bubble = stage.querySelector('.oh-speech');
    if (bubble) placeSpeech(element, bubble.closest('.oh-seat'), bubble);
    TableCard3D.render(element);
  }

  // A shared, deterministic print grain. Keep this tile small and avoid repainting
  // the playing surface each time a stack or the active seat changes.
  let nap;
  function fabric() {
    if (nap) return nap;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 180;
    const ctx = tile.getContext('2d');
    if (!ctx) return 'none';
    const frame = ctx.createImageData(tile.width, tile.height);
    let seed = 765;
    for (let y = 0; y < tile.height; ++y) {
      for (let x = 0; x < tile.width; ++x) {
        seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
        const i = (y*tile.width+x)*4;
        const value = (seed >>> 26)*1.6 + (x%3 === y%3 ? 14 : 1);
        frame.data[i] = frame.data[i+1] = frame.data[i+2] = value;
        frame.data[i+3] = 255;
      }
    }
    ctx.putImageData(frame,0,0);
    nap = 'url("' + tile.toDataURL() + '")';
    return nap;
  }

  // Original club stamp, drawn on the cloth itself so the gold ink shares
  // the camera, shading and surface texture with the betting line.
  const stamp = `<svg class="oh-print" viewBox="-185 -135 370 270" fill="none" stroke="currentColor">
    <circle r="118" stroke-width=".7"/>
    <circle r="113" stroke-width="3" stroke-dasharray="1 5.34"/>
    <circle r="106" stroke-width="1.5"/>
    <path d="M-160 -9H-117 M-178 0H-107 M-160 9H-117 M160 -9H117 M178 0H107 M160 9H117"/>
    <path d="M0-87C-27 -56 -71 -38 -71 0A37 37 0 0 0 -8 26Q-10 51 -27 58H27Q10 51 8 26A37 37 0 0 0 71 0C71 -38 27 -56 0 -87Z" stroke-width="3"/>
    <path d="M-50 -37L-19 -25Q0 -34 19 -25L50 -37L42 -5Q39 19 0 39Q-39 19 -42 -5Z" stroke-width="3"/>
    <path d="M-33 -10Q-24 6 -7 3Q-14 -7 -33 -10M33 -10Q24 6 7 3Q14 -7 33 -10M-6 11H6L0 17Z M-179 -4l4 4 -4 4 -4 -4Z M179 -4l4 4 -4 4 -4 -4Z" fill="currentColor"/>
    <path d="M16 12L58 8 M15 17L58 23 M-16 12L-58 8 M-15 17L-58 23"/>
    <text x="2" y="83" text-anchor="middle" fill="currentColor" stroke="none" font-size="13" font-weight="bold" letter-spacing="2.7" font-family="Georgia,serif">ONEHANDS</text>
  </svg>`;

  const inlays = Array.from({length:8}, (_,i) =>
    '<i class="oh-inlay" style="--n:' + (i%4) + '"></i>').join('');

  const furniture = '<div class="oh-table-art" aria-hidden="true"><div class="rail">' + inlays +
    '<div class="cloth">' + stamp + '</div></div></div>';

  function createArt() {
    const template = document.createElement('template');
    template.innerHTML = furniture;
    const art = template.content.firstElementChild;
    art.style.setProperty('--oh-nap', fabric());
    return art;
  }

  function render(element, state, options = {}) {
    const immersive = TableMode.is3D();
    const mounted = renderedTables.get(element);
    // A resumed hand keeps its id even when its presentation changed in the lobby.
    if (mounted && mounted.immersive !== immersive) {
      TableCard3D.finish(element);
      release(element);
    }
    const {actionEvent = null, previousState, amounts = HandPreferences.amounts(state.config),
      showAiStyle = false,
      resultInfo = state.outcome ? PayoutView.describe(state, amounts.format) : null} = options;
    const movingSeats = (options.events ?? []).filter(({action, seat}) =>
      seat !== state.hero && (action === 'fold' || action === 'show')).map(({seat}) => seat);
    const previousRacks = previousState && movingSeats.length ? HandMotion.opponentCardBounds(element, movingSeats) : undefined;
    ChipMotion.finish(element);
    clearAction(element);
    const community = Array.from({length:5}, (_, i) => {
      const code = state.board[i];
      return code ? '<span class="oh-slot">' + card(code) +
        '<span class="oh-projection-center" aria-hidden="true"></span></span>' :
        '<span class="oh-slot oh-slot-empty" role="img" aria-label="第' + (i+1) + '张公共牌待发"></span>';
    }).join('');
    const marks = Object.keys(streetNames).map(key => '<i class="' + (key === state.street ? 'now' : '') + '"></i>').join('');
    const pot = state.outcome ? state.outcome.pot : state.pot;
    const potLabel = state.outcome ? '结算底池' : '总底池';
    const board = '<div class="oh-community" aria-label="公共牌">' + community + '</div>' +
      '<div class="round-marks"><span>' + streetNames[state.street] + '</span>' + marks + '</div>';
    const boardKey = board + potLabel + amounts.unit;
    const players = state.seats.map(seat => player(state, seat, actionEvent, resultInfo, amounts, options.readOnly, immersive));
    const expanded = state.seats.length > 6;
    element.dataset.phase = state.phase;
    const frame = document.createElement('template');
    frame.innerHTML = '<div class="oh-stage cm-equipped' + (expanded ? ' oh-expanded' : '') + '" data-seat-count="' + state.seats.length +
      '" style="--rivals:' + (state.seats.length - 1) + '" data-show-ai-style="' + Boolean(showAiStyle) +
      '">' +
      '<div class="oh-board"><div class="pot"><span class="pot-chips cm-center" aria-hidden="true"></span>' +
      '<span class="pot-label">' + potLabel + '</span><strong>' + amounts.value(pot) +
      '</strong><small>' + amounts.unit + '</small></div>' + board + '</div>' + players.join('') + '</div>';
    const next = frame.content.firstElementChild;
    const stage = element.querySelector('.oh-stage');
    const handId = options.handId ?? state.handNumber;
    const previous = renderedTables.get(element);
    const table = stage && previous?.handId === handId ? stage : next;
    table.dataset.bigBlind = String(state.config?.bigBlind || 1);
    let director = previous?.director;
    if (!stage || previous?.handId !== handId) {
      next.prepend(createArt());
      element.replaceChildren(next);
      director?.destroy();
      if (immersive) {
        const lamps = document.createElement('div');
        lamps.className = 'oh-lights';
        lamps.setAttribute('aria-hidden', 'true');
        next.prepend(lamps);
        director = PlayerScene.create(next);
      }
    } else {
      stage.dataset.showAiStyle = next.dataset.showAiStyle;
      if (previous.boardKey !== boardKey) {
        stage.querySelector('.oh-board').replaceWith(next.querySelector('.oh-board'));
      } else {
        const value = stage.querySelector('.pot strong');
        const potText = String(amounts.value(pot));
        if (value.textContent !== potText) value.textContent = potText;
      }
      for (const seat of next.querySelectorAll('.oh-seat')) {
        const id = Number(seat.dataset.seat);
        if (previous.players[id] === players[id] && id !== actionEvent?.seat) continue;
        const current = stage.querySelector('.oh-seat[data-seat="' + id + '"]');
        if (id !== state.hero) {
          if (director) {
            // Preserve the canvas, pose clock and in-flight camera transform.
            seat.querySelector('.oh-portrait-wrap').replaceWith(current.querySelector('.oh-portrait-wrap'));
            if (current.dataset.shot) seat.dataset.shot=current.dataset.shot;
            if (stage.dataset.renderer === 'three') SeatPlates.copyPlacement(current, seat);
          }
          current.replaceWith(seat);
          continue;
        }
        // Keep the player's captured pointer and keyboard focus through opponents' actions.
        Object.assign(current.dataset, seat.dataset);
        for (const child of [...current.children]) {
          if (!child.classList.contains('oh-hole')) child.remove();
        }
        for (const child of [...seat.children]) {
          if (!child.classList.contains('oh-hole')) current.append(child);
        }
      }
    }
    const actionDuration = director?.update(state, options, followingSeat(state, options.publicHistory ?? [])) ?? 0;
    const releaseAt = actionDuration ? PlayerTheatre.impact[actionEvent.action] : 0;
    renderedTables.set(element, {handId, boardKey, players, director, immersive});
    const cardMotion = HandMotion.mount(element, state, {
      ...options, previousRacks, releaseAt, onCard:director?.receiveCard, castReady:director?.ready,
      onDealComplete(completed) {
        director?.dealt(completed);
        options.onDealComplete?.();
      },
      onHeroCardsMove(seat, bounds) {
        const bubble = seat.querySelector('.oh-speech');
        if (bubble) placeSpeech(element, seat, bubble, bounds);
      }
    });
    if (cardMotion.revealDuration && options.events?.some(e=>e.action==='deal')) {
      director?.revealBoard(cardMotion.revealDuration);
    }
    TableCard3D.render(element);
    const chipDuration = ChipMotion.mount(element, state, {
      ...options, amounts, releaseAt, awardDelay: state.outcome ? cardMotion.duration : 0
    });
    const bubble = element.querySelector('.oh-speech');
    if (bubble) {
      const seat = bubble.closest('.oh-seat');
      const observer = new ResizeObserver(() => placeSpeech(element, seat, bubble));
      observer.observe(element);
      const portrait = seat.querySelector('.oh-portrait-wrap');
      if (director && portrait) {
        const track = () => {
          if (!bubble.isConnected) return;
          placeSpeech(element, seat, bubble);
          if (portrait.getAnimations().length) requestAnimationFrame(track);
        };
        portrait.addEventListener('transitionrun', track);
        const disconnect = () => {
          observer.disconnect();
          portrait.removeEventListener('transitionrun', track);
        };
        observers.set(element, {disconnect});
      } else observers.set(element, observer);
    }
    return Math.max(cardMotion.duration, chipDuration, actionDuration);
  }

  function release(element) {
    clearAction(element);
    HandMotion.release(element);
    renderedTables.get(element)?.director?.destroy();
    renderedTables.delete(element);
  }

  window.TableView = { render, clearAction, release, setShowAiStyle, createCard, createArt };
})();
