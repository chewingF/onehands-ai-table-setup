(() => {
  'use strict';

  // Fixed river studio takes. Only the committed bet and its selected
  // branch survive here. The accompanying test runs the real policy.
  function take(cards,value,betterFold) {
    const steps = Object.freeze([
      Object.freeze({stage:'riverCandidate',total:9,allowed:true,value,betterFold}),
      Object.freeze({stage:'riverComparison',bestTotal:9}),
      Object.freeze({stage:'selection',reason:'river-bet-response-ev'})
    ]);
    // In the studio the river starts at event zero with the BB's check.
    const trace = Object.freeze({seq:1,seat:1,policy:'postflop',revision:3,steps});
    return Object.freeze({cards:Object.freeze(cards),trace});
  }
  const fixture = Object.freeze({
    board:Object.freeze(['Kh','7h','4h','9s','2d']), style:'灰鸮',
    pot:12, bet:9, raise:39, stack:94,
    nuts:take(['Ah','Qh'],true,0),
    bluff:take(['Ah','Jd'],false,.28463484232268604)
  });
  if (typeof module==='object' && module.exports) module.exports=fixture;
  else globalThis.PlayerMindFixture=fixture;
})();
