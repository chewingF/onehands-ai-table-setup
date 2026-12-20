(() => {
  'use strict';

  const preflop = typeof module === 'object' && module.exports ? require('./preflop-ranges.js') : globalThis.PreflopRanges;
  const reader = typeof module === 'object' && module.exports ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const deck = [...'cdhs'].flatMap(suit => [...'23456789TJQKA'].map(rank => rank + suit));
  const combinations = [];
  const indexByCards = new WeakMap();
  for (let first = 0; first < deck.length; first++) {
    for (let second = first + 1; second < deck.length; second++) {
      const cards = Object.freeze([deck[first], deck[second]]);
      indexByCards.set(cards, combinations.length);
      combinations.push({ cards, tier: preflop.classify(cards).tier });
    }
  }

  // Relative action likelihoods for the practice table. A large bet or a raise
  // leaves room for bluffs and semi-bluffs as well as value hands.
  const tendencies = {
    air:        { smallBet: 0.26, potBet: 0.08, smallCall: 0.18, potCall: 0.025, raise: 0.035 },
    gutshot:    { smallBet: 0.32, potBet: 0.17, smallCall: 0.48, potCall: 0.12,  raise: 0.09  },
    draw:       { smallBet: 0.46, potBet: 0.37, smallCall: 0.83, potCall: 0.56,  raise: 0.24  },
    weakPair:   { smallBet: 0.34, potBet: 0.13, smallCall: 0.70, potCall: 0.22,  raise: 0.055 },
    middlePair: { smallBet: 0.46, potBet: 0.22, smallCall: 0.87, potCall: 0.46,  raise: 0.095 },
    topPair:    { smallBet: 0.68, potBet: 0.52, smallCall: 0.94, potCall: 0.76,  raise: 0.26  },
    strong:     { smallBet: 0.79, potBet: 0.90, smallCall: 0.62, potCall: 0.69,  raise: 0.89  }
  };
  const boardCache = new Map();
  const rangeCache = new Map();
  const distributionCache = new WeakMap();
  function remember(cache, key, value, limit) {
    if (cache.size >= limit) cache.delete(cache.keys().next().value);
    cache.set(key, value);
    return value;
  }

  function tendency(hand) {
    if (hand.nutQuadKicker) return tendencies.strong;
    if (hand.made === 'topPair' || hand.made === 'overpair') return tendencies.topPair;
    if (['twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush'].includes(hand.made)) {
      return tendencies.strong;
    }
    if (hand.drawOuts >= 8) return tendencies.draw;
    if (hand.made === 'middlePair') return tendencies.middlePair;
    if (hand.made === 'bottomPair' || hand.made === 'underpair') return tendencies.weakPair;
    return hand.drawOuts ? tendencies.gutshot : tendencies.air;
  }

  // Share board evaluations across players and later streets of the same hand.
  function tendenciesOn(board) {
    const key = board.join('');
    if (boardCache.has(key)) return boardCache.get(key);
    const blocked = new Set(board);
    const table = combinations.map(({ cards }) => {
      if (blocked.has(cards[0]) || blocked.has(cards[1])) return null;
      const hand = reader.analyze(cards, board);
      return { group:tendency(hand), made:hand.made, drawOuts:hand.drawOuts };
    });
    return remember(boardCache, key, table, 16);
  }

  function preflopEvidence(state, seat, events) {
    const key = preflop.chartPosition(seat.position, state.seats);
    const position = Object.hasOwn(preflop.openThrough, key) ? key : 'HJ';
    if (!events.length) {
      if (!state.board.length) {
        const loneRaiser = state.currentBet > 1 && seat.inStreet === state.currentBet
          && state.seats.filter(p => p.inStreet === state.currentBet).length === 1;
        return loneRaiser ? [{ limit: preflop.openThrough[position], slowplay: 0 }] : [];
      }
      // With no history, reaching the flop weakly favors playable hands; the
      // big blind might have checked its option with any two cards.
      return position === 'BB' ? [] : [{ limit: preflop.openThrough[position] + 1, slowplay: 0 }];
    }
    const evidence = [];
    let fullRaises = 0;
    let lastRaiser = null;
    let currentBet = 1;
    let increment = 1;
    let limpers = 0;
    const funded = new Set(state.seats.filter(p => p.startStack !== 0).map(p => p.id));
    const actedAt = new Map();
    for (const event of events) {
      const { action, to } = event;
      if (action === 'fold' || event.stack === 0) funded.delete(event.seat);
      if (action !== 'raise' && action !== 'call' && action !== 'check') continue;
      if (event.seat === seat.id) {
        const table = fullRaises >= 3 ? preflop.versusFourBet : fullRaises === 2 ? preflop.versusThreeBet : preflop.versusOpen;
        const response = table[preflop.chartPosition(lastRaiser, state.seats)] ?? table.HJ;
        const openLimit = preflop.openThrough[position];
        const reopened = !actedAt.has(seat.id) || currentBet - actedAt.get(seat.id) >= increment;
        const couldRaise = event.stack !== 0 && reopened && [...funded].some(id => id !== seat.id);
        if (action === 'raise') {
          const limit = fullRaises ? response.raiseThrough : openLimit - Math.min(limpers, 3);
          const usualSize = fullRaises ? Math.max(3 * currentBet, 6) : 3 + limpers;
          const sizePenalty = Math.max(0, Math.floor(Math.log2((to ?? usualSize) / usualSize)));
          evidence.push({ limit: Math.max(1, limit - sizePenalty), slowplay: 0 });
        } else if (lastRaiser !== null) {
          const blindDiscount = position === 'BB' ? 2 : position === 'SB' ? -1 : 0;
          const callLimit = response.callThrough + (fullRaises <= 1 ? blindDiscount : 0);
          const usualSize = fullRaises >= 3 ? 24 : fullRaises === 2 ? 10 : 3;
          const matched = Math.min(currentBet, to ?? currentBet);
          const sizePenalty = Math.max(0, Math.floor(Math.log2(matched / usualSize)));
          // A call can only select against reraising hands when the caller
          // could legally put in more chips and someone could respond.
          evidence.push({ limit: Math.max(2, callLimit - sizePenalty), slowplay: couldRaise ? response.raiseThrough : 0,
            couldRaise });
        } else {
          evidence.push({ limit: action === 'check' ? 13 : openLimit + 1, slowplay:couldRaise ? 3 : 0, couldRaise });
        }
        Object.assign(evidence.at(-1), { seq:event.seq ?? null, action, to:to ?? null });
      }
      if (action === 'raise') {
        const target = to ?? currentBet + increment;
        if (target - currentBet >= increment) {
          fullRaises++;
          increment = target - currentBet;
          lastRaiser = state.seats.find(p => p.id === event.seat)?.position ?? 'HJ';
        } else if (lastRaiser === null) {
          lastRaiser = state.seats.find(p => p.id === event.seat)?.position ?? 'HJ';
        }
        currentBet = target;
      } else if (action === 'call' && lastRaiser === null) limpers++;
      actedAt.set(event.seat, currentBet);
    }
    return evidence;
  }

  const preflopWeights = [1, 0.74, 0.22, 0.06, 0.014];
  function preflopWeight(tier, { limit, slowplay }) {
    // Interpolate the two neighboring tiers for a fractional range boundary.
    const index = Math.max(0, Math.min(preflopWeights.length - 1, tier - limit + 1));
    const low = Math.floor(index);
    const weight = preflopWeights[low] + (index - low) * (preflopWeights[Math.ceil(index)] - preflopWeights[low]);
    return tier <= slowplay ? weight * 0.30 : weight;
  }

  const boardLengths = { flop: 3, turn: 4, river: 5 };
  const clip = value => Math.max(0, Math.min(1, value));
  function postflopEvidence(state, seat, events) {
    const evidence = [];
    let street;
    let currentBet = 0;
    let hasCurrentActions = false;
    let investedOnTurn = false;
    const funded = new Set(state.seats.filter(p => p.startStack !== 0).map(p => p.id));
    const checked = new Set();
    for (const event of events) {
      if (event.action === 'fold' || event.stack === 0) funded.delete(event.seat);
      const length = boardLengths[event.street];
      if (!length || length > state.board.length) continue;
      if (street !== event.street) { street = event.street; currentBet = 0; checked.clear(); }
      if (!['check', 'call', 'bet', 'raise'].includes(event.action)) continue;
      if (length === state.board.length) hasCurrentActions = true;
      if (event.seat === seat.id) {
        if (event.street === 'turn' && event.action !== 'check') investedOnTurn = true;
        const before = event.pot - event.amount;
        let pressure = 0.5;
        if (before > 0 && event.amount >= 0) {
          if (event.action === 'call') {
            pressure = clip((event.amount / event.pot - 0.14) / 0.20);
          } else if (event.action === 'bet' || event.action === 'raise') {
            const increase = (event.to ?? event.amount) - currentBet;
            const call = event.amount - increase;
            pressure = clip((increase / (before + call) - 0.25) / 0.75);
          }
        }
        const weightMissedDraws = investedOnTurn && event.street === 'river' &&
          (event.action === 'bet' || event.action === 'raise');
        const observation = { length, action:event.action, seq:event.seq ?? null, to:event.to ?? null, pressure, weightMissedDraws };
        if (event.action === 'check') {
          // Describe the opportunity separately from the likelihood weights.
          // Sparse histories can omit actions needed to identify a closing check.
          observation.checkRole = [...funded].every(id => id === seat.id || checked.has(id))
            ? 'closes-street' : checked.size ? 'after-check' : 'first-observed';
        }
        evidence.push(observation);
      }
      if (event.action === 'check') checked.add(event.seat);
      if (event.action === 'bet' || event.action === 'raise') currentBet = event.to ?? event.amount ?? currentBet;
    }
    // Partial snapshots can show a lone unmatched wager without recording who
    // bet first. Do not assign an aggressor when multiple seats have matched it.
    if (!hasCurrentActions && state.board.length >= 3 && state.currentBet > 0 && seat.inStreet === state.currentBet
        && state.seats.filter(p => p.inStreet === state.currentBet).length === 1) {
      const before = state.pot - seat.inStreet;
      const pressure = before > 0 ? clip((seat.inStreet / before - 0.25) / 0.75) : 0.5;
      evidence.push({ length: state.board.length, action: 'bet', pressure });
    }
    return evidence;
  }

  function actionWeight(group, { action, pressure }) {
    if (action === 'check') return 1 - 0.72 * group.smallBet;
    if (action === 'call') return group.smallCall + pressure * (group.potCall - group.smallCall);
    if (action === 'raise') return group.raise * (1 - pressure) + group.raise * group.potBet * pressure;
    return group.smallBet + pressure * (group.potBet - group.smallBet);
  }

  function weightedRange(state, pre, post) {
    const hole = state.seats[state.actor].cards;
    const key = JSON.stringify([[...hole].sort(), state.board, pre, post]);
    if (rangeCache.has(key)) return rangeCache.get(key);
    const blocked = new Set([...hole, ...state.board]);
    const tables = post.map(observation => tendenciesOn(state.board.slice(0, observation.length)));
    const turnTable = post.some(observation => observation.weightMissedDraws)
      ? tendenciesOn(state.board.slice(0, boardLengths.turn)) : null;
    const tierWeights = Array.from({ length: 13 }, (_, tier) =>
      pre.reduce((weight, observation) => weight * preflopWeight(tier, observation), 1));
    const range = [];
    for (let i = 0; i < combinations.length; i++) {
      const { cards, tier } = combinations[i];
      if (blocked.has(cards[0]) || blocked.has(cards[1])) continue;
      let weight = tierWeights[tier];
      for (let j = 0; j < post.length; j++) {
        const observation = post[j];
        let group = tables[j][i].group;
        // An invested turn draw can supply river bluffs after it runs out.
        if (observation.weightMissedDraws && group === tendencies.air && turnTable[i].group === tendencies.draw) {
          group = tendencies.gutshot;
        }
        weight *= actionWeight(group, observation);
      }
      range.push({ cards, weight });
    }
    return remember(rangeCache, key, range, 32);
  }

  function evidenceFor(state, seat) {
    const events = state.events ?? [];
    return {
      preflop:preflopEvidence(state, seat, events.filter(event => event.street === 'preflop')),
      postflop:postflopEvidence(state, seat, events)
    };
  }

  function infer(state, seatId) {
    const evidence = evidenceFor(state, state.seats.find(seat => seat.id === seatId));
    return weightedRange(state, evidence.preflop, evidence.postflop);
  }

  // The summaries use each seat's complete marginal range, conditional on the
  // observer's blockers. Mutually exclusive multiway holdings are handled by
  // RangeEquity when comparing actions. Made-hand and draw masses may overlap.
  function distribution(range, board) {
    if (distributionCache.has(range)) return distributionCache.get(range);
    const table = board.length ? tendenciesOn(board) : null;
    const made = {}, draws = {}, preflopTiers = Array(13).fill(0);
    const mass = range.reduce((sum, row) => sum + row.weight, 0);
    for (const { cards, weight } of range) {
      const index = indexByCards.get(cards);
      const share = weight / mass;
      preflopTiers[combinations[index].tier] += share;
      if (table) {
        const hand = table[index];
        made[hand.made] = (made[hand.made] ?? 0) + share;
        const draw = hand.drawOuts >= 8 ? 'eightPlusOuts' : hand.drawOuts ? 'oneToSevenOuts' : 'none';
        draws[draw] = (draws[draw] ?? 0) + share;
      }
    }
    const result = { comboCount:range.length, preflopTiers:Object.freeze(preflopTiers),
      made:Object.freeze(made), draws:Object.freeze(draws) };
    distributionCache.set(range, result);
    return result;
  }

  function describe(state, seatId) {
    const seat = state.seats.find(seat => seat.id === seatId);
    const evidence = evidenceFor(state, seat);
    const range = weightedRange(state, evidence.preflop, evidence.postflop);
    return { seat:seatId, position:seat.position, ...distribution(range, state.board), evidence };
  }

  globalThis.OpponentRange = Object.freeze({ infer, describe });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.OpponentRange;
})();
