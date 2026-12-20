(() => {
  'use strict';

  const handReader = typeof module === 'object' && module.exports ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const turn = ['Qs', 'Jh', '6h', '2c'];
  const deck = [...'cdhs'].flatMap(suit => [...'23456789TJQKA'].map(rank => rank + suit));
  const cardsOf = combo => [combo.slice(0, 2), combo.slice(2)];
  const recordVersion = 'texassolver-turn-v1';
  const initialPot = 20;
  const startStack = 40;

  function random(s) {
    s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    let value = s.rng;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  }

  const draw = (s, values) => values[Math.floor(random(s) * values.length)];

  // Solver player 1 acts out of position. Both input ranges assign equal combo weights.
  function create(tree, { seed = globalThis.crypto.getRandomValues(new Uint32Array(1))[0], handNumber = 1, hero = 1 } = {}) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Number.isSafeInteger(handNumber)
        || handNumber < 1 || (hero !== 0 && hero !== 1)) throw new RangeError('无效的 GTO 牌局参数');
    const s = {
      seed, rng: seed, handNumber, hero, actor: tree.player, phase: tree.player === hero ? 'hero' : 'opponent',
      node: tree, board: turn.slice(), pot: initialPot, steps: [], events: [], lastAction: '', result: '', showdown: false
    };
    const ipRange = Object.keys(tree.childrens.CHECK.strategy.strategy);
    const oopRange = Object.keys(tree.strategy.strategy);
    s.ranges = [ipRange, oopRange];
    let ip, oop;
    // Reject the entire pair on a collision so every compatible joint deal has equal weight.
    do {
      ip = draw(s, ipRange);
      oop = draw(s, oopRange);
    } while (cardsOf(ip).some(card => cardsOf(oop).includes(card)));
    s.seats = [ip, oop].map((combo, id) => ({
      name: id === hero ? '你' : 'GTO 机器人', position: id === 1 ? 'OOP' : 'IP',
      combo, stack: startStack, inStreet: 0, totalIn: 0, folded: false
    }));
    return s;
  }

  function sampleAction(node, combo, roll) {
    const weights = node.strategy.strategy[combo];
    if (!weights || weights.length !== node.actions.length || !(roll >= 0 && roll < 1))
      throw new RangeError('缺少底牌对应的合法策略');
    // Exported floats can sum to slightly more or less than one.
    let target = roll * weights.reduce((sum, p) => sum + p, 0);
    for (let i = 0; i < weights.length; i++) {
      if (target < weights[i]) return node.actions[i];
      target -= weights[i];
    }
    throw new RangeError('无效的策略概率');
  }

  function actionLabel(action) {
    const [kind, size] = action.split(' ');
    if (kind === 'BET') return '下注 ' + Number(size) + ' BB';
    if (kind === 'RAISE') return '加注至 ' + Number(size) + ' BB';
    return { CHECK: '过牌', CALL: '跟注', FOLD: '弃牌' }[kind];
  }

  function settle(s) {
    const folded = s.seats.findIndex(p => p.folded);
    s.showdown = folded < 0;
    let winners;
    if (s.showdown) {
      const scores = s.seats.map(p => handReader.evaluate([...cardsOf(p.combo), ...s.board]).value);
      winners = [0, 1].filter(id => scores[id] === Math.max(...scores));
    } else {
      const winner = 1 - folded;
      const uncalled = s.seats[winner].inStreet - s.seats[folded].inStreet;
      s.seats[winner].stack += uncalled;
      s.pot -= uncalled;
      winners = [winner];
    }
    const share = s.pot / winners.length;
    winners.forEach(id => { s.seats[id].stack += share; });
    s.result = winners.length === 2 ? '平分底池，各得 ' + share + ' BB'
      : s.seats[winners[0]].name + '赢得底池 ' + s.pot + ' BB';
    s.seats.forEach(p => { p.inStreet = 0; });
    s.pot = 0;
    s.node = null;
    s.actor = null;
    s.phase = 'result';
    return s;
  }

  function enter(s, node) {
    s.node = node;
    if (node.node_type === 'chance_node') {
      s.actor = null;
      s.phase = 'deal';
    } else {
      s.actor = node.player;
      s.phase = node.player === s.hero ? 'hero' : 'opponent';
    }
    return s;
  }

  function logEvent(s, action, seat = null, amount = 0, cards = []) {
    const p = s.seats[seat];
    s.events.push({seq: s.events.length, street: s.board.length === 4 ? 'turn' : 'river', seat, action,
      amount, to: p?.inStreet ?? 0, stack: p?.stack ?? null, pot: s.pot, cards});
  }

  function play(s, action) {
    if (!s.node.actions.includes(action)) throw new RangeError('当前求解节点不支持该动作');
    const [kind, size] = action.split(' ');
    const p = s.seats[s.actor];
    const callAmount = s.seats[1 - s.actor].inStreet - p.inStreet;
    const amount = kind === 'CALL' ? callAmount : size ? Number(size) - p.inStreet : 0;
    p.stack -= amount;
    p.inStreet += amount;
    p.totalIn += amount;
    s.pot += amount;
    p.folded = kind === 'FOLD';
    s.steps.push(action);
    logEvent(s, kind.toLowerCase(), s.actor, amount);
    s.lastAction = p.name + ' · ' + actionLabel(action) + (kind === 'CALL' ? ' ' + amount + ' BB' : '');
    const child = s.node.childrens?.[action];
    // TexasSolver omits terminal fold and river showdown children from its export.
    return child ? enter(s, child) : settle(s);
  }

  function copy(s) {
    return { ...s, seats: s.seats.map(p => ({ ...p })), steps: s.steps.slice(), events: s.events.slice() };
  }

  function act(current, action) {
    if (current.phase !== 'hero') throw new RangeError('此时尚未轮到你');
    return play(copy(current), action);
  }

  function advance(current) {
    const s = copy(current);
    if (s.phase === 'opponent') return play(s, sampleAction(s.node, s.seats[s.actor].combo, random(s)));
    if (s.phase !== 'deal') throw new RangeError('等待玩家行动或下一手');
    const known = new Set([...s.board, ...s.seats.flatMap(p => cardsOf(p.combo))]);
    const river = draw(s, deck.filter(card => !known.has(card)));
    s.board = [...s.board, river];
    s.seats.forEach(p => { p.inStreet = 0; });
    s.steps.push(null);
    logEvent(s, 'deal', null, 0, [river]);
    s.lastAction = '发河牌 · ' + river;
    // After a called turn all-in there is a chance node but no more betting nodes.
    return s.node.dealcards ? enter(s, s.node.dealcards[river]) : settle(s);
  }

  function view(s) {
    return {
      hero: s.hero, actor: s.actor, handNumber: s.handNumber, phase: s.phase, street: s.board.length === 4 ? 'turn' : 'river',
      board: s.board.slice(), pot: s.pot, result: s.result, lastAction: s.lastAction,
      actions: s.phase === 'hero' ? s.node.actions.slice() : [],
      callAmount: s.actor === null ? 0 : Math.max(0, s.seats[1 - s.actor].inStreet - s.seats[s.actor].inStreet),
      seats: s.seats.map(({ name, position, stack, inStreet, folded, combo }, id) => ({
        name, position, stack, inStreet, folded, hole: id === s.hero || s.showdown ? cardsOf(combo) : []
      }))
    };
  }

  function decision(s) {
    if (s.actor === null || (s.phase !== 'hero' && s.phase !== 'opponent')) return null;
    const {actor, pot} = s;
    const street = s.board.length === 4 ? 'turn' : 'river';
    const actions = s.node.actions.map(id => {
      const [kind, size] = id.split(' ');
      return {id, kind: kind.toLowerCase(), ...(size === undefined ? {} : {to: Number(size)})};
    });
    const kinds = Object.fromEntries(['fold', 'check', 'call', 'bet', 'raise']
      .map(kind => [kind, actions.some(action => action.kind === kind)]));
    const sizes = actions.flatMap(action => action.to === undefined ? [] : [action.to]);
    const currentBet = Math.max(...s.seats.map(p => p.inStreet));
    return {
      version: 1, source: recordVersion, unit: 'BB',
      rules: {variant: 'no-limit-holdem', utility: 'chip-ev', smallBlind: null, bigBlind: null, ante: null, rake: 0,
        oddChip: 'equal-split'},
      chance: {model: 'uniform-compatible-range-pair', ranges: s.ranges.map((combos, seat) => ({seat, combos: combos.slice()}))},
      actor, dealer: null, street, pot, initialPot, currentBet, minFullRaiseIncrement: null,
      raises: s.events.filter(event => event.street === street && (event.action === 'bet' || event.action === 'raise')).length,
      board: s.board.slice(),
      seats: s.seats.map(({position, stack, inStreet, totalIn, folded, combo}, id) => ({
        id, position, stack, startStack, inStreet, totalIn, folded, sittingOut: false, allIn: !folded && stack === 0,
        ...(id === actor ? {cards: cardsOf(combo)} : {})
      })),
      events: s.events.map(event => ({...event, cards: event.cards.slice()})),
      legal: {...kinds, actionModel: 'menu', actions, callAmount: kinds.call ? currentBet - s.seats[actor].inStreet : 0,
        minTo: sizes.length ? Math.min(...sizes) : 0, maxTo: sizes.length ? Math.max(...sizes) : 0}
    };
  }

  function record(s) {
    return { version: recordVersion, seed: s.seed, handNumber: s.handNumber, hero: s.hero, steps: s.steps.slice() };
  }

  function restore(tree, saved) {
    if (saved?.version !== recordVersion || !Number.isInteger(saved.seed) || !Number.isInteger(saved.handNumber)
        || ![0, 1].includes(saved.hero) || !Array.isArray(saved.steps)) throw new RangeError('无效的 GTO 牌局记录');
    let s = create(tree, saved);
    for (const step of saved.steps) {
      s = s.phase === 'hero' ? act(s, step) : advance(s);
      if (s.steps.at(-1) !== step) throw new RangeError('GTO 记录与实际行动不符');
    }
    return s;
  }

  const api = Object.freeze({ create, act, advance, view, decision, record, restore, actionLabel, sampleAction });
  globalThis.GtoHand = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
