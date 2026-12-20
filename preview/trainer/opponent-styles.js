(() => {
  'use strict';

  // Open and defend offsets are measured in preflop range tiers. Call price is
  // a share of the pot after calling. Aggression and semi-bluff are multipliers.
  const byName = Object.freeze({
    岩羊: Object.freeze({ openOffset: -0.85, defendOffset: -0.50, callPriceOffset: -0.025, aggression: 1.18, semiBluff: 0.58 }),
    灰鸮: Object.freeze({ openOffset:  0,    defendOffset:  0,    callPriceOffset:  0,     aggression: 1,    semiBluff: 1    }),
    青鹤: Object.freeze({ openOffset:  0.55, defendOffset:  0.80, callPriceOffset:  0.065, aggression: 0.52, semiBluff: 0.42 }),
    赤狐: Object.freeze({ openOffset:  0.35, defendOffset:  0.15, callPriceOffset:  0.012, aggression: 1.08, semiBluff: 1.95 }),
    灰狼: Object.freeze({ openOffset:  0.85, defendOffset:  0.35, callPriceOffset:  0.030, aggression: 1.50, semiBluff: 1.25 })
  });

  // Historical v7 seats resolved sliders relative to these five templates.
  const templates = Object.freeze({
    岩羊: Object.freeze({ openOffset: -1, defendOffset: -0.65, callPriceOffset: -0.035, aggression: 1.20, semiBluff: 0.55, raiseAggression: 1.28, escalation: 0.12, limpOffset: -0.4 }),
    灰鸮: Object.freeze({ openOffset: 0.15, defendOffset: 0.25, callPriceOffset: 0.015, aggression: 1, semiBluff: 1, raiseAggression: 1, escalation: 0, limpOffset: 0.3 }),
    青鹤: Object.freeze({ openOffset: 0.65, defendOffset: 1.05, callPriceOffset: 0.093, aggression: 0.44, semiBluff: 0.36, raiseAggression: 0.32, escalation: 0, limpOffset: 0.8 }),
    赤狐: Object.freeze({ openOffset: 0.35, defendOffset: 0.15, callPriceOffset: 0.012, aggression: 1.08, semiBluff: 1.95, raiseAggression: 1.02, escalation: 0.22, limpOffset: 0 }),
    灰狼: Object.freeze({ openOffset: 0.95, defendOffset: 0.55, callPriceOffset: 0.020, aggression: 1.50, semiBluff: 1.25, raiseAggression: 1.48, escalation: 0.38, limpOffset: 0.05 })
  });

  // These keys are persisted in table plans and share codes. They identify a
  // style preset and have no bearing on the seat's name or portrait.
  const labels = Object.freeze({ 岩羊: '紧凶', 灰鸮: '均衡', 青鹤: '松跟', 赤狐: '半诈唬', 灰狼: '松凶', GTO: 'GTO-lite' });
  const gtoDescription = 'GTO-lite（近似 GTO）';
  const adjustmentDefaults = Object.freeze({width:50, stickiness:50, aggression:50, escalation:50});
  const adjustmentKeys = Object.keys(adjustmentDefaults);
  const adjustmentPresets = Object.freeze({
    灰鸮: adjustmentDefaults,
    岩羊: Object.freeze({width:12, stickiness:20, aggression:65, escalation:65}),
    青鹤: Object.freeze({width:70, stickiness:95, aggression:15, escalation:10}),
    赤狐: Object.freeze({width:57, stickiness:42, aggression:87, escalation:52}),
    灰狼: Object.freeze({width:83, stickiness:58, aggression:92, escalation:78})
  });
  const policyBounds = {
    openOffset: [-2.5, 2.5],
    defendOffset: [-2, 2],
    callPriceOffset: [-0.12, 0.12],
    aggression: [0.25, 2.25],
    semiBluff: [0.25, 2],
    raiseAggression: [0.25, 2.25],
    escalation: [0, 1]
  };
  const currentPolicyBounds = {
    ...policyBounds,
    callPriceOffset: [-0.12, 0.15],
    aggression: [0.2, 2.25],
    raiseAggression: [0.15, 2.25],
    limpOffset: [-2, 2]
  };

  function isParameterObject(value) {
    if (!value || typeof value !== 'object') return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function normalizeAdjustments(input) {
    if (input === undefined) return adjustmentDefaults;
    if (!isParameterObject(input) || !Reflect.ownKeys(input).every(key => Object.hasOwn(adjustmentDefaults, key)))
      throw new RangeError('牌风调整格式错误。');
    const entries = adjustmentKeys.map(key => {
      const value = Object.hasOwn(input, key) ? input[key] : adjustmentDefaults[key];
      if (!Number.isInteger(value) || value < 0 || value > 100)
        throw new RangeError('牌风调整值须为 0 至 100 的整数。');
      return [key, value === 0 ? 0 : value];
    });
    return Object.freeze(Object.fromEntries(entries));
  }

  function normalizePolicy(profile) {
    if (!isParameterObject(profile)) throw new RangeError('牌风参数格式错误。');
    const bounds = Object.hasOwn(profile, 'limpOffset') ? currentPolicyBounds : policyBounds;
    if (Reflect.ownKeys(profile).length !== Object.keys(bounds).length) throw new RangeError('牌风参数格式错误。');
    const entries = Object.entries(bounds).map(([key, [min, max]]) => {
      const value = profile[key];
      if (!Object.hasOwn(profile, key) || !Number.isFinite(value) || value < min || value > max)
        throw new RangeError('牌风参数格式错误。');
      return [key, value === 0 ? 0 : value];
    });
    return Object.freeze(Object.fromEntries(entries));
  }

  function resolveLegacy(style, adjustments) {
    if (style === 'GTO') return null;
    if (typeof style !== 'string' || !Object.hasOwn(templates, style)) throw new RangeError('请选择已有的牌风。');
    const base = templates[style];
    const values = normalizeAdjustments(adjustments);
    const shift = key => (values[key] - adjustmentDefaults[key]) / 50;
    const width = shift('width');
    const stickiness = shift('stickiness');
    const escalation = shift('escalation');
    // At 50 a slider returns its template value. Escalation ranges from
    // disabling the extra lines to taking them at their highest frequencies.
    return normalizePolicy({
      openOffset: base.openOffset + 1.5 * width,
      defendOffset: base.defendOffset + 0.8 * width,
      callPriceOffset: base.callPriceOffset + 0.05 * stickiness,
      aggression: base.aggression * (1 + 0.5 * shift('aggression')),
      semiBluff: base.semiBluff,
      raiseAggression: base.raiseAggression * (1 + 0.5 * escalation),
      escalation: base.escalation + escalation * (escalation < 0 ? base.escalation : 1 - base.escalation),
      limpOffset: base.limpOffset + 1.2 * stickiness
    });
  }

  function resolve(style, adjustments) {
    if (style === 'GTO') return null;
    if (typeof style !== 'string' || !Object.hasOwn(adjustmentPresets, style)) throw new RangeError('请选择已有的牌风。');
    const values = normalizeAdjustments(adjustments === undefined ? adjustmentPresets[style] : adjustments);
    const width = (values.width - 50) / 50;
    const stickiness = (values.stickiness - 50) / 50;
    const initiative = (values.aggression - 50) / 50;
    const escalation = (values.escalation - 50) / 50;
    // Initiative favors betting draws. Highly aggressive reraisers put more
    // of that extra pressure into the ordinary raise and overbet branches.
    const drawPressure = initiative * (1 - Math.max(0, escalation));
    return normalizePolicy({
      openOffset: 0.15 + 1.5 * width,
      defendOffset: 0.25 + width,
      callPriceOffset: 0.015 + 0.09 * stickiness,
      limpOffset: 0.3 + 1.2 * stickiness,
      aggression: Math.max(0.2, 1 + (initiative < 0 ? 0.8 : 0.6) * initiative),
      semiBluff: Math.max(0.25, 1 + (initiative < 0 ? initiative : drawPressure)),
      raiseAggression: 1 + 0.8 * escalation,
      escalation: Math.max(0, escalation)
    });
  }

  // Take the first N opponents, then shuffle their styles into the physical seats.
  const presets = Object.freeze({
    beginner: Object.freeze({ label: '新手局', description: '以均衡和松跟为主，练习跟注和价值下注。',
      styles: Object.freeze(['灰鸮', '青鹤', '灰鸮', '青鹤', '灰鸮', '青鹤', '灰鸮', '青鹤']) }),
    home: Object.freeze({ label: '家庭局', description: '多人爱看翻牌，偶尔有人主动加注。',
      styles: Object.freeze(['青鹤', '灰狼', '灰鸮', '青鹤', '赤狐', '青鹤', '灰鸮', '青鹤']) }),
    advanced: Object.freeze({ label: '高玩局', description: '加入 GTO-lite、紧凶与松凶，练习面对加注。',
      styles: Object.freeze(['GTO', '岩羊', 'GTO', '灰狼', '赤狐', 'GTO', '岩羊', '灰狼']) })
  });
  globalThis.OpponentStyles = Object.freeze({
    byName, labels, presets, neutral: byName.灰鸮, adjustmentDefaults, adjustmentPresets, normalizeAdjustments,
    gtoDescription, normalizePolicy, resolve, resolveLegacy
  });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.OpponentStyles;
})();
