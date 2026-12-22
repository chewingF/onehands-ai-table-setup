(() => {
  'use strict';

  const tables = new WeakMap();
  const openKey = 'onehands.table.open-hand';
  let sessionOpen;
  const holdDelay = 315;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function span(className) {
    const node = document.createElement('span');
    node.className = className;
    return node;
  }

  function back() {
    const node = span('hm-back');
    node.setAttribute('aria-hidden', 'true');
    node.append(span('oh-projection-center'));
    return node;
  }

  function remember(hand, open = true, automatic = false) {
    hand.open = open;
    // Preserve the spread through a cover animation. The next manual flip
    // uses the player's usual stacking preference again.
    if (open) hand.autoOpened = automatic;
    const value = hand.autoOpened ? 'auto:' + hand.id : hand.id;
    try {
      if (open) localStorage.setItem(openKey, value);
      else if (localStorage.getItem(openKey) === value) localStorage.removeItem(openKey);
      sessionOpen = undefined;
    }
    catch { sessionOpen = open ? value : null; }
  }

  function rememberedHand() {
    if (sessionOpen !== undefined) return sessionOpen;
    try { return localStorage.getItem(openKey); }
    catch { return null; }
  }

  function openBottom(hole) {
    const stage = hole.closest('.oh-stage');
    let bottom;
    if (TableMode.is3D()) {
      const felt = stage.getBoundingClientRect();
      bottom = felt.bottom - Math.max(7, felt.height * .02);
    } else {
      const player = hole.parentElement.querySelector('.oh-player');
      const felt = stage.querySelector('.oh-table-art .cloth').getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(hole).getPropertyValue('--hm-open-felt-gap')) || 26;
      bottom = Math.min(player.getBoundingClientRect().top - 17, felt.bottom - gap);
    }
    const drop = Math.max(0, bottom - hole.getBoundingClientRect().bottom - 1);
    hole.style.setProperty('--hm-open-drop', drop + 'px');
    return bottom;
  }

  // A phone may exhaust its WebGL contexts while the room itself is still
  // rendering. Project the backup DOM paper through the same lens as the room.
  function projectPaper(hole) {
    const stage = hole.closest('.oh-stage');
    const world = stage && window.PovRoom?.get(stage)?.world;
    hole.toggleAttribute('data-paper',Boolean(world?.layOnFelt));
    const lifted = world?.hand?.lift && hole.dataset.mucked!=='true' &&
      hole.querySelector('.hm-hand')?.dataset.spreadOpen==='true';
    hole.toggleAttribute('data-held',Boolean(lifted));
    if (!world?.layOnFelt) return;
    const {width,height} = stage.getBoundingClientRect();
    const at = {...world.hero,width:world.hero.width*150/70};
    const model=lifted ? new THREE.Matrix4() : null;
    // Allow for the CSS font's descenders on the tilted backup sheets.
    if (lifted) world.hand.carry(model,Math.PI/2,0,1,.58);
    world.layOnFelt(hole,at,width,height,model);
    if (lifted) {
      const seat=hole.parentElement;
      const paper=hole.getBoundingClientRect(),origin=seat.getBoundingClientRect();
      seat.style.setProperty('--hand-top',(paper.top-origin.top)+'px');
      seat.style.setProperty('--hand-left',(paper.left-origin.left)+'px');
    }
  }

  function setUpHero(hole, hand, {measureOpenBottom, onCardsMove, projectFallback}) {
    const cards = [...hole.querySelectorAll('.oh-card')];
    const names = cards.map(card => card.getAttribute('aria-label')).join('、');
    const button = document.createElement('button');
    button.className = 'hm-hand';
    button.type = 'button';
    for (const card of cards) {
      const unit = span('hm-unit');
      const sheet = span('hm-sheet');
      const curl = span('hm-curl');
      unit.setAttribute('aria-hidden', 'true');
      sheet.append(card, back(), curl);
      unit.append(sheet);
      button.append(unit);
    }
    hole.replaceChildren(button);
    hole.classList.add('hm-hole');
    let pointer = null;
    let holdTimer;
    let peeking = false;
    let keyboardPeek = false;

    function cardBounds() {
      if (button.disabled || hole.dataset.mucked === 'true') return;
      return [...button.querySelectorAll('.hm-sheet')].map(sheet => sheet.getBoundingClientRect());
    }

    function notifyCardsMove() {
      if (hole.isConnected && hole.parentElement.dataset.speaking === 'true') onCardsMove(cardBounds());
    }

    function syncOpenLayout({faceStyle, keepOpenStack, openPose}) {
      button.dataset.spreadOpen = String(hand.open && (hand.autoOpened || !keepOpenStack || faceStyle === 'closeup'));
      button.dataset.openPose = openPose;
      projectFallback();
    }

    function measureCoveredDrop() {
      const box = hole.getBoundingClientRect();
      const playerTop = hole.parentElement.querySelector('.oh-player').getBoundingClientRect().top;
      const coveredOffset = parseFloat(getComputedStyle(button).getPropertyValue('--hero-covered-y')) || 0;
      const drop = Math.max(0, Math.min(box.height * .36, playerTop - box.bottom - coveredOffset - 5));
      button.style.setProperty('--hm-covered-drop', drop + 'px');
    }

    function resting() {
      const preferences = HandPreferences.current();
      const allowClose = !hand.readOnly && preferences.allowClose;
      button.dataset.open = String(hand.open);
      button.dataset.peeking = 'false';
      button.dataset.canCover = String(hand.open && allowClose);
      syncOpenLayout(preferences);
      button.setAttribute('aria-disabled', String(hand.open && !allowClose));
      button.setAttribute('aria-label', hand.open ? '你的底牌：' + names +
        (allowClose ? '。轻点、下滑或按向下方向键盖回。' : '') :
        '你的底牌。轻点或按回车直接翻开，上滑捻看。键盘按住向上方向键可偷看。');
      button.style.setProperty('--peel-x', '0%');
      button.style.setProperty('--peel-y', '0%');
      button.style.setProperty('--lift', '0px');
      button.style.setProperty('--bend', '0deg');
      peeking = false;
      if (hand.open) measureOpenBottom();
      else measureCoveredDrop();
      requestAnimationFrame(notifyCardsMove);
    }

    function peel(amount) {
      if (hand.open) return;
      // The indices are fully visible halfway through the gesture. The remaining
      // travel gives the player room to hold or back out before committing.
      button.style.setProperty('--peel-x', (amount * 123).toFixed(1) + '%');
      button.style.setProperty('--peel-y', (amount * 100).toFixed(1) + '%');
      button.style.setProperty('--lift', (-3.6 * amount).toFixed(1) + 'px');
      button.style.setProperty('--bend', (-13 * amount).toFixed(1) + 'deg');
      if (peeking === (amount > 0)) return;
      peeking = amount > 0;
      button.dataset.peeking = String(peeking);
      button.setAttribute('aria-label', peeking ? '你的底牌：' + names + '。松手扣回，继续上滑或按回车翻开。' : '你的底牌。轻点翻开，上滑捻牌。');
    }

    function open(automatic = false) {
      if (hand.open || button.disabled) return;
      remember(hand, true, automatic);
      clearTimeout(holdTimer);
      keyboardPeek = false;
      resting();
      if (!reducedMotion()) {
        const tilt = HandPreferences.current().openPose === 'flat' ?
          parseFloat(getComputedStyle(button).getPropertyValue('--table-pitch')) : 0;
        for (const sheet of button.querySelectorAll('.hm-sheet')) {
          sheet.animate([{rotate:'x 75deg'}, {rotate:`x ${tilt - 5}deg`,offset:.76}, {rotate:`x ${tilt}deg`}],
            {duration:245,easing:'ease-out'});
        }
      }
    }

    function cover() {
      if (!hand.open || button.disabled || !HandPreferences.current().allowClose) return;
      remember(hand, false);
      cancel();
      if (!reducedMotion()) {
        for (const sheet of button.querySelectorAll('.hm-sheet')) {
          sheet.animate([{rotate:'x -40deg'}, {rotate:'x 0deg'}], {duration:210,easing:'ease-out'});
        }
      }
    }

    function trackCover(event) {
      const dx = event.clientX - pointer.x;
      const down = event.clientY - pointer.y;
      pointer.moved ||= Math.hypot(dx,down) >= (event.pointerType === 'touch' ? 7 : 4);
      if (down < 24 || down <= Math.abs(dx)*1.3) return;
      cover();
    }

    function endGesture(event, cancelled) {
      if (event.pointerId !== pointer?.id) return;
      if (pointer.covering && !cancelled) trackCover(event);
      if (!pointer) return;
      clearTimeout(holdTimer);
      const {covering, moved, held, startedAt} = pointer;
      const tap = !moved && !held && !cancelled && event.timeStamp-startedAt < holdDelay;
      pointer = null;
      button.dataset.dragging = 'false';
      if (tap && covering) cover();
      else if (tap) open();
      else resting();
    }

    function cancel() {
      const capture = pointer?.id;
      clearTimeout(holdTimer);
      pointer = null;
      keyboardPeek = false;
      if (capture !== undefined && button.hasPointerCapture(capture)) button.releasePointerCapture(capture);
      button.dataset.dragging = 'false';
      resting();
    }

    button.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || button.disabled || pointer ||
          (hand.open && !HandPreferences.current().allowClose)) return;
      pointer = {id:event.pointerId, x:event.clientX, y:event.clientY, held:false, moved:false,
        covering:hand.open,startedAt:event.timeStamp,
        distance:Math.min(112, Math.max(72, button.offsetHeight * 1.12))};
      button.setPointerCapture(event.pointerId);
      button.dataset.dragging = 'true';
      if (pointer.covering) return;
      holdTimer = setTimeout(() => {
        if (pointer && !pointer.moved) {
          pointer.held = true;
          peel(.84);
        }
      }, holdDelay);
    });
    button.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer?.id) return;
      if (pointer.covering) {
        trackCover(event);
        return;
      }
      const dx = event.clientX - pointer.x;
      const rise = pointer.y - event.clientY;
      if (Math.hypot(rise, dx) < 5 && !pointer.moved) return;
      pointer.moved = true;
      clearTimeout(holdTimer);
      const travel = rise / pointer.distance;
      if (travel >= 1) open();
      else peel(Math.max(0, Math.min(.96, (pointer.held ? .84 : 0) + travel * 2.6)));
    });
    button.addEventListener('pointerup', event => endGesture(event, false));
    button.addEventListener('pointercancel', event => endGesture(event, true));
    button.addEventListener('lostpointercapture', event => endGesture(event, true));
    button.addEventListener('contextmenu', event => event.preventDefault());
    button.addEventListener('click', event => {
      if (event.detail !== 0) return;
      if (hand.open) cover();
      else open();
    });
    button.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' && hand.open && HandPreferences.current().allowClose) {
        event.preventDefault();
        cover();
      }
      if (event.key === 'ArrowUp' && !hand.open && !button.disabled) {
        event.preventDefault();
        keyboardPeek = true;
        peel(.9);
      }
      if (event.key === 'Escape' && keyboardPeek) {
        keyboardPeek = false;
        resting();
      }
    });
    function endKeyboardPeek() {
      if (!keyboardPeek) return;
      keyboardPeek = false;
      resting();
    }
    button.addEventListener('keyup', event => { if (event.key === 'ArrowUp') endKeyboardPeek(); });
    button.addEventListener('blur', endKeyboardPeek);
    const unsubscribe = HandPreferences.subscribe((next, previous) => {
      if (next.faceStyle !== previous.faceStyle || next.openPose !== previous.openPose) {
        syncOpenLayout(next);
        requestAnimationFrame(notifyCardsMove);
      }
      if (next.allowSplit !== previous.allowSplit || next.keepOpenStack !== previous.keepOpenStack ||
          next.allowClose !== previous.allowClose) cancel();
    });
    button.addEventListener('transitionend', event => {
      if (event.target === button && event.propertyName === 'translate') notifyCardsMove();
    });
    const observer = new ResizeObserver(() => {
      if (hand.open) measureOpenBottom();
      else measureCoveredDrop();
    });
    observer.observe(hole.closest('.oh-stage'));
    observer.observe(hole.parentElement);
    resting();
    return {button, resting, cancel, cardBounds, project:projectFallback, autoOpen:() => open(true), reveal:open, destroy() {
      observer.disconnect();
      unsubscribe();
    }};
  }

  function createOpponentRacks(stage, hero) {
    const layer = span('hm-opponent-racks');
    layer.setAttribute('aria-hidden', 'true');
    const racks = new Map();
    for (const seat of stage.querySelectorAll('.oh-seat')) {
      const id = Number(seat.dataset.seat);
      if (id === hero) continue;
      const rack = span('hm-opponent-rack');
      rack.dataset.seat = seat.dataset.seat;
      if (seat.dataset.spot) rack.dataset.spot = seat.dataset.spot;
      else rack.style.setProperty('--slot', id - 1);
      for (let i = 0; i < 2; i++) {
        const unit = span('hm-unit');
        unit.append(back());
        rack.append(unit);
      }
      layer.append(rack);
      racks.set(id, rack);
    }
    stage.append(layer);
    return racks;
  }

  function positionBoard(stage) {
    const bounds = stage.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const art = stage.querySelector('.oh-table-art');
    const style = getComputedStyle(art);
    const originY = parseFloat(style.transformOrigin.split(' ')[1]);
    const matrix = new DOMMatrixReadOnly(style.transform);
    const board = stage.querySelector('.oh-board');
    const row = board.querySelector('.oh-community');
    const rowTop = board.getBoundingClientRect().top + row.offsetTop;
    const rowOrigin = bounds.top + originY - rowTop;
    const screenDepth = row.offsetHeight / 2 - rowOrigin;
    const worldDepth = screenDepth / (matrix.m22 - screenDepth * matrix.m24);
    row.style.setProperty('--board-camera-y', rowOrigin + 'px');
    row.style.setProperty('--board-depth-adjustment', worldDepth - screenDepth + 'px');
    // The projected felt rotates the row around the middle card. Keep the
    // world-space offset outside the rotation so the horizon stays fixed.
    row.style.setProperty('--board-world-depth', worldDepth + 'px');
    row.style.setProperty('--board-screen-depth', screenDepth + 'px');
    row.style.setProperty('--board-card-scale', 1 / (1 + worldDepth * matrix.m24));
    const pot = board.querySelector('.pot');
    pot.style.translate = '';
    const boardStyle = getComputedStyle(board);
    const potBelow = boardStyle.getPropertyValue('--table-pot-below').trim() === '1';
    board.toggleAttribute('data-pot-below', potBelow);
    if (potBelow) {
      const shift = boardStyle.getPropertyValue('--table-pot-shift').trim() || '0px';
      const drop = row.getBoundingClientRect().bottom - pot.getBoundingClientRect().top + 7;
      pot.style.translate = shift + ' ' + drop + 'px';
    }
  }

  function dealerArea(stage, discardedCount, handId) {
    let deck = stage.querySelector('.hm-deck');
    let muck = stage.querySelector('.hm-muck');
    if (!deck) {
      deck = span('hm-deck');
      deck.setAttribute('aria-hidden', 'true');
      deck.append(back());
      muck = span('hm-muck');
      muck.setAttribute('aria-hidden', 'true');
      stage.append(deck, muck);
    }
    if (muck.childElementCount !== discardedCount) {
      while (muck.childElementCount > discardedCount) muck.lastElementChild.remove();
      // Keep each card's scatter stable across redraws and a resumed hand.
      let seed = 0;
      for (const char of handId) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < discardedCount; i++) {
        const x = (random() - .5) * .76;
        const y = (random() - .5) * .56;
        const yaw = (random() - .5) * 128;
        if (i < muck.childElementCount) continue;
        const card = back();
        card.style.setProperty('--scatter-x', x);
        card.style.setProperty('--scatter-y', y);
        card.style.setProperty('--card-yaw', yaw + 'deg');
        muck.append(card);
      }
    }
    return {deck, muck};
  }

  function point(rect) {
    return {x:rect.left + rect.width / 2, y:rect.top + rect.height / 2, width:rect.width, height:rect.height};
  }

  function center(node) {
    const style = getComputedStyle(node);
    const slot = node.closest('.oh-slot')?.querySelector('.oh-projection-center');
    const location = (slot ?? node.querySelector('.oh-projection-center') ?? node).getBoundingClientRect();
    return {...point(location),
      width: node.offsetWidth * (parseFloat(style.getPropertyValue(slot ? '--board-card-scale' : '--card-scale')) || 1),
      yaw: parseFloat(style.getPropertyValue('--card-yaw')) || 0};
  }

  function track(animation, duration, settle) {
    const finished = animation.finished.then(settle, settle);
    return {finished, duration, cancel() {
      animation.cancel();
      settle();
    }};
  }

  function cardFlight(kind, width) {
    const flight = span('hm-card-flight');
    flight.dataset.kind = kind;
    flight.setAttribute('aria-hidden', 'true');
    flight.style.setProperty('--card-width', width + 'px');
    flight.append(back());
    return flight;
  }

  function mountFlights(stage, moves) {
    // Measure the starting boxes together after a single batch of DOM writes.
    stage.append(...moves.map(({flight}) => flight));
    for (const move of moves) move.stock = center(move.flight.firstElementChild);
  }

  function animateFlight(flight, {height, stock, source, target, landing}, {delay = 0, duration, yaw = 0}) {
    const at = ({x, y, width}, lift, angle) => ({
      transform: 'translate(' + (x-stock.x) + 'px,' + (y-stock.y-lift) + 'px)',
      '--hm-flight-scale': width / stock.width,
      '--card-yaw': angle + 'deg'
    });
    function path(from,to) {
      const turn = ((to.yaw - from.yaw + 180) % 360 + 360) % 360 - 180;
      const approach = {
        x:to.x + (from.x-to.x) * .2, y:to.y + (from.y-to.y) * .2,
        width:to.width + (from.width-to.width) * .2
      };
      return [
        {...at(from,0,from.yaw), opacity:flight.dataset.kind === 'fold' && !delay ? 1 : 0},
        {opacity:1, offset:.07},
        {...at(approach,Math.min(9,height*.022),from.yaw + turn*.8 + yaw*.36), offset:.72},
        {...at(to,0,from.yaw + turn), opacity:1}
      ];
    }
    if (landing) landing.setAttribute('data-hm-in-flight', '');
    const animation = flight.animate(path(source,target), {delay,duration,fill:'both',easing:'cubic-bezier(.21,.61,.31,1)'});
    const motion = track(animation, delay+duration, () => {
      flight.remove();
      landing?.removeAttribute('data-hm-in-flight');
    });
    // A cut can begin while a burn or flop is still airborne. Reproject
    // the endpoints without restarting the flight or delaying its reveal.
    if (landing && ['burn','board','fold'].includes(flight.dataset.kind) && animation.effect?.setKeyframes) {
      const deck = flight.dataset.kind === 'fold' ? null : flight.parentElement.querySelector('.hm-deck > .hm-back');
      motion.project = () => {
        if (flight.isConnected && landing.isConnected) {
          animation.effect.setKeyframes(path(deck ? center(deck) : source, center(landing)));
        }
      };
    }
    return motion;
  }

  function flyCard(stage, source, target, landing, kind, timing) {
    const height = stage.getBoundingClientRect().height;
    const flight = cardFlight(kind, target.width);
    stage.append(flight);
    const stock = center(flight.firstElementChild);
    return animateFlight(flight, {height, stock, source, target, landing}, timing);
  }

  function flipCard(face, delay, motionScale) {
    const card = span('hm-card-turn');
    card.setAttribute('aria-hidden', 'true');
    face.before(card);
    card.append(face, back());
    const duration = 180*motionScale;
    const animation = card.animate([
      {transform:'perspective(420px) rotateY(180deg)'},
      {transform:'perspective(420px) translateY(-2px) rotateY(78deg)', offset:.55},
      {transform:'perspective(420px) rotateY(0deg)'}
    ], {delay,duration,fill:'both',easing:'cubic-bezier(.22,.61,.36,1)'});
    return {card, ...track(animation, delay+duration, () => {
      if (face.parentElement === card) card.replaceWith(face);
    })};
  }

  function opponentCardBounds(element, seats) {
    const slots = new Map();
    const racks = tables.get(element)?.opponentRacks;
    for (const seat of seats) {
      const rack = racks?.get(seat);
      if (rack?.isConnected && rack.dataset.mucked !== 'true') {
        slots.set(seat, [...rack.querySelectorAll('.hm-back')].map((node,index) =>
          globalThis.PlayerScene?.anchor(rack.closest('.oh-stage'),seat,'show',index) ?? center(node)));
      } else {
        const faces = element.querySelectorAll('.oh-seat[data-seat="' + seat + '"] .oh-showcard .oh-card');
        if (faces.length) slots.set(seat, [...faces].map(center));
      }
    }
    return slots;
  }

  function boardMotions(stage, deck, muck, count, motionScale) {
    const faces = [...stage.querySelectorAll('.oh-community .oh-card')].slice(-count);
    const origin = center(deck.firstElementChild);
    const burned = muck.lastElementChild;
    const burn = flyCard(stage, origin, center(burned), burned, 'burn', {duration:125*motionScale,yaw:-8});
    const flights = [burn];
    const dealStart = burn.duration + 8*motionScale, dealGap = 48*motionScale, travel = 185*motionScale;
    const reveal = dealStart + dealGap*(faces.length-1) + travel + 12*motionScale;
    faces.forEach((face,i) => {
      const target = center(face);
      const turn = flipCard(face, reveal+i*26*motionScale, motionScale);
      flights.push(flyCard(stage, origin, target, turn.card, 'board', {delay:dealStart+i*dealGap,duration:travel,yaw:-11}));
      flights.push(turn);
    });
    return flights;
  }

  function showdownMotions(stage, shows, previousRacks, motionScale) {
    const flights = [];
    shows.forEach(({seat:id}, index) => {
      const cards = stage.querySelectorAll('.oh-seat[data-seat="' + id + '"] .oh-showcard .oh-card');
      const sources = previousRacks?.get(id);
      const start = index*64*motionScale;
      cards.forEach((face,i) => {
        const destination = center(face);
        const source = sources?.[i];
        const delay = start + i*34*motionScale;
        const travel = source ? 193*motionScale : 0;
        const turn = flipCard(face, delay + travel, motionScale);
        if (source) flights.push(flyCard(stage, source, destination, turn.card, 'showdown', {delay,duration:travel,yaw:i ? 7 : -8}));
        flights.push(turn);
      });
    });
    return flights;
  }

  function foldMotions(hand, stage, rack, muck, hero, prior, releaseAt, motionScale) {
    const arrivals = [...muck.children].slice(-2);
    const animated = hero && hand.hero?.fold?.(arrivals);
    if (animated) {
      arrivals.forEach(card => card.setAttribute('data-hm-in-flight', ''));
      const settle = () => arrivals.forEach(card => card.removeAttribute('data-hm-in-flight'));
      const finished = animated.finished.then(settle, settle);
      return [{finished, duration:510, cancel() { animated.cancel(); settle(); }}];
    }
    const sources = prior ?? [...rack.querySelectorAll(hero ? '.hm-sheet' : '.hm-back')].map(center);
    const height = stage.getBoundingClientRect().height;
    const moves = [];
    for (const [index, landing] of arrivals.entries()) {
      const source = (!hero && releaseAt ? globalThis.PlayerScene?.anchor(stage,rack.dataset.seat,'fold',index) : null)
        ?? sources[index];
      if (!source) continue;
      const target = center(landing);
      moves.push({flight:cardFlight('fold', target.width), source, target, landing, delay:index * 28 * motionScale + releaseAt});
    }
    mountFlights(stage, moves);
    return moves.map(({flight, stock, source, target, landing, delay}) =>
      animateFlight(flight, {height, stock, source, target, landing}, {delay, duration:300*motionScale}));
  }

  function finishMotion(hand) {
    const motion = hand?.motion;
    if (!motion) return;
    hand.motion = null;
    motion.flights.forEach(flight => flight.cancel());
    motion.done?.();
  }

  function present(hand, flights, revealing, done) {
    const duration = Math.max(0,...flights.map(flight => flight.duration));
    if (!duration) return {duration:0,revealDuration:0};
    const motion = hand.motion = {flights,revealing,done};
    Promise.allSettled(flights.map(flight => flight.finished)).then(() => {
      if (hand.motion === motion) finishMotion(hand);
    });
    return {duration,revealDuration:revealing ? duration : 0};
  }

  function heroCardsReady(hand) {
    const {button, autoOpen} = hand.dealing;
    if (!button) return;
    // Both cards can arrive before the rest of the table finishes dealing.
    // Consume this once so finishing the deal respects a manual cover.
    hand.dealing.button = null;
    button.disabled = false;
    if (autoOpen && !hand.open) hand.hero.autoOpen();
  }

  function finishDeal(element, completed=false) {
    const hand = tables.get(element);
    if (!hand?.dealing) return;
    const {flights, done} = hand.dealing;
    hand.stage.removeAttribute('data-waiting-cast');
    for (const flight of flights) flight.cancel();
    hand.hero?.finishDeal?.();
    heroCardsReady(hand);
    hand.dealing = null;
    done?.(completed);
  }

  function finish(element) {
    finishDeal(element);
    const hand = tables.get(element);
    hand?.hero?.cancel();
    finishMotion(hand);
    hand?.stopResize?.();
    if (hand) hand.stopResize = null;
  }

  function release(element) {
    finish(element);
    tables.get(element)?.hero?.destroy?.();
    tables.delete(element);
  }

  function observeTableResize(element, hand) {
    const {stage} = hand;
    const orientation = window.matchMedia('(orientation: landscape)');
    function layoutSize() {
      const {width, height} = stage.getBoundingClientRect();
      return width && height ? `${width}x${height}:${orientation.matches}` : null;
    }
    let previous = layoutSize();
    function resize() {
      const next = layoutSize();
      if (!next || next === previous) return;
      previous = next;
      positionBoard(stage);
      // Closing the settlement tray resizes the table at the start of the
      // next hand. Pending flights have not measured any endpoints yet.
      if (hand.dealing?.flights.length) finishDeal(element);
      finishMotion(hand);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    orientation.addEventListener('change', resize);
    return () => {
      observer.disconnect();
      orientation.removeEventListener('change', resize);
    };
  }

  function startDeal(element, hand, state, deck, racks, {onDealComplete:done, onCard, castReady, motionScale=1}) {
    const button = hand.hero?.button;
    const flights = [];
    hand.dealing = {button, flights, done, autoOpen:HandPreferences.current().autoOpenHand};
    if (reducedMotion()) return finishDeal(element);
    if (button) button.disabled = true;
    hand.hero?.startDeal?.();
    if (!castReady) return dealFlights(element, hand, state, deck, racks, flights, onCard, motionScale);
    // Give the WebGL renderer a paint before starting wall-clock flights. On a
    // cold GPU the first frame alone can otherwise consume both dealing rounds.
    const deadline=performance.now()+1200;
    hand.stage.setAttribute('data-waiting-cast','');
    function waitForCast() {
      if (hand.dealing?.flights !== flights) return;
      if (castReady && !castReady() && performance.now()<deadline) return requestAnimationFrame(waitForCast);
      requestAnimationFrame(() => {
        if (hand.dealing?.flights !== flights) return;
        hand.stage.removeAttribute('data-waiting-cast');
        dealFlights(element,hand,state,deck,racks,flights,onCard,motionScale);
      });
    }
    requestAnimationFrame(waitForCast);
  }

  function dealFlights(element, hand, state, deck, racks, flights, onCard, motionScale) {
    const stage = deck.parentElement;
    const height = stage.getBoundingClientRect().height;
    const source = center(deck.firstElementChild);
    const count = state.seats.length;
    const moves = [];
    for (let index = 0; index < count * 2; index++) {
      const seat = (state.dealer + 1 + index) % count;
      const round = Math.floor(index / count);
      if (seat === state.hero && hand.hero?.deal) {
        moves.push({seat, round});
        continue;
      }
      const landing = racks[seat]?.querySelectorAll('.hm-unit')[round];
      if (!landing) continue;
      const target = globalThis.PlayerScene?.anchor(stage,seat,'deal',round) ?? center(landing.querySelector('.hm-back'));
      const flight = cardFlight('deal', target.width);
      moves.push({seat, round, flight, target, landing});
    }
    mountFlights(stage, moves.filter(move => move.flight));
    for (const {seat, round, flight, stock, target, landing} of moves) {
      const timing = {duration:220*motionScale, delay:flights.length * 52*motionScale};
      const motion = flight ?
        animateFlight(flight, {height, stock, source, target, landing}, {...timing,yaw:round ? 12 : -13}) :
        hand.hero.deal(round, deck, timing);
      flights.push(motion);
      // Follow the actual landing, including a slow frame. A cancelled
      // flight also settles, but its hand has already left the deal.
      motion.finished.then(() => {
        if (hand.dealing?.flights !== flights) return;
        if (seat !== state.hero) onCard?.(seat,round);
        else if (round === 1) heroCardsReady(hand);
      });
    }
    Promise.allSettled(flights.map(flight => flight.finished)).then(() => {
      if (hand.dealing?.flights === flights) finishDeal(element,true);
    });
  }

  function projectReadout(stage) {
    const label = stage?.querySelector('.oh-best');
    if (!label) return;
    const world = window.PovRoom?.get(stage)?.world;
    const card = world?.board?.[2];
    if (!card) {
      label.style.removeProperty('--readout-x');
      label.style.removeProperty('--readout-y');
      label.removeAttribute('data-offscreen');
      label.removeAttribute('data-beside');
      return;
    }
    const rect = stage.getBoundingClientRect(), seat = label.parentElement.getBoundingClientRect();
    // Leave space for the pile on the player's side of the community cards.
    const at = {...card,z:(world.pot.z+world.hero.z)/2};
    const p = world.project(at,rect.width,rect.height);
    const half=label.offsetWidth/2;
    const away = p.depth <= world.camera.near || p.y > rect.height+20 || p.y < -20 ||
      p.x < half || p.x > rect.width-half;
    label.toggleAttribute('data-offscreen',away);
    if (away) return;
    // In a wide close-up there is room beside the pair. Lifting the
    // readout in that gap would put its text on top of the pot instead.
    const paper=label.parentElement.querySelector('.oh-hole[data-held]')?.getBoundingClientRect();
    const x=p.x+rect.left;
    label.toggleAttribute('data-beside',Boolean(paper && (x+half+8<paper.left || x-half-8>paper.right)));
    label.style.setProperty('--readout-x',p.x+rect.left-seat.left+'px');
    label.style.setProperty('--readout-y',p.y+rect.top-seat.top+'px');
  }

  function mount(element, state, options = {}) {
    const stage = element.querySelector('.oh-stage');
    const id = String(options.handId ?? state.handNumber);
    let hand = tables.get(element);
    if (!hand || hand.id !== id) {
      release(element);
      const saved = options.readOnly ? null : rememberedHand();
      const autoOpened = saved === 'auto:' + id;
      hand = {id, open:options.readOnly || saved === id || autoOpened, autoOpened, readOnly:Boolean(options.readOnly)};
      tables.set(element, hand);
    } else {
      finishDeal(element);
      finishMotion(hand);
    }
    if (hand.stage !== stage) {
      hand.stopResize?.();
      hand.stopResize = null;
      hand.stage = stage;
      hand.opponentRacks = createOpponentRacks(stage, state.hero);
    }
    const {events = [], previousState, previousRacks, onRevealComplete, motionScale = 1} = options;
    const animate = previousState && !document.hidden && !reducedMotion();
    const shows = events.filter(event => event.action === 'show');
    const racks = [];
    const discarded = state.seats.filter(seat => seat.folded && !seat.sittingOut).length * 2;
    // There is one burned card per street that has reached the board.
    const burned = Math.max(0,state.board.length-2);
    const {deck, muck} = dealerArea(stage, discarded+burned, id);
    const flights = [];
    for (const player of state.seats) {
      if (player.id !== state.hero) {
        const rack = hand.opponentRacks.get(player.id);
        const concealed = !player.sittingOut && !player.cards.length;
        rack.dataset.mucked = String(!concealed || player.folded);
        rack.toggleAttribute('data-held', !!stage.querySelector('.oh-seat[data-seat="'+player.id+'"] .pt-rig'));
        if (concealed) racks[player.id] = rack;
      } else if (!player.sittingOut) {
        const seat = stage.querySelector('.oh-seat[data-seat="' + player.id + '"]');
        const hole = seat.querySelector('.oh-hole');
        if (!hole) continue;
        if (options.readOnly && !window.PovRoom?.get(stage)?.world) {
          hole.dataset.mucked = String(player.folded);
          continue;
        }
        if (!hand.hero || !hole.contains(hand.hero.button)) {
          hand.hero?.cancel();
          hand.hero?.destroy?.();
          const view = {
            measureOpenBottom: () => openBottom(hole),
            projectFallback: () => projectPaper(hole),
            onCardsMove: bounds => options.onHeroCardsMove?.(seat, bounds)
          };
          hand.hero = window.HeroHand3D?.attach(hole, hand, {...view, remember: (open, automatic) => remember(hand, open, automatic)}) ??
            setUpHero(hole, hand, view);
        }
        if (state.outcome?.showdown && !player.folded && !hand.open) {
          if (animate && shows.some(event => event.seat === player.id)) {
            const reveal = hand.hero.reveal();
            if (reveal) flights.push(reveal);
          } else {
            remember(hand);
            hand.hero.resting();
          }
        }
        hole.dataset.mucked = String(player.folded);
        hand.hero.button.disabled = Boolean(options.readOnly || player.folded || hand.dealing);
        if (!player.folded && !window.PovRoom?.get(stage)?.world) openBottom(hole);
        racks[player.id] = hole;
      }
    }
    positionBoard(stage);
    projectReadout(stage);
    hand.stopResize ??= observeTableResize(element, hand);
    const deal = events.find(event => event.action === 'deal');
    const fold = events.find(event => event.action === 'fold');
    if (animate && deal) flights.push(...boardMotions(stage, deck, muck, deal.cards.length, motionScale));
    if (animate && shows.length) {
      const hiddenOpponents = shows.filter(({seat}) => seat !== state.hero && !previousState.seats[seat].cards.length);
      flights.push(...showdownMotions(stage, hiddenOpponents, previousRacks, motionScale));
    }
    if (animate && fold && racks[fold.seat]) flights.push(...foldMotions(hand, stage, racks[fold.seat], muck,
      fold.seat === state.hero, previousRacks?.get(fold.seat), options.releaseAt ?? 0, motionScale));
    hand.hero?.setMucked?.(state.seats[state.hero].folded);
    if (options.deal && !options.readOnly && !hand.dealt) {
      hand.dealt = true;
      startDeal(element, hand, state, deck, racks, options);
    }
    const revealing = Boolean(deal || shows.length);
    return present(hand, flights, revealing, revealing ? onRevealComplete : undefined);
  }

  window.HandMotion = {
    mount, finish, release,
    project(element) {
      const hand = tables.get(element);
      hand?.hero?.project?.();
      projectReadout(hand?.stage);
      hand?.motion?.flights.forEach(flight => flight.project?.());
    },
    opponentCardBounds,
    isRevealing: element => Boolean(tables.get(element)?.motion?.revealing),
    heroCardBounds: element => tables.get(element)?.hero?.cardBounds?.()
  };
})();
