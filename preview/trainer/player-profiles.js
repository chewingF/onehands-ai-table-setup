(() => {
  'use strict';

  const opponentStyles = typeof module === 'object' && module.exports ? require('./opponent-styles.js') : globalThis.OpponentStyles;
  const AVATARS = Object.freeze([
    ['panther', '黑豹'], ['ram', '岩羊'], ['owl', '灰鸮'], ['crane', '青鹤'],
    ['fox', '赤狐'], ['wolf', '灰狼'], ['leopard', '雪豹'], ['bear', '棕熊'],
    ['deer', '玄鹿'], ['rabbit', '白兔'], ['raven', '渡鸦'], ['tiger', '金虎']
  ].map(([id, label]) => Object.freeze({id, label})));
  const DEFAULT_PLAYER = Object.freeze({name:'你', avatar:'panther'});
  const MAX_CUSTOM = 10;
  const NAME_MAX = 20;
  const STORAGE_KEY = 'onehands.player-profiles.v1';
  const avatarIds = AVATARS.map(avatar => avatar.id);

  // Profiles saved before the wardrobe selector have no overrides. Match
  // the original 3D cast without rewriting their portraits or hand records.
  function genderOf(profile) {
    if (profile?.gender) return profile.gender;
    return ['rabbit','leopard'].includes(profile?.avatar) ? 'female' : 'male';
  }

  // Keep old voice fields round-trippable in saved hands. Playback always
  // follows the seated character, even if an old record has an override.
  const voiceOf = genderOf;

  function setPortrait(node, profile) {
    node.dataset.avatar = profile.avatar;
    if (profile.gender) node.dataset.gender = profile.gender;
    else delete node.dataset.gender;
  }

  function isStorageKey(key) {
    return key === null || key === STORAGE_KEY;
  }

  function isOpponentId(id) {
    return typeof id === 'string' && /^opponent-[0-9a-f]{32}$/.test(id);
  }

  function normalizeIdentity(raw) {
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    if (!name) throw new Error('请输入名称。');
    if ([...name].length > NAME_MAX) throw new Error('名称最多支持 ' + NAME_MAX + ' 个字符。');
    if (!avatarIds.includes(raw.avatar)) throw new Error('请选择一个头像。');
    const identity = {name, avatar:raw.avatar};
    for (const key of ['gender','voice']) {
      if (raw[key] === undefined) continue;
      if (raw[key] !== 'male' && raw[key] !== 'female')
        throw new Error(key === 'gender' ? '请选择牌手形象。' : '请选择行动语音。');
      identity[key] = raw[key];
    }
    return identity;
  }

  function normalizeOpponent(raw) {
    const identity = normalizeIdentity(raw);
    if (typeof raw.style !== 'string' || !Object.hasOwn(opponentStyles.labels, raw.style))
      throw new Error('请选择已有的牌风。');
    const opponent = {...identity, style:raw.style};
    if (raw.style !== 'GTO') {
      // The v1 library omits a centered set of sliders. Preserve the numbers
      // on upgrade, including 50 for every missing axis of a custom opponent.
      const adjustments = opponentStyles.normalizeAdjustments(raw.adjustments);
      const defaults = opponentStyles.adjustmentDefaults;
      if (Object.keys(defaults).some(key => adjustments[key] !== defaults[key])) opponent.adjustments = adjustments;
      else opponent.style = '灰鸮';
    }
    return opponent;
  }

  function nameKey(name) {
    return name.normalize('NFKC').toLowerCase();
  }

  function draw(pool, random) {
    return pool[Math.floor(random() * pool.length)];
  }

  function lineup(styles, player = DEFAULT_PLAYER, customBySeat = [], random = Math.random) {
    const hero = normalizeIdentity(player);
    const custom = styles.map((_, seat) => {
      const profile = customBySeat[seat];
      if (!profile) return null;
      if (!isOpponentId(profile.id)) throw new Error('请选择已保存的自定义牌手。');
      return {...normalizeOpponent(profile), customId:profile.id};
    });
    const occupied = [hero, ...custom.filter(Boolean)];
    const takenNames = new Set(occupied.map(profile => nameKey(profile.name)));
    const takenAvatars = new Set(occupied.map(profile => profile.avatar));
    return [hero, ...styles.map((style, seat) => {
      if (custom[seat]) return custom[seat];
      const names = AVATARS.filter(entry => !takenNames.has(nameKey(entry.label)));
      const avatars = AVATARS.filter(entry => !takenAvatars.has(entry.id));
      const pairs = names.filter(entry => !takenAvatars.has(entry.id));
      // Keep animal names and portraits together unless custom selections exhaust the pairs.
      const pair = pairs.length ? draw(pairs, random) : null;
      const name = (pair ?? draw(names, random)).label;
      const avatar = (pair ?? draw(avatars, random)).id;
      takenNames.add(nameKey(name));
      takenAvatars.add(avatar);
      return {name, avatar, style};
    })];
  }

  function storageError() {
    return new Error('无法保存资料，请检查浏览器的存储权限或可用空间后重试。');
  }

  function createStore(env) {
    function readStored() {
      let text;
      try { text = env.localStorage.getItem(STORAGE_KEY); }
      catch { throw storageError(); }
      let data;
      try { data = text ? JSON.parse(text) : null; }
      catch { data = null; }
      let player = DEFAULT_PLAYER;
      try { player = normalizeIdentity(data?.player); }
      catch { /* A damaged profile can fall back to the default. */ }
      const opponents = [];
      if (Array.isArray(data?.opponents)) {
        for (const row of data.opponents) {
          if (!isOpponentId(row?.id) || opponents.some(profile => profile.id === row.id)) continue;
          try { opponents.push({id:row.id, ...normalizeOpponent(row)}); }
          catch { continue; }
          if (opponents.length === MAX_CUSTOM) break;
        }
      }
      return {player, opponents};
    }

    function write(state) {
      try { env.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
      catch { throw storageError(); }
    }

    function newOpponentId() {
      const bytes = env.crypto.getRandomValues(new Uint8Array(16));
      return 'opponent-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    }

    async function withLock(change) {
      let entered = false;
      try {
        if (env.navigator?.locks) {
          return await env.navigator.locks.request(STORAGE_KEY, () => {
            entered = true;
            return change();
          });
        }
      } catch (error) {
        if (entered) throw error;
      }
      return change();
    }

    return Object.freeze({
      read() {
        try { return readStored(); }
        catch { return {player:DEFAULT_PLAYER, opponents:[]}; }
      },
      async savePlayer(raw) {
        const player = normalizeIdentity(raw);
        return withLock(() => {
          const state = readStored();
          write({...state, player});
          return player;
        });
      },
      async saveOpponent(raw) {
        const opponent = normalizeOpponent(raw);
        const id = raw.id;
        return withLock(() => {
          const state = readStored();
          const index = state.opponents.findIndex(profile => profile.id === id);
          if (id != null && index < 0) throw new Error('此牌手已删除，请刷新牌手列表。');
          if (index < 0 && state.opponents.length >= MAX_CUSTOM)
            throw new Error('已保存 10 个自定义牌手，请先删除一个。');
          const saved = {id:id ?? newOpponentId(), ...opponent};
          if (index < 0) state.opponents.push(saved);
          else state.opponents[index] = saved;
          write(state);
          return saved;
        });
      },
      async removeOpponent(id) {
        return withLock(() => {
          const state = readStored();
          const opponents = state.opponents.filter(profile => profile.id !== id);
          if (opponents.length === state.opponents.length) return false;
          write({...state, opponents});
          return true;
        });
      }
    });
  }

  globalThis.PlayerProfiles = Object.freeze({
    AVATARS, DEFAULT_PLAYER, MAX_CUSTOM, NAME_MAX, STORAGE_KEY, isStorageKey, isOpponentId, normalizeIdentity, lineup,
    genderOf, voiceOf, setPortrait,
    ...createStore(globalThis)
  });
  if (typeof module === 'object' && module.exports) module.exports = {...globalThis.PlayerProfiles, createStore};
})();
