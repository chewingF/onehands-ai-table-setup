(() => {
  'use strict';

  const alphabet = /^[A-Za-z0-9_-]+$/;
  const prefix = { offer:'OH1O', answer:'OH1A' };
  const label = 'onehands-lan-v1';
  const codeLimit = 20_000;
  const descriptionLimit = 12_000;
  const frameLimit = 240_000;
  const chunkSize = 8_000;
  const requestTimeout = 4500;
  const encoding = new TextEncoder();
  const decoding = new TextDecoder('utf-8', { fatal:true });
  const peerError = (code, message) => Object.assign(new Error(message), {code});
  const invalid = type => peerError('invalid_' + type, type === 'offer' ? '这不是有效的联机邀请。' : '这不是有效的连接回应。');
  const unavailable = () => peerError('unsupported', '此浏览器无法创建本地直连。');
  const lostConnection = () => peerError('peer_unavailable', '本地直连未就绪，请检查好友设备。');

  function available() {
    return typeof RTCPeerConnection === 'function' && typeof globalThis.crypto?.getRandomValues === 'function';
  }

  function base64url(bytes) {
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function unbase64url(value) {
    return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  }

  async function transform(bytes, stream, limit) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) throw new RangeError('Signaling code exceeds its limit');
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }

  function localAddress(address) {
    if (/^[a-z0-9-]{1,63}\.local$/i.test(address)) return true;
    if (address === '::1' || /^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]+$/i.test(address)) return true;
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) return false;
    const octets = address.split('.').map(Number);
    if (octets.some(octet => octet > 255)) return false;
    const [first, second] = octets;
    return first === 10 || first === 127 || (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) || (first === 169 && second === 254) ||
      (first === 100 && second >= 64 && second <= 127);
  }

  function localCandidate(line) {
    const [, component, transport, , address, port, field, type] = line.split(/ +/);
    return component === '1' && transport?.toLowerCase() === 'udp' && field === 'typ' && type === 'host' &&
      /^\d{1,5}$/.test(port ?? '') && Number(port) >= 1 && Number(port) <= 65535 && localAddress(address);
  }

  function localDescription(sdp) {
    if (typeof sdp !== 'string' || sdp.length > descriptionLimit) return null;
    const lines = sdp.trim().split(/\r?\n/);
    const media = lines.filter(line => line.startsWith('m='));
    if (lines[0] !== 'v=0' || media.length !== 1 || !/^m=application\s+.*/.test(media[0])) return null;
    const candidates = lines.filter(line => line.startsWith('a=candidate:') && localCandidate(line));
    if (candidates.length === 0) return null;
    const cleaned = lines.filter(line => !line.startsWith('a=remote-candidates:') &&
      (!line.startsWith('a=candidate:') || candidates.includes(line)));
    return cleaned.join('\r\n') + '\r\n';
  }

  async function pack(type, id, sdp) {
    const bytes = encoding.encode(JSON.stringify({id, sdp}));
    if (bytes.length > descriptionLimit) throw invalid(type);
    if (typeof CompressionStream === 'function' && typeof DecompressionStream === 'function') {
      try {
        const compressed = await transform(bytes, new CompressionStream('deflate'), descriptionLimit);
        if (compressed.length < bytes.length) return prefix[type] + 'z' + base64url(compressed);
      } catch {
        // Older implementations can still exchange the uncompressed code.
      }
    }
    return prefix[type] + 'u' + base64url(bytes);
  }

  async function unpack(type, value) {
    const code = typeof value === 'string' ? value.trim() : '';
    const mode = code[4];
    if (!matches(type, code)) throw invalid(type);
    if (mode === 'z' && typeof DecompressionStream !== 'function') {
      throw peerError('unsupported_compression', '此浏览器版本无法打开联机代码，请更新浏览器。');
    }
    try {
      let bytes = unbase64url(code.slice(5));
      if (mode === 'z') bytes = await transform(bytes, new DecompressionStream('deflate'), descriptionLimit);
      else if (mode !== 'u' || bytes.length > descriptionLimit) throw invalid(type);
      const {id, sdp} = JSON.parse(decoding.decode(bytes));
      const description = localDescription(sdp);
      if (typeof id !== 'string' || id.length !== 16 || !alphabet.test(id) || !description) throw invalid(type);
      return {id, description:{type, sdp:description}};
    } catch {
      throw invalid(type);
    }
  }

  function matches(type, value) {
    if (typeof value !== 'string') return false;
    const code = value.trim();
    return code.length <= codeLimit && code.startsWith(prefix[type]) &&
      (code[4] === 'z' || code[4] === 'u') && alphabet.test(code.slice(5));
  }

  function waitForCandidates(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(done, 5500);
      function done() {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', check);
        resolve();
      }
      function check() {
        if (pc.iceGatheringState === 'complete') done();
      }
      pc.addEventListener('icegatheringstatechange', check);
    });
  }

  async function readLocal(pc, type, id) {
    await waitForCandidates(pc);
    const description = localDescription(pc.localDescription?.sdp);
    if (!description) throw peerError('no_local_candidates', '未取得可用的本地网络地址。请确认设备已连接同一 Wi-Fi。');
    return pack(type, id, description);
  }

  function connect(id, { onRequest, onState } = {}) {
    if (!available()) throw unavailable();
    const pc = new RTCPeerConnection({ iceServers:[] });
    const requests = new Map();
    let channel;
    let state = 'connecting';
    let nextId = 0;
    let input = '';
    let serving = 0;

    const peer = {
      id, code:'',
      get state() { return state; },
      request(endpoint, body) {
        if (state !== 'connected') return Promise.reject(lostConnection());
        if (requests.size >= 8) return Promise.reject(new Error('正在同步联机房间，请稍后重试。'));
        const serial = ++nextId;
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            requests.delete(serial);
            reject(peerError('request_timeout', '请求未确认，请检查连接后重试。'));
          }, requestTimeout);
          requests.set(serial, {resolve, reject, timer});
          try {
            send({type:'request', serial, endpoint, body});
          } catch (error) {
            clearTimeout(timer);
            requests.delete(serial);
            reject(error);
          }
        });
      },
      close() {
        if (state === 'closed') return;
        changeState('closed');
        channel?.close();
        pc.close();
      }
    };

    function changeState(next) {
      if (next === state || state === 'closed') return;
      state = next;
      if (state === 'closed') {
        for (const request of requests.values()) {
          clearTimeout(request.timer);
          request.reject(lostConnection());
        }
        requests.clear();
      }
      onState?.(state);
    }

    function checkState() {
      const connection = pc.connectionState;
      const ice = pc.iceConnectionState;
      if (['closed','failed'].includes(connection) || ['closed','failed'].includes(ice) || channel?.readyState === 'closed') {
        peer.close();
      } else if (connection === 'disconnected' || ice === 'disconnected') {
        changeState('disconnected');
      } else if (channel?.readyState === 'open') {
        changeState('connected');
      }
    }

    function send(message) {
      if (channel?.readyState !== 'open') throw lostConnection();
      const frame = JSON.stringify(message);
      if (frame.length > frameLimit || channel.bufferedAmount > frameLimit * 2) {
        throw new Error('联机消息过长，请稍后重试。');
      }
      for (let start = 0; start < frame.length;) {
        let end = Math.min(start + chunkSize, frame.length);
        const last = frame.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff) end--;
        channel.send((end < frame.length ? '+' : '=') + frame.slice(start, end));
        start = end;
      }
    }

    async function serve({serial, endpoint, body}) {
      if (!onRequest || typeof endpoint !== 'string' || !/^[a-z-]{1,20}$/.test(endpoint)) return;
      if (serving >= 8) {
        reply({type:'error', serial, status:429, message:'请求过于频繁，请稍后重试。'});
        return;
      }
      serving++;
      let response;
      try {
        const value = await onRequest(endpoint, body, peer);
        response = {type:'response', serial, value};
      } catch (error) {
        response = {type:'error', serial, status:error?.status, code:error?.code,
          message:error?.message || '未能执行联机操作。'};
      } finally {
        serving--;
      }
      reply(response);
    }

    function reply(message) {
      if (channel?.readyState !== 'open') return;
      try { send(message); }
      catch { /* The guest will time out or refresh the current room. */ }
    }

    function receive(event) {
      const chunk = event.data;
      if (typeof chunk !== 'string' || !/^[+=]/.test(chunk) || input.length + chunk.length - 1 > frameLimit) {
        peer.close();
        return;
      }
      input += chunk.slice(1);
      if (chunk[0] === '+') return;
      let message;
      try {
        message = JSON.parse(input);
      } catch {
        peer.close();
      } finally {
        input = '';
      }
      const serial = message?.serial;
      if (!Number.isSafeInteger(serial) || serial < 1) return;
      if (message.type === 'request') {
        void serve(message);
        return;
      }
      const request = requests.get(serial);
      if (!request || !['response','error'].includes(message.type)) return;
      clearTimeout(request.timer);
      requests.delete(serial);
      if (message.type === 'response') request.resolve(message.value);
      else request.reject(Object.assign(new Error(message.message), {status:message.status, code:message.code}));
    }

    function attach(candidate) {
      if (channel || candidate.label !== label || !candidate.ordered) {
        candidate.close();
        return;
      }
      channel = candidate;
      channel.addEventListener('open', checkState);
      channel.addEventListener('close', checkState);
      channel.addEventListener('message', receive);
      checkState();
    }

    pc.addEventListener('connectionstatechange', checkState);
    pc.addEventListener('iceconnectionstatechange', checkState);
    return {pc, peer, attach};
  }

  async function offer(handlers) {
    if (!available()) throw unavailable();
    const id = base64url(crypto.getRandomValues(new Uint8Array(12)));
    const {pc, peer, attach} = connect(id, handlers);
    let accepting = false;
    try {
      attach(pc.createDataChannel(label));
      await pc.setLocalDescription(await pc.createOffer());
      peer.code = await readLocal(pc, 'offer', id);
      peer.acceptAnswer = async code => {
        if (accepting || pc.currentRemoteDescription || peer.state === 'closed') {
          throw peerError('used_invite', '此邀请已使用，请新建邀请。');
        }
        accepting = true;
        try {
          const answer = await unpack('answer', code);
          if (answer.id !== id) throw peerError('wrong_answer', '这份连接回应不属于当前邀请。');
          await pc.setRemoteDescription(answer.description);
        } finally {
          accepting = false;
        }
      };
      return peer;
    } catch (error) {
      peer.close();
      throw error;
    }
  }

  async function join(code, handlers) {
    const invitation = await unpack('offer', code);
    const {pc, peer, attach} = connect(invitation.id, handlers);
    try {
      pc.addEventListener('datachannel', event => attach(event.channel));
      await pc.setRemoteDescription(invitation.description);
      await pc.setLocalDescription(await pc.createAnswer());
      peer.code = await readLocal(pc, 'answer', invitation.id);
      return peer;
    } catch (error) {
      peer.close();
      throw error;
    }
  }

  globalThis.LanPeer = Object.freeze({
    available, offer, join,
    isOffer:value => matches('offer', value),
    isAnswer:value => matches('answer', value)
  });
})();
