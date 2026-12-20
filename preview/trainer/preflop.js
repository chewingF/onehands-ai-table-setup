(() => {
  'use strict';

  const ranges = typeof module === 'object' && module.exports ? require('./preflop-ranges.js') : globalThis.PreflopRanges;
  const styles = typeof module === 'object' && module.exports ? require('./opponent-styles.js') : globalThis.OpponentStyles;
  const rangeEquity = typeof module === 'object' && module.exports ? require('./range-equity.js') : globalThis.RangeEquity;
  const valueRange = typeof module === 'object' && module.exports ? require('./value-range.js') : globalThis.ValueRange;
  const postflopOrder = [...ranges.positionsFor(9).slice(1), 'BTN'];

  function bettingHistory(s) {
    let currentBet = 1;
    let minRaise = 1;
    let fullRaises = 0;
    let callers = 0;
    let raiser = null;
    let actedAsRaiser = false;
    for (const event of s.events) {
      if (event.action === 'call') callers++;
      if (event.action !== 'raise') continue;
      const increase = event.to - currentBet;
      // An incomplete all-in changes the price without turning a prior open into a full three-bet.
      if (increase >= minRaise) {
        fullRaises++;
        minRaise = increase;
        raiser = s.seats[event.seat].position;
      } else if (raiser === null) {
        raiser = s.seats[event.seat].position;
      }
      currentBet = event.to;
      callers = 0;
      if (event.seat === s.actor) actedAsRaiser = true;
    }
    const raises = raiser === null ? 0 : Math.max(1, fullRaises);
    return { raises, fullRaises, callers, raiser, actedAsRaiser, minRaise };
  }

  // A fractional range shift mixes the hand classes at the edge of the chart.
  function rangeChance(tier, limit, atLimit) {
    return Math.max(0, Math.min(1, (limit - tier) + atLimit));
  }

  function neutralReraiseChance(tier, raiseLimit) {
    return tier === 1 ? 1 : rangeChance(tier, raiseLimit, 0.7);
  }

  function coldCallSqueezeRisk(s, player, history, raiseLimit, steps) {
    if (history.raises !== 1 || player.actedAt !== null) {
      steps?.push({stage:'squeeze-risk', reason:'not-first-response-to-open', risk:0});
      return 0;
    }
    const fullRaiseTo = s.currentBet + history.minRaise;
    if (player.inStreet + player.stack < fullRaiseTo) {
      steps?.push({stage:'squeeze-risk', reason:'cannot-match-full-raise', fullRaiseTo, risk:0});
      return 0;
    }
    const behind = s.seats.filter(seat => seat !== player && !seat.folded && seat.actedAt === null &&
      seat.inStreet + seat.stack >= fullRaiseTo).length;
    if (!behind) {
      steps?.push({stage:'squeeze-risk', reason:'no-full-raise-behind', fullRaiseTo, behind, risk:0});
      return 0;
    }
    // Approximate the first squeeze with the neutral chart over uniform,
    // independent holdings. Unseen opponents' profile settings remain private.
    const combinations = ranges.combinationsByTier.reduce((total, count, tier) =>
      total + count * neutralReraiseChance(tier, raiseLimit), 0);
    const risk = 1 - (1 - combinations / 1326) ** behind;
    steps?.push({stage:'squeeze-risk', reason:'neutral-reraise-range', fullRaiseTo, behind, combinations, risk});
    return risk;
  }

  function unopenedPot(hand, position, limpers, profile, steps) {
    const blind = position === 'SB' || position === 'BB';
    const chartOpenLimit = ranges.openThrough[position];
    const limperPenalty = Math.min(limpers, 3);
    const cutoff = chartOpenLimit - limperPenalty + profile.openOffset;
    const openChance = rangeChance(hand.tier, cutoff, 0.75);
    // Passive players can limp playable hands. Premium hands still enter with a raise.
    const raiseChance = hand.tier <= 3 ? openChance : Math.min(1, openChance * profile.aggression);
    const callCutoff = cutoff + (profile.limpOffset ?? 0);
    let playChance = Math.max(rangeChance(hand.tier, callCutoff, 0.75), raiseChance);
    let overlimpChance = null;
    if (limpers && (hand.key.length === 2 || hand.key.endsWith('s'))) {
      // A pocket pair or suited hand can take a cheap flop behind limpers.
      overlimpChance = 0.65 * rangeChance(hand.tier, callCutoff + 2, 1);
      playChance = Math.max(playChance, overlimpChance);
    }
    const raiseTo = limpers ? 3 + limpers + Number(blind) : (blind ? 3 : 2.5);
    steps?.push({stage:'opening-range', chartPosition:position, chartOpenLimit, limperPenalty,
      openLimit:cutoff, callLimit:callCutoff, openChance, raiseChance, playChance, overlimpChance, raiseTo});
    return { raiseChance, playChance, raiseTo };
  }

  function raisedPot(s, player, options, hand, history, profile, steps) {
    const { raises, callers, raiser, actedAsRaiser } = history;
    const chart = raises === 1 ? ranges.versusOpen : raises === 2 ? ranges.versusThreeBet : ranges.versusFourBet;
    const chartPosition = ranges.chartPosition(raiser, s.seats);
    const { raiseThrough, callThrough } = chart[chartPosition];
    const inPosition = postflopOrder.indexOf(player.position) > postflopOrder.indexOf(raiser);
    const matchedTo = player.inStreet + options.callAmount;
    // Exclude chips above this player's stack from the pots they could win by calling.
    const contestablePot = s.seats.reduce((pot, seat) => pot + Math.min(seat.inStreet, matchedTo), 0);
    const price = options.callAmount / (contestablePot + options.callAmount);
    const normalSize = raises === 1 ? 3 : raises === 2 ? 10 : 24;
    const sizePenalty = Math.max(0, Math.floor(Math.log2(matchedTo / normalSize)));
    let callLimit = callThrough;
    if (raises === 1 && player.position === 'BB') callLimit += 2;
    if (raises === 1 && player.position === 'SB') callLimit--;
    if (raises >= 2 && !actedAsRaiser) callLimit -= 2;
    // Extra callers improve the price, but squeezes and large bets demand stronger hands.
    callLimit = Math.max(2, callLimit - sizePenalty * 2 + profile.defendOffset);
    if (price < 0.22) callLimit++;
    if (price < 0.10) callLimit = 12;
    const raiseLimit = Math.max(1, raiseThrough - sizePenalty);
    const baseRaiseChance = neutralReraiseChance(hand.tier, raiseLimit);
    let raiseChance = baseRaiseChance;
    if (hand.tier > 2) {
      // An aggressive player sometimes reraises from the next tier outside the value range.
      const raiseAggression = profile.raiseAggression ?? profile.aggression;
      raiseChance = hand.tier === raiseLimit + 1 ? 0.3 * Math.max(0, raiseAggression - 1)
        : Math.min(1, raiseChance * raiseAggression);
    }
    const playChance = hand.tier <= raiseLimit ? 1 : Math.max(raiseChance, rangeChance(hand.tier, callLimit, 0.75));
    const multiplier = raises === 1 ? (inPosition ? 3 : 4) : (inPosition ? 2.25 : 2.5);
    const raiseTo = s.currentBet * (multiplier + callers);
    steps?.push({stage:'defence-range', chartPosition, inPosition, matchedTo, contestablePot, price,
      raiseThrough, callThrough, normalSize, sizePenalty, callLimit, raiseLimit, baseRaiseChance,
      raiseChance, playChance, multiplier, raiseTo});
    return { raiseChance, playChance, raiseTo, price, raiseLimit };
  }

  function choose(s, options, roll, profile = styles.neutral, steps) {
    const player = s.seats[s.actor];
    const hand = ranges.classify(player.cards);
    const history = bettingHistory(s);
    steps?.push({stage:'starting-hand', position:player.position, handClass:hand.key, tier:hand.tier});
    steps?.push({stage:'betting-history', ...history});
    if (player.position === 'SB' && !history.raises && !history.callers && options.call && !options.raise) {
      // Folded to the blinds with at most 1 BB effective: 0.5 BB buys a heads-up showdown.
      steps?.push({stage:'selection', reason:'short-blind-showdown'});
      return { seat: player.id, kind: 'call' };
    }
    const plan = history.raises ? raisedPot(s, player, options, hand, history, profile, steps)
      : unopenedPot(hand, ranges.chartPosition(player.position, s.seats), history.callers, profile, steps);
    if (options.raise && plan.raiseChance > 0) {
      const opponents = s.seats.filter(seat => seat.id !== player.id && !seat.folded);
      const coveredTo = Math.max(...opponents.map(seat => seat.inStreet + seat.stack));
      const cap = Math.min(options.maxTo, Math.max(options.minTo, coveredTo));
      const proposed = plan.raiseTo >= cap / 2 ? cap : Math.round(plan.raiseTo * 2) / 2;
      const total = Math.max(options.minTo, Math.min(cap, proposed));
      let raiseChance = plan.raiseChance;
      if (hand.tier > 1 && (history.callers || history.raises) &&
          (!history.raises || hand.tier <= plan.raiseLimit)) {
        // Size the value component against people who voluntarily entered.
        // An unopened chart and the extra tier of reraising bluffs serve
        // different purposes and keep their own thresholds.
        const invested = new Set(s.events.filter(event => event.action === 'call' || event.action === 'raise')
          .map(event => event.seat));
        const read = valueRange.assess(s, opponents.filter(seat => invested.has(seat.id)), total, 'raise');
        raiseChance = valueRange.adjustRate(raiseChance, read.multiplier);
        steps?.push(read);
      }
      steps?.push({stage:'raise-decision', roll, chartChance:plan.raiseChance, raiseChance});
      if (roll < raiseChance) {
        steps?.push({stage:'raise-size', coveredTo, cap, proposed, total});
        steps?.push({stage:'selection', reason:'raise-threshold'});
        return { seat: player.id, kind: 'raise', total };
      }
    }
    if (options.check) {
      steps?.push({stage:'selection', reason:'free-check'});
      return { seat: player.id, kind: 'check' };
    }
    if (history.raises) {
      const equity = rangeEquity.forCall(s, options.callAmount);
      const closesBetting = options.callAmount === player.stack ||
        s.seats.every(seat => seat === player || seat.folded || seat.stack === 0);
      // In a live pot the position/defence chart distinguishes hands that can
      // realize their showdown equity from marginal hands facing further bets.
      const realization = closesBetting ? 1 : 0.60 + 0.28 * plan.playChance;
      // Flatting below the value reraise range may lose access to the flop.
      const squeezeRisk = !closesBetting && hand.tier > plan.raiseLimit
        ? coldCallSqueezeRisk(s, player, history, plan.raiseLimit, steps) : 0;
      const margin = equity * realization * (1 - squeezeRisk) + profile.callPriceOffset - plan.price;
      const callChance = Math.max(0, Math.min(1, 0.5 + margin / 0.15));
      const kind = roll < callChance ? 'call' : 'fold';
      steps?.push({stage:'call-equity', equity, price:plan.price, closesBetting, realization,
        squeezeRisk, callPriceOffset:profile.callPriceOffset, margin, callChance});
      steps?.push({stage:'selection', reason:kind === 'call' ? 'range-equity-call' : 'range-equity-fold'});
      return { seat: player.id, kind };
    }
    const kind = roll < plan.playChance ? 'call' : 'fold';
    steps?.push({stage:'selection', reason:kind === 'call' ? 'opening-play-threshold' : 'below-opening-threshold'});
    return { seat: player.id, kind };
  }

  globalThis.Preflop = Object.freeze({ revision:2, choose });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.Preflop;
})();
