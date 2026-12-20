(() => {
  'use strict';

  const ranks = 'AKQJT98765432';
  const pairModes = Object.freeze(['all', 'pairs', 'nonpairs']);
  const suitModes = Object.freeze(['all', 'suited', 'offsuit']);
  const order = [...ranks];
  const grid = order.flatMap((rank, row) => order.map((other, column) => {
    if (row === column) return {key:rank + other, ranks:[rank], mode:'pairs'};
    if (row < column) return {key:rank + other + 's', ranks:[rank, other], mode:'suited'};
    return {key:other + rank + 'o', ranks:[rank, other], mode:'offsuit'};
  }));
  const byKey = new Map(grid.map(cell => [cell.key, cell]));

  function expandSelection(selectedRanks, pairMode = 'all', suitMode = 'all', lockedRank = null) {
    const chosen = new Set(selectedRanks);
    if (![...chosen].every(rank => order.includes(rank))) throw new RangeError('请选择有效的起手牌点数');
    if (!pairModes.includes(pairMode) || !suitModes.includes(suitMode)) throw new RangeError('请选择有效的起手牌类型');
    if (lockedRank !== null && !chosen.has(lockedRank)) throw new RangeError('锁定点数必须在已选点数内');
    return grid.filter(cell => {
      if (!cell.ranks.every(rank => chosen.has(rank))) return false;
      if (lockedRank !== null && !cell.ranks.includes(lockedRank)) return false;
      if (cell.mode === 'pairs') return pairMode !== 'nonpairs';
      return pairMode !== 'pairs' && (suitMode === 'all' || cell.mode === suitMode);
    }).map(cell => cell.key);
  }

  function recognizeSelection(keys) {
    if (!keys || typeof keys === 'string' || typeof keys[Symbol.iterator] !== 'function') return null;
    const wanted = new Set(keys);
    const found = new Set();
    for (const key of wanted) {
      const cell = byKey.get(key);
      if (!cell) return null;
      for (const rank of cell.ranks) found.add(rank);
    }
    const selectedRanks = order.filter(rank => found.has(rank));
    for (const pairMode of pairModes) {
      for (const suitMode of suitModes) {
        const expanded = expandSelection(selectedRanks, pairMode, suitMode);
        if (expanded.length === wanted.size && expanded.every(key => wanted.has(key)))
          return {ranks:selectedRanks, pairMode, suitMode};
      }
    }
    return null;
  }

  globalThis.ScenarioHandRange = Object.freeze({ranks, pairModes, suitModes, expandSelection, recognizeSelection});
  if (typeof module === 'object' && module.exports) module.exports = globalThis.ScenarioHandRange;
})();
