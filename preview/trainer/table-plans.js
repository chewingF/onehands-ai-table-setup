(() => {
  'use strict';
  if (typeof module === 'object' && module.exports) require('./hand.js');

  const LIMIT = 5;
  const NAME_LIMIT = 10;
  const SHARE_PREFIX = 'OH1.';
  const SHARE_FRAGMENT = '#plan=';
  const SHARE_CODE_LIMIT = 2048;
  const SHARE_INPUT_LIMIT = 4096;
  const shareFields = new Set(['seatCount', 'smallBlind', 'bigBlind', 'startingStack', 'aiRebuyBelow',
    'gameMode', 'mode', 'styles', 'counts', 'preset']);
  const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, {granularity:'grapheme'}) : null;
  const eastAsian = /[\p{Script_Extensions=Han}\p{Script_Extensions=Hangul}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Bopomofo}\p{Script=Yi}]/u;
  const fullwidthForm = /[\u3000-\u303f\ufe10-\ufe19\ufe30-\ufe6b\uff01-\uff60\uffe0-\uffe6]/u;
  const halfwidthForm = /^[\uff61-\uffdc\uffe8-\uffee]/u;
  const emoji = /[\p{Emoji_Presentation}\ufe0f\u20e3]/u;

  function nameLength(name) {
    let halfUnits = 0;
    const trimmed = name.trim();
    // Older browsers can still group Latin accents, flag pairs and joined emoji.
    const parts = graphemes?.segment(trimmed) ?? trimmed.normalize('NFC').matchAll(/(?:\p{Regional_Indicator}{2}|.)[\p{M}\p{Emoji_Modifier}]*(?:\u200d.[\p{M}\p{Emoji_Modifier}]*)*/gsu);
    for (const part of parts) {
      const segment = part.segment ?? part[0];
      const wide = !halfwidthForm.test(segment) &&
        (eastAsian.test(segment) || fullwidthForm.test(segment) || emoji.test(segment));
      halfUnits += wide ? 2 : 1;
    }
    return halfUnits / 2;
  }
  const plansKey = 'onehands.table.plans.v1';
  const lastKey = 'onehands.table.last.v1';
  const scenarioPlansKey = 'onehands.scenario.plans.v1';
  // A storage event with a null key means another tab cleared every key.
  const isStorageKey = key => key === null || key === plansKey || key === lastKey;
  const storageError = () => new Error('无法访问浏览器存储，请检查存储权限或可用空间后重试。');

  function snapshot(raw, allowPreset) {
    if (!raw || !['seatCount', 'smallBlind', 'bigBlind', 'startingStack'].every(key => Number.isFinite(raw[key])))
      throw new Error('请先完成牌桌设置。');
    if (raw.gameMode === 'scenario') throw new Error('请在情景训练保存这组条件。');
    const mode = raw.mode ?? 'seats';
    if (mode === 'preset' && !allowPreset) throw new Error('请从「按配置随机」或「按座位指定」保存个人方案。');
    if (mode === 'seats' && !Array.isArray(raw.styles)) throw new Error('请为每个对手指定牌风。');
    return Hand.config(raw);
  }
  function scenarioSnapshot(raw) {
    if (raw?.gameMode !== 'scenario') throw new Error('请先完成情景设置。');
    return Hand.config(raw);
  }

  function recipeSnapshot(raw, allowPreset) {
    const config = snapshot(raw, allowPreset);
    if (config.customCount) throw new Error('请从开桌设置保存或分享牌风配置。');
    return config;
  }

  function base64url(bytes) {
    return btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function encodeShare(config) {
    const json = JSON.stringify(recipeSnapshot(config, true));
    const bytes = new TextEncoder().encode(json);
    return SHARE_PREFIX + base64url(String.fromCharCode(...bytes));
  }

  function shareCode(input) {
    let code = input.trim();
    if (code.startsWith(SHARE_PREFIX)) return code;
    if (!code.startsWith('#')) {
      const {protocol, hash} = new URL(code);
      if (!['http:', 'https:', 'file:'].includes(protocol)) throw new Error();
      code = hash;
    }
    return code.startsWith(SHARE_FRAGMENT) ? code.slice(SHARE_FRAGMENT.length) : '';
  }

  function decodeShare(input) {
    try {
      if (typeof input !== 'string' || input.length > SHARE_INPUT_LIMIT) throw new Error();
      const code = shareCode(input);
      if (!/^OH1\.[A-Za-z0-9_-]+$/.test(code) || code.length > SHARE_CODE_LIMIT) throw new Error();
      const encoded = code.slice(SHARE_PREFIX.length);
      const bytes = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
      if (base64url(bytes) !== encoded) throw new Error();
      const json = new TextDecoder('utf-8', {fatal:true}).decode(Uint8Array.from(bytes, byte => byte.charCodeAt(0)));
      const raw = JSON.parse(json);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).every(key => shareFields.has(key)))
        throw new Error();
      const config = snapshot(raw, true);
      // A preset's recipe is derived. Reject conflicting counts instead of silently ignoring them.
      if (config.mode === 'preset' && Object.hasOwn(raw, 'counts')) {
        const counts = raw.counts;
        if (!counts || typeof counts !== 'object' || Array.isArray(counts) ||
            !Object.keys(counts).every(id => Object.hasOwn(config.counts, id)) ||
            !Object.entries(config.counts).every(([id, n]) => (Object.hasOwn(counts, id) ? counts[id] : 0) === n))
          throw new Error();
      }
      return config;
    } catch {
      throw new Error('分享码无效或版本不受支持。');
    }
  }

  function read(key, env) {
    let value;
    try { value = env.localStorage.getItem(key); }
    catch { throw storageError(); }
    if (!value) return null;
    try { return JSON.parse(value); }
    catch { return null; }
  }
  function readPlans(env, key, parse) {
    const items = read(key, env);
    const plans = [];
    if (!Array.isArray(items)) return plans;
    for (const item of items) {
      if (typeof item?.id !== 'string' || !/^plan-[a-zA-Z0-9-]+$/.test(item.id) || typeof item.name !== 'string') continue;
      const name = item.name.trim();
      if (!name || plans.some(p => p.id === item.id || p.name === name)) continue;
      try { plans.push({id:item.id, name, config:parse(item.config)}); }
      catch { continue; }
      if (plans.length === LIMIT) break;
    }
    return plans;
  }
  function write(key, value, env) {
    try { env.localStorage.setItem(key, JSON.stringify(value)); }
    catch { throw storageError(); }
  }

  // One read/write IndexedDB transaction at a time can access this store, including across tabs.
  // The data stays in localStorage so the startup choice can be read synchronously.
  async function withDatabaseLock(env, key, change) {
    let factory;
    try { factory = env.indexedDB; } catch { /* Storage permissions can hide IndexedDB. */ }
    if (!factory) return change();
    let db;
    try {
      db = await new Promise((resolve, reject) => {
        const request = factory.open(key);
        request.onupgradeneeded = () => request.result.createObjectStore('writes');
        request.onsuccess = () => resolve(request.result);
        request.onerror = reject;
      });
    } catch {
      // Some file:// and private contexts provide localStorage alone.
      return change();
    }
    try {
      return await new Promise((resolve, reject) => {
        let tx;
        try { tx = db.transaction('writes', 'readwrite'); }
        catch { reject(storageError()); return; }
        tx.onabort = () => reject(storageError());
        tx.objectStore('writes').get('lock').onsuccess = () => {
          try { resolve(change()); }
          catch (error) { reject(error); }
        };
      });
    } finally { db.close(); }
  }
  async function withPlansLock(env, key, change) {
    let entered = false;
    try {
      const locks = env.navigator?.locks;
      if (locks) return await locks.request(key, () => { entered = true; return change(); });
    } catch (error) {
      if (entered) throw error;
    }
    return withDatabaseLock(env, key, change);
  }

  function defaultChoice(state) {
    if (state.last) return {kind:'last', id:'last', config:state.last};
    if (state.plans.length) {
      const {id, config} = state.plans[0];
      return {kind:'plan', id, config};
    }
    return {kind:'builtin', id:'beginner', config:Hand.config({
      seatCount:6, smallBlind:5, bigBlind:10, startingStack:100, mode:'preset', preset:'beginner'
    })};
  }

  function createLibrary(env, key, parse, itemName) {
    return Object.freeze({
      LIMIT,
      isStorageKey: changed => changed === null || changed === key,
      list() {
        try { return readPlans(env, key, parse); }
        catch { return []; }
      },
      async save(name, config) {
        if (typeof name !== 'string' || !name.trim()) throw new Error('请输入方案名称。');
        name = name.trim();
        if (nameLength(name) > NAME_LIMIT) throw new Error('方案名称最多 10 个中文字符或 20 个半角字符。');
        const copy = parse(config);
        return withPlansLock(env, key, () => {
          const plans = readPlans(env, key, parse);
          if (plans.some(p => p.name === name)) throw new Error('此名称已使用，请换一个。');
          if (plans.length >= LIMIT) throw new Error('已保存 ' + LIMIT + ' 个' + itemName + '，请先删除一个。');
          const bytes = env.crypto.getRandomValues(new Uint32Array(4));
          const id = 'plan-' + Array.from(bytes, n => n.toString(16).padStart(8, '0')).join('');
          const plan = {id, name, config:copy};
          write(key, [plan, ...plans], env);
          return plan;
        });
      },
      async remove(id) {
        return withPlansLock(env, key, () => {
          const plans = readPlans(env, key, parse);
          const next = plans.filter(p => p.id !== id);
          if (next.length === plans.length) return false;
          write(key, next, env);
          return true;
        });
      }
    });
  }
  function createStore(env) {
    const library = createLibrary(env, plansKey, config => recipeSnapshot(config, false), '个人方案');
    return Object.freeze({
      LIMIT, NAME_LIMIT, nameLength, isStorageKey, defaultChoice, encodeShare, decodeShare,
      getState() {
        let last = null;
        try { last = snapshot(read(lastKey, env), true); } catch { /* A damaged last choice does not hide valid plans. */ }
        return {last, plans:library.list()};
      },
      save: library.save,
      remove: library.remove,
      remember(config) { write(lastKey, snapshot(config, true), env); }
    });
  }

  globalThis.TablePlans = createStore(globalThis);
  globalThis.ScenarioPlans = createLibrary(globalThis, scenarioPlansKey, scenarioSnapshot, '个人情景');
  if (typeof module === 'object' && module.exports) module.exports = {...globalThis.TablePlans, createStore};
})();
