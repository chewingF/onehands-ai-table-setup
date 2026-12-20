(() => {
  'use strict';

  // Hand-built ranges for the practice table, using 100 BB as a baseline.
  // Each row extends the previous one. Unlisted starting hands belong to tier 12.
  const tiers = [
    'AA',
    'KK',
    'QQ AKs AKo',
    'JJ TT AQs AQo KQs',
    '99 88 AJs ATs KJs QJs JTs AJo KQo',
    '77 66 55 A9s A8s A7s A5s A4s KTs QTs J9s T9s 98s 87s ATo KJo',
    '44 33 A6s A3s A2s K9s Q9s T8s 97s 76s 65s KTo QJo JTo',
    '22 K8s K7s K6s K5s Q8s J8s T7s 86s 75s 54s A9o A8o A7o QTo T9o',
    'K4s K3s K2s Q7s Q6s Q5s Q4s Q3s J7s J6s T6s 96s 85s 74s 64s 53s 43s A6o A5o A4o A3o A2o K9o K8o Q9o J9o 98o 87o',
    'Q2s J5s J4s T5s 95s 84s 73s 63s 52s 42s 32s K7o K6o Q8o J8o T8o 76o',
    'J3s J2s T4s T3s 94s 83s 72s 62s K5o K4o Q7o J7o 97o 86o 75o 65o 54o'
  ];
  const tierByKey = new Map();
  const combinationsByTier = [0];
  tiers.forEach((row, index) => {
    let combinations = 0;
    for (const key of row.split(' ')) {
      tierByKey.set(key, index + 1);
      combinations += key.length === 2 ? 6 : key.endsWith('s') ? 4 : 12;
    }
    combinationsByTier.push(combinations);
  });
  combinationsByTier.push(1326 - combinationsByTier.reduce((total, count) => total + count, 0));

  const ranks = '23456789TJQKA';
  function classify(cards) {
    let [high, low] = cards;
    if (ranks.indexOf(high[0]) < ranks.indexOf(low[0])) [high, low] = [low, high];
    const suffix = high[0] === low[0] ? '' : high[1] === low[1] ? 's' : 'o';
    const key = high[0] + low[0] + suffix;
    return { key, tier: tierByKey.get(key) ?? 12 };
  }

  // Clockwise from the dealer. Early positions disappear as seats are removed.
  const seatsByCount = {
    2: Object.freeze(['BTN', 'BB']),
    3: Object.freeze(['BTN', 'SB', 'BB']),
    4: Object.freeze(['BTN', 'SB', 'BB', 'CO']),
    5: Object.freeze(['BTN', 'SB', 'BB', 'HJ', 'CO']),
    6: Object.freeze(['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']),
    7: Object.freeze(['BTN', 'SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO']),
    8: Object.freeze(['BTN', 'SB', 'BB', 'UTG', 'MP', 'LJ', 'HJ', 'CO']),
    9: Object.freeze(['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO'])
  };
  function positionsFor(seatCount) {
    if (!Number.isInteger(seatCount) || !seatsByCount[seatCount]) throw new RangeError('发牌需要 2 至 9 个在局席位');
    return seatsByCount[seatCount];
  }

  // At a shorter table UTG has fewer players behind. Partial hand histories
  // without a full table retain the six-handed baseline.
  function chartPosition(position, seats) {
    if (position !== 'UTG') return position;
    const seatCount = Array.isArray(seats) ? seats.filter(p => p.startStack !== 0).length : seats;
    return seatCount >= 9 ? 'UTG' : seatCount === 8 ? 'UTG+1' : seatCount === 7 ? 'MP' : 'LJ';
  }

  // An unopened pot cannot reach the big blind. Its entry is the baseline to
  // isolate limpers when checking is free. All other entries refer to first-in raises.
  const openThrough = Object.freeze({ UTG: 5, 'UTG+1': 5.25, MP: 5.5, LJ: 6, HJ: 7, CO: 8, BTN: 9, SB: 10, BB: 8 });

  // Against a normal-size raise, hands through the first tier threshold can reraise;
  // those through the second can continue. The caller applies price and position.
  const response = (raiseThrough, callThrough) => Object.freeze({ raiseThrough, callThrough });
  const versusOpen = Object.freeze({
    UTG: response(3, 4), 'UTG+1': response(3, 4.5), MP: response(3, 5), LJ: response(3, 5),
    HJ: response(3, 6), CO: response(4, 7),
    BTN: response(4, 8), SB: response(5, 9), BB: response(4, 7)
  });
  const versusThreeBet = Object.freeze({
    UTG: response(2, 3), 'UTG+1': response(2, 3.5), MP: response(2, 4), LJ: response(2, 4),
    HJ: response(2, 4), CO: response(3, 5),
    BTN: response(3, 5), SB: response(3, 5), BB: response(3, 5)
  });
  const versusFourBet = Object.freeze({
    UTG: response(1, 2), 'UTG+1': response(1, 2), MP: response(1, 2), LJ: response(1, 2),
    HJ: response(1, 2), CO: response(2, 3),
    BTN: response(2, 3), SB: response(2, 3), BB: response(2, 3)
  });

  globalThis.PreflopRanges = Object.freeze({
    classify, positionsFor, chartPosition, openThrough, versusOpen, versusThreeBet, versusFourBet,
    combinationsByTier: Object.freeze(combinationsByTier)
  });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.PreflopRanges;
})();
