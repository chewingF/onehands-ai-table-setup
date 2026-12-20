(() => {
  'use strict';

  // Public cue only. Private expression offsets are separately filtered
  // by PlayerMind. Never forward a seat, event or hand to the renderer.
  const actions = new Set(['deal','fold','check','call','bet','raise']);
  function observe(state, history, id, result) {
    const seat = state.seats[id];
    const street = ['preflop','flop','turn','river'].includes(state.street)
      ? state.street : ['preflop',null,null,'flop','turn','river'][state.board.length];
    let last, pressure = 0, prior = 0;
    for (let i = (history?.length ?? 0)-1; i >= 0; i--) {
      const event = history[i];
      if (event.street !== street) break;
      if (last && ['sb','bb','bet','raise','call'].includes(event.action) && Number.isFinite(event.to)) {
        prior = Math.max(prior,event.to);
      }
      if (!actions.has(event.action)) continue;
      last ??= event;
      if (event.action === 'bet' || event.action === 'raise') pressure++;
    }
    let verdict = null;
    if (state.phase === 'result') {
      if (state.outcome) verdict = state.outcome.winners.includes(id) ? 'won' : 'lost';
      else if (['won','split','lost'].includes(result)) verdict = result;
    }
    // On a raise, subtract the amount that merely matched the previous
    // price. The recorded pot already includes the new money.
    const aggression = last?.action==='bet' || last?.action==='raise';
    const increment = aggression ? last.to-prior : 0;
    const afterCall = aggression ? last.pot-increment : 0;
    const sizing = increment>0 && afterCall>0 && Number.isFinite(increment/afterCall) ? increment/afterCall : 0;
    return Object.freeze({
      street, pressure, event:last?.action ?? null, own:last?.seat === id,
      source:aggression && Number.isInteger(last.seat) ? last.seat : null, sizing,
      turn:state.actor === id, out:!!seat.sittingOut, folded:!!seat.folded,
      allIn:!!seat.allIn, verdict
    });
  }

  // A response to public table events, independent of any player's policy.
  // A brief reaction can resolve into a different, longer held expression.
  function decide(s) {
    if (s.out) return {kind:'calm', intensity:0};
    if (s.folded) return s.own && s.event === 'fold'
      ? {kind:'disappointed', intensity:.58} : {kind:'calm', intensity:0};
    if (s.verdict) return s.verdict === 'lost'
      ? {kind:'disappointed', intensity:.93}
      : {kind:'relief', intensity:s.verdict === 'split' ? .56 : .96};
    const rest = s.turn ? 'focus' : s.allIn ? 'curious' : 'calm';
    if (s.event === 'raise' || s.event === 'bet') {
      if (s.own) return {kind:'resolve', intensity:.86};
      const intensity = (.32 + .08*Math.min(3,s.pressure) + .4*Math.min(1.25,s.sizing||0))*(s.turn ? 1 : .8);
      return {kind:'surprise', intensity:Math.min(.98,intensity), rest};
    }
    if (s.event === 'deal') {
      return {kind:'curious', intensity:s.street === 'river' ? .88 : .68, rest};
    }
    if (s.turn) return {kind:'focus', intensity:Math.min(.93,.77 + .08*s.pressure), rest};
    if (s.own && s.event === 'check') return {kind:'curious', intensity:.53};
    if (s.own && s.event === 'call') return {kind:'resolve', intensity:.59, rest};
    return {kind:rest, intensity:s.allIn ? .55 : .12, rest};
  }

  // The second face-down card arrives at different times around the table.
  function peek(turn) {
    return Object.freeze({street:'preflop',pressure:0,event:'deal',own:true,turn,source:null,sizing:0,
      out:false,folded:false,allIn:false,verdict:null});
  }

  const api = Object.freeze({observe, peek, decide});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.PlayerMood = api;
})();
