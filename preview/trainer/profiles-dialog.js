(() => {
  'use strict';

  const playerButton = document.getElementById('player-profile');
  const opponentsButton = document.getElementById('custom-opponents');
  const { AVATARS, MAX_CUSTOM, NAME_MAX, DEFAULT_PLAYER } = PlayerProfiles;
  const {labels: styles, adjustmentDefaults, normalizeAdjustments} = OpponentStyles;
  const adjustmentLabels = {
    width: {label: '宽度', help: '数值越高，翻前入池和防守的起手牌范围越宽。'},
    stickiness: {label: '黏度', help: '数值越高，越愿意在翻前便宜跟入，也越容易用边缘牌跟注。'},
    aggression: {label: '进攻', help: '数值越高，越常在翻前主动开池加注或在翻后主动下注。'},
    escalation: {label: '激化', help: '数值越高，越倾向再加注。高值还会在合适牌局中增加超池下注和过牌反加。'}
  };

  function avatar(id, gender) {
    const portrait = document.createElement('span');
    portrait.className = 'profile-avatar';
    PlayerProfiles.setPortrait(portrait, {avatar:id, gender});
    portrait.setAttribute('aria-hidden', 'true');
    return portrait;
  }

  const portrait = avatar(DEFAULT_PLAYER.avatar);
  const playerName = document.createElement('span');
  playerButton.replaceChildren(portrait, playerName);
  opponentsButton.textContent = '自定义牌手';
  for (const button of [playerButton, opponentsButton]) {
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'profiles-dialog');
  }

  const dialog = document.createElement('dialog');
  dialog.id = 'profiles-dialog';
  dialog.className = 'profiles-dialog';
  dialog.setAttribute('aria-labelledby', 'profiles-dialog-title');
  dialog.innerHTML = `<header class="profiles-dialog-head">
    <h2 id="profiles-dialog-title" tabindex="-1" autofocus></h2>
    <span class="profiles-count" hidden></span>
    <button type="button" class="profiles-dismiss" aria-label="关闭">×</button>
  </header>
  <div class="profiles-dialog-body"></div>
  <p id="profile-adjustment-help" class="profiles-adjustment-help" role="tooltip" hidden></p>`;
  document.body.append(dialog);

  const heading = dialog.querySelector('h2');
  const count = dialog.querySelector('.profiles-count');
  const dismiss = dialog.querySelector('.profiles-dismiss');
  const body = dialog.querySelector('.profiles-dialog-body');
  const helpPopover = dialog.querySelector('#profile-adjustment-help');
  let opener;
  let pending = false;
  let activeHelp;

  function close() {
    if (pending) return;
    ActionVoice.stopPreview();
    closeHelp();
    dialog.close();
    opener?.focus({ preventScroll: true });
  }

  dismiss.onclick = close;
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || (!activeHelp && !pending && !event.repeat)) return;
    event.preventDefault();
    closeHelp();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (activeHelp) closeHelp();
    else close();
  });

  function show(view, title, markup) {
    ActionVoice.stopPreview();
    closeHelp();
    dialog.dataset.view = view;
    heading.textContent = title;
    count.hidden = view !== 'list';
    body.innerHTML = markup;
    dialog.scrollTop = 0;
  }

  function open(button, render) {
    if (dialog.open) return;
    opener = button;
    render();
    dialog.showModal();
  }

  function closeHelp() {
    if (!activeHelp) return;
    const {toggle, input} = activeHelp;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.removeAttribute('aria-describedby');
    input.removeAttribute('aria-describedby');
    helpPopover.hidden = true;
    activeHelp = null;
  }

  function positionHelp() {
    if (!activeHelp) return;
    const anchor = activeHelp.toggle.getBoundingClientRect();
    const bounds = dialog.getBoundingClientRect();
    const header = heading.parentElement.getBoundingClientRect();
    const footer = body.querySelector('.profiles-form > .profiles-actions').getBoundingClientRect();
    const gap = 6;
    const inset = 8;
    const left = Math.max(bounds.left, 0) + inset;
    const visibleTop = Math.max(bounds.top, header.bottom, 0);
    const visibleBottom = Math.min(bounds.bottom, footer.top, innerHeight);
    const top = visibleTop + inset;
    const bottom = visibleBottom - inset;
    const center = (anchor.top + anchor.bottom) / 2;
    const availableWidth = anchor.left - gap - left;
    if (anchor.bottom <= visibleTop || anchor.top >= visibleBottom || bottom <= top || availableWidth <= 0) {
      closeHelp();
      return;
    }
    helpPopover.style.maxWidth = availableWidth + 'px';
    helpPopover.style.maxHeight = bottom - top + 'px';
    const {width, height} = helpPopover.getBoundingClientRect();
    helpPopover.style.left = anchor.left - gap - width + 'px';
    helpPopover.style.top = Math.max(top, Math.min(center - height / 2, bottom - height)) + 'px';
  }

  function toggleHelp(toggle, input, text) {
    const wasOpen = activeHelp?.toggle === toggle;
    closeHelp();
    if (wasOpen) return;
    activeHelp = {toggle, input};
    helpPopover.textContent = text;
    helpPopover.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-describedby', helpPopover.id);
    input.setAttribute('aria-describedby', helpPopover.id);
    positionHelp();
  }

  document.addEventListener('pointerdown', event => {
    if (activeHelp && !activeHelp.toggle.contains(event.target) && !helpPopover.contains(event.target)) closeHelp();
  });
  dialog.addEventListener('focusin', event => {
    if (activeHelp && event.target !== activeHelp.toggle && event.target !== activeHelp.input) closeHelp();
  });
  dialog.addEventListener('scroll', positionHelp, {passive:true});
  dialog.addEventListener('close', closeHelp);
  window.addEventListener('resize', closeHelp);

  function announceChange() {
    document.dispatchEvent(new Event('profileschange'));
  }

  function renderPlayer() {
    const {player} = PlayerProfiles.read();
    PlayerProfiles.setPortrait(portrait, player);
    playerName.textContent = player.name;
    playerButton.setAttribute('aria-label', '玩家资料：' + player.name);
  }

  function showError(message) {
    const error = body.querySelector('.profiles-error');
    error.textContent = message;
    error.hidden = false;
  }

  async function submit(action, onSuccess) {
    if (pending) return;
    closeHelp();
    pending = true;
    const previous = document.activeElement;
    const controls = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
    const error = body.querySelector('.profiles-error');
    error.hidden = true;
    dialog.setAttribute('aria-busy', 'true');
    for (const control of controls) control.disabled = true;

    let result;
    try {
      result = await action();
    } catch (err) {
      showError(err?.message || '操作未完成，请重试。');
    } finally {
      for (const control of controls) control.disabled = false;
      dialog.removeAttribute('aria-busy');
      pending = false;
    }

    if (!error.hidden) {
      previous?.focus();
      return;
    }
    onSuccess(result);
    announceChange();
  }

  function showList(returnId, message, restoreFocus = true) {
    const {opponents} = PlayerProfiles.read();
    show('list', '自定义牌手', `<p class="profiles-hint">在开桌设置的「按配置随机」或「按座位指定」中选用。</p>
      <ul class="profiles-list" aria-label="已保存的牌手"></ul>
      <div class="profiles-empty" hidden>
        <div class="profiles-lineup" aria-hidden="true"></div>
        <strong>还没有自定义牌手</strong>
        <p>选形象、听声线，调好牌风再邀请上桌。</p>
      </div>
      <button type="button" class="profiles-primary profiles-add">新建牌手</button>
      <p class="profiles-status" role="status"></p>`);
    count.textContent = opponents.length + ' / ' + MAX_CUSTOM;
    const create = body.querySelector('.profiles-add');
    create.disabled = opponents.length >= MAX_CUSTOM;
    create.onclick = () => showEditor(null);
    body.querySelector('.profiles-empty').hidden = opponents.length > 0;
    body.querySelector('.profiles-lineup').append(avatar('fox','female'), avatar('tiger'), avatar('owl','female'));
    const list = body.querySelector('.profiles-list');
    list.hidden = opponents.length === 0;
    body.querySelector('.profiles-status').textContent = message || (create.disabled ? '容量已满。删除一个后可新建。' : '');

    let returnButton;
    for (const opponent of opponents) {
      const item = document.createElement('li');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.dataset.opponentId = opponent.id;
      edit.className = 'profiles-list-item';
      edit.innerHTML = `<span class="profiles-list-name"><strong></strong><small></small></span>
        <span class="profiles-list-edit" aria-hidden="true">编辑</span>`;
      edit.prepend(avatar(opponent.avatar,opponent.gender));
      edit.querySelector('strong').textContent = opponent.name;
      edit.querySelector('small').textContent = styles[opponent.style] + (opponent.adjustments ? ' · 已调整' : '');
      edit.setAttribute('aria-label', '编辑牌手「' + opponent.name + '」');
      edit.onclick = () => showEditor(opponent);
      if (opponent.id === returnId) returnButton = edit;
      item.append(edit);
      list.append(item);
    }
    if (dialog.open && restoreFocus) (returnButton || (create.disabled ? heading : create)).focus();
  }

  function bindAdjustments(opponent) {
    const panel = body.querySelector('#profile-adjustments');
    const baseline = opponent?.style ?? '灰鸮';
    const legacyGto = baseline === 'GTO';
    const values = normalizeAdjustments(opponent?.adjustments);
    const status = panel.querySelector('.profiles-adjustments-status');
    const rows = Object.entries(adjustmentLabels).map(([key, {label, help}]) => {
      const id = 'profile-adjustment-' + key;
      const row = document.createElement('div');
      row.className = 'profiles-adjustment-row';
      row.innerHTML = `<label for="${id}">${label}</label>
        <input id="${id}" name="${key}" type="range" min="0" max="100" step="1">
        <output for="${id}" aria-hidden="true"></output>
        <button type="button" class="profiles-adjustment-help-button" aria-label="${label}说明" aria-expanded="false"
          aria-controls="${helpPopover.id}"><span aria-hidden="true">?</span></button>`;
      const input = row.querySelector('input');
      const output = row.querySelector('output');
      const toggle = row.querySelector('button');
      input.value = values[key];
      output.value = input.value;
      const text = help + (legacyGto ? ' 四项保持 50 时沿用 GTO-lite。调整后保存会切换至均衡牌风。' : '');
      toggle.onclick = () => toggleHelp(toggle, input, text);
      input.oninput = () => {
        output.value = input.value;
        if (status) {
          const message = hasAdjustments() ? '保存后将从 GTO-lite 切换为均衡牌风，并应用当前数值。' : '';
          if (status.textContent !== message) status.textContent = message;
        }
      };
      return {key, input, row};
    });
    for (const {row} of rows) panel.insertBefore(row, status);
    panel.querySelector('.profiles-reset').onclick = () => {
      closeHelp();
      for (const {key, input} of rows) {
        input.value = adjustmentDefaults[key];
        input.dispatchEvent(new Event('input'));
      }
    };

    function hasAdjustments() {
      return rows.some(({key, input}) => input.valueAsNumber !== adjustmentDefaults[key]);
    }

    return () => {
      const style = legacyGto && hasAdjustments() ? '灰鸮' : baseline;
      const adjustments = style === 'GTO' ? undefined : normalizeAdjustments(
        Object.fromEntries(rows.map(({key, input}) => [key, input.valueAsNumber]))
      );
      return {style, adjustments};
    };
  }

  function bindAppearance(profile) {
    const form = body.querySelector('form');
    const options = form.querySelector('.profiles-avatar-options');
    const preview = avatar(profile?.avatar || 'owl');
    form.querySelector('#profile-name').before(preview);
    const listen = form.querySelector('.profiles-listen');
    const status = form.querySelector('.profiles-audio-status');
    const {gender} = form.elements;
    gender.value = PlayerProfiles.genderOf(profile);
    let request = 0;
    for (const entry of AVATARS) {
      const label = document.createElement('label');
      label.className = 'profiles-avatar-choice';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'avatar';
      radio.value = entry.id;
      radio.checked = entry.id === preview.dataset.avatar;
      const caption = document.createElement('span');
      caption.textContent = entry.label;
      label.append(radio, avatar(entry.id), caption);
      options.append(label);
    }
    function fields() {
      return {avatar:form.elements.avatar.value, gender:gender.value};
    }
    function refresh() {
      if (listen.classList.contains('is-playing')) {
        request++;
        ActionVoice.stopPreview();
        listen.classList.remove('is-playing');
      }
      const identity = fields();
      PlayerProfiles.setPortrait(preview, identity);
      for (const tile of options.querySelectorAll('.profile-avatar')) {
        PlayerProfiles.setPortrait(tile, {avatar:tile.dataset.avatar, gender:gender.value});
      }
      const label = PlayerProfiles.voiceOf(identity) === 'female' ? '女声' : '男声';
      listen.setAttribute('aria-label', '试听' + label);
      listen.title = '试听' + label + ' Raise';
      status.textContent = '';
    }
    form.addEventListener('change', event => {
      if (['avatar','gender'].includes(event.target.name)) refresh();
    });
    listen.onclick = async () => {
      const id = ++request;
      status.textContent = '';
      listen.classList.add('is-playing');
      const played = await ActionVoice.preview(PlayerProfiles.voiceOf(fields()));
      if (id !== request || !listen.isConnected || !dialog.open) return;
      listen.classList.remove('is-playing');
      if (!played && !document.hidden) status.textContent = ActionVoice.enabled ? '暂时无法试听，请稍后再试。' : '语音已静音，可在牌桌开启。';
    };
    refresh();
    return fields;
  }

  function showEditor(opponent, editingPlayer = false) {
    const profile = editingPlayer ? PlayerProfiles.read().player : opponent;
    const title = editingPlayer ? '玩家资料' : opponent ? '编辑牌手' : '新建牌手';
    show('editor', title, `<form class="profiles-form" novalidate>
      ${editingPlayer ? '<p class="profiles-hint">新开或重新开始对局后生效。</p>' : ''}
      <div class="profiles-identity">
        <div class="profiles-field">
          <label for="profile-name">名称</label>
          <input id="profile-name" name="name" placeholder="输入名称" autocomplete="off" aria-describedby="profile-name-hint" required>
          <small id="profile-name-hint">最多 ${NAME_MAX} 个字符</small>
          <div class="profiles-gender-row">
            <div class="profiles-gender" role="radiogroup" aria-labelledby="profile-gender-title">
              <strong id="profile-gender-title">性别</strong>
              <label><input type="radio" name="gender" value="male">男</label>
              <label><input type="radio" name="gender" value="female">女</label>
            </div>
            <button type="button" class="profiles-listen">
              <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.7">
                <path d="M2 9v2M6 6v8M10 3v14M14 7v6M18 9v2"/>
              </svg>试听
            </button>
          </div>
          <p class="profiles-audio-status" role="status"></p>
        </div>
        <div class="profiles-avatars">
          <div class="profiles-avatar-heading">
            <strong id="profile-avatar-title">头像</strong>
            <small id="profile-avatar-hint">${AVATARS.length} 选 1</small>
          </div>
          <div class="profiles-avatar-options" role="radiogroup" aria-labelledby="profile-avatar-title" aria-describedby="profile-avatar-hint"></div>
        </div>
      </div>
      <p class="profiles-error" role="alert" hidden></p>
      ${editingPlayer ? '' : `<div id="profile-adjustments" class="profiles-adjustments" role="group" aria-label="牌风参数">
        <div class="profiles-adjustment-title"><strong>牌风参数</strong>
          <button type="button" class="profiles-reset">全部设为 50</button>
        </div>
        ${opponent?.style === 'GTO' ? '<p class="profiles-adjustments-status" role="status"></p>' : ''}
      </div>`}
      <div class="profiles-actions">
        <button type="button" class="profiles-delete" hidden>删除牌手</button>
        <button type="button" class="profiles-cancel">取消</button>
        <button type="submit" class="profiles-primary">保存</button>
      </div>
    </form>`);
    const input = body.querySelector('#profile-name');
    input.value = profile?.name || '';
    const readAppearance = bindAppearance(profile);
    const readStrategy = editingPlayer ? null : bindAdjustments(opponent);
    const remove = body.querySelector('.profiles-delete');
    if (opponent) {
      remove.hidden = false;
      remove.onclick = () => {
        closeHelp();
        const confirmation = body.querySelector('.profiles-confirm');
        confirmation.hidden = false;
        confirmation.querySelector('.profiles-keep').focus();
      };
      addDeleteConfirmation(opponent, remove);
    }
    body.querySelector('.profiles-form > .profiles-actions > .profiles-cancel').onclick =
      () => editingPlayer ? close() : showList(opponent?.id);
    input.oninput = () => {
      input.removeAttribute('aria-invalid');
      body.querySelector('.profiles-error').hidden = true;
    };
    body.querySelector('form').onsubmit = event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name || [...name].length > NAME_MAX) {
        input.setAttribute('aria-invalid', 'true');
        showError(name ? '名称最多 ' + NAME_MAX + ' 个字符。' : '请输入名称。');
        input.focus();
        return;
      }
      const identity = {name, ...readAppearance()};
      if (editingPlayer) {
        void submit(() => PlayerProfiles.savePlayer(identity), close);
      } else {
        void submit(
          () => PlayerProfiles.saveOpponent({
            id: opponent?.id, ...identity, ...readStrategy()
          }),
          saved => showList(saved.id, '已保存「' + saved.name + '」。')
        );
      }
    };
    if (dialog.open) heading.focus();
  }

  function addDeleteConfirmation(opponent, remove) {
    const confirmation = document.createElement('div');
    confirmation.className = 'profiles-confirm';
    confirmation.hidden = true;
    confirmation.innerHTML = `<p></p><div class="profiles-actions">
      <button type="button" class="profiles-cancel profiles-keep">保留牌手</button>
      <button type="button" class="profiles-delete">确认删除</button>
    </div>`;
    confirmation.querySelector('p').textContent = '删除「' + opponent.name + '」？';
    confirmation.querySelector('.profiles-keep').onclick = () => {
      confirmation.hidden = true;
      remove.focus();
    };
    confirmation.querySelector('.profiles-delete').onclick = () => {
      void submit(
        () => PlayerProfiles.removeOpponent(opponent.id),
        removed => showList(undefined, removed ? '已删除「' + opponent.name + '」。' : '该牌手已删除。')
      );
    };
    body.querySelector('.profiles-actions').before(confirmation);
  }

  playerButton.onclick = () => open(playerButton, () => showEditor(null, true));
  opponentsButton.onclick = () => open(opponentsButton, showList);
  document.addEventListener('editroster', event => open(event.target, showList));
  document.addEventListener('profileschange', renderPlayer);
  window.addEventListener('storage', event => {
    if (!PlayerProfiles.isStorageKey(event.key)) return;
    announceChange();
    if (dialog.open && dialog.dataset.view === 'list' && !pending) {
      const active = document.activeElement;
      showList(active?.dataset.opponentId, undefined, body.contains(active));
    }
  });
  renderPlayer();
})();
