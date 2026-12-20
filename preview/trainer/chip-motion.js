(() => {
  'use strict';

  const active = new WeakMap();
  const waitingAwards = new WeakMap();
  const awarding = new WeakSet();
  const lastHand = new WeakMap();
  const pushes = new Set(['sb', 'bb', 'bet', 'raise', 'call']);
  const coinCount = amount => amount <= 5 ? 1 : amount <= 25 ? 3 : 6;

  function node(className) {
    const item = document.createElement('span');
    item.className = className;
    return item;
  }

  function docks(stage, state) {
    const layer = node('cm-layer');
    stage.querySelector('.cm-layer')?.remove();
    stage.append(layer);
    const center = stage.querySelector('.pot-chips');
    const seats = state.seats.map(({id}) => {
      const stack = stage.querySelector('.oh-seat[data-seat="' + id + '"] .oh-stack');
      let bank = stack.querySelector('.cm-bank');
      if (!bank) {
        bank = node('cm-dock cm-bank');
        bank.dataset.owner = id;
        bank.setAttribute('aria-hidden', 'true');
        stack.append(bank);
      }
      return {stack, bank};
    });
    return {layer, seats, center};
  }

  function mount(element, state, options = {}) {
    const {handId = state.handNumber, previousState, events = [], awardDelay = 0, motionScale = 1,
      amounts = HandPreferences.amounts(state.config), onAwardsComplete} = options;
    finish(element);
    const stage = element.querySelector('.oh-stage');
    const {layer, center, seats} = docks(stage, state);
    const opening = options.deal && !previousState && lastHand.get(element) !== handId;
    lastHand.set(element, handId);
    const continuous = previousState?.handNumber === state.handNumber && events.length > 0;
    const steps = opening ? state.seats.filter(seat => seat.inStreet > 0)
      .map(seat => ({seat:seat.id, amount:seat.inStreet, action:'bet'})) : events;
    const animate = (continuous || opening) && !document.hidden &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches && layer.animate;
    const potValue = stage.querySelector('.pot strong');
    // Chip values can use several more digits than BB. Scale the figure
    // inside its reserved row without moving any of the flight anchors.
    function fit(node, value) {
      const digits = String(value).length;
      if (digits >= 5) node.style.setProperty('--figure-scale', Math.max(.6, 4.1 / digits));
      else node.style.removeProperty('--figure-scale');
    }
    const bank = (id, balance) => {
      const value = amounts.value(balance);
      seats[id].stack.firstChild.nodeValue = value + ' ';
      fit(seats[id].stack, value);
    };
    const collected = pot => {
      const value = amounts.value(pot);
      potValue.textContent = value;
      fit(potValue, value);
    };
    const timers = [];
    const flights = new Set();

    function settle() {
      timers.forEach(clearTimeout);
      flights.forEach(item => {
        item.getAnimations().forEach(animation => animation.cancel());
        item.remove();
      });
      flights.clear();
      state.seats.forEach(({id, stack}) => bank(id, stack));
      collected(state.outcome?.pot ?? state.pot);
    }

    if (!animate) {
      settle();
      return 0;
    }

    const start = continuous ? previousState : state;
    const reserves = start.seats.map(({stack, inStreet}) => stack + (opening ? inStreet : 0));
    reserves.forEach((balance, id) => bank(id, balance));
    let middle = opening ? 0 : start.pot;
    collected(state.outcome?.pot ?? middle);

    function at(time, callback) {
      if (time === 0) callback();
      else timers.push(setTimeout(callback, time));
    }

    function slide(source, target, amount, duration, kind) {
      const base = layer.getBoundingClientRect();
      if (!base.width || !base.height) return;
      const point = anchor => {
        const r = anchor.getBoundingClientRect();
        return {
          x: (r.left + r.width / 2 - base.left) / base.width * 100,
          y: (r.top + r.height / 2 - base.top) / base.height * 100
        };
      };
      const hand = kind === 'push' && options.releaseAt && source.dataset.owner ?
        globalThis.PlayerScene?.anchor(stage,source.dataset.owner,'push') : null;
      const start = hand ? {x:(hand.x-base.left)/base.width*100, y:(hand.y-base.top)/base.height*100} : point(source);
      const end = point(target);
      const midway = {x:(start.x + end.x) / 2, y:(start.y + end.y) / 2};
      // The layer fills the table-stage container. Its units keep the path relative to the table
      // while only transform and opacity animate, so in-flight chips don't require layout per frame.
      const pose = ({x, y}, sway, lift, angle) => ({
        transform:`translate(calc(-50% + ${x - start.x}cqw + ${sway}px), calc(-50% + ${y - start.y}cqh - ${lift}px)) rotate(${angle}deg)`
      });
      const count = coinCount(amount);
      const stagger = 20*motionScale;
      for (let index = 0; index < count; index++) {
        const item = node('cm-flight cm-' + kind);
        item.setAttribute('aria-hidden', 'true');
        item.dataset.amount = amount;
        item.style.left = start.x + '%';
        item.style.top = start.y + '%';
        item.append(node('cm-token'));
        layer.append(item);
        flights.add(item);
        const sway = (index - (count - 1) / 2) * 6;
        const motion = item.animate([
          {...pose(start, 0, 0, -12), opacity:0},
          {opacity:1, offset:.12},
          {...pose(midway, sway, 13 + index % 3 * 4, 14 + sway), offset:.48},
          pose(end, 0, 0, 30 + sway)
        ], {duration:duration - (count - 1) * stagger, delay:index * stagger,
          easing:'cubic-bezier(.29,.04,.2,1)', fill:'both'});
        motion.onfinish = () => { flights.delete(item); item.remove(); };
      }
    }

    let time = pushes.has(steps[0]?.action) ? options.releaseAt ?? 0 : 0;

    for (const {seat:id, amount, action} of steps) {
      if (!amount || (!pushes.has(action) && action !== 'return')) continue;
      const origin = seats[id].bank;
      const refund = action === 'return';
      const change = refund ? -amount : amount;
      const newBank = reserves[id] -= change;
      const newCenter = middle += change;
      const duration = 340*motionScale;
      at(time, () => {
        if (!refund) bank(id, newBank);
        else if (!state.outcome) collected(newCenter);
        slide(refund ? center : origin, refund ? origin : center, amount, duration, refund ? 'refund' : 'push');
      });
      time += duration;
      at(time, () => {
        if (refund) bank(id, newBank);
        else if (!state.outcome) collected(newCenter);
      });
    }

    const awards = [];
    let awardsAfter = 0;
    if (state.outcome) {
      awardsAfter = time = Math.max(time, awardDelay);
      const flight = 430*motionScale;
      for (const pot of state.outcome.pots) {
        time += 130*motionScale;
        for (const {seat:id, amount} of pot.awards) {
          if (!amount) continue;
          const newBank = reserves[id] += amount;
          awards.push([time, () => {
            slide(center, seats[id].bank, amount, flight, 'award');
          }]);
          awards.push([time + flight, () => bank(id, newBank)]);
          time += 75*motionScale;
        }
        time += 355*motionScale;
      }
    }

    if (time) {
      active.set(element, settle);
      if (awards.length) awarding.add(element);
      function startAwards() {
        for (const [when, callback] of awards) at(when - awardsAfter, callback);
        // A subsequent commit or an interrupted page settles immediately through finish().
        at(time - awardsAfter + 24, () => {
          finish(element);
          if (awards.length) onAwardsComplete?.();
        });
      }
      at(awardsAfter, () => {
        // Card flips can finish later than their nominal duration on a slow frame.
        if (awards.length && HandMotion.isRevealing(element)) waitingAwards.set(element, startAwards);
        else startAwards();
      });
    } else {
      settle();
    }
    return time;
  }

  function revealComplete(element) {
    const startAwards = waitingAwards.get(element);
    waitingAwards.delete(element);
    startAwards?.();
  }

  function finish(element) {
    const settle = active.get(element);
    active.delete(element);
    waitingAwards.delete(element);
    awarding.delete(element);
    settle?.();
  }

  window.ChipMotion = Object.freeze({mount, finish, coinCount, revealComplete, isAwarding:element => awarding.has(element)});
})();
