(() => {
  'use strict';

  const rangeModel = typeof module === 'object' && module.exports ? require('./opponent-range.js') : globalThis.OpponentRange;
  const reads = typeof module === 'object' && module.exports ? require('./river-reads.js') : globalThis.RiverReads;
  const reader = typeof module === 'object' && module.exports ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const clip = value => Math.max(0, Math.min(1, value));
  const cardId = card => 'cdhs'.indexOf(card[1]) * 13 + '23456789TJQKA'.indexOf(card[0]);
  const results = new Map();
  const equityTables = new WeakMap();
  const boards = new Map();

  function remember(cache, key, value, limit) {
    if (cache.size >= limit) cache.delete(cache.keys().next().value);
    cache.set(key, value);
    return value;
  }

  // A public betting range includes all 1,081 holdings on this board. Its
  // bettor's actual cards are private to that bettor. For every possible
  // defender hand, remove both cards before computing equity against it.
  function equityTable(board, bettingRange) {
    if (equityTables.has(bettingRange)) return equityTables.get(bettingRange);
    const key = board.join('');
    let ranked = boards.get(key);
    if (!ranked) {
      ranked = bettingRange.map(({cards}, index) => ({
        index, cards, a:cardId(cards[0]), b:cardId(cards[1]),
        score:reader.evaluate([...cards, ...board]).value
      })).sort((a, b) => a.score - b.score);
      remember(boards, key, ranked, 12);
    }
    const all = new Float64Array(52);
    let mass = 0;
    for (const row of ranked) {
      const w = bettingRange[row.index].weight;
      all[row.a] += w;
      all[row.b] += w;
      mass += w;
    }
    const table = new Map();
    const below = new Float64Array(52);
    const tied = new Float64Array(52);
    let belowMass = 0;
    for (let start = 0; start < ranked.length;) {
      let end = start, tieMass = 0;
      tied.fill(0);
      while (end < ranked.length && ranked[end].score === ranked[start].score) {
        const row = ranked[end++];
        const w = bettingRange[row.index].weight;
        tied[row.a] += w;
        tied[row.b] += w;
        tieMass += w;
      }
      for (let i = start; i < end; i++) {
        const { index, cards, a, b, score } = ranked[i];
        const self = bettingRange[index].weight;
        const allowed = mass - all[a] - all[b] + self;
        const wins = belowMass - below[a] - below[b];
        const ties = tieMass - tied[a] - tied[b] + self;
        table.set(cards.join(''), {score, equity:clip((wins + ties / 2) / allowed), tie:clip(ties / allowed)});
      }
      belowMass += tieMass;
      for (let i = 0; i < below.length; i++) below[i] += tied[i];
      start = end;
    }
    equityTables.set(bettingRange, table);
    return table;
  }

  function publicBettingTable(state, additionalEvents) {
    const seats = state.seats.map(seat => seat.id === state.actor ? {...publicSeat(seat), cards:[]} : publicSeat(seat));
    const last = additionalEvents[additionalEvents.length - 1];
    const publicState = { actor:state.actor, board:state.board, street:state.street,
      seats, events:[...(state.events ?? []), ...additionalEvents],
      currentBet:last.to, pot:last.pot };
    return equityTable(state.board, rangeModel.infer(publicState, state.actor));
  }

  // Neutral response assumptions for a one-street, fixed-response tree.
  // The call transition uses the regular policy's +/- 7.5 equity points
  // around pot odds. Value raises grow above 80% betting-range equity.
  // Allow occasional bluff raises at the very bottom. Large raises put
  // more chips at risk and receive less bluff weight.
  function callRate(equity, price) {
    return clip(0.5 + (equity - price) / 0.15);
  }

  function raiseRate(equity, pressure) {
    const value = 0.5 * clip((equity - 0.80) / 0.20);
    const bluff = 0.025 * clip((0.12 - equity) / 0.12) / (1 + pressure);
    return value + bluff;
  }

  function publicSeat({id, position, stack, startStack, inStreet, totalIn, folded, actedAt}) {
    return {id, position, stack, startStack, inStreet, totalIn, folded, actedAt};
  }

  const event = (seat, action, amount, to, pot, stack) => ({street:'river', seat, action, amount, to, pot, stack});
  const priorOpportunities = 20;

  function responses(range, afterBet, pressure, price, canRaise, counts, defenderTieBonus) {
    let mass = 0, folds = 0, calls = 0, raises = 0;
    const rows = range.map(({cards, weight}) => {
      const key = cards.join('');
      const {equity, tie, score} = afterBet.get(key);
      const r = canRaise ? raiseRate(equity, pressure) : 0;
      const c = (1 - r) * callRate(equity + tie * defenderTieBonus, price);
      const f = 1 - r - c;
      mass += weight;
      folds += weight * f;
      calls += weight * c;
      raises += weight * r;
      return {key, score, weight, f, c, r};
    });
    const baseline = {fold:folds / mass, call:calls / mass, raise:raises / mass};
    if (counts.opportunities > 0) {
      // Seat-level tendencies reweight, but cannot manufacture a response
      // with zero conditional support (e.g. a raise after an effective jam).
      const odds = (p, n) => p > 0 ? priorOpportunities + n / p : 1;
      const f = odds(baseline.fold, counts.fold), c = odds(baseline.call, counts.call);
      const r = odds(baseline.raise, counts.raise);
      for (const row of rows) {
        const sum = row.f * f + row.c * c + row.r * r;
        row.f *= f / sum;
        row.c *= c / sum;
        row.r *= r / sum;
      }
    }
    return {rows, baseline};
  }

  function preflopClass(key) {
    const [first, suit, second, other] = key;
    if (first === second) return first + second;
    const ranks = '23456789TJQKA';
    const ordered = ranks.indexOf(first) > ranks.indexOf(second) ? first + second : second + first;
    return ordered + (suit === other ? 's' : 'o');
  }

  // Unconditional probability mass, aggregated across suits. Show the three
  // largest contributors on each side so a replay can name plausible payoffs.
  function leadingCalls(groups, mass) {
    return Object.freeze(Object.fromEntries([...groups].sort((a, b) => b[1] - a[1])
      .slice(0, 3).map(([name, weight]) => [name, weight / mass])));
  }

  function candidate(state, opponent, range, total, observedRaiseTo) {
    const {actor, board, pot} = state;
    const hero = state.seats[actor];
    const heroScore = reader.evaluate([...hero.cards, ...board]).value;
    const effective = Math.min(hero.stack, opponent.stack);
    const bet = Math.min(total, effective);
    const canRaise = effective > total;
    // Model one representative check-raise, respecting a full minimum raise
    // or the raiser's actual short all-in. Only matched chips enter EV.
    const raiseTo = canRaise ? (observedRaiseTo ??
      Math.min(opponent.stack, Math.max(2 * bet, Math.min(3 * bet, effective)))) : null;
    const raised = Math.min(raiseTo ?? 0, effective);
    const shoveTo = canRaise && raised < effective && raiseTo - bet >= bet
      ? Math.min(hero.stack, Math.max(effective, 2 * raiseTo - bet)) : null;
    const line = [event(actor, 'bet', total, total, pot + total, hero.stack - total)];
    const afterBet = publicBettingTable(state, line);
    const afterShove = shoveTo === null ? null : publicBettingTable(state, [
      ...line, event(opponent.id, 'raise', raiseTo, raiseTo, pot + total + raiseTo, opponent.stack - raiseTo),
      event(actor, 'raise', shoveTo - total, shoveTo, pot + shoveTo + raiseTo, hero.stack - shoveTo)
    ]);
    const price = bet / (pot + 2 * bet);
    const raisePrice = canRaise ? (raised - bet) / (pot + 2 * raised) : null;
    const pressure = canRaise ? (raised - bet) / (pot + 2 * bet) : 0;
    const shovePrice = shoveTo === null ? null : (effective - raised) / (pot + 2 * effective);
    // The check-back player acts last. On a tie the earlier player gets
    // the indivisible 0.5 BB chip. Adding two matched wagers preserves the
    // odd/even chip count even if an excess wager has to be returned.
    const tieAdjustment = (Math.floor(pot) - pot) / 2;
    const counts = reads.at(state.riverReads, opponent.id, bet / pot, canRaise);
    const {rows, baseline} = responses(range, afterBet, pressure, price, canRaise, counts,
      -tieAdjustment / (pot + 2 * bet));
    let mass = 0, shareMass = 0, ties = 0, fold = 0, betterFold = 0, call = 0, raise = 0;
    let worseCall = 0, betterCall = 0, tieCall = 0, raiseShare = 0, raiseTie = 0, shoveEV = 0, shoveCall = 0;
    const worseGroups = new Map(), betterGroups = new Map();
    for (const {key, score, weight, f, c, r} of rows) {
      const share = score < heroScore ? 1 : score === heroScore ? 0.5 : 0;
      mass += weight;
      shareMass += weight * share;
      if (share === 0.5) {
        ties += weight;
        raiseTie += weight * r;
      }
      fold += weight * f;
      call += weight * c;
      raise += weight * r;
      if (share === 0) {
        betterCall += weight * c;
        betterFold += weight * f;
      } else if (share === 1) worseCall += weight * c;
      else tieCall += weight * c;
      if (c > 0 && share !== 0.5) {
        const group = share === 1 ? worseGroups : betterGroups;
        const name = preflopClass(key);
        group.set(name, (group.get(name) ?? 0) + weight * c);
      }
      raiseShare += weight * r * share;
      if (afterShove && r > 0) {
        const jam = afterShove.get(key);
        const finalPot = pot + 2 * effective;
        const pay = callRate(jam.equity - jam.tie * tieAdjustment / finalPot, shovePrice);
        const showdown = share * finalPot + (share === 0.5 ? tieAdjustment : 0);
        shoveCall += weight * r * pay;
        shoveEV += weight * r * ((1 - pay) * (pot + raised) + pay * (showdown - effective));
      }
    }
    const raiseEquity = raise > 0 ? raiseShare / raise : null;
    const foldRaiseEV = -bet;
    const callRaiseEV = raise > 0 ? raiseEquity * (pot + 2 * raised) + raiseTie / raise * tieAdjustment - raised : null;
    const shoveRaiseEV = shoveTo !== null && raise > 0 ? shoveEV / raise : null;
    let continuation = null, continuationEV = 0;
    if (raise > 0) {
      continuation = callRaiseEV >= foldRaiseEV ? 'call' : 'fold';
      continuationEV = Math.max(callRaiseEV, foldRaiseEV);
      if (shoveRaiseEV !== null && shoveRaiseEV > continuationEV + 1e-9) {
        continuation = 'raise';
        continuationEV = shoveRaiseEV;
      }
    }
    const ev = (fold * pot + (worseCall + tieCall / 2) * (pot + 2 * bet) + tieCall * tieAdjustment
      - call * bet + raise * continuationEV) / mass;
    const equity = shareMass / mass;
    const checkEV = equity * pot + ties / mass * tieAdjustment;
    return Object.freeze({total, matchedBet:bet, price, ev, delta:ev - checkEV, equity, checkEV,
      tieProbability:ties / mass, tieAwardBB:pot / 2 + tieAdjustment,
      baseline:Object.freeze(baseline), counts:Object.freeze(counts), priorOpportunities,
      fold:fold / mass, call:call / mass, raise:raise / mass, betterFold:betterFold / mass,
      worseCall:worseCall / mass, betterCall:betterCall / mass, tieCall:tieCall / mass,
      topWorseCalls:leadingCalls(worseGroups, mass), topBetterCalls:leadingCalls(betterGroups, mass),
      calledEquity:call > 0 ? (worseCall + tieCall / 2) / call : null,
      raiseTo, raisePrice, raiseEquity, raiseTieProbability:raise > 0 ? raiseTie / raise : null,
      foldRaiseEV, callRaiseEV, shoveTo, shoveRaiseEV,
      shovePrice, shoveCall:shoveRaiseEV !== null ? shoveCall / raise : null, continuation });
  }

  // Memoization excludes card deals, opponent settings, private traces and RNG.
  function evaluate(state, opponentId, totals, observedRaiseTo) {
    const opponent = state.seats[opponentId];
    const hero = state.seats[state.actor];
    const effectiveStack = Math.min(hero.stack, opponent.stack);
    const sizes = [...new Set(totals)].sort((a, b) => a - b);
    const events = state.events ?? [];
    const key = JSON.stringify([state.actor, hero.cards, opponentId, state.board, state.pot,
      state.seats.map(s => [s.id, s.position, s.inStreet, s.totalIn, s.stack, s.startStack, s.folded]),
      events.map(e => [e.street, e.seat, e.action, e.to, e.amount, e.pot, e.stack]), state.riverReads?.[opponentId], sizes, observedRaiseTo]);
    if (results.has(key)) return results.get(key);
    const range = rangeModel.infer(state, opponentId);
    const candidates = sizes.map(total => candidate(state, opponent, range, total, observedRaiseTo));
    const checkEV = candidates[0].checkEV;
    return remember(results, key, Object.freeze({model:'river-response-v1', opponentId, pot:state.pot,
      effectiveStack, equity:candidates[0].equity, checkEV, candidates:Object.freeze(candidates)}), 96);
  }

  function facingRaise(state, options) {
    if (state.street !== 'river' || !options.call) return null;
    const live = state.seats.filter(seat => !seat.folded);
    if (live.length !== 2) return null;
    const opponent = live.find(seat => seat.id !== state.actor);
    const events = state.events ?? [];
    const line = events.filter(e => e.street === 'river' && ['bet','raise','call','check','fold'].includes(e.action));
    if (line.length !== 3) return null;
    const [check, bet, raise] = line;
    if (check.seat !== opponent.id || check.action !== 'check' || bet.seat !== state.actor || bet.action !== 'bet'
        || raise.seat !== opponent.id || raise.action !== 'raise' || !(bet.amount > 0 && raise.to > bet.to)) return null;
    const seats = state.seats.map(seat => seat.folded ? publicSeat(seat) : {...publicSeat(seat),
      stack:seat.stack + seat.inStreet, totalIn:seat.totalIn - seat.inStreet, inStreet:0,
      ...(seat.id === state.actor ? {cards:seat.cards} : {})});
    const before = {actor:state.actor, street:state.street, board:state.board, riverReads:state.riverReads,
      seats, pot:bet.pot - bet.amount, currentBet:0, events:events.slice(0, events.indexOf(bet))};
    const [candidate] = evaluate(before, opponent.id, [bet.to], raise.to).candidates;
    let kind = candidate.continuation;
    if (!kind) return null;
    if (kind === 'raise' && (!options.raise || candidate.shoveTo < options.minTo || candidate.shoveTo > options.maxTo)) {
      kind = candidate.callRaiseEV >= candidate.foldRaiseEV ? 'call' : 'fold';
    }
    return {opponentId:opponent.id, candidate, action:{seat:state.actor, kind, ...(kind === 'raise' ? {total:candidate.shoveTo} : {})}};
  }

  globalThis.RiverResponse = Object.freeze({evaluate, facingRaise});
  if (typeof module === 'object' && module.exports) module.exports = globalThis.RiverResponse;
})();
