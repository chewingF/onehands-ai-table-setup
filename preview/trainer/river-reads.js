(() => {
  'use strict';

  function bucket(fraction, canRaise) {
    const size = fraction <= 0.4 ? 'small' : fraction <= 0.8 ? 'medium' : 'large';
    return size + (canRaise ? 'Open' : 'Capped');
  }

  function at(reads, seat, fraction, canRaise) {
    const counts = reads?.[seat]?.[bucket(fraction, canRaise)] ?? [0, 0, 0];
    const [fold, call, raise] = counts;
    return {fold, call, raise, opportunities:fold + call + raise};
  }

  // One public opportunity per hand, including folds that never reach showdown.
  // Seat IDs persist when the button rotates or a player buys back in.
  function afterHand(state) {
    const reads = state.riverReads;
    const actions = state.events.filter(event => event.street === 'river' &&
      ['check', 'bet', 'raise', 'call', 'fold'].includes(event.action));
    const [check, bet, response] = actions;
    if (check?.action !== 'check' || bet?.action !== 'bet' || response?.seat !== check.seat ||
        !['fold', 'call', 'raise'].includes(response.action)) return reads;
    const folded = new Set(state.events.filter(event => event.street !== 'river' && event.action === 'fold')
      .map(event => event.seat));
    if (state.seats.filter(seat => seat.startStack > 0 && !folded.has(seat.id)).length !== 2) return reads;
    const pot = bet.pot - bet.amount;
    const wager = Math.min(check.stack, bet.amount);
    const key = bucket(wager / pot, check.stack > wager && bet.stack > 0);
    const seatReads = reads?.[check.seat] ?? {};
    const counts = (seatReads[key] ?? [0, 0, 0]).slice();
    counts[['fold', 'call', 'raise'].indexOf(response.action)]++;
    return {...reads, [check.seat]:{...seatReads, [key]:counts}};
  }

  function restore(reads, seats, completedHands) {
    if (reads === undefined) return undefined;
    let sum = 0;
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    if (!object(reads)) throw new RangeError('河牌观察记录无效');
    for (const [seat, buckets] of Object.entries(reads)) {
      if (!/^[0-8]$/.test(seat) || Number(seat) >= seats || !object(buckets))
        throw new RangeError('河牌观察座位无效');
      for (const [key, counts] of Object.entries(buckets)) {
        if (!/^(small|medium|large)(Open|Capped)$/.test(key) || !Array.isArray(counts) || counts.length !== 3 ||
            !Array.from(counts).every(n => Number.isSafeInteger(n) && n >= 0) ||
            (key.endsWith('Capped') && counts[2] !== 0)) throw new RangeError('河牌观察机会无效');
        sum += counts[0] + counts[1] + counts[2];
      }
    }
    if (sum > completedHands) throw new RangeError('河牌观察超过已完成手数');
    return structuredClone(reads);
  }

  globalThis.RiverReads = Object.freeze({at, afterHand, restore});
  if (typeof module === 'object' && module.exports) module.exports = globalThis.RiverReads;
})();
