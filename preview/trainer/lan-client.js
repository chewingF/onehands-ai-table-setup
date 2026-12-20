(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const panel = byId('lan-lobby');
  const pairing = document.createElement('div');
  pairing.className = 'lan-pair';
  pairing.setAttribute('aria-hidden', 'true');
  pairing.innerHTML = '<span class="profile-avatar" data-avatar="fox"></span>' +
    '<span class="profile-avatar" data-avatar="bear"></span>';
  const signal = byId('choose-lan').querySelector('svg');
  if (signal) pairing.lastChild.before(signal.cloneNode(true));
  panel.querySelector('.lan-header').prepend(pairing);
  const name = byId('lan-name');
  const code = byId('lan-code');
  const invite = byId('lan-invite');
  const status = byId('lan-status');
  const exchangeCode = byId('lan-exchange-code');
  const pairingQr = byId('lan-pairing-qr');
  const manual = byId('lan-manual-exchange');
  const switchMethod = byId('lan-switch-method');
  const exchangePanel = byId('lan-exchange');
  const newInvite = byId('lan-new-invite');
  const cancelExchange = byId('lan-cancel-exchange');
  const answerInput = byId('lan-answer');
  const members = byId('lan-members');
  const shortPhone = matchMedia('(orientation: portrait) and (max-height: 764px), (max-width: 559px) and (max-height: 764px)');
  shortPhone.addEventListener('change', () => { if (active && room && !room.hand) renderRoom(); });
  const scannerDialog = byId('lan-scanner');
  const scanStatus = byId('lan-scan-status');
  const storageKey = 'onehands.lan.seat';
  const routePattern = /^#lan(?:=(.*))?$/i;
  let token = '';
  let storedToken = '';
  try { storedToken = sessionStorage.getItem(storageKey) || ''; } catch {}
  let room = null;
  let service = null;
  let probing = false;
  let active = false;
  let opened = false;
  let busy = false;
  let connected = true;
  let feedback = '';
  let feedbackError = false;
  let feedbackTimer;
  let pollTimer;
  let pollVersion = 0;
  let previousRoster = '';
  let shownQr = null;
  let manualMode = false;
  let inviting = false;
  let scanSession = null;
  const phone = LanPhone.create({
    changed(message, hostRoom) {
      if (hostRoom) room = hostRoom;
      if (token && phone.guestClosed()) {
        ++pollVersion;
        forgetRoom('与房主的连接已关闭，请重新获取邀请。');
      } else if (message) setFeedback(message, Boolean(room));
      render();
      if (token && !busy && active) schedule();
    },
    joined(result) {
      storeToken(result.token);
      room = result.room;
      connected = true;
      setFeedback('');
      if (routePattern.test(location.hash)) history.replaceState(null, '', '#lan');
      render();
      schedule();
    },
  });
  const isPhone = () => service?.kind === 'peer';

  function storeToken(value) {
    token = value;
    if (service?.kind !== 'http') return;
    storedToken = value;
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }

  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function setFeedback(message, transient = false, error = false) {
    clearTimeout(feedbackTimer);
    feedback = message;
    feedbackError = error;
    if (transient) feedbackTimer = setTimeout(() => {
      setFeedback('');
      render();
    }, 4500);
  }

  function renderRoom() {
    text(byId('lan-room-code-label'), isPhone() ? '桌号' : '房间码');
    text(byId('lan-room-code'), room.code);
    const compact = isPhone() && room.host && shortPhone.matches && 'showPopover' in members;
    const count = `${room.members.length} / 6 位真人`;
    text(byId('lan-room-count'), count);
    text(byId('lan-seat-toggle'), count + '  ▾');
    byId('lan-seat-toggle').setAttribute('aria-label', '查看座位，' + count);
    byId('lan-room-count').hidden = compact;
    byId('lan-seat-toggle').hidden = !compact;
    members.toggleAttribute('popover', compact);
    const roster = JSON.stringify([room.seat, room.members]);
    if (roster !== previousRoster) {
      const seats = Array.from({ length: 6 }, (_, seat) => {
        const member = room.members.find(player => player.seat === seat);
        const item = document.createElement('li');
        item.toggleAttribute('data-occupied', Boolean(member));
        item.toggleAttribute('data-you', member?.seat === room.seat);
        item.toggleAttribute('data-away', Boolean(member && !member.connected));
        const label = document.createElement('span');
        label.textContent = member?.name ?? '空位';
        if (member) label.title = member.name;
        item.append(label);
        if (member) {
          const tags = document.createElement('small');
          tags.textContent = [member.seat === room.seat && '你', member.host && '房主', !member.connected && '暂离'].filter(Boolean).join(' · ');
          if (tags.textContent) item.append(tags);
        }
        return item;
      });
      members.replaceChildren(...seats);
      previousRoster = roster;
    }
    if (!isPhone()) {
      const url = new URL(service.addresses[0] || location.origin);
      url.hash = 'lan=' + room.code;
      if (invite.value !== url.href) invite.value = url.href;
    }
    const waiting = room.canStart ? '开局后，空位由电脑牌手补齐。'
      : room.host ? '至少两位在线真人才能开局。' : '等待房主开局。';
    const hostHint = room.canStart ? '空位由电脑补齐，请保持页面打开。' : '至少两人开局，请保持页面打开。';
    text(byId('lan-waiting'), isPhone() && room.host ? hostHint : waiting);
    byId('lan-start').hidden = !room.host;
    byId('lan-start').disabled = busy || !connected || !room.canStart;
    byId('lan-leave-room').disabled = busy;
  }

  function inviteLink(value) {
    if (location.protocol !== 'https:') return value;
    const url = new URL(location.href);
    url.hash = 'lan=' + value;
    return url.href;
  }

  // The code belongs to one exchange. Switching views keeps the draft answer,
  // but ending an exchange must invalidate the old canvas and both text fields.
  function prepareCode(value, host) {
    if (shownQr?.value === value) return shownQr.drawn;
    if (!value && !shownQr) return false;
    answerInput.value = '';
    exchangeCode.value = value;
    pairingQr.width = 0;
    shownQr = null;
    if (!value) return false;
    let drawn = false;
    try {
      LanQr.render(pairingQr, value);
      drawn = true;
    } catch {
      // Long connection codes can exceed the capacity of a single QR code.
    }
    shownQr = { value, drawn };
    pairingQr.setAttribute('aria-label', host ? '好友邀请二维码' : '连接应答二维码');
    manualMode = !drawn || (host && !LanQr.canScan());
    return drawn;
  }

  function renderExchange(exchange, hosting) {
    exchangePanel.hidden = !hosting && !exchange;
    const accepted = exchange?.accepted;
    const closed = exchange?.state === 'closed';
    const sharing = Boolean(exchange && !closed && !accepted);
    const value = sharing ? (hosting ? inviteLink(exchange.code) : exchange.code) : '';
    const drawn = prepareCode(value, hosting);
    if (!sharing && scanSession?.kind === 'answer') dismissScanner();
    if (exchangePanel.hidden) return;

    const full = hosting && room.members.length >= 6;
    const label = hosting ? (value.startsWith('https:') ? '邀请链接' : '邀请码') : '应答码';
    const placeholder = byId('lan-placeholder');
    const scan = byId('lan-scan-answer');
    text(byId('lan-exchange-title'), hosting ? '邀请好友' : '确认入座');
    switchMethod.hidden = !drawn;
    text(switchMethod.querySelector('span'), manualMode ? '显示二维码' : '使用链接或代码');
    pairingQr.hidden = !drawn || manualMode;
    manual.hidden = !sharing || !manualMode;
    placeholder.hidden = sharing;
    placeholder.toggleAttribute('data-pending', Boolean(inviting || accepted));

    let hint;
    if (!sharing) {
      const [title, detail] = closed ? ['连接已关闭', '请返回联机，向房主要一份新邀请。']
        : accepted ? ['正在建立连接…', '请保持双方页面打开，连接后好友会自动入座。']
        : inviting ? ['正在生成邀请…', '每份邀请仅供一位好友使用。']
        : full ? ['六人已到齐', '房间已满，可以开始对局。']
        : ['暂无有效邀请', '生成新邀请后，让一位好友扫码或使用代码入座。'];
      text(placeholder.querySelector('strong'), title);
      hint = detail;
    } else if (hosting) {
      hint = manualMode ? '先把邀请发给好友，再粘贴对方发回的应答码。'
        : (label === '邀请链接' ? '好友扫描此码，' : '好友在「本地联机」扫码，') +
          (LanQr.canScan() ? '然后你扫对方的应答码。' : '再切到代码粘贴对方的应答码。');
    } else {
      hint = manualMode ? '把应答码发给房主。房主确认后，你会自动入座。'
        : '请房主扫描此码，确认后你会自动入座。';
    }
    text(byId('lan-exchange-hint'), hint);
    text(byId('lan-exchange-label'), '发给' + (hosting ? '好友的' : '房主的') + label);
    byId('lan-share-code').hidden = typeof navigator.share !== 'function';
    text(byId('lan-share-code').querySelector('span'), label);
    text(byId('lan-copy-code').querySelector('span'), label);
    byId('lan-answer-form').hidden = !hosting || !sharing;
    byId('lan-accept').disabled = busy;
    scan.hidden = !hosting || !exchange || !LanQr.canScan();
    scan.disabled = busy || !sharing;
    newInvite.hidden = !hosting || Boolean(exchange) || full;
    newInvite.disabled = busy;
    cancelExchange.hidden = !exchange;
    text(cancelExchange, hosting ? '取消邀请' : '返回联机');
    byId('lan-retry-guest').hidden = !exchange?.retry;
  }

  let preparingRoom;
  function render() {
    if (!active) return;
    const message = connected ? feedback : isPhone()
      ? '连接中断。请回到原标签页并保持房主页打开。' : '联机连接中断，正在重连…';
    if (room?.hand) {
      if (!opened) {
        if (TableMode.needsRoom()) {
          preparingRoom ??= TableMode.prepare().then(() => {
            preparingRoom = null;
            render();
          });
          return;
        }
        prepareCode('', false);
        LanTable.open(room, {
          onAction: (kind, total) => change('act', { kind, total }),
          onNext: () => change('next'),
          onLeave: leave,
        });
        opened = true;
      }
      LanTable.update(room, { connected, busy, message });
      return;
    }
    if (opened) {
      LanTable.close();
      opened = false;
    }
    const exchange = isPhone() ? phone.exchange() : null;
    // Keep the entry form in place while discovering the transport. A saved
    // seat still gets the separate reconnect screen, never a second join form.
    const discovering = service === null;
    const reconnecting = discovering ? Boolean(storedToken) : Boolean(service && token && !room);
    byId('lan-loading').hidden = !reconnecting;
    byId('lan-unavailable').hidden = service !== false;
    byId('lan-entry').hidden = reconnecting || service === false || Boolean(token) || exchange?.side === 'guest';
    byId('lan-entry').setAttribute('aria-busy', String(discovering));
    byId('lan-room').hidden = !room;
    byId('lan-room-footer').hidden = !room;
    byId('lan-http-invite').hidden = isPhone();
    const hosting = isPhone() && Boolean(room?.host);
    const view = hosting ? 'host' : room ? 'room' : exchange ? 'guest' : 'entry';
    const changingView = panel.dataset.view !== view;
    if (changingView) panel.dataset.view = view;
    panel.querySelector('.lan-scroll').hidden = !room && !exchange;
    byId('lan-create').disabled = busy || discovering;
    byId('lan-join').disabled = busy || discovering;
    byId('lan-scan-invite').hidden = !(isPhone() || discovering) || !LanQr.canScan();
    byId('lan-scan-invite').disabled = busy || discovering;
    byId('lan-join-tip').hidden = !byId('lan-scan-invite').hidden;
    text(byId('lan-join-tip'), discovering ? '正在检查连接方式…' : isPhone()
      ? '相机不可用，请粘贴好友发来的邀请。' : '也可以直接打开房主分享的链接。');
    text(byId('lan-code-label'), isPhone() ? '好友邀请' : '好友房间码');
    code.disabled = discovering;
    code.placeholder = discovering ? '正在连接联机服务…' : isPhone() ? '粘贴邀请链接或代码' : '6 位房间码';
    code.classList.toggle('lan-short-code', !isPhone());
    renderExchange(exchange, hosting);
    if (room) renderRoom();
    else members.removeAttribute('popover');
    // Reuse the instruction line so validation and copy feedback don't add rows.
    const notice = !exchangePanel.hidden ? exchangePanel : room ? byId('lan-room-footer') :
      !byId('lan-entry').hidden ? panel.querySelector('.lan-header') : null;
    const slot = notice?.querySelector('.lan-note') || panel;
    if (status.parentElement !== slot) slot.append(status);
    if (changingView) {
      byId('lan-page').scrollTop = 0;
      panel.querySelector('.lan-scroll').scrollTop = 0;
    }
    text(status, message);
    status.toggleAttribute('data-error', !connected || feedbackError);
    status.hidden = !message;
  }

  async function httpRequest(endpoint, body, seatToken = token) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 4500);
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (seatToken) headers.Authorization = 'Bearer ' + seatToken;
    try {
      const response = await fetch('/api/lan/' + endpoint, {
        method: body === undefined ? 'GET' : 'POST',
        body: body === undefined ? undefined : JSON.stringify(body),
        headers,
        cache: 'no-store',
        signal: abort.signal,
      });
      const data = (response.headers.get('Content-Type') || '').includes('application/json')
        ? await response.json() : null;
      if (!response.ok || data === null && endpoint !== 'leave') {
        throw Object.assign(new Error(data?.message || '联机服务暂时不可用。'), { status: response.status });
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  const request = (endpoint, body) => isPhone() ? phone.request(endpoint, body) : httpRequest(endpoint, body);

  function forgetRoom(message) {
    if (isPhone()) phone.close();
    storeToken('');
    room = null;
    connected = true;
    if (active && location.hash !== '#lan') history.replaceState(null, '', '#lan');
    code.value = '';
    setFeedback(message);
  }

  function schedule() {
    clearTimeout(pollTimer);
    if (!active || !token || busy || !service) return;
    pollTimer = setTimeout(poll, document.hidden ? 3500 : connected ? 650 : 1800);
  }

  async function poll() {
    clearTimeout(pollTimer);
    if (!active || !token || !service || busy) return;
    const version = ++pollVersion;
    try {
      const snapshot = await request('room');
      if (version !== pollVersion) return;
      room = snapshot;
      connected = true;
    } catch (error) {
      if (version !== pollVersion) return;
      if ([401, 404, 410].includes(error.status)) forgetRoom('房间已失效，请重新创建或加入。');
      else connected = false;
    } finally {
      if (version === pollVersion) {
        render();
        schedule();
      }
    }
  }

  async function detect() {
    if (probing) return;
    probing = true;
    service = null;
    render();
    let info;
    if (location.protocol === 'http:') {
      try { info = await httpRequest('info', undefined, ''); } catch {}
    }
    if (info?.lan === true && Array.isArray(info.addresses)) {
      service = { kind: 'http', addresses: info.addresses };
      token = storedToken;
    } else {
      service = LanPeer.available() ? { kind: 'peer' } : false;
    }
    probing = false;
    render();
    if (service && token) void poll();
  }

  async function change(endpoint, body = {}) {
    if (busy || !active) return;
    clearTimeout(pollTimer);
    ++pollVersion;
    busy = true;
    setFeedback('');
    render();
    try {
      if (isPhone() && endpoint === 'join') {
        setFeedback('正在生成应答码…');
        render();
        await phone.prepareGuest(body.code, body.name);
        setFeedback('');
        return;
      }
      const result = isPhone() && endpoint === 'rooms' ? phone.createRoom(body.name)
        : await request(endpoint, { revision: room?.revision, ...body });
      if (endpoint === 'leave') {
        forgetRoom('已离开房间。');
      } else {
        if (result.token) storeToken(result.token);
        room = result.room ?? result;
        connected = true;
        if (isPhone() && endpoint === 'rooms') {
          await makeInvite();
        }
        if (isPhone() && endpoint === 'start') phone.cancelInvite();
      }
    } catch (error) {
      if (token && [401, 404, 410].includes(error.status)) {
        forgetRoom('房间已失效，请重新创建或加入。');
      } else {
        const pairing = isPhone() && (endpoint === 'rooms' || endpoint === 'join');
        if (token && !error.status && !pairing) connected = false;
        const message = error.status || pairing && error.code ? error.message : '请求未确认，请检查连接后重试。';
        setFeedback(message, Boolean(room) && !pairing, true);
      }
    } finally {
      busy = false;
      render();
      if (token) void poll();
    }
  }

  function leave() {
    if (isPhone() && room?.host) {
      if (!window.confirm('离开会结束这间房的联机。确定离开？')) return;
    } else if (room?.hand && !window.confirm('离桌后将放弃此席位。确定离开？')) return;
    return change('leave');
  }

  function route() {
    const match = routePattern.exec(location.hash);
    if (!match) {
      if (members.hasAttribute('popover')) members.hidePopover();
      dismissScanner();
      if (active) {
        active = false;
        clearTimeout(pollTimer);
        ++pollVersion;
      }
      if (opened) {
        LanTable.close();
        opened = false;
      }
      return;
    }
    if (!token && match[1]) code.value = match[1];
    if (active) return;
    active = true;
    render();
    if (service === null || service === false) void detect();
    else if (token) void poll();
  }

  name.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || !code.value.trim()) return;
    event.preventDefault();
    byId('lan-entry').requestSubmit(byId('lan-join'));
  });
  byId('lan-entry').addEventListener('submit', event => {
    event.preventDefault();
    if (!service) return;
    const nickname = name.value.trim();
    if (!nickname) {
      setFeedback('请输入牌桌昵称。', false, true);
      render();
      name.focus();
      return;
    }
    if (event.submitter?.value !== 'join') return void change('rooms', { name: nickname });
    const value = isPhone() ? readInvite(code.value) : code.value.trim().toUpperCase();
    if (isPhone() ? !value : !/^[A-Z0-9]{6}$/.test(value)) {
      setFeedback(isPhone() ? '请扫码或粘贴完整的邀请链接或代码。' : '请输入 6 位房间码。', false, true);
      render();
      code.focus();
      return;
    }
    void change('join', { name: nickname, code: value });
  });
  code.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    byId('lan-entry').requestSubmit(byId('lan-join'));
  });
  byId('lan-start').addEventListener('click', () => void change('start'));
  byId('lan-leave-room').addEventListener('click', leave);
  function readInvite(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (LanPeer.isOffer(raw)) return raw;
    try {
      const match = routePattern.exec(new URL(raw).hash);
      if (match && LanPeer.isOffer(match[1])) return match[1];
    } catch {}
    return null;
  }

  async function exchangeAction(action) {
    if (busy) return;
    const previous = phone.exchange();
    busy = true;
    setFeedback('');
    render();
    try { await action(); }
    catch (error) {
      if (!previous || phone.exchange()?.code === previous.code) setFeedback(error.message, false, true);
    }
    finally { busy = false; render(); schedule(); }
  }

  async function makeInvite() {
    inviting = true;
    render();
    try { await phone.makeInvite(); }
    finally { inviting = false; }
  }

  switchMethod.addEventListener('click', () => {
    manualMode = !manualMode;
    setFeedback('');
    render();
  });
  newInvite.addEventListener('click', () => void exchangeAction(makeInvite));
  byId('lan-answer-form').addEventListener('submit', event => {
    event.preventDefault();
    const answer = answerInput.value.trim();
    if (!LanPeer.isAnswer(answer)) {
      setFeedback('请粘贴好友发回的完整应答码。', false, true);
      render();
      return;
    }
    void exchangeAction(() => phone.acceptAnswer(answer));
  });

  function dismissScanner() {
    const previous = scanSession;
    scanSession = null;
    previous?.camera?.stop();
    if (scannerDialog.open) scannerDialog.close();
  }

  function startScanner(kind) {
    if (busy || scanSession || !LanQr.canScan()) return;
    const answer = kind === 'answer';
    const codeLabel = answer ? '应答二维码' : '邀请二维码';
    const session = { kind, camera: null };
    scanSession = session;
    text(byId('lan-scan-title'), '扫' + codeLabel);
    text(scanStatus, '将' + codeLabel + '对准取景框。');
    scannerDialog.showModal();
    session.camera = LanQr.scan(byId('lan-scan-video'), {
      accept(value) {
        const valid = answer ? LanPeer.isAnswer(value) : Boolean(readInvite(value));
        if (!valid) text(scanStatus, '请对准 OneHands 的' + codeLabel + '。');
        return valid;
      },
      onCode(value) {
        if (scanSession !== session) return;
        dismissScanner();
        if (answer) {
          void exchangeAction(() => phone.acceptAnswer(value.trim()));
          return;
        }
        code.value = readInvite(value);
        if (name.value.trim()) {
          byId('lan-entry').requestSubmit(byId('lan-join'));
        } else {
          setFeedback('已识别邀请，填写昵称后即可加入。');
          render();
          name.focus();
        }
      },
      onError(message) {
        if (scanSession === session) text(scanStatus, message);
      },
    });
  }

  byId('lan-scan-invite').addEventListener('click', () => startScanner('invite'));
  byId('lan-scan-answer').addEventListener('click', () => startScanner('answer'));
  scannerDialog.addEventListener('close', () => {
    if (!scannerDialog.open) dismissScanner();
  });
  byId('lan-scan-paste').addEventListener('click', () => {
    const answer = scanSession?.kind === 'answer';
    dismissScanner();
    if (answer) {
      manualMode = true;
      setFeedback('');
      render();
      answerInput.focus();
    } else {
      code.focus();
    }
  });
  cancelExchange.addEventListener('click', () => {
    const hosting = phone.exchange()?.side === 'host';
    if (hosting) {
      phone.cancelInvite();
    } else {
      phone.closeGuest();
      code.value = '';
      history.replaceState(null, '', '#lan');
    }
    setFeedback(hosting ? '邀请已取消，旧码已失效。' : '', true);
    render();
    (hosting ? newInvite : code).focus({preventScroll:true});
  });
  byId('lan-retry-guest').addEventListener('click', phone.retryGuest);

  async function copy(input, label) {
    const value = input.value;
    let copied = false;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch {}
    if (input.value !== value || !input.getClientRects().length) return;
    if (!copied) {
      input.focus();
      input.select();
      try { copied = document.execCommand('copy'); } catch {}
    }
    setFeedback(copied ? label + '已复制。' : label + '已选中，可手动复制。', true);
    render();
  }
  byId('lan-copy').addEventListener('click', () => void copy(invite, '邀请链接'));
  byId('lan-copy-code').addEventListener('click', () => {
    void copy(exchangeCode, phone.exchange()?.side === 'host' ? '邀请' : '应答码');
  });
  byId('lan-share-code').addEventListener('click', async () => {
    const value = exchangeCode.value;
    try {
      await navigator.share(value.startsWith('https://') ? { url: value } : { text: value });
    } catch (error) {
      if (error.name !== 'AbortError' && value === exchangeCode.value && !manual.hidden) void copy(exchangeCode, '联机代码');
    }
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('tableviewchange', render);
  window.addEventListener('online', poll);
  window.addEventListener('pagehide', dismissScanner);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      dismissScanner();
      schedule();
    }
    else if (active && token) void poll();
  });
  window.LanClient = { route };
  route();
})();
