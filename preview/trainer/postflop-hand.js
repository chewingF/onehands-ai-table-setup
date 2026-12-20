(() => {
  'use strict';

  const ranks = '23456789TJQKA';
  const suits = 'cdhs';
  const rankOf = card => ranks.indexOf(card[0]) + 2;
  const descending = (a, b) => b - a;
  const handTypes = ['highCard', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush'];
  const straightRuns = [[14, 2, 3, 4, 5]];
  for (let low = 2; low <= 10; low++) straightRuns.push([low, low + 1, low + 2, low + 3, low + 4]);

  function straightHigh(values) {
    const present = new Set(values);
    if (present.has(14)) present.add(1);
    for (let high = 14; high >= 5; high--) {
      if ([0, 1, 2, 3, 4].every(offset => present.has(high - offset))) return high;
    }
    return 0;
  }

  function evaluate(cards) {
    const values = cards.map(card => ranks.indexOf(card[0]) + 2).sort((a, b) => b - a);
    const counts = new Map();
    for (const rank of values) counts.set(rank, (counts.get(rank) || 0) + 1);
    const groups = [...counts.keys()];
    const withCount = n => groups.filter(rank => counts.get(rank) >= n);
    const flushSuit = [...suits].find(suit => cards.filter(card => card[1] === suit).length >= 5);
    const flush = cards.filter(card => card[1] === flushSuit)
      .map(card => ranks.indexOf(card[0]) + 2).sort((a, b) => b - a);
    const straightFlush = straightHigh(flush);
    const straight = straightHigh(values);
    const [four] = withCount(4);
    const [three] = withCount(3);
    const pairs = withCount(2);
    const otherPair = pairs.find(rank => rank !== three);

    // Category and five fixed base-15 digits compare in standard high-hand order.
    function score(category, kickers) {
      let value = category;
      for (let i = 0; i < 5; i++) value = value * 15 + (kickers[i] || 0);
      return { category, value };
    }
    if (straightFlush) return score(8, [straightFlush]);
    if (four) return score(7, [four, groups.find(rank => rank !== four)]);
    if (three && otherPair) return score(6, [three, otherPair]);
    if (flush.length) return score(5, flush.slice(0, 5));
    if (straight) return score(4, [straight]);
    if (three) return score(3, [three, ...groups.filter(rank => rank !== three).slice(0, 2)]);
    if (pairs.length >= 2) {
      const [high, low] = pairs;
      return score(2, [high, low, groups.find(rank => rank !== high && rank !== low)]);
    }
    if (pairs.length) return score(1, [pairs[0], ...groups.filter(rank => rank !== pairs[0]).slice(0, 3)]);
    return score(0, groups.slice(0, 5));
  }

  function pairType(rank, pocketPair, boardRanks) {
    const highest = Math.max(...boardRanks);
    const lowest = Math.min(...boardRanks);
    if (pocketPair && rank > highest) return 'overpair';
    if (pocketPair && rank < lowest) return 'underpair';
    if (rank === highest) return 'topPair';
    if (rank === lowest) return 'bottomPair';
    return 'middlePair';
  }

  function madeHand(holeRanks, boardRanks, category, boardCategory, playsBoard) {
    if (playsBoard) return { made: 'board', kicker: 0 };
    if (category >= 4 && category !== 7) return { made: handTypes[category], kicker: 0 };
    const ordered = [...new Set([...holeRanks, ...boardRanks])].sort(descending);
    const count = rank => holeRanks.filter(r => r === rank).length + boardRanks.filter(r => r === rank).length;
    const pairs = ordered.filter(rank => count(rank) >= 2).slice(0, 2);
    let groups = [];
    let made = handTypes[category];
    if (category === 1 || category === 2) {
      groups = pairs;
      const personal = pairs.filter(rank => boardRanks.filter(r => r === rank).length < 2);
      if (personal.length === 0) made = 'board';
      if (personal.length === 1) made = pairType(personal[0], holeRanks[0] === holeRanks[1], boardRanks);
    } else if (category === 3 || category === 7) {
      groups = ordered.filter(rank => count(rank) >= (category === 3 ? 3 : 4));
      if (boardCategory === category) made = 'board';
    }
    const kickerSlots = 5 - groups.reduce((total, rank) => total + count(rank), 0);
    const kickers = ordered.filter(rank => !groups.includes(rank)).slice(0, kickerSlots);
    const kicker = kickers.find(rank => holeRanks.includes(rank) && !boardRanks.includes(rank)) || 0;
    return { made, kicker };
  }

  // For each missing rank, keep the highest straight it could complete in one card.
  function straightCompletions(values) {
    const completions = new Map();
    for (const run of straightRuns) {
      const missing = run.filter(rank => !values.has(rank));
      if (missing.length === 1) completions.set(missing[0], run[4]);
    }
    return completions;
  }

  function draws(hole, board, category, fourFlushSuit) {
    const result = { flushOuts: 0, straightOuts: 0, drawOuts: 0, nutFlushDraw: false };
    if (board.length === 5 || category >= 5) return result;
    const seen = new Set([...hole, ...board]);
    const outs = new Set();
    const flushSuit = [...suits].find(suit => hole.some(card => card[1] === suit)
      && [...seen].filter(card => card[1] === suit).length === 4);
    if (flushSuit) {
      const highestHole = Math.max(...hole.filter(card => card[1] === flushSuit).map(rankOf));
      let highestUnseen = 0;
      for (const rank of ranks) {
        const card = rank + flushSuit;
        if (seen.has(card)) continue;
        outs.add(card);
        highestUnseen = rankOf(card);
      }
      result.flushOuts = outs.size;
      result.nutFlushDraw = highestHole > highestUnseen;
    }
    if (category < 4) {
      const publicRuns = straightCompletions(new Set(board.map(rankOf)));
      const privateRuns = straightCompletions(new Set([...seen].map(rankOf)));
      for (const [rank, high] of privateRuns) {
        if (high <= (publicRuns.get(rank) || 0)) continue;
        for (const suit of suits) {
          // A fifth public card of the same suit puts a flush above this straight.
          if (suit === fourFlushSuit) continue;
          outs.add(ranks[rank - 2] + suit);
          result.straightOuts++;
        }
      }
    }
    result.drawOuts = outs.size;
    return result;
  }

  function isLockedChop(board, boardRanks, category, maxQuadKicker) {
    if (category === 7) return boardRanks.includes(maxQuadKicker);
    const broadway = category === 4 || category === 8;
    if (!broadway || !boardRanks.every(rank => rank >= 10)) return false;
    if (category === 8) return true;
    return [...suits].every(suit => board.filter(card => card[1] === suit).length <= 2);
  }

  function analyze(hole, board) {
    const cards = [...hole, ...board];
    const holeRanks = hole.map(rankOf);
    const boardRanks = board.map(rankOf);
    const boardValues = new Set(boardRanks);
    const fourFlushSuit = [...suits].find(suit => board.filter(card => card[1] === suit).length >= 4);
    const fourStraight = straightRuns.some(run => run.filter(rank => boardValues.has(rank)).length >= 4);
    const best = evaluate(cards);
    const shared = evaluate(board);
    const playsBoard = board.length === 5 && best.value === shared.value;
    const maxQuadKicker = shared.category === 7 ? (boardRanks.filter(rank => rank === 14).length === 4 ? 13 : 14) : 0;
    let flushRank = 0;
    if (best.category === 5 && !playsBoard) {
      const suit = [...suits].find(s => cards.filter(card => card[1] === s).length >= 5);
      const flush = cards.filter(card => card[1] === suit).sort((a, b) => rankOf(b) - rankOf(a)).slice(0, 5);
      const privateCard = flush.find(card => hole.includes(card));
      if (privateCard) flushRank = rankOf(privateCard);
    }
    return {
      category: best.category, boardCategory: shared.category, playsBoard, flushRank,
      fourFlush: Boolean(fourFlushSuit), fourStraight,
      lockedChop: playsBoard && isLockedChop(board, boardRanks, shared.category, maxQuadKicker),
      nutQuadKicker: holeRanks.includes(maxQuadKicker) && !boardRanks.includes(maxQuadKicker),
      ...madeHand(holeRanks, boardRanks, best.category, shared.category, playsBoard),
      ...draws(hole, board, best.category, fourFlushSuit)
    };
  }

  globalThis.PostflopHand = Object.freeze({ analyze, evaluate });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.PostflopHand;
})();
