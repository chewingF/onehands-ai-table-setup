(() => {
  'use strict';

  const hands = typeof module === 'object' && module.exports ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const rangeModel = typeof module === 'object' && module.exports ? require('./opponent-range.js') : globalThis.OpponentRange;
  const deck = [...'cdhs'].flatMap(suit => [...'23456789TJQKA'].map(rank => rank + suit));
  const ids = new Map(deck.map((card, id) => [card, id]));

  function prepare(combos, known, seat) {
    const rows = [];
    let total = 0;
    for (const { cards, weight } of combos) {
      if (!Number.isFinite(weight) || weight < 0) throw new RangeError('非法范围权重');
      if (!weight || known.has(cards[0]) || known.has(cards[1])) continue;
      const [a, b] = cards.map(card => ids.get(card));
      if (a === b || a === undefined || b === undefined) throw new RangeError('非法范围底牌');
      total += weight;
      // Two 32-bit words cover the deck and make multiway collision checks inexpensive.
      const low = (a < 32 ? 1 << a : 0) | (b < 32 ? 1 << b : 0);
      const high = (a >= 32 ? 1 << (a - 32) : 0) | (b >= 32 ? 1 << (b - 32) : 0);
      rows.push({ cards, low, high, weight, end: total });
    }
    if (!rows.length) throw new RangeError('已知牌阻断了整个对手范围');
    return { rows, total, seat };
  }

  // Uniformly complete the board from the unknown deck. The game's actual shuffle
  // and RNG are deliberately outside this calculation.
  function randomSource() {
    let state = 0x921ae73b;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function pick(rows, mass, low, high, random) {
    const target = random() * mass;
    if (low === 0 && high === 0) {
      let left = 0, right = rows.length - 1;
      while (left < right) {
        const mid = (left + right) >>> 1;
        if (target < rows[mid].end) right = mid;
        else left = mid + 1;
      }
      return rows[left];
    }
    let sum = 0;
    for (const row of rows) {
      if ((low & row.low) || (high & row.high)) continue;
      sum += row.weight;
      if (target < sum) return row;
    }
  }

  // Each pot names opponent indexes in the original range order. Only opponents
  // eligible for that pot can beat the hero or share its payout.
  function estimate(hole, board, ranges, pots = [{ amount: 1, opponents: ranges.map((_, i) => i) }]) {
    const known = new Set([...hole, ...board]);
    if (hole.length !== 2 || ![0, 3, 4, 5].includes(board.length) || known.size !== hole.length + board.length ||
        [...known].some(card => !ids.has(card))) throw new RangeError('非法牌面');
    const prepared = ranges.map((combos, i) => prepare(combos, known, i)).sort((a, b) => a.rows.length - b.rows.length);
    const totalPot = pots.reduce((sum, pot) => sum + pot.amount, 0);
    if (!(totalPot > 0)) throw new RangeError('可争底池必须为正');
    let selected = Array(ranges.length);
    const missing = 5 - board.length;
    const available = deck.filter(card => !known.has(card));
    const remaining = available.length - 2 * ranges.length;
    let runouts = 1;
    for (let i = 0; i < missing; i++) runouts *= (remaining - i) / (i + 1);
    const holeLineups = prepared.reduce((size, range) => size * range.rows.length, 1);
    const riverHero = missing ? null : hands.evaluate([...hole, ...board]).value;
    let wins = 0, mass = 0;

    function score(finalBoard, weight) {
      const hero = riverHero ?? hands.evaluate([...hole, ...finalBoard]).value;
      const scores = selected.map(row => {
        if (missing) return hands.evaluate([...row.cards, ...finalBoard]).value;
        return row.riverScore ??= hands.evaluate([...row.cards, ...finalBoard]).value;
      });
      for (const pot of pots) {
        let ties = 1;
        for (const seat of pot.opponents) {
          if (scores[seat] > hero) { ties = 0; break; }
          if (scores[seat] === hero) ties++;
        }
        if (ties) wins += weight * pot.amount / ties;
      }
      mass += weight;
    }

    function complete(weight, random) {
      if (!missing) return score(board, weight);
      const dead = new Set(selected.flatMap(row => row.cards));
      const unseen = available.filter(card => !dead.has(card));
      if (random) {
        const next = board.slice();
        for (let i = 0; i < missing; i++) {
          const index = Math.floor(random() * (unseen.length - i));
          next.push(unseen[index]);
          unseen[index] = unseen[unseen.length - i - 1];
        }
        score(next, weight);
      } else {
        for (let i = 0; i < unseen.length; i++) {
          if (missing === 1) score([...board, unseen[i]], weight);
          else for (let j = i + 1; j < unseen.length; j++) score([...board, unseen[i], unseen[j]], weight);
        }
      }
    }

    function enumerate(index, low, high, weight, visit) {
      if (index === prepared.length) return visit(weight);
      const range = prepared[index];
      for (const row of range.rows) {
        if ((low & row.low) || (high & row.high)) continue;
        selected[range.seat] = row;
        enumerate(index + 1, low | row.low, high | row.high, weight * row.weight / range.total, visit);
      }
    }

    if (missing <= 2 && holeLineups * runouts <= 2048) {
      enumerate(0, 0, 0, 1, complete);
    } else {
      const random = randomSource();
      const samples = ranges.length === 1 ? 768 : 320;
      // With a short list of hole-card lineups, condition their weights on
      // mutual blockers exactly before sampling the unknown board. Otherwise
      // a rare but sole compatible holding can be missed on every draw.
      const legalLineups = [];
      let legalMass = 0;
      if (prepared.length > 1 && holeLineups <= 2048) {
        enumerate(0, 0, 0, 1, weight => {
          legalMass += weight;
          legalLineups.push({ holes: selected.slice(), end: legalMass });
        });
        if (!legalMass) throw new RangeError('对手范围没有可用的联合牌组');
      }
      for (let draw = 0; draw < samples; draw++) {
        if (legalLineups.length) {
          selected = pick(legalLineups, legalMass, 0, 0, random).holes;
          complete(1, random);
          continue;
        }
        let low = 0, high = 0, weight = 1;
        for (const range of prepared) {
          let allowed = range.total;
          if (low || high) {
            allowed = 0;
            for (const row of range.rows) if (!(low & row.low) && !(high & row.high)) allowed += row.weight;
          }
          if (!allowed) { weight = 0; break; }
          const row = pick(range.rows, allowed, low, high, random);
          selected[range.seat] = row;
          low |= row.low;
          high |= row.high;
          // Sequential conditional draws remove collisions. Their available-mass
          // factors recover the product of the original ranges on legal lineups.
          weight *= allowed / range.total;
        }
        if (weight) complete(weight, random);
      }
    }
    if (!mass) throw new RangeError('对手范围没有可用的联合牌组');
    return Math.min(1, Math.max(0, wins / (mass * totalPot)));
  }

  const rangeIds = new WeakMap();
  const cache = new Map();
  let nextId = 0;

  function estimateCached(hole, board, ranges, pots) {
    const keys = ranges.map(range => {
      if (!rangeIds.has(range)) rangeIds.set(range, ++nextId);
      return rangeIds.get(range);
    });
    const key = JSON.stringify([hole, board, keys, pots]);
    if (cache.has(key)) return cache.get(key);
    const equity = estimate(hole, board, ranges, pots);
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(key, equity);
    return equity;
  }

  function againstOpponent(state, opponentId) {
    const hero = state.seats[state.actor];
    const board = state.street === 'preflop' ? [] : state.board;
    return estimateCached(hero.cards, board, [rangeModel.infer(state, opponentId)]);
  }

  function forCall(state, callAmount) {
    const hero = state.seats[state.actor];
    const board = state.street === 'preflop' ? [] : state.board;
    // Keep the same sampling order when the same spot occurs at rotated seats.
    const others = state.seats.slice(state.actor + 1).concat(state.seats.slice(0, state.actor));
    const opponents = others.filter(seat => !seat.folded && seat.totalIn > 0);
    const publicState = { actor: state.actor, board, seats: state.seats, street: state.street,
      currentBet: state.currentBet, pot: state.pot, events: state.events };
    const ranges = opponents.map(seat => rangeModel.infer(publicState, seat.id));
    const cap = hero.totalIn + callAmount;
    const contributions = state.seats.map(seat => seat.id === hero.id ? cap : Math.min(cap, seat.totalIn));
    const pots = [];
    let last = 0;
    for (const level of [...new Set(contributions)].sort((a, b) => a - b)) {
      if (!level) continue;
      const amount = (level - last) * contributions.filter(n => n >= level).length;
      const eligible = opponents.flatMap((seat, i) => seat.totalIn >= level ? [i] : []);
      pots.push({ amount, opponents: eligible });
      last = level;
    }
    return estimateCached(hero.cards, board, ranges, pots);
  }

  globalThis.RangeEquity = Object.freeze({ estimate, againstOpponent, forCall });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.RangeEquity;
})();
