(() => {
  'use strict';

  const opponentStyles = typeof module === 'object' && module.exports ? require('./opponent-styles.js') : globalThis.OpponentStyles;
  const opponentRange = typeof module === 'object' && module.exports ? require('./opponent-range.js') : globalThis.OpponentRange;
  const riverReads = typeof module === 'object' && module.exports ? require('./river-reads.js') : globalThis.RiverReads;
  const playerProfiles = typeof module === 'object' && module.exports ? require('./player-profiles.js') : globalThis.PlayerProfiles;
  const preflopRanges = typeof module === 'object' && module.exports ? require('./preflop-ranges.js') : globalThis.PreflopRanges;
  const preflop = typeof module === 'object' && module.exports ? require('./preflop.js') : globalThis.Preflop;
  const postflop = typeof module === 'object' && module.exports ? require('./postflop.js') : globalThis.Postflop;
  const gtoPolicy = typeof module === 'object' && module.exports ? require('./gto-policy.js') : globalThis.GtoPolicy;
  const handReader = typeof module === 'object' && module.exports ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const scenarioHandRange = typeof module === 'object' && module.exports ? require('./scenario-hand-range.js') : globalThis.ScenarioHandRange;
  const seatNames = Object.freeze(['你', '岩羊', '灰鸮', '青鹤', '赤狐', '灰狼', '雪豹', '棕熊', '玄鹿']);
  const defaultStyles = ['岩羊', '灰鸮', '青鹤', '赤狐', '灰狼'];
  const styleIds = Object.keys(opponentStyles.labels);
  const aiRebuyOptions = Object.freeze([0, 10, 20, 50]);
  const defaultRebuy = 20;
  const streets = ['preflop', 'flop', 'turn', 'river'];
  const streetNames = { flop: '翻牌', turn: '转牌', river: '河牌' };
  const handNames = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];
  const ranks = '23456789TJQKA';
  const suits = 'cdhs';
  const validChips = amount => typeof amount === 'number' && Number.isSafeInteger(amount * 2) && amount >= 0;
  const cards = Object.freeze(Array.from(suits).flatMap(suit => Array.from(ranks, rank => rank + suit)));
  const scenarioHands = Object.freeze(scenarioHandRange.expandSelection(scenarioHandRange.ranks));
  const scenarioPositions = preflopRanges.positionsFor;
  const variableSeatCounts = Object.freeze([6, 7, 8, 9]);
  const variablePositions = ['BTN', 'SB', 'BB'];
  const combinations = new Map(scenarioHands.map(key => [key, []]));
  cards.forEach((card, index) => {
    for (const other of cards.slice(index + 1)) {
      const pair = [card, other];
      combinations.get(preflopRanges.classify(pair).key).push(pair);
    }
  });

  function validStack(depth, seatCount) {
    return validChips(depth) && depth >= 1 && Number.isSafeInteger(depth * 2 * seatCount);
  }

  function sameList(left, right) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }

  function normalizeHandSelection(raw, hands) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        Object.keys(raw).some(key => !['ranks', 'pairMode', 'suitMode', 'lockedRank'].includes(key)))
      throw new RangeError('请提供有效的锁定点数设置');
    const {ranks:selected, pairMode = 'all', suitMode = 'all', lockedRank} = raw;
    if (!Array.isArray(selected) || typeof lockedRank !== 'string') throw new RangeError('请提供有效的锁定点数设置');
    const expanded = scenarioHandRange.expandSelection(selected, pairMode, suitMode, lockedRank);
    if (!expanded.length || !sameList(expanded, hands)) throw new RangeError('锁定点数设置与起手牌范围不符');
    const ordered = Object.freeze([...scenarioHandRange.ranks].filter(rank => selected.includes(rank)));
    return Object.freeze({ranks:ordered, pairMode, suitMode, lockedRank});
  }

  function scenarioConfig(scenario = {}, seatCount) {
    if (!scenario || typeof scenario !== 'object' || Array.isArray(scenario) ||
        Object.keys(scenario).some(key => !['hands', 'positions', 'depths', 'seatCounts', 'handSelection'].includes(key)))
      throw new RangeError('请提供有效的情景训练设置');
    const { hands = [], positions = [], depths = [], seatCounts = [], handSelection } = scenario;
    if (!Array.isArray(seatCounts) || (seatCounts.length && (seatCounts.length !== variableSeatCounts.length ||
        !variableSeatCounts.every(count => seatCounts.includes(count))))) throw new RangeError('不限人数时使用 6 至 9 人桌');
    const variable = seatCounts.length > 0;
    const allowedPositions = variable ? variablePositions : scenarioPositions(seatCount);
    if (!Array.isArray(hands) || !Array.from(hands).every(hand => combinations.has(hand)))
      throw new RangeError('请选择有效的起手牌');
    if (!Array.isArray(positions) || !Array.from(positions).every(position => allowedPositions.includes(position)))
      throw new RangeError('请选择当前桌型可用的位置');
    const maxSeats = variable ? variableSeatCounts.at(-1) : seatCount;
    if (!Array.isArray(depths) || !Array.from(depths).every(depth => validStack(depth, maxSeats)))
      throw new RangeError('筹码深度须至少 1 BB，并按 0.5 BB 递增');
    const orderedHands = Object.freeze(scenarioHands.filter(hand => hands.includes(hand)));
    return Object.freeze({
      hands: orderedHands,
      positions: Object.freeze(allowedPositions.filter(position => positions.includes(position))),
      depths: Object.freeze([...new Set(depths)].sort((a, b) => a - b)),
      ...(variable ? {seatCounts:variableSeatCounts} : {}),
      ...(handSelection === undefined ? {} : {handSelection:normalizeHandSelection(handSelection, orderedHands)})
    });
  }

  // Blinds give the table's chip denomination. Stacks, bets, pots and awards are in BB.
  function config({ seatCount = 6, smallBlind = 0.5, bigBlind = 1, startingStack = 100,
    aiRebuyBelow = defaultRebuy, gameMode = 'training', scenario, mode, styles, counts, customCount = 0, preset } = {}) {
    if (!Number.isInteger(seatCount) || seatCount < 6 || seatCount > seatNames.length)
      throw new RangeError('请选择 6 至 9 人桌');
    if (!Number.isFinite(smallBlind) || smallBlind <= 0 || !Number.isFinite(bigBlind) || smallBlind * 2 !== bigBlind)
      throw new RangeError('大盲必须是小盲的两倍');
    if (!aiRebuyOptions.includes(aiRebuyBelow)) throw new RangeError('请选择有效的 AI 自动补码规则');
    if (!['training', 'free', 'scenario'].includes(gameMode)) throw new RangeError('请选择有效的对局模式');
    if (scenario !== undefined && gameMode !== 'scenario') throw new RangeError('情景条件只适用于情景训练');
    const conditions = gameMode === 'scenario' ? scenarioConfig(scenario, seatCount) : null;
    const variable = Boolean(conditions?.seatCounts);
    const maxSeats = variable ? variableSeatCounts.at(-1) : seatCount;
    if (!validStack(startingStack, maxSeats))
      throw new RangeError('起始筹码须至少 1 BB，并按 0.5 BB 递增');
    if (mode === undefined) mode = variable ? 'preset' : 'seats';
    if (!Number.isInteger(customCount) || customCount < 0 || customCount >= seatCount || (customCount && mode !== 'counts'))
      throw new RangeError('请选择有效的自定义牌手人数');
    if (variable && mode !== 'preset') throw new RangeError('不限人数时请选择预设牌手阵容');
    if (variable && preset === undefined) preset = 'beginner';
    // An omitted mode keeps existing training hand records and shared tables compatible.
    const stakes = { seatCount, smallBlind, bigBlind, startingStack, aiRebuyBelow,
      ...(gameMode === 'training' ? {} : {gameMode}),
      ...(conditions ? {scenario:conditions} : {}) };
    if (mode === 'preset') {
      if (typeof preset !== 'string' || !Object.hasOwn(opponentStyles.presets, preset) || styles !== undefined)
        throw new RangeError('请选择有效的预设牌局');
      const opponents = opponentStyles.presets[preset].styles.slice(0, seatCount - 1);
      const entries = styleIds.map(id => [id, opponents.filter(style => style === id).length]);
      return Object.freeze({ ...stakes, mode, preset, counts: Object.freeze(Object.fromEntries(entries)) });
    }
    if (preset !== undefined) throw new RangeError('请选择有效的牌风分配方式');
    if (mode === 'counts') {
      if (styles !== undefined || !counts || typeof counts !== 'object' || Array.isArray(counts) ||
          !Object.keys(counts).every(id => styleIds.includes(id)))
        throw new RangeError('请填写有效的牌风人数');
      const entries = styleIds.map(id => [id, Object.hasOwn(counts, id) ? counts[id] : 0]);
      if (!entries.every(([, n]) => Number.isInteger(n) && n >= 0 && n < seatCount) ||
          entries.reduce((sum, [, n]) => sum + n, customCount) !== seatCount - 1)
        throw new RangeError('各牌风人数与自定义牌手之和须等于对手人数');
      return Object.freeze({ ...stakes, mode, counts: Object.freeze(Object.fromEntries(entries)),
        ...(customCount ? {customCount} : {}) });
    }
    if (mode !== 'seats' || counts !== undefined) throw new RangeError('请选择有效的牌风分配方式');
    if (styles === undefined) {
      styles = Array.from({length: seatCount - 1}, (_, i) => defaultStyles[i % defaultStyles.length]);
    }
    if (!Array.isArray(styles) || styles.length !== seatCount - 1 ||
        !Array.from(styles).every(style => styleIds.includes(style)))
      throw new RangeError('请为每个对手选择有效牌风');
    return Object.freeze({ ...stakes, styles: Object.freeze(styles.slice()) });
  }

  function sameConfig(a, b) {
    if (!a || !b || a.smallBlind !== b.smallBlind ||
        a.bigBlind !== b.bigBlind || a.startingStack !== b.startingStack || (a.aiRebuyBelow ?? defaultRebuy) !== (b.aiRebuyBelow ?? defaultRebuy) ||
        (a.gameMode ?? 'training') !== (b.gameMode ?? 'training') || (a.mode ?? 'seats') !== (b.mode ?? 'seats')) return false;
    let variable = false;
    if (a.gameMode === 'scenario') {
      let left, right;
      try {
        left = scenarioConfig(a.scenario, a.seatCount);
        right = scenarioConfig(b.scenario, b.seatCount);
      } catch { return false; }
      if (['hands', 'positions', 'depths', 'seatCounts'].some(key => !sameList(left[key] ?? [], right[key] ?? []))) return false;
      const [aSelection, bSelection] = [left.handSelection, right.handSelection];
      if (aSelection?.lockedRank !== bSelection?.lockedRank || aSelection?.pairMode !== bSelection?.pairMode ||
          aSelection?.suitMode !== bSelection?.suitMode || !sameList(aSelection?.ranks ?? [], bSelection?.ranks ?? [])) return false;
      variable = Boolean(left.seatCounts);
    }
    if (!variable && a.seatCount !== b.seatCount) return false;
    if (a.mode === 'preset') return a.preset === b.preset;
    if (a.mode === 'counts') return Boolean(a.counts && b.counts && (a.customCount ?? 0) === (b.customCount ?? 0) &&
      styleIds.every(id => (a.counts[id] ?? 0) === (b.counts[id] ?? 0)));
    return Array.isArray(a.styles) && Array.isArray(b.styles) && a.styles.length === b.styles.length &&
      a.styles.every((style, i) => style === b.styles[i]);
  }

  function freshSeed() {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return values[0];
  }

  // The seed reproduces the deal and the sequence of decision rolls.
  function random(s) {
    s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    let value = s.rng;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  }

  function shuffle(values, s, randomIndex) {
    for (let end = values.length - 1; end > 0; end--) {
      const other = randomIndex ? randomIndex(end + 1) : Math.floor(random(s) * (end + 1));
      [values[end], values[other]] = [values[other], values[end]];
    }
    return values;
  }

  function deckFor(s, randomIndex) {
    return shuffle(cards.slice(), s, randomIndex);
  }

  function scenarioOpening(table, seed) {
    const { scenario, startingStack } = table;
    const setupRng = {rng: (seed ^ 0xf17d2639) >>> 0};
    const choose = choices => choices[Math.floor(random(setupRng) * choices.length)];
    const seatCount = scenario.seatCounts ? choose(scenario.seatCounts) : table.seatCount;
    const allowedPositions = scenarioPositions(seatCount);
    const position = choose(scenario.positions.length ? scenario.positions : allowedPositions);
    const depth = choose(scenario.depths.length ? scenario.depths : [startingStack]);
    const choices = scenario.hands.flatMap(key => combinations.get(key));
    // Each allowed concrete pair is equally likely, even when classes have different sizes.
    const heroCards = choices.length ? choose(choices) : null;
    const dealer = (seatCount - allowedPositions.indexOf(position)) % seatCount;
    return { seatCount, dealer, depth, heroCards };
  }

  function reserveHeroCards(deck, heroCards, heroOffset, seatCount) {
    const [first, second] = deck.filter(card => heroCards.includes(card));
    const remaining = deck.filter(card => !heroCards.includes(card));
    // Keep the shuffled order of the remaining cards and deal to every seat in normal order.
    remaining.splice(heroOffset, 0, first);
    remaining.splice(heroOffset + seatCount, 0, second);
    return remaining;
  }

  function copy(s) {
    return { ...s, seats: s.seats.map(p => ({ ...p })), events: s.events.slice() };
  }

  function event(s, seat, action, text, amount = 0, cards = []) {
    const p = seat === null ? null : s.seats[seat];
    const entry = {
      seq: s.events.length, street: s.street, seat, action, text, amount,
      to: p ? p.inStreet : 0, stack: p ? p.stack : null, pot: s.pot, cards: cards.slice()
    };
    s.events.push(entry);
    if (p) {
      p.lastAction = text;
      p.lastKind = action;
    }
  }

  function pay(s, p, amount) {
    if (!validChips(amount) || amount > p.stack) throw new RangeError('投入超过可用筹码');
    p.stack -= amount;
    p.inStreet += amount;
    p.totalIn += amount;
    s.pot += amount;
  }

  function selectActor(s, after) {
    const live = s.seats.filter(p => !p.folded);
    if (live.length === 1) return settle(s, false);
    const funded = live.filter(p => p.stack > 0);
    if (funded.length === 1) {
      // Nobody can call a fresh wager. Only ask the remaining player to match real chips.
      const lone = funded[0];
      const actualBet = Math.max(...live.filter(p => p !== lone).map(p => p.inStreet));
      s.currentBet = Math.min(s.currentBet, actualBet);
    }
    for (let d = 1; d <= s.seats.length; d++) {
      const p = s.seats[(after + d) % s.seats.length];
      const owes = p.inStreet < s.currentBet;
      const unacted = p.actedAt === null && funded.length > 1;
      if (p.folded || p.stack === 0 || (!owes && !unacted)) continue;
      s.actor = p.id;
      s.phase = p.id === s.hero ? 'hero' : 'opponent';
      return s;
    }
    returnUncalled(s);
    s.actor = null;
    s.phase = 'deal';
    return s;
  }

  function returnUncalled(s) {
    const [first, second] = [...s.seats].sort((a, b) => b.inStreet - a.inStreet);
    const excess = first.inStreet - second.inStreet;
    if (excess <= 0) return;
    first.stack += excess;
    first.inStreet -= excess;
    first.totalIn -= excess;
    s.pot -= excess;
    event(s, first.id, 'return', '退回 ' + excess + ' BB', excess);
  }

  function assignCustomOpponents(table, styles, opponents = [], rng) {
    if (!Array.isArray(opponents)) throw new RangeError('自定义牌手名单格式错误');
    const independentSlots = table.mode === 'counts';
    if (independentSlots && opponents.length !== (table.customCount ?? 0))
      throw new RangeError('自定义牌手名单与人数不符');
    if (opponents.length === 0) return undefined;
    if (!rng) throw new RangeError('请在按配置随机时选择自定义牌手');
    const assigned = Array(styles.length).fill(null);
    const customIds = new Set();
    for (const opponent of opponents) {
      if (!playerProfiles.isOpponentId(opponent?.id) || customIds.has(opponent.id) || !styleIds.includes(opponent.style))
        throw new RangeError('自定义牌手格式错误或重复选择');
      let identity;
      try { identity = playerProfiles.normalizeIdentity(opponent); }
      catch (error) { throw new RangeError(error.message); }
      const slot = independentSlots ? null : opponent.presetSlot ?? opponent.style;
      const openSeats = styles.flatMap((style, seat) => style === slot && !assigned[seat] ? [seat] : []);
      if (!openSeats.length)
        throw new RangeError(opponentStyles.labels[opponent.style] + '的自定义牌手已超出人数配额');
      const seat = openSeats[Math.floor(random(rng) * openSeats.length)];
      assigned[seat] = {...identity, id:opponent.id, style:opponent.style, adjustments:opponent.adjustments};
      customIds.add(opponent.id);
    }
    return assigned;
  }

  function restartCounts(table, seats, opponents = []) {
    if (table.mode === 'preset') {
      // Keep the named preset. An edited profile can use a spare quota, or
      // occupy its previous slot with the four values from the player's library.
      const remaining = {...table.counts};
      const reserved = [];
      for (const seat of seats.slice(1)) {
        const profile = opponents.find(opponent => opponent.id === seat.customId);
        const slot = seat.presetSlot ?? seat.style;
        if (profile && remaining[slot]) {
          remaining[slot]--;
          reserved.push({profile, slot});
        }
      }
      const customOpponents = reserved.map(({profile, slot}) => {
        if (profile.style === slot) return profile;
        if (!remaining[profile.style]) return {...profile, presetSlot:slot};
        remaining[profile.style]--;
        remaining[slot]++;
        return profile;
      });
      return {config:table, customOpponents};
    }
    const counts = seats ? {} : {...table.counts};
    const customOpponents = [];
    const add = style => { counts[style] = (counts[style] ?? 0) + 1; };
    if (seats) {
      for (const {customId, style} of seats.slice(1)) {
        const profile = customId && opponents.find(opponent => opponent.id === customId);
        if (profile) customOpponents.push(profile);
        else add(style);
      }
    } else {
      // The last-table settings may survive after the corresponding hand record was cleared.
      const replacements = opponentStyles.presets.beginner.styles.slice(0, table.customCount ?? 0);
      replacements.forEach(add);
    }
    return {config:config({...table, counts, customCount:customOpponents.length}), customOpponents};
  }

  function prepareLineup(lineup, styles, version, restoring = false) {
    if (!Array.isArray(lineup) || lineup.length !== styles.length + 1)
      throw new RangeError('牌手阵容格式错误');
    const customIds = new Set();
    const independentSlots = styles.includes(null);
    return Array.from(lineup, (seat, id) => {
      const identity = playerProfiles.normalizeIdentity(seat);
      const style = id === 0 ? null : seat.style;
      const {customId} = seat;
      const customSlot = styles[id - 1] === null;
      if (customId === undefined) {
        if (id > 0 && (customSlot || style !== styles[id - 1])) throw new RangeError('牌手阵容与开桌设置不符');
      } else {
        if (id === 0 || !playerProfiles.isOpponentId(customId) || customIds.has(customId) || !styleIds.includes(style)
            || (independentSlots && !customSlot))
          throw new RangeError('自定义牌手格式错误');
        customIds.add(customId);
      }
      const prepared = {...identity, style};
      if (customId !== undefined) prepared.customId = customId;
      if (version === 7 && id > 0 && style !== 'GTO') {
        // Published v7 tables could omit policies for unadjusted seats.
        if (restoring && Object.hasOwn(seat, 'policy')) prepared.policy = opponentStyles.normalizePolicy(seat.policy);
        else if (!restoring) prepared.policy = opponentStyles.resolveLegacy(style, seat.adjustments);
      } else if (version === 8 && id > 0 && style !== 'GTO') {
        const defaults = customId ? opponentStyles.adjustmentDefaults : opponentStyles.adjustmentPresets[style];
        prepared.adjustments = opponentStyles.normalizeAdjustments(seat.adjustments ?? defaults);
        prepared.policy = opponentStyles.resolve(style, prepared.adjustments);
        if (Object.hasOwn(seat, 'policy')) {
          const saved = opponentStyles.normalizePolicy(seat.policy);
          if (Object.keys(prepared.policy).some(key => prepared.policy[key] !== saved[key]))
            throw new RangeError('牌风参数与保存的四项设置不符');
        }
      }
      return prepared;
    });
  }

  function create(options = {}, observe) {
    const requested = config(options.config);
    const { seed = freshSeed(), handNumber = 1 } = options;
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('种子格式错误');
    const opening = requested.scenario ? scenarioOpening(requested, seed) : null;
    const table = opening && opening.seatCount !== requested.seatCount ? config({...requested, seatCount:opening.seatCount}) : requested;
    const {seatCount, startingStack} = table;
    const variable = Boolean(table.scenario?.seatCounts);
    if (variable && (options.customOpponents?.length || options.customSeats?.some(Boolean)))
      throw new RangeError('不限人数时使用预设牌手，无需安排自定义席位');
    const {topUps = Array(seatCount).fill(0)} = options;
    const { dealer = opening?.dealer ?? seatCount - 2, stacks = Array(seatCount).fill(opening?.depth ?? startingStack) } = options;
    if (!Number.isInteger(dealer) || dealer < 0 || dealer >= seatCount || !Number.isSafeInteger(handNumber) || handNumber < 1)
      throw new RangeError('庄家或手数错误');
    if (![stacks, topUps].every(list => Array.isArray(list) && list.length === seatCount && Array.from(list).every(validChips))
        || !validChips(stacks.reduce((a, b) => a + b, 0)) || topUps.some((amount, id) => amount > stacks[id])
        || !stacks[0] || !stacks[dealer] || (table.aiRebuyBelow !== 0 && stacks.includes(0)))
      throw new RangeError('每席都需要有效的开局筹码');
    if (opening && (dealer !== opening.dealer || stacks.some(stack => stack !== opening.depth) || topUps.some(Boolean)))
      throw new RangeError('开局位置或筹码与情景条件不符');
    // Keep physical seat IDs and profiles stable when a busted opponent sits out.
    const inHand = [];
    for (let offset = 0; offset < seatCount; offset++) {
      const id = (dealer + offset) % seatCount;
      if (stacks[id] > 0) inHand.push(id);
    }
    const positions = preflopRanges.positionsFor(inHand.length);
    const headsUp = inHand.length === 2;
    let styles = table.styles;
    let lineupSeed;
    let lineupRng;
    if (table.counts) {
      // Live tables draw an independent seating seed. Explicitly seeded simulations are reproducible.
      lineupSeed = options.lineupSeed;
      if (lineupSeed === undefined) lineupSeed = options.seed === undefined ? freshSeed() : (seed ^ 0x9e3779b9) >>> 0;
      if (!Number.isInteger(lineupSeed) || lineupSeed < 0 || lineupSeed > 0xffffffff) throw new RangeError('牌风分配种子格式错误');
      lineupRng = {rng: lineupSeed};
      if (variable) {
        const presetStyles = opponentStyles.presets[table.preset].styles;
        const coreCount = variableSeatCounts[0] - 1;
        // Randomize fixed core seats once. Extra players join in preset order as the table grows.
        styles = [...shuffle(presetStyles.slice(0, coreCount), lineupRng), ...presetStyles.slice(coreCount, seatCount - 1)];
      } else {
        const ordinary = styleIds.flatMap(id => Array(table.counts[id]).fill(id));
        styles = shuffle([...ordinary, ...Array(table.customCount ?? 0).fill(null)], lineupRng);
      }
    }
    let lineup;
    const version = options.lineupVersion ?? (options.lineup ? 6 : 8);
    if (![5, 6, 7, 8].includes(version)) throw new RangeError('牌手阵容版本不可恢复');
    if (options.lineup !== undefined) {
      if (version < 6) throw new RangeError('牌手阵容版本不可恢复');
      lineup = prepareLineup(options.lineup, styles, version, true);
    } else {
      if (options.customOpponents?.length && options.customSeats?.some(Boolean))
        throw new RangeError('请选择一种方式安排自定义牌手');
      const assigned = assignCustomOpponents(table, styles, options.customOpponents, lineupRng);
      if (version >= 6) {
        const identitySeed = variable ? lineupSeed : seed;
        const identityRng = {rng: (identitySeed ^ 0x85ebca6b) >>> 0};
        const identities = playerProfiles.lineup(styles, options.player, assigned ?? options.customSeats, () => random(identityRng));
        lineup = prepareLineup(identities, styles, version);
      }
    }
    const identities = lineup ?? seatNames.slice(0, seatCount).map((name, id) => ({
      name, style: id === 0 ? null : styles[id - 1]
    }));
    const s = {
      version, config: table, seed, rng: seed, handNumber, handId: handNumber + '-' + seed.toString(16).padStart(8, '0'),
      dealer, hero: 0, actor: null, phase: 'deal', street: 'preflop', currentBet: 1,
      increment: 1, raises: 0, pot: 0, board: [], deckIndex: 0, outcome: null, events: [],
      seats: identities.map((identity, id) => ({
        id, ...identity, position: positions[inHand.indexOf(id)] ?? '',
        startStack: stacks[id], topUp: topUps[id],
        stack: stacks[id], inStreet: 0, totalIn: 0, folded: stacks[id] === 0, actedAt: null,
        cards: [], lastAction: '', lastKind: ''
      }))
    };
    if (table.counts) s.lineupSeed = lineupSeed;
    if (version === 8 && table.mode === 'preset') {
      for (const seat of s.seats) {
        if (seat.customId && seat.style !== styles[seat.id - 1]) seat.presetSlot = styles[seat.id - 1];
      }
    }
    if (version === 8 && s.seats.some(p => p.startStack && p.style === 'GTO') && !singleStreetReason(s)) {
      s.strategySeed = options.strategySeed ?? (options.seed === undefined ? freshSeed() : (seed ^ 0xb5297a4d) >>> 0);
      if (!Number.isInteger(s.strategySeed) || s.strategySeed < 0 || s.strategySeed > 0xffffffff)
        throw new RangeError('策略抽样种子格式错误');
      const strategyRng = {rng:s.strategySeed};
      for (const id of inHand) {
        const roll = random(strategyRng);
        if (s.seats[id].style === 'GTO') s.seats[id].component = frozenPolicy().component(s.seats[id].position, roll);
      }
    }
    if (options.riverReads !== undefined) s.riverReads = riverReads.restore(options.riverReads, seatCount, handNumber - 1);
    // Hosted hands can use a secure deck source. Seeded local hands remain reproducible.
    s.deck = deckFor(s, options.randomDeckIndex);
    if (opening?.heroCards) s.deck = reserveHeroCards(s.deck, opening.heroCards, (seatCount - dealer - 1) % seatCount, seatCount);
    for (let pass = 0; pass < 2; pass++) {
      for (let d = 1; d <= inHand.length; d++) s.seats[inHand[d % inHand.length]].cards.push(s.deck[s.deckIndex++]);
    }
    observe?.(s);
    const smallBlindSeat = headsUp ? dealer : inHand[1];
    const bigBlindSeat = headsUp ? inHand[1] : inHand[2];
    for (const [id, blind] of [[smallBlindSeat, 0.5], [bigBlindSeat, 1]]) {
      const p = s.seats[id];
      const amount = Math.min(p.stack, blind);
      pay(s, p, amount);
      event(s, p.id, blind === 0.5 ? 'sb' : 'bb', (blind === 0.5 ? '小盲 ' : '大盲 ') + amount + ' BB', amount);
      observe?.(s);
    }
    return selectActor(s, bigBlindSeat);
  }

  function legal(s, {allowFreeFold = false} = {}) {
    const options = { fold: false, check: false, call: false, bet: false, raise: false,
      callAmount: 0, minTo: 0, maxTo: 0 };
    if (s.actor === null || !['hero', 'opponent'].includes(s.phase)) return options;
    const p = s.seats[s.actor];
    options.callAmount = Math.min(p.stack, Math.max(0, s.currentBet - p.inStreet));
    options.check = options.callAmount === 0;
    options.call = !options.check;
    options.fold = allowFreeFold || s.actor === s.hero || options.call || p.component !== undefined;
    const cap = p.inStreet + p.stack;
    const reopened = p.actedAt === null || s.currentBet - p.actedAt >= s.increment;
    const responder = s.seats.some(other => other !== p && !other.folded && other.stack > 0);
    if (cap > s.currentBet && reopened && responder) {
      options.bet = s.currentBet === 0;
      options.raise = !options.bet;
      options.minTo = Math.min(cap, s.currentBet + s.increment);
      options.maxTo = cap;
    }
    return options;
  }

  function applyAction(s, action, options, observe) {
    const p = s.seats[s.actor];
    const { kind, total } = action;
    if (p.id !== action.seat || !['fold', 'check', 'call', 'bet', 'raise'].includes(kind) || !options[kind])
      throw new RangeError('当前座位不能执行该动作');
    let amount = 0;
    let description;
    if (kind === 'fold') {
      p.folded = true;
      description = '弃牌';
    } else if (kind === 'check') {
      description = '过牌';
    } else if (kind === 'call') {
      amount = options.callAmount;
      pay(s, p, amount);
      description = (p.stack === 0 ? '全下跟注 ' : '跟注 ') + amount + ' BB';
    } else {
      if (!validChips(total) || total < options.minTo || total > options.maxTo)
        throw new RangeError('请按 0.5 BB 输入合法的本轮总额');
      amount = total - p.inStreet;
      pay(s, p, amount);
      const increase = total - s.currentBet;
      if (increase >= s.increment) s.increment = increase;
      s.currentBet = total;
      s.raises++;
      description = (p.stack === 0 ? '全下至 ' : kind === 'bet' ? '下注 ' : '加注至 ') + total + ' BB';
    }
    p.actedAt = s.currentBet;
    event(s, p.id, kind, description, amount);
    observe?.(s);
    return selectActor(s, p.id);
  }

  // This headless entry also lets an event consumer replay an already recorded decision.
  function apply(s, action, observe, rules) {
    if (s.actor === null) throw new RangeError('当前应发牌或结算');
    const updated = copy(s);
    // Every computer decision consumes one roll. Replaying a saved action must leave
    // the same random state for the next live decision, even if its policy changes.
    if (s.phase === 'opponent') random(updated);
    return applyAction(updated, action, legal(s, rules), observe);
  }

  function act(s, kind, total) {
    if (s.phase !== 'hero') throw new RangeError('此时尚未轮到你');
    return apply(s, { seat: s.hero, kind, total });
  }

  function frozenPolicy() {
    return typeof module === 'object' && module.exports ? require('./frozen-policy.js') : globalThis.FrozenPolicy;
  }

  function singleStreetReason(s) {
    const funded = s.seats.filter(p => p.startStack > 0);
    if (funded.length !== 6) return '本手实际入局人数为 ' + funded.length;
    if (funded.some(p => p.startStack !== 100)) return '本手开手筹码不全为 100 BB';
    return s.config.scenario?.hands?.length ? '本手使用条件发牌' : '';
  }

  function policyFor(s) {
    const p = s.seats[s.actor];
    if (p.style === 'GTO') return p.component === undefined ? 'gto' : 'minimax-all';
    return s.street === 'preflop' ? 'preflop' : 'postflop';
  }

  function sampleFrozen(actions, options, roll) {
    if (!Array.isArray(actions) || !actions.length || actions.length > 202)
      throw new RangeError('研究策略动作菜单无效');
    let sum = 0, selected;
    for (const action of actions) {
      const {kind, total, probability} = action;
      if (!['fold','check','call','bet','raise'].includes(kind) || !Number.isFinite(probability) || probability < 0)
        throw new RangeError('研究策略动作概率无效');
      if (probability === 0) continue;
      if (!options[kind] || (kind === 'bet' || kind === 'raise') &&
          (!validChips(total) || total < options.minTo || total > options.maxTo))
        throw new RangeError('研究策略给出非法动作');
      if (sum <= roll) selected = action;
      sum += probability;
    }
    if (Math.abs(sum - 1) > 1e-9 || !selected) throw new RangeError('研究策略概率和无效');
    return selected;
  }

  const unavailableReason = '本机未能载入六人桌策略';

  function computerChoice(s, options, researchAvailable) {
    const roll = random(s);
    const {actor, events, pot} = s;
    const player = s.seats[actor];
    const input = decision(s);
    const assignedPolicy = policyFor(s);
    const policy = assignedPolicy === 'minimax-all' && !researchAvailable ? 'gto' : assignedPolicy;
    const steps = [];
    const trace = {seq:events.length, seat:actor, policy, revision:1, roll, potBB:pot, stackBB:player.stack,
      legal:{...options}, steps};
    if (policy === 'minimax-all') {
      const actions = frozenPolicy().distribution(input, player.component);
      const {kind, total} = sampleFrozen(actions, options, roll);
      steps.push({stage:'distribution', component:player.component, actions}, {stage:'selection',reason:'minimax-all'});
      return {action:{seat:actor, kind, total}, trace};
    }
    const strategy = policy === 'gto' ? gtoPolicy : policy === 'preflop' ? preflop : postflop;
    const style = player.policy ?? opponentStyles.byName[player.style] ?? opponentStyles.resolve('灰鸮');
    // Only ordinary strategies use reads from earlier public hands on this table.
    if (s.riverReads) input.riverReads = s.riverReads;
    if (policy !== 'gto') {
      for (const seat of input.seats) {
        if (seat.id !== actor && !seat.folded)
          steps.push({stage:'opponentRange', ...opponentRange.describe(input, seat.id)});
      }
    } else if (s.version === 8) {
      steps.push({stage:'fallback',reason:assignedPolicy === 'minimax-all' ? unavailableReason : singleStreetReason(s)});
    }
    const action = strategy.choose(input, options, roll, style, steps);
    trace.revision = (strategy.revision ?? 1) + (s.version === 8 && policy !== 'gto' ? 1 : 0);
    return {action, trace};
  }

  function committedLayers(seats) {
    const levels = [...new Set(seats.map(p => p.totalIn))].filter(x => x > 0).sort((a, b) => a - b);
    let previous = 0;
    return levels.map(ceiling => {
      const contributors = seats.filter(p => p.totalIn >= ceiling);
      const layer = {from: previous, to: ceiling, amount: (ceiling - previous) * contributors.length,
        contributors: contributors.map(p => p.id), eligible: contributors.filter(p => !p.folded).map(p => p.id)};
      previous = ceiling;
      return layer;
    });
  }

  function settle(s, showdown) {
    returnUncalled(s);
    const totalPot = s.pot;
    const live = s.seats.filter(p => !p.folded);
    const scores = s.seats.map(p => showdown && !p.folded ? handReader.evaluate([...p.cards, ...s.board]) : null);
    if (showdown) {
      for (const p of live) event(s, p.id, 'show', '摊牌 · ' + handNames[scores[p.id].category], 0, p.cards);
    }
    const pots = [];
    const seatCount = s.seats.length;
    const payouts = Array(seatCount).fill(0);
    for (const {amount, eligible} of committedLayers(s.seats)) {
      if (!eligible.length) throw new Error('底池缺少可获奖席位');
      // Dead contributions alone can introduce another cutoff with identical eligibility.
      const last = pots.at(-1);
      if (last && last.eligible.length === eligible.length) last.amount += amount;
      else pots.push({ amount, eligible });
    }
    for (const pot of pots) {
      const best = showdown ? Math.max(...pot.eligible.map(id => scores[id].value)) : null;
      const winners = pot.eligible.filter(id => !showdown || scores[id].value === best);
      const fromSmallBlind = seat => (seat + seatCount - s.dealer - 1) % seatCount;
      winners.sort((a, b) => fromSmallBlind(a) - fromSmallBlind(b));
      const chips = pot.amount * 2;
      const share = Math.floor(chips / winners.length);
      const remainder = chips % winners.length;
      pot.winners = winners;
      pot.awards = winners.map((seat, index) => {
        const amount = (share + Number(index < remainder)) / 2;
        payouts[seat] += amount;
        return { seat, amount };
      });
    }
    s.phase = 'result';
    s.actor = null;
    for (const p of s.seats) {
      p.inStreet = 0;
      if (!payouts[p.id]) continue;
      p.stack += payouts[p.id];
      s.pot -= payouts[p.id];
      event(s, p.id, 'award', '获池 ' + payouts[p.id] + ' BB', payouts[p.id]);
    }
    const winners = s.seats.filter(p => payouts[p.id] > 0).map(p => p.id);
    s.outcome = {
      pot: totalPot, net: s.seats[s.hero].stack - s.seats[s.hero].startStack, showdown, winners, pots, payouts,
      handNames: scores.map(score => score ? handNames[score.category] : null)
    };
    return s;
  }

  function advance(current, observe, {researchAvailable = true} = {}) {
    const s = copy(current);
    if (s.phase === 'opponent') {
      const options = legal(s);
      const {action, trace} = computerChoice(s, options, researchAvailable);
      const next = applyAction(s, action, options, observe);
      next.decisionTraces = {version:1, entries:[...(s.decisionTraces?.entries ?? []), trace]};
      return next;
    }
    if (s.phase !== 'deal') throw new RangeError('等待玩家行动或下一手');
    if (s.street === 'river') return settle(s, true);
    s.street = streets[streets.indexOf(s.street) + 1];
    s.deckIndex++; // Burn one card before each new street.
    const count = s.street === 'flop' ? 3 : 1;
    const cards = s.deck.slice(s.deckIndex, s.deckIndex + count);
    s.deckIndex += count;
    s.board = [...s.board, ...cards];
    for (const p of s.seats) {
      p.inStreet = 0;
      p.actedAt = null;
      if (!p.folded) { p.lastAction = ''; p.lastKind = ''; }
    }
    s.currentBet = 0;
    s.increment = 1;
    s.raises = 0;
    event(s, null, 'deal', '发' + streetNames[s.street], 0, cards);
    observe?.(s);
    return selectActor(s, s.dealer);
  }

  function canNext(s) {
    return s.phase === 'result' && (s.config.gameMode === 'scenario' || s.config.aiRebuyBelow > 0 ||
      s.seats.some(p => p.id !== s.hero && p.stack > 0));
  }

  function finishFolded(s, {foldOnTurn = false, researchAvailable = true} = {}) {
    if (s.config.gameMode !== 'free' || (!s.seats[s.hero].folded && !foldOnTurn))
      throw new RangeError('只能跳过自由模式中已弃牌或预约弃牌的牌局');
    while (s.phase !== 'result') s = s.phase === 'hero' ? act(s, 'fold') : advance(s, undefined, {researchAvailable});
    return s;
  }

  // Keep presentation choices on the hand, independent of later profile edits.
  // Omit missing fields so pre-existing records still match on restoration.
  function presentation({gender, voice}) {
    return {
      ...(gender !== undefined && {gender}),
      ...(voice !== undefined && {voice})
    };
  }

  function next(s, options = {}) {
    if (s.phase !== 'result') throw new RangeError('本手尚未结束');
    if (!canNext(s)) throw new RangeError('对手筹码已用尽，本桌已结束');
    const { seed } = options;
    const setup = {config: s.config, seed, lineupSeed: s.lineupSeed, handNumber: s.handNumber + 1};
    if (s.config.scenario?.seatCounts) {
      const nextHand = create({...setup, lineupVersion:s.version, player:s.version >= 6 ? s.seats[s.hero] : undefined});
      // Variable-size presets keep shared seats in place and add/remove seats at the end.
      for (const seat of nextHand.seats.slice(1, s.seats.length)) {
        const prior = s.seats[seat.id];
        if (prior.avatar === seat.avatar && prior.name === seat.name) Object.assign(seat, presentation(prior));
        if (s.version === 7) {
          if (prior.policy === undefined) delete seat.policy;
          else seat.policy = opponentStyles.normalizePolicy(prior.policy);
        }
      }
      const reads = Object.entries(riverReads.afterHand(s) ?? {}).filter(([id]) => Number(id) < nextHand.seats.length);
      if (reads.length) nextHand.riverReads = structuredClone(Object.fromEntries(reads));
      return nextHand;
    }
    const hand = {...setup, lineup: s.version >= 6 ? s.seats : undefined, lineupVersion: s.version,
      riverReads:riverReads.afterHand(s)};
    if (s.config.scenario) return create(hand);
    const {startingStack, aiRebuyBelow} = s.config;
    const topUps = s.seats.map(p => {
      if (p.id === s.hero) return p.stack === 0 ? startingStack : 0;
      return p.stack < aiRebuyBelow ? Math.max(0, startingStack - p.stack) : 0;
    });
    const stacks = s.seats.map(p => p.stack + topUps[p.id]);
    const funded = s.seats.filter(p => stacks[p.id] > 0).map(p => p.id);
    const after = id => funded.find(nextId => nextId > id) ?? funded[0];
    // When a table becomes heads-up the big blind advances first; the other seat is the button/SB.
    const dealer = funded.length === 2 ? after(after(s.seats.find(p => p.position === 'BB').id)) : after(s.dealer);
    return create({...hand, dealer, stacks, topUps});
  }

  function view(s, {showAiCards = false} = {}) {
    const { handNumber, dealer, hero, actor, phase, street, pot } = s;
    const last = s.events.at(-1);
    const showOpponents = s.outcome?.showdown || (showAiCards && s.config.gameMode === 'free');
    return { config: s.config, handNumber, dealer, hero, actor, phase, street, pot, board: s.board.slice(),
      outcome: s.outcome ? structuredClone(s.outcome) : null,
      lastEvent: last ? { ...last, cards: last.cards.slice() } : null,
      seats: s.seats.map(p => ({
        id: p.id, name: p.name, ...(s.version >= 6 ? {avatar: p.avatar, ...presentation(p)} : {}),
        style: p.style,
        position: p.position, stack: p.stack, inStreet: p.inStreet,
        totalIn: p.totalIn, folded: p.folded, sittingOut: p.startStack === 0, allIn: phase !== 'result' && !p.folded && p.stack === 0,
        cards: p.id === s.hero || (showOpponents && !p.folded) ? p.cards.slice() : [],
        lastAction: p.lastAction, lastKind: p.lastKind
      }))
    };
  }

  function decisionHistory(s) {
    if (s.phase !== 'result') return [];
    const traces = new Map((s.decisionTraces?.entries ?? []).map(entry => [entry.seq, entry]));
    const board = [];
    const history = [];
    for (const event of s.events) {
      if (event.action === 'deal') board.push(...event.cards);
      if (event.seat === null || event.seat === s.hero || !['fold','check','call','bet','raise'].includes(event.action)) continue;
      const {position, style, cards} = s.seats[event.seat];
      history.push({
        seq:event.seq, seat:event.seat, street:event.street, position, style,
        board:board.slice(), holeCards:cards.slice(),
        action:{kind:event.action, amountBB:event.amount, totalBB:event.to},
        trace:structuredClone(traces.get(event.seq) ?? null)
      });
    }
    return history;
  }

  function decision(s) {
    if (s.actor === null || (s.phase !== 'hero' && s.phase !== 'opponent')) return null;
    const {actor, dealer, street, pot, currentBet, increment, raises} = s;
    const handClasses = s.config.scenario?.hands;
    return {
      version: 1, source: 'holdem-trainer', unit: 'BB',
      rules: {variant: 'no-limit-holdem', utility: 'chip-ev', smallBlind: 0.5, bigBlind: 1, ante: 0, rake: 0,
        oddChip: 'clockwise-left-of-button'},
      chance: handClasses?.length ? {model: 'conditional-deal', seat: s.hero, handClasses: handClasses.slice()}
        : {model: 'uniform-deal'},
      actor, dealer, street, pot, initialPot: 0, currentBet, minFullRaiseIncrement: increment, raises,
      board: s.board.slice(),
      seats: s.seats.map(({id, position, stack, startStack, inStreet, totalIn, folded, actedAt, cards}) => ({
        id, position, stack, startStack, inStreet, totalIn, folded, actedAt,
        sittingOut: startStack === 0, allIn: !folded && stack === 0,
        ...(id === actor ? {cards: cards.slice()} : {})
      })),
      events: s.events.map(({seq, street, seat, action, amount, to, stack, pot, cards}) => ({
        seq, street, seat, action, amount, to, stack, pot, cards: action === 'deal' ? cards.slice() : []
      })),
      potLayers: committedLayers(s.seats),
      legal: {...legal(s), actionModel: 'stepped', chipStep: 0.5}
    };
  }

  function record(s) {
    // The blind header describes real chip denominations. Action amounts and seat balances use BB.
    const table = structuredClone(s.config);
    return { version: s.version, config: table, handId: s.handId, handNumber: s.handNumber, seed: s.seed, dealer: s.dealer,
      ...(table.counts ? {lineupSeed: s.lineupSeed} : {}),
      ...(s.strategySeed !== undefined && {strategySeed:s.strategySeed}),
      hero: s.hero, smallBlind: table.smallBlind, bigBlind: table.bigBlind, chipUnit: table.smallBlind, street: s.street, phase: s.phase,
      actor: s.actor, board: s.board.slice(), pot: s.pot,
      seats: s.seats.map(p => ({
        id: p.id, name: p.name, position: p.position, startStack: p.startStack, topUp: p.topUp,
        ...(s.version >= 6 ? {avatar: p.avatar, ...presentation(p), style: p.style} : table.counts ? {style: p.style} : {}),
        ...(p.customId === undefined ? {} : {customId: p.customId}),
        ...(p.adjustments && {adjustments:{...p.adjustments}}),
        ...(p.component !== undefined && {component:p.component}),
        ...(p.policy === undefined ? {} : {policy: {...p.policy}}),
        holeCards: p.cards.slice(), stack: p.stack, totalIn: p.totalIn, folded: p.folded
      })),
      events: s.events.map(e => ({ ...e, cards: e.cards.slice() })), outcome: s.outcome ? structuredClone(s.outcome) : null,
      ...(s.decisionTraces ? {decisionTraces:structuredClone(s.decisionTraces)} : {}),
      ...(s.riverReads ? {riverReads:structuredClone(s.riverReads)} : {})
    };
  }

  function traceIndex(saved) {
    const traces = saved.decisionTraces;
    if (traces?.version !== 1 || !Array.isArray(traces.entries) || traces.entries.length > saved.events.length) return new Map();
    const index = new Map();
    for (const entry of traces.entries) {
      if (!Number.isSafeInteger(entry?.seq) || entry.seq < 0 || entry.seq >= saved.events.length) continue;
      index.set(entry.seq, index.has(entry.seq) ? null : entry);
    }
    return index;
  }

  function restoreTrace(entry, s, event) {
    if (!entry || s.phase !== 'opponent' || entry.seat !== s.actor) return null;
    const player = s.seats[s.actor];
    const expectedPolicy = policyFor(s);
    const {seq, seat, policy, revision, roll, potBB, stackBB, legal:options, steps} = entry;
    const unavailable = expectedPolicy === 'minimax-all' && policy === 'gto';
    if ((!unavailable && policy !== expectedPolicy) || !Number.isSafeInteger(revision) || revision < 1 ||
        roll !== random({rng:s.rng}) || potBB !== s.pot || stackBB !== player.stack) return null;

    const actions = ['fold','check','call','bet','raise'];
    const amounts = ['callAmount','minTo','maxTo'];
    if (!options || !actions.every(kind => typeof options[kind] === 'boolean') ||
        !amounts.every(name => validChips(options[name])) || !actions.includes(event.action) || !options[event.action]) return null;
    if (event.action === 'call' && event.amount !== options.callAmount) return null;
    if ((event.action === 'bet' || event.action === 'raise') && (event.to < options.minTo || event.to > options.maxTo)) return null;

    if (!Array.isArray(steps) || steps.length > 32) return null;
    const selection = steps.at(-1);
    if (policy === 'gto') {
      if (s.version === 8 ? steps.length !== 1 || selection?.stage !== 'fallback' || selection.reason !== (unavailable ? unavailableReason : singleStreetReason(s))
        : steps.length !== 0) return null;
    } else if (selection?.stage !== 'selection' || typeof selection.reason !== 'string') return null;
    if (policy === 'minimax-all') {
      const distribution = steps[0];
      if (steps.length !== 2 || distribution?.stage !== 'distribution' || distribution.component !== player.component ||
          !Array.isArray(distribution.actions) || distribution.actions.some(a => !a || typeof a !== 'object' ||
            Object.keys(a).some(key => !['kind','total','probability'].includes(key)))) return null;
      try {
        const selected = sampleFrozen(distribution.actions, legal(s), roll);
        if (selected.kind !== event.action || (['bet','raise'].includes(selected.kind) && selected.total !== event.to)) return null;
      } catch { return null; }
    }
    // A range summary contains distributions and a bounded list of public observations.
    // Older scalar-only traces use the same envelope and keep their original fields.
    const validField = (value, depth) => {
      if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return true;
      if (typeof value === 'string') return value.length <= 256;
      if (!value || typeof value !== 'object' || depth >= 6) return false;
      const fields = Object.entries(value);
      return fields.length <= Math.max(policy === 'minimax-all' ? 202 : 48, s.events.length) &&
        fields.every(([key, child]) => key.length <= 64 && validField(child, depth + 1));
    };
    if (!steps.every(step => step && typeof step.stage === 'string' && validField(step, 0))) return null;
    return {
      seq, seat, policy, revision, roll, potBB, stackBB,
      legal:Object.fromEntries([...actions, ...amounts].map(name => [name, options[name]])),
      steps:structuredClone(steps)
    };
  }

  function rebuild(saved, {observe, afterStep} = {}) {
    if (![2, 3, 4, 5, 6, 7, 8].includes(saved?.version) || !Array.isArray(saved.seats) || !Array.isArray(saved.events))
      throw new RangeError('此记录版本或格式不可恢复');
    // All version-2 hands were six-handed with the original blinds and five profiles.
    if (saved.version === 2) {
      if (Object.hasOwn(saved, 'config')) throw new RangeError('旧记录包含不支持的桌面设置');
      saved = {...saved, version: 5, config: config()};
    } else if (saved.version < 5) {
      if (!saved.config || Object.hasOwn(saved.config, 'aiRebuyBelow')) throw new RangeError('旧记录包含不支持的桌面设置');
      if (saved.version === 3 && (!Array.isArray(saved.config.styles) || Object.hasOwn(saved.config, 'mode')))
        throw new RangeError('旧记录缺少有效的逐席牌风');
      saved = {...saved, version: 5, config: {...saved.config, aiRebuyBelow: defaultRebuy}};
    }
    const tracesByEvent = traceIndex(saved);
    const restoredTraces = [];
    let s = create({ config: saved.config, seed: saved.seed, lineupSeed: saved.lineupSeed, strategySeed:saved.strategySeed,
      dealer: saved.dealer, handNumber: saved.handNumber,
      stacks: saved.seats.map(p => p.startStack), topUps: saved.seats.map(p => p.topUp),
      lineup: saved.version >= 6 ? saved.seats : undefined, lineupVersion: saved.version, riverReads:saved.riverReads }, observe);
    afterStep?.(s);
    while (s.events.length < saved.events.length) {
      if (s.phase === 'result') throw new RangeError('结算后存在额外操作');
      const e = saved.events[s.events.length];
      const trace = restoreTrace(tracesByEvent.get(s.events.length), s, e);
      if (trace) restoredTraces.push(trace);
      s = s.phase === 'deal' ? advance(s, observe) : apply(s, { seat: e.seat, kind: e.action, total: e.to }, observe);
      afterStep?.(s);
    }
    // Rebuild public and private state from the seed and decisions; reject partial or altered records.
    function matches(expected, given) {
      if (expected === given) return true;
      if (!expected || !given || typeof expected !== 'object' || typeof given !== 'object') return false;
      if (Array.isArray(expected) !== Array.isArray(given)) return false;
      const keys = Object.keys(expected);
      return keys.length === Object.keys(given).length && keys.every(key => matches(expected[key], given[key]));
    }
    const {decisionTraces, ...savedHand} = saved;
    if (!matches(record(s), savedHand)) throw new RangeError('牌局记录与实际行动不符');
    if (restoredTraces.length) s.decisionTraces = {version:1, entries:restoredTraces};
    return s;
  }

  function restore(saved) {
    return rebuild(saved);
  }

  function replay(saved, {showAiCards = false} = {}) {
    if (saved?.phase !== 'result') throw new RangeError('只能回放已结算的牌局');
    const frames = [];
    let seen = 0;

    function collect(s, kind = s.events.at(-1)?.action ?? 'opening') {
      const state = view(s);
      if (showAiCards) {
        for (const seat of state.seats) {
          if (!seat.folded) seat.cards = s.seats[seat.id].cards.slice();
        }
      }
      const events = s.events.slice(seen).map(event => ({...event, cards:event.cards.slice()}));
      frames.push({kind, state, event:kind === 'result' ? null : events[0] ?? null, events});
      seen = s.events.length;
    }

    const finish = rebuild(saved, {
      observe:collect,
      afterStep(s) {
        const {state} = frames.at(-1);
        // If actor selection also changes the ledger, the preceding frame has no pending action.
        if (s.phase === 'result' || s.events.length > seen) {
          state.actor = null;
          state.phase = 'deal';
          collect(s, s.phase === 'result' ? 'result' : undefined);
          return;
        }
        state.actor = s.actor;
        state.phase = s.phase;
      }
    });
    return {handId:finish.handId, frames};
  }

  globalThis.Hand = Object.freeze({ config, sameConfig, restartCounts, seatNames, aiRebuyOptions, scenarioHands, scenarioPositions,
    create, canNext, finishFolded, next, legal, act, advance, apply, view, decision, decisionHistory, record, restore, replay });
})();
