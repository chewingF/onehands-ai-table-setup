(() => {
  'use strict';

  const root = document.getElementById('gto-work');
  const storageKey = 'onehands.gto.texassolver.v1';
  const suits = {s:'♠', h:'♥', d:'♦', c:'♣'};
  const suitNames = {s:'黑桃', h:'红桃', d:'方块', c:'梅花'};
  let tree, game, timer, saved, riverHand, theatre, peekedHand;
  let active = false, pageVisible = true, generation = 0, storageAvailable = true;

  root.innerHTML = `
    <div class="gto-heading"><h1 tabindex="-1">GTO 单挑桌</h1><span class="gto-hand-number"></span></div>
    <div class="gto-layout" hidden>
      <section class="gto-felt" aria-label="单挑牌桌"></section>
      <section class="gto-controls" aria-label="对局操作">
        <div aria-live="polite" aria-atomic="true"><h2 class="gto-status" tabindex="-1"></h2><p class="gto-last"></p></div>
        <div class="gto-actions"></div>
        <details class="gto-ranges">
          <summary>双方起始范围</summary>
          <div class="gto-range-info">
            <dl>
              <dt>OOP 先行动 · <span class="gto-oop"></span></dt><dd>QQ, 66, AQs, KQs, AKs, ATs, T9s, 87s</dd>
              <dt>IP 后行动 · <span class="gto-ip"></span></dt><dd>JJ, 22, AQo, QJs, KJs, KTs, 98s, A5s</dd>
            </dl>
            <p>s 表示同花色，o 表示不同花色。双方符合范围且牌张互不冲突的底牌搭配等概率发出。</p>
          </div>
        </details>
      </section>
    </div>
    <div class="gto-message" role="status" hidden></div>
    <p class="gto-memory" hidden>本次对局保存在当前页面。</p>`;
  const find = selector => root.querySelector(selector);
  const layout = find('.gto-layout'), message = find('.gto-message'), actions = find('.gto-actions');
  const felt = find('.gto-felt');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let immersive, portrait, effects;

  // Keep the table element observed by the card lens. Replace the projected
  // positions and card targets only when entering a different view.
  function mountFelt() {
    if (immersive === TableMode.is3D()) return;
    immersive = TableMode.is3D();
    felt.innerHTML = `
      <div class="gto-art" aria-hidden="true"></div>
      <div class="gto-seat gto-opponent"></div>
      <div class="gto-center"><p class="gto-pot"></p><div class="gto-board gto-cards" aria-label="公共牌"></div></div>
      <div class="gto-seat gto-hero"></div>`;
    find('.gto-art').append(TableView.createArt());
    if (immersive) {
      felt.dataset.faceStyle = 'closeup';
      portrait = element('span', 'oh-avatar');
      portrait.dataset.avatar = 'owl';
      portrait.setAttribute('aria-hidden', 'true');
      find('.gto-opponent').append(portrait, element('div', 'gto-pocket'));
      effects = element('div', 'gto-effects');
      effects.setAttribute('aria-hidden', 'true');
      felt.append(effects);
    } else {
      delete felt.dataset.faceStyle;
      effects = portrait = null;
    }
    find('.gto-ranges').open = immersive && matchMedia('(orientation:landscape) and (min-width:960px) and (min-height:680px)').matches;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, click) {
    const node = element('button', '', text);
    node.type = 'button';
    node.addEventListener('click', click);
    return node;
  }
  function card(code) {
    if (!immersive) {
      const suit = code.slice(-1), rank = code.slice(0, -1).replace('T', '10');
      const node = element('span', 'gto-card');
      node.dataset.card = code;
      node.dataset.suit = suit;
      node.setAttribute('role', 'img');
      node.setAttribute('aria-label', suitNames[suit] + rank);
      node.append(element('strong', '', rank), element('i', '', suits[suit]));
      return node;
    }
    const node = TableView.createCard(code);
    node.classList.add('gto-card');
    node.dataset.suit = code.slice(-1);
    return node;
  }
  function projectHand(stage, world, width, height, lift) {
    // Follow the same hand pose as a full table. The two sheets overlap
    // by .085 of a card and turn together, including during a resize.
    if (!lift) return;
    const cards = stage.querySelector('.gto-hero .gto-cards');
    if (!cards || cards.querySelector('.gto-back')) return;
    const model = new THREE.Matrix4();
    // The CSS fan tilts the right card down. Leave room for the tail
    // of a Q at the felt edge without changing the printed face.
    world.hand.carry(model, Math.PI / 2, 0, 1, .60);
    const span = (1 - lift) * (.295 / .143) + lift * 1.915;
    world.layOnFelt(cards, {...world.hero, width:world.hero.width * span}, width, height, model);
  }
  window.GtoHandView = Object.freeze({project:projectHand});

  function showSeat(node, seat, acting) {
    const details = element('div', 'gto-seat-details');
    details.append(element('strong', '', seat.name));
    node.dataset.acting = String(acting);
    const hero = node.classList.contains('gto-hero');
    if (immersive) {
      details.append(element('small', '', seat.position), element('b', '', seat.stack + ' BB'));
      if (seat.folded) details.append(element('span', 'oh-folded-tag', '已弃牌'));
      else if (seat.inStreet) details.append(element('span', '', '本轮已投 ' + seat.inStreet + ' BB'));
      node.dataset.folded = String(seat.folded);
      // A change in chips can arrive halfway through a cut. Keep the
      // projected hand in place, including the origin for the fold animation.
      const pocket = node.querySelector('.gto-cards');
      if (hero && seat.hole.length === 2 &&
          seat.hole.every((code,i) => pocket?.children[i]?.dataset.card === code)) {
        node.querySelector('.gto-seat-details').replaceWith(details);
        return;
      }
    } else {
      details.append(element('span', '', seat.position + ' · ' + seat.stack + ' BB' + (seat.folded ? ' · 已弃牌' : '')));
    }
    const hole = element('div', 'gto-cards');
    if (seat.hole.length) hole.append(...seat.hole.map(card));
    else {
      hole.setAttribute('aria-label', '底牌未公开');
      hole.setAttribute('role', 'img');
      hole.append(element('span', 'gto-card gto-back'), element('span', 'gto-card gto-back'));
    }
    if (immersive) {
      // Keep the actor and its canvas mounted across changes in stack, turn and cards.
      (node.querySelector('.gto-pocket') ?? node).replaceChildren(details, hole);
    } else {
      const avatar = element('span', 'profile-avatar');
      PlayerProfiles.setPortrait(avatar, hero ? PlayerProfiles.read().player : {avatar:'owl'});
      avatar.setAttribute('aria-hidden', 'true');
      node.replaceChildren(avatar, details, hole);
    }
  }

  let preview, gestures, cameraHand;
  function suspend() {
    clearTimeout(timer);
    gestures?.destroy();
    gestures=null;
    preview?.destroy();
    preview=null;
    cameraHand=undefined;
    window.PovRoom?.get(felt)?.destroy();
    theatre?.destroy();
    theatre = null;
    effects?.replaceChildren();
    delete felt.dataset.shot;
    delete felt.dataset.lens;
    delete felt.dataset.focus;
  }
  function frame(snap = false) {
    // The renderer removes itself from this registry on context loss.
    // The existing actor clock can immediately continue in two dimensions.
    const room = window.PovRoom?.get(felt);
    if (!room) return;
    room.position(1, preview?.seat ? 'actor':'down', snap);
    room.sync();
  }
  function shot(scene, framing = 'table') {
    felt.dataset.shot = reduced.matches ? 'table' : framing;
    theatre?.play(scene);
    frame();
  }
  reduced.addEventListener('change', () => {
    if (reduced.matches && theatre) felt.dataset.shot = 'table';
    frame(true);
  });
  function after(delay, callback) {
    clearTimeout(timer);
    const current = game;
    timer = setTimeout(() => {
      if (active && pageVisible && !document.hidden && game === current) callback();
    }, delay);
  }

  // Continue the gesture from the actual hand position, including the camera
  // transform. Effects never read either player's private cards.
  function contact(event, opponent) {
    if (!event || reduced.matches || event.seat == null || !effects.animate) return;
    const fromOwl = event.seat === opponent;
    const source = (fromOwl ? portrait : find('.gto-hero .gto-cards')).getBoundingClientRect();
    const rect = felt.getBoundingClientRect();
    const pot = find('.gto-pot').getBoundingClientRect();
    const check = event.action === 'check', fold = event.action === 'fold';
    const room = fromOwl && window.PovRoom?.get(felt);
    if (check && fromOwl && (room || theatre?.ready)) return; // The actor paints both knocks.
    const anchor = room && room.anchor(1, fold ? 'fold' : 'push');
    const release = check ? [.48,.9] : fold ? [.46,.9] : [.57,.94];
    const [u,v] = fromOwl ? release : [.9,.2];
    const x = (anchor ? anchor.x : source.left + source.width * u) - rect.left;
    const y = (anchor ? anchor.y : source.top + source.height * v) - rect.top;
    const dx = pot.left - rect.left - x - rect.width * (fold ? .18 : .06);
    const dy = pot.top - rect.top - y + pot.height * .5;
    const count = check || fold ? 2 : event.amount > 10 ? 5 : 3;
    for (let i = 0; i < count; ++i) {
      const item = element('i', check ? 'gto-tap' : fold ? 'gto-back' : 'gto-chip');
      item.style.left = x + 'px';
      item.style.top = y + 'px';
      effects.append(item);
      const landing = 'translate(' + (dx + i * 4) + 'px,' + (dy - i * 2) + 'px) rotate(' +
        (fold ? -30 - i * 21 : 6) + 'deg)';
      const frames = check ? [
        {transform:'scale(.15)',opacity:.94}, {transform:'scale(1)',opacity:0}
      ] : [
        {transform:'translate(0,0) rotate(0deg)',opacity:1,easing:'cubic-bezier(.24,.57,.28,1)'},
        {transform:landing,opacity:1,offset:.72},
        {transform:landing,opacity:0}
      ];
      const motion = item.animate(frames, {duration:check ? 310 : 460, delay:i * (check ? 195 : 36),
        easing:check ? 'ease-out' : 'linear'});
      motion.onfinish = () => item.remove();
    }
  }
  function showMessage(text, label, handler) {
    suspend();
    layout.hidden = true;
    find('.gto-hand-number').textContent = '';
    message.hidden = false;
    message.replaceChildren(element('p', '', text));
    if (handler) message.append(button(label, handler));
  }

  function readStored() {
    if (storageAvailable) {
      try { return localStorage.getItem(storageKey); }
      catch { storageAvailable = false; }
    }
    return saved;
  }
  function commit(next) {
    const raw = JSON.stringify(GtoHand.record(next));
    game = next;
    saved = raw;
    if (storageAvailable) {
      try { localStorage.setItem(storageKey, raw); }
      catch { storageAvailable = false; }
    }
  }
  function newHand(hero = 1, handNumber = 1) {
    return GtoHand.create(tree, {hero, handNumber});
  }
  function sync() {
    const raw = readStored();
    if (game && raw === saved) return false;
    if (raw != null) {
      game = GtoHand.restore(tree, JSON.parse(raw));
      saved = raw;
    } else commit(newHand());
    return true;
  }
  function handProblem(text) {
    showMessage(text, '重新发牌', () => {
      commit(newHand());
      render();
    });
  }
  function step(next) {
    try {
      if (sync()) return render();
      const handNumber = game.handNumber;
      commit(next());
      render(game.handNumber === handNumber ? game.events.at(-1) : null);
    } catch (error) {
      handProblem('本手无法继续。' + error.message);
    }
  }
  function playResponse() {
    try {
      if (sync()) return render();
      // Sample exactly once, then publish and persist the action at contact.
      // The turn remains the opponent's throughout the wind-up.
      const next = GtoHand.advance(game);
      const action = next.events.at(-1).action;
      if (!theatre || reduced.matches) return step(() => next);
      shot(action);
      after(PlayerTheatre.impact[action], () => step(() => next));
    } catch (error) {
      handProblem('本手无法继续。' + error.message);
    }
  }

  function direct(state, event) {
    const room=window.PovRoom?.get(felt);
    if (cameraHand!==state.handNumber) {
      cameraHand=state.handNumber;
      gestures?.cancel();
      preview?.clearTouch();
      room?.gaze();
    } else if (state.phase!=='deal') room?.gaze('finish');
    const opponent = state.seats[1 - state.hero];
    if (state.phase === 'result') {
      // Even opening stacks and an equal split make the public ending stacks
      // sufficient to tell a win from a tie on this two-player fixed tree.
      const won = opponent.stack > state.seats[state.hero].stack;
      if (opponent.hole.length && event && theatre && !reduced.matches) {
        shot('show', 'reveal');
        after(PlayerTheatre.durations.show, () => shot(won ? 'win' : 'idle'));
      } else shot(opponent.folded ? 'folded' : won ? 'win' : 'idle');
      return;
    }
    if (state.phase === 'deal') {
      shot('idle', 'board');
      room?.gaze('reveal');
      after(900, () => step(() => GtoHand.advance(game)));
      return;
    }
    const turn = () => {
      // The turn belongs to the game. A chip roll, peek or reaction can
      // carry straight through the decision window into the actual action.
      felt.dataset.shot = 'table';
      frame();
      if (state.phase === 'opponent') after(900, playResponse);
    };
    if (!game.events.length && peekedHand !== state.handNumber && theatre && !reduced.matches) {
      peekedHand = state.handNumber;
      // The hero can already act on the first frame when seated OOP.
      // Let the owl peek without moving the player's cards out of view.
      shot('peek');
      after(PlayerTheatre.durations.peek, turn);
    } else turn();
  }

  function render(event = null) {
    clearTimeout(timer);
    const state = GtoHand.view(game);
    const hadFocus = actions.contains(document.activeElement);
    const street = state.board.length === 4 ? '转牌' : '河牌';
    find('.gto-hand-number').textContent = '第 ' + state.handNumber + ' 手 · ' + street;
    const board = find('.gto-board');
    board.replaceChildren(...state.board.map(card));
    if (state.board.length === 4) {
      const slot = element('span', 'gto-card gto-empty');
      slot.setAttribute('aria-label', '河牌待发');
      slot.setAttribute('role', 'img');
      board.append(slot);
    } else if (immersive && riverHand !== state.handNumber) {
      board.lastElementChild.classList.add('gto-river');
      riverHand = state.handNumber;
    }
    const center=find('.gto-pot');
    if (state.phase==='result') center.textContent='底池已分配';
    else if (!immersive) center.textContent = '底池 ' + state.pot + ' BB';
    else center.replaceChildren(element('span','cm-center'), '底池 ',
      element('strong','',state.pot), ' ', element('small','','BB'));
    showSeat(find('.gto-opponent'), state.seats[1 - state.hero], state.actor === 1 - state.hero);
    showSeat(find('.gto-hero'), state.seats[state.hero], state.actor === state.hero);
    find('.gto-oop').textContent = state.seats[1].name;
    find('.gto-ip').textContent = state.seats[0].name;
    const status = find('.gto-status');
    const title = {hero:'轮到你行动', opponent:'对手行动中', deal:'准备发河牌', result:'本手结算'}[state.phase];
    find('.gto-last').textContent = [state.lastAction, state.result].filter(Boolean).join('。') ||
      (immersive ? 'OOP 先行动 · 下一手交换位置' : '');
    actions.replaceChildren();
    layout.hidden = false;
    message.hidden = true;
    find('.gto-memory').hidden = storageAvailable;
    if (immersive) perform(state, event, status, title);
    else {
      status.textContent = title;
      showActions(state);
      if (state.phase === 'opponent' || state.phase === 'deal') after(900, () => step(() => GtoHand.advance(game)));
    }
    if (hadFocus) status.focus({preventScroll:true});
  }
  function perform(state, event, status, title) {
    if (!theatre && window.PlayerTheatre) {
      theatre = PlayerTheatre.mount(portrait, {avatar:'owl', index:1, modeled:true});
      const soloRoom = window.PovRoom?.solo?.(felt, theatre);
      if (soloRoom) soloRoom.position(1, 'down', true);
      else theatre.useFallback();
      preview=PlayerScene.hover(felt,()=>frame());
      gestures=BoardView.attach(felt,preview);
    }
    const opponent = state.seats[1 - state.hero];
    theatre?.setHandNumber(state.handNumber);
    theatre?.setCards(!opponent.folded && !opponent.hole.length);
    const room = window.PovRoom?.get(felt);
    const delta = opponent.stack - state.seats[state.hero].stack;
    const verdict = delta === 0 ? 'split' : delta > 0 ? 'won' : 'lost';
    const observation = PlayerMood.observe(state, game.events, 1-state.hero, verdict);
    const still = reduced.matches || document.hidden;
    if (!still && event?.seat===state.hero && state.phase==='opponent' && theatre?.motion==='idle') {
      theatre.reaction.start(observation,0,performance.now()*.001);
    }
    room?.express(1, observation, still);
    room?.sync();
    contact(event, 1 - state.hero);
    const finish = () => {
      status.textContent = title;
      direct(state, event);
      showActions(state);
    };
    if (event?.seat === 1 - state.hero && theatre && !reduced.matches) {
      // Finish the follow-through (including the second knock) before handing
      // control back. No solver or user action runs during this short hold.
      if (state.phase === 'result') status.textContent = title;
      after(PlayerTheatre.durations[event.action] - PlayerTheatre.impact[event.action], finish);
    } else finish();
  }
  function showActions(state) {
    const current = game;
    if (state.phase === 'hero') {
      for (const action of state.actions) {
        const label = GtoHand.actionLabel(action) + (action === 'CALL' ? ' ' + state.callAmount + ' BB' : '');
        const option = button(label, () => {
          if (active && game === current) step(() => GtoHand.act(game, action));
        });
        option.dataset.kind = action.split(' ')[0];
        const amount = label.indexOf(' ');
        if (immersive && amount !== -1) option.replaceChildren(label.slice(0, amount), ' ', element('b', '', label.slice(amount + 1)));
        actions.append(option);
      }
    } else if (state.phase === 'result') {
      actions.append(button('下一手 · 换位', () => {
        if (active && game === current) step(() => newHand(1 - state.hero, state.handNumber + 1));
      }));
    }
  }
  function resume() {
    if (!active || !tree || !pageVisible || document.hidden) return;
    try { sync(); }
    catch { handProblem('上次单挑牌局无法恢复。'); return; }
    render();
  }
  async function open() {
    const token = ++generation;
    active = true;
    root.hidden = false;
    showMessage('正在读取求解策略…');
    mountFelt();
    find('.gto-heading h1').focus({preventScroll:true});
    try {
      if (!tree) await FeatureAssets.load('gto');
      if (generation !== token) return;
      const loaded = tree || await GtoData.load();
      if (generation !== token) return;
      tree = loaded;
    } catch (error) {
      if (generation === token) showMessage('求解策略读取失败。' + error.message, '重新读取', open);
      return;
    }
    resume();
  }
  function close() {
    active = false;
    generation++;
    suspend();
    root.hidden = true;
  }
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume());
  window.addEventListener('pagehide', () => { pageVisible = false; suspend(); });
  window.addEventListener('pageshow', () => {
    if (pageVisible) return;
    pageVisible = true;
    resume();
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey && event.newValue !== saved) resume();
  });
  window.GtoTable = Object.freeze({open, close});
})();
