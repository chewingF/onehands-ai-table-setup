(() => {
  'use strict';

  const handReader = typeof module === 'object' && module.exports ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const rangeEquity = typeof module === 'object' && module.exports ? require('./range-equity.js') : globalThis.RangeEquity;
  const valueRange = typeof module === 'object' && module.exports ? require('./value-range.js') : globalThis.ValueRange;
  const riverPolicy = typeof module === 'object' && module.exports ? require('./river-policy.js') : globalThis.RiverPolicy;
  const styles = typeof module === 'object' && module.exports ? require('./opponent-styles.js') : globalThis.OpponentStyles;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const overbetFraction = 1.25;

  // Heuristic scores for bet frequency and sizing. Calls use showdown equity.
  const madeHands = {
    highCard:      { strength: 0.05, bet: 0.05 },
    board:         { strength: 0.06, bet: 0.03 },
    underpair:     { strength: 0.14, bet: 0.12 },
    bottomPair:    { strength: 0.16, bet: 0.18 },
    middlePair:    { strength: 0.22, bet: 0.28 },
    topPair:       { strength: 0.30, bet: 0.50 },
    overpair:      { strength: 0.38, bet: 0.63 },
    twoPair:       { strength: 0.47, bet: 0.72 },
    trips:         { strength: 0.53, bet: 0.78 },
    straight:      { strength: 0.57, bet: 0.83 },
    flush:         { strength: 0.60, bet: 0.86 },
    fullHouse:     { strength: 0.65, bet: 0.91 },
    quads:         { strength: 0.75, bet: 0.95 },
    straightFlush: { strength: 0.80, bet: 0.97 }
  };

  function madeStrength(hand) {
    if (hand.nutQuadKicker) return madeHands.quads.strength;
    if (hand.boardCategory === 7 && hand.kicker) return 0.10 + hand.kicker * 0.018;
    let strength = madeHands[hand.made].strength;
    if (hand.made === 'topPair' || hand.made === 'middlePair' || hand.made === 'bottomPair') {
      strength += (hand.kicker - 8) * 0.006;
    }
    if (hand.made === 'highCard' || hand.made === 'board') {
      strength += Math.max(0, hand.kicker - 10) * 0.012;
      // Everyone may have a straight or better. A call can still earn a split.
      if (hand.playsBoard && hand.boardCategory >= 4) strength = 0.22;
    }
    if (hand.fourFlush && hand.category < 5) strength -= 0.10;
    if (hand.fourStraight && hand.category < 4) strength -= 0.06;
    if (hand.fourFlush && hand.made === 'flush') strength -= (14 - hand.flushRank) * 0.013;
    return Math.max(0.02, strength);
  }

  function drawCredit(hand, boardLength, guaranteedRunout) {
    if (!hand.drawOuts) return 0;
    const unseen = 50 - boardLength;
    const next = hand.drawOuts / unseen;
    let credit = next;
    if (boardLength === 3) {
      // Calling a live flop bet buys one card. Credit part of the second chance
      // unless a call guarantees a showdown with no further investment.
      const second = (1 - next) * hand.drawOuts / (unseen - 1);
      credit += second * (guaranteedRunout ? 1 : 0.4);
    }
    // Some completions lose to a higher flush, a full house or a redraw.
    if (hand.flushOuts && !hand.nutFlushDraw) credit *= 0.88;
    if (hand.boardCategory >= 1 && hand.boardCategory <= 3) credit *= 0.84;
    return credit;
  }

  function situation(s, player, opponents, callAmount, potAfterCall) {
    const funded = opponents.filter(seat => seat.stack > 0);
    const afterDealer = id => (id - s.dealer + s.seats.length - 1) % s.seats.length;
    const inPosition = funded.every(seat => afterDealer(seat.id) < afterDealer(player.id));
    const pending = funded.filter(seat => seat.actedAt === null || seat.inStreet < s.currentBet).length;
    const matched = player.inStreet + callAmount;
    // Each opponent has their own stack behind after matching. Folded and all-in
    // seats can add to the pot, but cannot put more money into it.
    const room = Math.max(0, ...funded.map(seat =>
      Math.min(player.stack - callAmount, seat.stack - Math.max(0, matched - seat.inStreet))));
    const spr = room / potAfterCall;
    return {inPosition, pending, spr, leverage:clamp((spr - 1) / 3, 0, 1),
      liveOpponent:opponents.length === 1 ? funded[0] : undefined};
  }

  function riverBluffCandidate(hole, board, hand, steps) {
    if (board.length !== 5 || (hand.made !== 'highCard' && (!hand.playsBoard || hand.boardCategory !== 0))) return false;
    const missed = handReader.analyze(hole, board.slice(0, 4));
    if (missed.drawOuts >= 8) {
      steps?.push({ stage: 'riverBluffCandidate', missedOuts: missed.drawOuts, source: 'missed-draw' });
      return true;
    }
    const highSuitBlocker = hole.some(card => board.filter(publicCard => publicCard[1] === card[1]).length >= 3 &&
      [...'AKQ'].find(rank => !board.includes(rank + card[1])) === card[0]);
    steps?.push({ stage: 'riverBluffCandidate', missedOuts: missed.drawOuts, highSuitBlocker });
    return highSuitBlocker;
  }

  function polarHand(s, player, hand, made, context, equity, steps) {
    // Split-pot pressure and light multiway raises need different range estimates.
    if (!context.liveOpponent || context.spr < overbetFraction) {
      steps?.push({ stage: 'polar', role: null, liveHeadsUp: Boolean(context.liveOpponent), minimumSpr: overbetFraction });
      return null;
    }
    const value = made >= 0.42;
    const bluff = riverBluffCandidate(player.cards, s.board, hand, steps);
    if (!value && !bluff) {
      steps?.push({ stage: 'polar', role: null, valueCandidate: value, bluffCandidate: bluff });
      return null;
    }
    const share = equity ?? rangeEquity.againstOpponent(s, context.liveOpponent.id);
    const role = value && share >= 0.80 ? 'value' : bluff && share <= 0.28 ? 'bluff' : null;
    steps?.push({ stage: 'polar', role, valueCandidate: value, bluffCandidate: bluff, equity: share,
      equitySource: equity === undefined ? 'opponent-range' : 'call-estimate', valueCutoff: 0.80, bluffCutoff: 0.28 });
    return role;
  }

  function wager(s, options, player, opponents, potAfterCall, fraction, steps) {
    const target = s.currentBet + fraction * potAfterCall;
    const coveredTo = Math.max(...opponents.map(seat => seat.inStreet + seat.stack));
    const cap = Math.min(options.maxTo, Math.max(options.minTo, coveredTo));
    const roundedTo = Math.round(target * 2) / 2;
    const total = clamp(roundedTo, options.minTo, cap);
    steps?.push({ stage: 'wager', fraction, targetTo: target, roundedTo, coveredTo, capTo: cap, total });
    return { seat: player.id, kind: options.bet ? 'bet' : 'raise', total };
  }

  function allInAggressionMultiplier(s, options, player, opponents, potAfterCall, steps) {
    const allIn = opponents.filter(seat => seat.stack === 0);
    if (allIn.length === 0) return 1;
    const baseline = 0.35;
    const funded = opponents.filter(seat => seat.stack > 0);
    if (s.board.length !== 5 || !options.bet || funded.length !== 1) {
      steps?.push({ stage: 'sidePot', allIn: allIn.length, funded: funded.length, factor: baseline });
      return baseline;
    }

    // A fold wins only the matched layers above the deepest all-in opponent.
    const protectedLevel = Math.max(...allIn.map(seat => seat.totalIn));
    const matchedLevel = Math.min(player.totalIn, funded[0].totalIn);
    const sidePot = s.seats.reduce((sum, seat) =>
      sum + Math.max(0, Math.min(seat.totalIn, matchedLevel) - protectedLevel), 0);
    const factor = baseline + (1 - baseline) * sidePot / potAfterCall;
    steps?.push({ stage: 'sidePot', allIn: allIn.length, funded: funded.length, protectedLevel, matchedLevel, sidePot, factor });
    return factor;
  }

  function riverEquityWhenCalled(s, opponent, amount) {
    // Use the range model's relative likelihood of a call at this price.
    // This conditions on a call without estimating the chance of one.
    const { actor, board, seats, street } = s;
    const betPot = s.pot + amount;
    const pot = betPot + amount;
    const events = [
      ...(s.events ?? []),
      { seat:actor, street, action:'bet', amount, to:amount, pot:betPot },
      { seat:opponent.id, street, action:'call', amount, to:amount, pot }
    ];
    return rangeEquity.againstOpponent({ actor, board, seats, street, currentBet:amount, pot, events }, opponent.id);
  }

  function selected(action, reason, steps) {
    steps?.push({ stage: 'selection', reason });
    return action;
  }

  function choose(s, options, roll, profile = styles.neutral, steps) {
    const player = s.seats[s.actor];
    const hand = handReader.analyze(player.cards, s.board);
    steps?.push({ stage: 'hand', made: hand.made, kicker: hand.kicker, category: hand.category,
      boardCategory: hand.boardCategory, playsBoard: hand.playsBoard, fourFlush: hand.fourFlush,
      fourStraight: hand.fourStraight, flushRank: hand.flushRank, lockedChop: hand.lockedChop,
      nutQuadKicker: hand.nutQuadKicker });
    if (hand.lockedChop) return selected({ seat: player.id, kind: options.check ? 'check' : 'call' }, 'locked-chop', steps);
    const riverAction = riverPolicy.choose(s, options, roll, profile, steps,
      () => riverBluffCandidate(player.cards, s.board, hand, steps));
    if (riverAction) return riverAction;
    const opponents = s.seats.filter(seat => !seat.folded && seat.id !== player.id);
    const guaranteedRunout = options.callAmount === player.stack || opponents.every(seat => seat.stack === 0);
    const draw = drawCredit(hand, s.board.length, guaranteedRunout);
    const made = madeStrength(hand);
    // Count each contribution only to the level this player can match, so a side
    // pot above a short stack cannot subsidize its call.
    const callLevel = player.totalIn + options.callAmount;
    const pot = s.seats.reduce((sum, seat) => sum + Math.min(callLevel, seat.totalIn), 0);
    const potAfterCall = pot + options.callAmount;
    const context = profile.escalation === undefined ? null : situation(s, player, opponents, options.callAmount, potAfterCall);
    steps?.push({ stage: 'situation', madeStrength: made, drawCredit: draw, drawOuts: hand.drawOuts,
      straightOuts: hand.straightOuts, flushOuts: hand.flushOuts, nutFlushDraw: hand.nutFlushDraw,
      guaranteedRunout, opponents: opponents.length, potAfterCall,
      inPosition: context?.inPosition ?? null, pending: context?.pending ?? null,
      spr: context?.spr ?? null, leverage: context?.leverage ?? null });
    const extraOpponents = opponents.length - 1;
    const raisePressure = Math.min(2, Math.max(0, s.raises - 1));
    let continueRate = 1;
    let equity;
    if (options.call && !hand.nutQuadKicker) {
      equity = rangeEquity.forCall(s, options.callAmount);
      const price = options.callAmount / potAfterCall;
      // A live flop or turn call may face another bet before showdown. Apply a
      // realization discount only while further investment is possible.
      const discount = context ? clamp((context.inPosition ? 0.09 : 0.13) + Math.min(context.pending, 2) * 0.025 +
        context.leverage * 0.025 - (context.spr < 1 ? 0.025 : 0), 0.05, 0.20) : 0.12;
      const realization = guaranteedRunout ? 1 : 1 - (5 - s.board.length) * discount;
      let realizedEquity = equity * realization;
      let topPairRelief = 0;
      if (context && s.board.length === 3 && s.raises === 1 && opponents.length === 1 &&
          hand.made === 'topPair' && price <= 1 / 3) {
        // A made top pair can often reach showdown after calling once heads-up.
        // Reduce the future-street penalty only when raw equity leaves room to call.
        topPairRelief = Math.min((equity - realizedEquity) / 2, Math.max(0, equity - price));
        realizedEquity += topPairRelief;
      }
      const margin = realizedEquity + profile.callPriceOffset - price;
      continueRate = clamp(0.5 + margin / 0.15, 0, 1);
      steps?.push({ stage: 'callEquity', equity, price, discount, realization, topPairRelief, realizedEquity,
        callPriceOffset: profile.callPriceOffset, margin, continueRate });
    }
    const polar = context && profile.escalation > 0 && (options.bet || options.raise)
      ? polarHand(s, player, hand, made, context, equity, steps) : null;
    if (polar && options.check && !context.inPosition && context.pending) {
      // Seeded sampling lets a strong out-of-position hand take the first leg
      // of a check-raise while keeping its ordinary betting strategy available.
      const trap = profile.escalation * (polar === 'value' ? 0.30 : 0.15);
      const hit = roll < trap;
      const nextRoll = hit ? null : (roll - trap) / (1 - trap);
      steps?.push({ stage: 'checkTrap', rate: trap, roll, hit, nextRoll });
      if (hit) return selected({ seat: player.id, kind: 'check' }, 'check-trap', steps);
      roll = nextRoll;
    }
    if (polar && options.raise && !context.inPosition && s.raises === 1 &&
        (s.events ?? []).findLast(event => event.street === s.street && event.seat === player.id)?.action === 'check') {
      const pressure = options.callAmount / potAfterCall;
      const checkRaise = profile.escalation * (polar === 'value' ? 0.40 : pressure <= 0.27 ? 0.10 : 0);
      const hit = roll < checkRaise;
      const nextRoll = hit ? null : (roll - checkRaise) / (1 - checkRaise);
      steps?.push({ stage: 'checkRaise', rate: checkRaise, price: pressure, roll, hit, nextRoll });
      if (hit) {
        return selected(wager(s, options, player, opponents, potAfterCall, overbetFraction, steps), 'check-raise', steps);
      }
      roll = nextRoll;
    }
    if (options.call && !hand.nutQuadKicker) {
      const fold = roll >= continueRate;
      steps?.push({ stage: 'continueGate', roll, continueRate, fold });
      if (fold) return selected({ seat: player.id, kind: 'fold' }, 'continue-rate', steps);
    }

    const potControl = context && s.board.length < 5 && made >= 0.14 && made < 0.42 && hand.drawOuts < 8
      ? context.leverage * (context.inPosition ? 0.23 : 0.38) : 0;
    const fraction = made >= 0.42 ? 0.75 :
      potControl < 0.18 && (made >= 0.25 || hand.drawOuts >= 8) ? 0.55 : 0.35;
    const valueBet = clamp(madeHands[hand.made].bet + (made - madeHands[hand.made].strength), 0, 1);
    const valueRaise = Math.max(0, (made - 0.31) * 1.6);
    const value = options.check ? valueBet : valueRaise;
    let rangeFactor = 1;
    if ((options.bet || options.raise) && value > 0 && hand.made !== 'highCard' && !hand.playsBoard &&
        Number.isFinite(options.minTo) && Number.isFinite(options.maxTo)) {
      const candidate = wager(s, options, player, opponents, potAfterCall, fraction);
      const read = valueRange.assess(s, opponents, candidate.total, candidate.kind);
      rangeFactor = read.multiplier;
      steps?.push(read);
    }
    const semiBluff = draw * (options.check ? 1.1 : 0.6);
    const multiplier = options.check ? profile.aggression : profile.raiseAggression ?? profile.aggression;
    const baseAggression = value * multiplier + semiBluff * profile.semiBluff;
    let aggression = baseAggression;
    aggression /= 1 + 0.30 * extraOpponents + 0.65 * raisePressure;
    if (options.raise) aggression *= continueRate;
    if (made < 0.25) aggression *= allInAggressionMultiplier(s, options, player, opponents, potAfterCall, steps);
    aggression *= 1 - potControl;
    const priorRate = clamp(aggression, 0, 1);
    const valueFraction = baseAggression > 0 ? value * multiplier / baseAggression : 0;
    const oddsMultiplier = 1 + (rangeFactor - 1) * valueFraction;
    aggression = valueRange.adjustRate(priorRate, oddsMultiplier);
    steps?.push({ stage: 'aggression', valueKind: options.check ? 'bet' : 'raise',
      value, rangeFactor, valueMultiplier: multiplier, valueFraction, priorRate, oddsMultiplier,
      semiBluff, semiBluffMultiplier: profile.semiBluff, extraOpponents, raisePressure,
      appliedContinueRate: options.raise ? continueRate : null, potControl, rate: aggression, roll });
    if ((options.bet || options.raise) && roll < aggression) {
      if (polar) {
        const oversizeRate = Math.min(aggression, 1) * profile.escalation * (polar === 'value' ? 0.50 : 0.35);
        const oversize = roll < oversizeRate;
        steps?.push({ stage: 'overbetGate', role: polar, roll, rate: oversizeRate, hit: oversize });
        if (oversize) {
          const large = wager(s, options, player, opponents, potAfterCall, overbetFraction, steps);
          const valueBetInPosition = polar === 'value' && s.board.length === 5 && options.bet && context.inPosition;
          if (!valueBetInPosition) return selected(large, 'overbet', steps);
          const calledEquity = riverEquityWhenCalled(s, context.liveOpponent, large.total - player.inStreet);
          const approved = calledEquity > 0.5;
          steps?.push({ stage: 'riverOverbetValue', calledEquity, cutoff: 0.5, approved });
          if (approved) return selected(large, 'overbet', steps);
        }
      }
      return selected(wager(s, options, player, opponents, potAfterCall, fraction, steps), 'regular-wager', steps);
    }
    return selected({ seat: player.id, kind: options.check ? 'check' : 'call' },
      options.check ? 'check-instead-of-wager' : hand.nutQuadKicker ? 'nut-quad-kicker' : 'call-after-continue', steps);
  }

  globalThis.Postflop = Object.freeze({ choose, revision: 2 });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.Postflop;
})();
