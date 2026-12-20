(() => {
  'use strict';

  const commonJS = typeof module === 'object' && module.exports;
  if (commonJS) require('./hand.js');
  const { Hand, RiverReads } = globalThis;
  const secureRandom = commonJS ? require('node:crypto').webcrypto : globalThis.crypto;
  const wordRange = 2 ** 32;

  const seatCount = 6;
  const startingStack = 100;
  const maxRooms = 64;
  const idleTime = 2 * 60 * 60 * 1000;
  const presenceTime = 10_000;
  const turnTime = 30_000;
  const botDelay = 650;
  const dealDelay = 400;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const avatars = ['panther', 'ram', 'owl', 'crane', 'fox', 'wolf'];
  const tableConfig = Hand.config({ seatCount, smallBlind: 10, bigBlind: 20, startingStack,
    aiRebuyBelow: 0, gameMode: 'free' });
  const actions = new Set(['fold', 'check', 'call', 'bet', 'raise']);
  const humanRules = Object.freeze({ allowFreeFold: true });

  class RoomError extends Error {
    constructor(status, code, message) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }

  function randomWord() {
    return secureRandom.getRandomValues(new Uint32Array(1))[0];
  }

  function randomIndex(bound) {
    const limit = wordRange - wordRange % bound;
    let word;
    do { word = randomWord(); } while (word >= limit);
    return word % bound;
  }

  function seatToken() {
    const bytes = secureRandom.getRandomValues(new Uint8Array(24));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
  }

  function playerName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || [...name].length > 20 || /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
      throw new RoomError(400, 'invalid_name', '请输入 1 至 20 个字符的昵称。');
    }
    return name;
  }

  function connected(member, time) {
    return time - member.lastSeen <= presenceTime;
  }

  function canStart(room, time) {
    return !room.hand && Array.from(room.members.values()).filter(member => connected(member, time)).length >= 2;
  }

  function publicHand(room, member, time) {
    const hand = room.hand;
    const state = Hand.view({ ...hand, hero: member.seat });
    const relative = seat => seat === null ? null : (seat - member.seat + seatCount) % seatCount;
    const rotate = values => [...values.slice(member.seat), ...values.slice(0, member.seat)];
    const events = hand.events.map(event => ({ ...event, seat: relative(event.seat), cards: event.cards.slice() }));
    const seats = rotate(state.seats.map(seat => {
      const person = room.members.get(seat.id);
      const departed = room.departed.has(seat.id);
      return { ...seat, id: relative(seat.id), startStack: hand.seats[seat.id].startStack, topUp: hand.seats[seat.id].topUp,
        style: person || departed ? null : seat.style, human: Boolean(person) || departed,
        connected: person ? connected(person, time) : departed ? false : null, departed };
    }));
    const outcome = state.outcome;
    if (outcome) {
      const viewer = hand.seats[member.seat];
      outcome.net = viewer.stack - viewer.startStack;
      outcome.winners = outcome.winners.map(relative);
      outcome.payouts = rotate(outcome.payouts);
      outcome.handNames = rotate(outcome.handNames);
      for (const pot of outcome.pots) {
        pot.eligible = pot.eligible.map(relative);
        pot.winners = pot.winners.map(relative);
        for (const award of pot.awards) award.seat = relative(award.seat);
      }
    }
    const actor = relative(state.actor);
    const phase = actor === null ? state.phase : actor === 0 ? 'hero' : 'opponent';
    return { ...state, hero: 0, actor, phase, dealer: relative(state.dealer), seats, outcome, events,
      handId: `${room.code}-${hand.handNumber}`, lastEvent: events.at(-1) ?? null };
  }

  function snapshot(room, member, time) {
    const host = room.host === member.seat;
    const hand = room.hand;
    const members = Array.from(room.members.values(), person => ({
      seat: person.seat, name: person.name, host: room.host === person.seat, connected: connected(person, time),
    })).sort((left, right) => left.seat - right.seat);
    return { code: room.code, revision: room.revision, status: hand ? 'playing' : 'waiting', members, host,
      seat: member.seat, canStart: host && canStart(room, time), canNext: host && hand?.phase === 'result',
      hand: hand ? publicHand(room, member, time) : null,
      legal: hand?.actor === member.seat ? Hand.legal(hand, humanRules) : null,
      deadline: room.members.has(hand?.actor) ? room.nextAt : null, serverNow: time };
  }

  function commit(room, hand, time) {
    room.hand = hand;
    room.revision++;
    if (hand.phase === 'result') room.nextAt = null;
    else if (hand.phase === 'deal') room.nextAt = time + dealDelay;
    else if (room.members.has(hand.actor)) room.nextAt = time + turnTime;
    else if (room.departed.has(hand.actor)) room.nextAt = time;
    else room.nextAt = time + botDelay;
  }

  function deal(room, time) {
    const prior = room.hand;
    let riverReads;
    if (prior) {
      // A timeout or forced departure is not a deliberate response to a wager.
      // A completed observation earlier on the river still counts.
      const observed = RiverReads.afterHand({...prior, events:room.voluntaryEvents ?? prior.events});
      if (observed) {
        riverReads = {...observed};
        // Vacated human seats will be occupied by bots on this deal.
        for (const seat of room.departed) delete riverReads[seat];
      }
    }
    const topUps = prior?.seats.map(seat => seat.stack === 0 ? startingStack : 0);
    const lineup = avatars.map((avatar, seat) => ({ avatar,
      name: room.members.get(seat)?.name ?? (seat === 0 ? '黑豹' : Hand.seatNames[seat]),
      style: tableConfig.styles[seat - 1],
    }));
    const hand = Hand.create({ config: tableConfig, lineup, lineupVersion: 8,
      seed: randomWord(), randomDeckIndex: randomIndex, riverReads,
      handNumber: prior ? prior.handNumber + 1 : 1,
      dealer: prior ? (prior.dealer + 1) % seatCount : randomIndex(seatCount),
      ...(prior ? { topUps, stacks: prior.seats.map(seat => seat.stack + topUps[seat.id]) } : {}),
    });
    room.departed.clear();
    room.voluntaryEvents = null;
    commit(room, hand, time);
  }

  function applyAction(hand, kind, total) {
    return Hand.apply(hand, { seat: hand.actor, kind, total }, undefined, humanRules);
  }

  function advanceDue(room, time) {
    if (room.nextAt === null || time < room.nextAt) return;
    const hand = room.hand;
    let next;
    if (hand.phase === 'deal') next = Hand.advance(hand);
    else if (room.departed.has(hand.actor) || room.members.has(hand.actor)) {
      if (hand.street === 'river') room.voluntaryEvents ??= hand.events;
      const check = !room.departed.has(hand.actor) && Hand.legal(hand).check;
      next = applyAction(hand, check ? 'check' : 'fold');
    }
    else next = Hand.advance({ ...hand, phase: 'opponent' });
    commit(room, next, time);
  }

  function requireHost(room, member) {
    if (room.host !== member.seat) throw new RoomError(403, 'host_only', '只有房主可以执行此操作。');
  }

  function requireRevision(room, revision) {
    if (room.revision !== revision) throw new RoomError(409, 'stale_room', '桌况已更新，请根据当前牌桌操作。');
  }

  function createRooms({ now = Date.now } = {}) {
    if (!secureRandom?.getRandomValues) {
      throw new RoomError(503, 'crypto_unavailable', '此浏览器无法安全发牌。');
    }
    const rooms = new Map();
    const sessions = new Map();

    function removeRoom(room) {
      rooms.delete(room.code);
      for (const member of room.members.values()) sessions.delete(member.token);
    }

    function findRoom(code, time) {
      const room = rooms.get(code);
      if (!room || room.expiresAt > time) return room;
      removeRoom(room);
      return undefined;
    }

    function addMember(room, name, time) {
      let seat = 0;
      while (room.members.has(seat)) seat++;
      const token = seatToken();
      const member = { name, seat, token, lastSeen: time };
      room.members.set(seat, member);
      room.revision++;
      room.expiresAt = time + idleTime;
      sessions.set(token, { room, member });
      return { token, room: snapshot(room, member, time) };
    }

    function access(token) {
      const time = now();
      const session = sessions.get(token);
      if (!session || !findRoom(session.room.code, time)) {
        throw new RoomError(401, 'invalid_session', '座位已失效，请重新创建或加入房间。');
      }
      const { room, member } = session;
      member.lastSeen = time;
      room.expiresAt = time + idleTime;
      advanceDue(room, time);
      return { room, member, time };
    }

    return {
      create({ name } = {}) {
        const time = now();
        name = playerName(name);
        for (const code of rooms.keys()) findRoom(code, time);
        if (rooms.size >= maxRooms) throw new RoomError(503, 'rooms_full', '本机的联机房间已满。');
        let code;
        do {
          code = Array.from({ length: 6 }, () => alphabet[randomIndex(alphabet.length)]).join('');
        } while (rooms.has(code));
        const room = { code, host: 0, revision: 0, members: new Map(), departed: new Set(), hand: null, nextAt: null };
        rooms.set(code, room);
        return addMember(room, name, time);
      },
      join({ code, name } = {}) {
        const time = now();
        const room = findRoom(typeof code === 'string' ? code.trim().toUpperCase() : '', time);
        if (!room) throw new RoomError(404, 'room_missing', '找不到房间，请检查房间码。');
        if (room.hand) throw new RoomError(409, 'room_started', '房间已开局，请联系房主另开一桌。');
        if (room.members.size >= seatCount) throw new RoomError(409, 'room_full', '房间已满。');
        return addMember(room, playerName(name), time);
      },
      state(token) {
        const { room, member, time } = access(token);
        return snapshot(room, member, time);
      },
      start(token, { revision } = {}) {
        const { room, member, time } = access(token);
        requireHost(room, member);
        requireRevision(room, revision);
        if (room.hand) throw new RoomError(409, 'room_started', '房间已开局。');
        if (!canStart(room, time)) throw new RoomError(409, 'need_players', '至少需要两位在线玩家才能开局。');
        deal(room, time);
        return snapshot(room, member, time);
      },
      act(token, { revision, kind, total } = {}) {
        const { room, member, time } = access(token);
        requireRevision(room, revision);
        if (room.hand?.actor !== member.seat) throw new RoomError(409, 'not_your_turn', '此时尚未轮到你。');
        if (!actions.has(kind)) throw new RoomError(400, 'invalid_action', '请选择合法的动作。');
        let hand;
        try { hand = applyAction(room.hand, kind, total); }
        catch (error) {
          if (!(error instanceof RangeError)) throw error;
          throw new RoomError(400, 'invalid_action', error.message);
        }
        commit(room, hand, time);
        return snapshot(room, member, time);
      },
      next(token, { revision } = {}) {
        const { room, member, time } = access(token);
        requireHost(room, member);
        requireRevision(room, revision);
        if (room.hand?.phase !== 'result') throw new RoomError(409, 'hand_unfinished', '本手牌尚未结算。');
        deal(room, time);
        return snapshot(room, member, time);
      },
      leave(token) {
        const { room, member, time } = access(token);
        sessions.delete(token);
        room.members.delete(member.seat);
        if (room.members.size === 0) removeRoom(room);
        else {
          if (room.host === member.seat) room.host = Math.min(...room.members.keys());
          if (room.hand) {
            room.departed.add(member.seat);
            if (room.hand.actor === member.seat) room.nextAt = time;
          }
          room.revision++;
        }
        return null;
      },
      tick() {
        const time = now();
        for (const code of rooms.keys()) {
          const room = findRoom(code, time);
          if (room) advanceDue(room, time);
        }
      },
    };
  }

  const authority = Object.freeze({ createRooms, RoomError });
  if (commonJS) module.exports = authority;
  else globalThis.LanRooms = authority;
})();
