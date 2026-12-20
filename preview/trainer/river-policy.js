(() => {
  'use strict';

  const response = typeof module === 'object' && module.exports ? require('./river-response.js') : globalThis.RiverResponse;

  function choose(state, options, roll, profile, steps, isPolarBluff) {
    if (state.street !== 'river' || state.board.length !== 5) return null;
    const live = state.seats.filter(seat => !seat.folded);
    if (live.length !== 2) return null;
    const opponent = live.find(seat => seat.id !== state.actor);
    if (options.call) {
      const reply = response.facingRaise(state, options);
      if (!reply) return null;
      steps?.push({stage:'riverContinuation', opponentId:opponent.id, ...reply.candidate},
        {stage:'selection', reason:'river-check-raise-response'});
      return reply.action;
    }
    if (!options.check || !options.bet || !opponent.stack) return null;
    const line = (state.events ?? []).filter(e => e.street === 'river' &&
      ['check','bet','raise','call','fold'].includes(e.action));
    if (line.length !== 1 || line[0].action !== 'check' || line[0].seat !== opponent.id) return null;

    const cap = Math.min(options.maxTo, Math.max(options.minTo, opponent.stack));
    const fractions = [0.35, 0.55, 0.75];
    const escalation = profile.escalation ?? 0;
    if (escalation > 0) fractions.push(1.25);
    const sizes = fractions.map(f => Math.max(options.minTo, Math.min(cap, Math.round(state.pot * f * 2) / 2)));
    const model = response.evaluate(state, opponent.id, sizes);
    // Keep a style's overbet and bluff opportunities scarce. Within the
    // available sizes compare the modeled payoff against closing the action.
    let best = null;
    let rate = 0;
    for (const candidate of model.candidates) {
      const oversize = candidate.total > state.pot && candidate.total > sizes[2];
      const value = candidate.calledEquity > 0.5;
      const allowed = !oversize || (roll < escalation && (value || Boolean(isPolarBluff?.())));
      // One chip of predicted gain is the width of the marginal value mix.
      const valueRate = Math.min(1, Math.max(0, candidate.delta) * profile.aggression / 0.5);
      const betRate = value ? valueRate :
        candidate.betterFold > 0 ? Math.min(valueRate, 0.05 * profile.semiBluff) : 0;
      steps?.push({stage:'riverCandidate', ...candidate, value, allowed, betRate});
      if (allowed && roll < betRate && (!best || candidate.ev > best.ev)) {
        best = candidate;
        rate = betRate;
      }
    }
    steps?.push({stage:'riverComparison', model:model.model, opponentId:opponent.id, equity:model.equity,
      checkEV:model.checkEV, chipBB:0.5, aggression:profile.aggression, semiBluff:profile.semiBluff,
      escalation, bestTotal:best?.total ?? 0, bestDelta:best?.delta ?? 0, rate, roll},
      {stage:'selection', reason:best ? 'river-bet-response-ev' : 'river-check-response-ev'});
    return best ? {seat:state.actor, kind:'bet', total:best.total} : {seat:state.actor, kind:'check'};
  }

  globalThis.RiverPolicy = Object.freeze({choose});
  if (typeof module === 'object' && module.exports) module.exports = globalThis.RiverPolicy;
})();
