(() => {
  'use strict';

  const connectTimeout = 18_000;

  function create({ changed, joined }) {
    let rooms;
    let ownToken;
    let roomCode;
    let tickTimer;
    let invite;
    let guest;
    const peers = new Set();

    function callRoom(endpoint, token, body) {
      if (endpoint === 'room') return rooms.state(token);
      if (endpoint === 'act') return rooms.act(token, body);
      if (endpoint === 'start') return rooms.start(token, body);
      if (endpoint === 'next') return rooms.next(token, body);
      if (endpoint === 'leave') return rooms.leave(token);
      throw new LanRooms.RoomError(400, 'invalid_request', '联机请求无效。');
    }

    function requestFrom(entry, endpoint, body) {
      if (endpoint === 'join') {
        const result = entry.token ? { room: rooms.state(entry.token) } : rooms.join({ code: roomCode, name: body.name });
        entry.token ??= result.token;
        if (invite === entry) {
          clearTimeout(entry.timer);
          invite = null;
          changed('好友已入座。', rooms.state(ownToken));
        }
        // The seat credential stays on the host. The channel identifies this guest.
        return result.room;
      }
      if (!entry.token) throw new LanRooms.RoomError(401, 'unseated', '请先加入房间。');
      if (endpoint !== 'room' && endpoint !== 'act' && endpoint !== 'leave') {
        throw new LanRooms.RoomError(403, 'host_only', '只有房主可以执行此操作。');
      }
      const result = callRoom(endpoint, entry.token, body);
      if (endpoint === 'leave') {
        entry.token = null;
        // Let the transport write the leave response before closing the channel.
        setTimeout(() => removePeer(entry), 100);
      }
      return result;
    }

    function removePeer(entry) {
      clearTimeout(entry.timer);
      if (invite === entry) invite = null;
      peers.delete(entry);
      entry.peer?.close();
    }

    function retireGuest(entry) {
      if (!peers.has(entry)) return;
      if (entry.token) {
        try { rooms.leave(entry.token); }
        catch (error) { if (error.code !== 'invalid_session') throw error; }
      }
      const awaiting = invite === entry;
      removePeer(entry);
      changed(awaiting ? '连接已关闭，请重新生成邀请。' : '一位好友已断开连接。');
    }

    function cancelInvite() {
      if (!invite) return;
      removePeer(invite);
      changed();
    }

    function closeGuest() {
      const entry = guest;
      guest = null;
      entry?.peer?.close();
    }

    function close() {
      clearInterval(tickTimer);
      for (const entry of peers) removePeer(entry);
      closeGuest();
      rooms = ownToken = roomCode = null;
    }

    async function makeInvite() {
      cancelInvite();
      const entry = { peer: null, token: null, accepted: false, timer: null };
      invite = entry;
      peers.add(entry);
      try {
        const peer = await LanPeer.offer({
          onRequest: (endpoint, body) => requestFrom(entry, endpoint, body ?? {}),
          onState(state) {
            if (state === 'closed') retireGuest(entry);
          },
        });
        if (invite !== entry) peer.close();
        else entry.peer = peer;
      } catch (error) {
        removePeer(entry);
        throw error;
      }
    }

    async function acceptAnswer(code) {
      const entry = invite;
      if (!entry?.peer || entry.accepted) return;
      entry.accepted = true;
      try {
        await entry.peer.acceptAnswer(code);
      } catch (error) {
        entry.accepted = false;
        throw error;
      }
      if (invite !== entry) return;
      entry.timer = setTimeout(() => {
        if (invite !== entry) return;
        removePeer(entry);
        changed('连接超时。请确认双方使用同一 Wi-Fi，再生成新的邀请。');
      }, connectTimeout);
      changed();
    }

    async function seatGuest(entry) {
      if (guest !== entry || !entry.peer || entry.seated || entry.seating || entry.peer.state !== 'connected') return;
      entry.seating = true;
      entry.retry = false;
      try {
        const room = await entry.peer.request('join', { name: entry.name });
        if (guest !== entry) return;
        entry.seated = true;
        joined({ token: 'phone-guest', room });
      } catch (error) {
        if (guest !== entry) return;
        if (error.status) {
          closeGuest();
          changed(error.message);
        } else {
          entry.retry = true;
          changed('连接暂未确认，请重试或向房主要新的邀请。');
        }
      } finally {
        entry.seating = false;
      }
    }

    async function prepareGuest(code, name) {
      closeGuest();
      const entry = { peer: null, name, seated: false, seating: false };
      guest = entry;
      try {
        const peer = await LanPeer.join(code, {
          onState(state) {
            if (guest !== entry) return;
            if (state === 'connected') void seatGuest(entry);
            if (!entry.seated && state === 'closed') changed('连接已关闭，请向房主要新的邀请。');
            else changed();
          },
        });
        if (guest !== entry) peer.close();
        else {
          entry.peer = peer;
          void seatGuest(entry);
        }
      } catch (error) {
        if (guest === entry) closeGuest();
        throw error;
      }
    }

    return {
      createRoom(name) {
        rooms = LanRooms.createRooms();
        const result = rooms.create({ name });
        ownToken = result.token;
        roomCode = result.room.code;
        tickTimer = setInterval(() => rooms?.tick(), 150);
        return result;
      },
      async request(endpoint, body) {
        if (rooms) {
          if (endpoint === 'leave') { close(); return null; }
          return callRoom(endpoint, ownToken, body);
        }
        if (endpoint === 'leave' && guest?.peer?.state !== 'connected') {
          closeGuest();
          return null;
        }
        if (!guest?.peer) throw new Error('连接已中断。');
        return guest.peer.request(endpoint, body);
      },
      makeInvite, acceptAnswer, prepareGuest, cancelInvite, closeGuest, close,
      guestClosed() { return guest?.peer?.state === 'closed'; },
      retryGuest() { if (guest) void seatGuest(guest); },
      exchange() {
        if (invite?.peer) return { side: 'host', code: invite.peer.code, accepted: invite.accepted };
        if (guest?.peer && !guest.seated) return {
          side: 'guest', code: guest.peer.code, state: guest.peer.state,
          retry: guest.retry && guest.peer.state === 'connected',
        };
        return null;
      },
    };
  }

  window.LanPhone = { create };
})();
