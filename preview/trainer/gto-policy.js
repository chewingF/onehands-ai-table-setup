(() => {
  'use strict';
  const commonJS = typeof module === 'object' && module.exports;
  const preflop = commonJS ? require('./preflop-ranges.js') : globalThis.PreflopRanges;
  const equity = commonJS ? require('./range-equity.js') : globalThis.RangeEquity;
  const reader = commonJS ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const bins = 12;
  const iterations = 240;
  const deck = [...'cdhs'].flatMap(suit => [...'23456789TJQKA'].map(rank => rank + suit));
  const uniformRange = [];
  const tierCount = Array(13).fill(0);
  for (let a = 0; a < deck.length; a++) {
    for (let b = a + 1; b < deck.length; b++) {
      const cards = [deck[a], deck[b]];
      uniformRange.push({cards, weight:1});
      tierCount[preflop.classify(cards).tier]++;
    }
  }
  const percentile = tierCount.map((count, tier) =>
    (tierCount.slice(tier + 1).reduce((sum, n) => sum + n, 0) + count / 2) / uniformRange.length);

  const cache = new Map();
  function nodes(count) {
    return Array.from({length:bins}, () => ({
      policy:Array(count).fill(1 / count), regret:Array(count).fill(0),
      delta:Array(count).fill(0), average:Array(count).fill(0)
    }));
  }
  function update(node) {
    let total = 0;
    for (let a = 0; a < node.regret.length; a++) {
      node.regret[a] = Math.max(0, node.regret[a] + node.delta[a]);
      total += node.regret[a];
      node.delta[a] = 0;
    }
    for (let a = 0; a < node.policy.length; a++)
      node.policy[a] = total ? node.regret[a] / total : 1 / node.policy.length;
  }
  function average(node, reach) {
    for (let a = 0; a < node.policy.length; a++) node.average[a] += reach * node.policy[a];
  }
  function normalize(node) {
    const total = node.average.reduce((a, b) => a + b, 0);
    return Object.freeze(total ? node.average.map(p => p / total) : node.policy.slice());
  }
  // In the abstract game, a coalition receives the maximum of 'count' independent
  // uniform private ranks. Only the acting side knows its own rank.
  function rankMass(i, count) {
    return ((i + 1) / bins) ** count - (i / bins) ** count;
  }

  // One street, a check ends in showdown. A single bet can be folded to, called
  // or raised to one size; the bettor can fold or call the raise. Amounts are
  // fractions of the pot before the bet. With a forced blind the first bet is compulsory.
  // Alternate CFR+ updates, then linearly average each policy by its own reach.
  // Tammelin (2014), https://arxiv.org/abs/1407.5042
  function solve(bet, raiseTo, openerCount, defenderCount, forced = false, pot = 1) {
    const key = [bet, raiseTo, openerCount, defenderCount, forced, pot].join('/');
    if (cache.has(key)) return cache.get(key);
    const opening = nodes(2), response = nodes(raiseTo ? 3 : 2), facingRaise = nodes(2);
    const opener = opening.map((_, i) => rankMass(i, openerCount));
    const defender = response.map((_, i) => rankMass(i, defenderCount));
    const half = pot / 2;
    if (forced) for (const node of opening) node.policy = [0, 1];
    for (let step = 1; step <= iterations; step++) {
      for (const acting of [0, 1]) {
        for (let i = 0; i < bins; i++) {
          const start = opening[i], final = facingRaise[i];
          for (let j = 0; j < bins; j++) {
            const reply = response[j];
            const sign = Math.sign(i - j);
            const check = sign * half, call = sign * (half + bet);
            const foldRaise = -half - bet, callRaise = sign * (half + raiseTo);
            const raised = final.policy[0] * foldRaise + final.policy[1] * callRaise;
            const raiseProb = reply.policy[2] || 0;
            const wager = reply.policy[0] * half + reply.policy[1] * call + raiseProb * raised;
            if (acting === 0) {
              const root = start.policy[0] * check + start.policy[1] * wager;
              start.delta[0] += defender[j] * (check - root);
              start.delta[1] += defender[j] * (wager - root);
              final.delta[0] += defender[j] * raiseProb * (foldRaise - raised);
              final.delta[1] += defender[j] * raiseProb * (callRaise - raised);
            } else {
              const reach = opener[i] * start.policy[1];
              reply.delta[0] += reach * (wager - half);
              reply.delta[1] += reach * (wager - call);
              if (raiseTo) reply.delta[2] += reach * (wager - raised);
            }
          }
        }
        if (acting === 0) {
          if (!forced) opening.forEach(update);
          if (raiseTo) facingRaise.forEach(update);
        } else response.forEach(update);
      }
      for (let i = 0; i < bins; i++) {
        average(opening[i], step);
        average(response[i], step);
        average(facingRaise[i], step * opening[i].policy[1]);
      }
    }
    const policy = Object.freeze({
      opening:Object.freeze(opening.map(normalize)), response:Object.freeze(response.map(normalize)),
      facingRaise:Object.freeze(facingRaise.map(normalize))
    });
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(key, policy);
    return policy;
  }

  function strength(cards, board) {
    if (!board.length) return {rank:percentile[preflop.classify(cards).tier]};
    if (board.length < 5) return {rank:equity.estimate(cards, board, [uniformRange])};
    const known = new Set([...cards, ...board]);
    const own = reader.evaluate([...cards, ...board]).value;
    let wins = 0, ties = 0, total = 0;
    for (const {cards:[a, b]} of uniformRange) {
      if (known.has(a) || known.has(b)) continue;
      const other = reader.evaluate([a, b, ...board]).value;
      wins += Number(own > other);
      ties += Number(own === other);
      total++;
    }
    return {rank:(wins + 0.5 * ties) / total, boardChops:ties === total, unbeaten:wins + ties === total};
  }

  function sample(weights, roll) {
    for (let i = 0; i < weights.length - 1; i++) {
      if (roll < weights[i]) return i;
      roll -= weights[i];
    }
    return weights.length - 1;
  }

  function choose(state, legal, roll) {
    const hero = state.seats[state.actor];
    const action = kind => ({seat:hero.id, kind});
    const opponents = state.seats.filter(seat => seat.id !== hero.id && !seat.folded);
    const call = legal.callAmount, matched = hero.inStreet + call;
    const cover = Math.max(...opponents.map(seat => seat.inStreet + seat.stack));
    const cap = Math.min(legal.maxTo, cover);
    // Matched chips and dead money form the base pot. Surplus above the actor's
    // total stack cannot be won. Repeated real raises are re-solved at the new price.
    const ceiling = hero.totalIn + call;
    const pot = state.seats.reduce((sum, seat) => sum + Math.min(seat.totalIn, ceiling), 0);
    const round = chips => Math.round(chips * 2) / 2;
    let target = 0;
    if ((legal.bet || legal.raise) && cap > matched) {
      const size = round(matched + 0.75 * (pot + call));
      // A legal minimum can exceed what opponents can match; the engine returns the excess.
      target = Math.max(legal.minTo, Math.min(cap, size));
    }
    if (!call && !target) return action('check');
    const hand = strength(hero.cards, state.board);
    if (hand.boardChops) return action(call ? 'call' : 'check');
    const bucket = Math.min(bins - 1, Math.floor(hand.rank * bins));
    const aggression = {seat:hero.id, kind:legal.raise ? 'raise' : 'bet', total:target};
    if (call) {
      const wagers = state.events.filter(e => e.street === state.street && (e.action === 'bet' || e.action === 'raise'));
      const previous = wagers.at(-2);
      if (previous?.seat === hero.id && wagers.at(-1).action === 'raise') {
        // The original bettor now faces a raise. Solve its actual size and use
        // the *bettor's* final information set, including the reach of their bet.
        const priorTo = wagers.at(-3)?.to ?? (state.street === 'preflop' ? 1 : 0);
        const bet = previous.to - priorTo;
        if (bet > 0) {
          const base = Math.max(0, pot - 2 * bet - call);
          const scale = Math.max(base, bet);
          const policy = solve(bet / scale, (bet + call) / scale, 1, opponents.length, false, base / scale);
          return action(sample(policy.facingRaise[bucket], roll) || hand.unbeaten ? 'call' : 'fold');
        }
      }
      const base = pot - call;
      const unit = Math.max(base, call);
      const raised = target ? Math.min(target, cap) - hero.inStreet : 0;
      const forced = state.street === 'preflop' && wagers.length === 0;
      const policy = solve(call / unit, raised / unit, opponents.length, 1, forced, base / unit);
      const pick = sample(policy.response[bucket], roll);
      if (pick === 2) return aggression;
      return action(pick === 1 || hand.unbeaten ? 'call' : 'fold');
    }
    const bet = Math.min(target, cap) - matched;
    const extra = Math.max(bet, round(0.75 * (pot + 2 * bet)));
    const raiseTo = Math.min(cap - matched, bet + extra);
    const policy = solve(bet / pot, raiseTo > bet ? raiseTo / pot : 0, 1, opponents.length);
    return sample(policy.opening[bucket], roll) ? aggression : action('check');
  }
  globalThis.GtoPolicy = Object.freeze({choose, solve});
  if (commonJS) module.exports = globalThis.GtoPolicy;
})();
