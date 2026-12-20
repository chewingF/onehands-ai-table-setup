(() => {
  'use strict';

  const {evaluate} = typeof module === 'object' && module.exports ?
    require('./postflop-hand.js') : globalThis.PostflopHand;
  const names = ['高牌','一对','两对','三条','顺子','同花','葫芦','四条','同花顺'];

  // At most 21 five-card combinations. Use the same comparison as showdown,
  // preferring the board itself if it already makes the best possible five.
  function bestFive(board, hole) {
    if (board.length < 3 || board.length > 5 || hole.length !== 2) return null;
    const cards = [...board, ...hole];
    const best = evaluate(cards);
    function choose(start, chosen) {
      if (chosen.length === 5) return evaluate(chosen).value === best.value ? chosen : null;
      for (let i = start; i <= cards.length - (5 - chosen.length); ++i) {
        const result = choose(i + 1, [...chosen, cards[i]]);
        if (result) return result;
      }
      return null;
    }
    return {name:names[best.category], cards:choose(0, [])};
  }

  globalThis.HandReadout = Object.freeze({bestFive});
  if (typeof module === 'object' && module.exports) module.exports = globalThis.HandReadout;
})();
