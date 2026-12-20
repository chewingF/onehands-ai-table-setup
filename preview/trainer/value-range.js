(() => {
  'use strict';

  const commonJS = typeof module === 'object' && module.exports;
  const ranges = commonJS ? require('./opponent-range.js') : globalThis.OpponentRange;
  const hands = commonJS ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const equity = commonJS ? require('./range-equity.js') : globalThis.RangeEquity;
  const scoresByBoard = new Map();
  const sharesByRange = new WeakMap();

  // Price a made hand on the cards already exposed. Future outs and bluffs
  // are considered separately by the postflop policy.
  function shareOnBoard(board, hole, range) {
    if (sharesByRange.has(range)) return sharesByRange.get(range);
    const key = board.join('');
    if (!scoresByBoard.has(key)) {
      if (scoresByBoard.size === 16) scoresByBoard.delete(scoresByBoard.keys().next().value);
      scoresByBoard.set(key, new Map());
    }
    const scores = scoresByBoard.get(key);
    const hero = hands.evaluate([...hole, ...board]).value;
    let mass = 0, ahead = 0, tie = 0;
    for (const {cards, weight} of range) {
      const combo = cards.join('');
      if (!scores.has(combo)) scores.set(combo, hands.evaluate([...cards, ...board]).value);
      const score = scores.get(combo);
      if (hero > score) ahead += weight;
      if (hero === score) tie += weight;
      mass += weight;
    }
    const result = {worse:ahead / mass, tied:tie / mass, share:(ahead + tie / 2) / mass};
    // infer keys include the observer's blockers, board and public evidence.
    sharesByRange.set(range, result);
    return result;
  }

  function assess(s, opponents, target, kind) {
    const {actor, seats, street} = s;
    const board = street === 'preflop' ? [] : s.board;
    const wager = target - seats[actor].inStreet;
    const pot = s.pot + wager;
    const bet = {seat:actor, street, action:kind, amount:wager, to:target, stack:seats[actor].stack - wager, pot};
    const callers = [];
    for (const opponent of opponents) {
      const to = Math.min(target, opponent.inStreet + opponent.stack);
      if (to <= s.currentBet) continue;
      const amount = to - opponent.inStreet;
      // An all-in caller's price excludes money above the pot layers it can win.
      const ceiling = opponent.totalIn + amount;
      const callPot = seats.reduce((sum, seat) => {
        const added = seat.id === actor ? wager : seat.id === opponent.id ? amount : 0;
        return sum + Math.min(ceiling, seat.totalIn + added);
      }, 0);
      const call = {seat:opponent.id, street, action:'call', amount, to, stack:opponent.stack - amount, pot:callPot};
      // Each scenario conditions on this one opponent calling the candidate.
      // It supplies relative combination weights, not a probability of a call.
      const projected = {actor, seats, street, board, dealer:s.dealer, currentBet:target, pot:call.pot,
        events:[...(s.events ?? []), bet, call]};
      const shares = board.length
        ? shareOnBoard(board, seats[actor].cards, ranges.infer(projected, opponent.id))
        : {share:equity.againstOpponent(projected, opponent.id)};
      callers.push({seat:opponent.id, extraBB:to - s.currentBet, ...shares});
    }
    // Use the strongest potential caller for each layer of the new wager.
    // This is a conservative heads-up comparison within each layer, while
    // the separate multiway penalty accounts for several players continuing.
    let covered = 0, weighted = 0;
    for (const cap of [...new Set(callers.map(row => row.extraBB))].sort((a, b) => a - b)) {
      const share = Math.min(...callers.filter(row => row.extraBB >= cap).map(row => row.share));
      weighted += (cap - covered) * share;
      covered = cap;
    }
    const share = covered ? weighted / covered : 0.5;
    // Center the bounded adjustment at an even share and preserve the
    // style's original mixed-action rate as its own baseline.
    return {stage:'valueRange', measure:board.length ? 'current-made-share' : 'showdown-equity',
      targetBB:target, callers, share, multiplier:0.5 + share};
  }

  // Reweight the odds of an existing mixed action. A bounded read cannot
  // turn a mixed check into a compulsory bet, or change a pure chart action.
  function adjustRate(rate, multiplier) {
    const prior = Math.max(0, Math.min(1, rate));
    return prior * multiplier / (1 - prior + prior * multiplier);
  }

  globalThis.ValueRange = Object.freeze({ assess, adjustRate });
  if (commonJS) module.exports = globalThis.ValueRange;
})();
