(() => {
  'use strict';

  function openSheet(trigger) {
    if (document.querySelector('.plan-dialog[open]')) return null;
    const opener = trigger || document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'plan-dialog';
    dialog.setAttribute('aria-labelledby', 'plan-dialog-title');
    dialog.innerHTML = `<header class="plan-dialog-head"><h2 id="plan-dialog-title"></h2>
      <span class="plan-dialog-count" hidden></span>
      <button type="button" class="plan-dismiss" aria-label="关闭">×</button></header>
      <div class="plan-dialog-body"></div>`;
    const title = dialog.querySelector('h2');
    const count = dialog.querySelector('.plan-dialog-count');
    const dismiss = dialog.querySelector('.plan-dismiss');
    const body = dialog.querySelector('.plan-dialog-body');
    let pending = false;

    function close() {
      dialog.close();
      dialog.remove();
      const fallback = ['#editor-manage', '#preset-manage', '#plan-save', '#preset-setup [aria-pressed="true"]', '#setup-summary', '#start', '#practice-saved'];
      const candidates = [opener, ...fallback.map(selector => document.querySelector(selector))];
      const target = candidates.find(el => el instanceof HTMLElement && el !== document.body && el.isConnected && !el.matches(':disabled') && el.getClientRects().length);
      target?.focus({preventScroll: true});
    }
    function cancel() {
      if (!pending) close();
    }
    dismiss.onclick = cancel;
    dialog.addEventListener('cancel', e => { e.preventDefault(); cancel(); });
    function outside(e) {
      const rect = dialog.getBoundingClientRect();
      return e.target === dialog && (e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom);
    }
    let pressedOutside = false;
    dialog.onpointerdown = e => { pressedOutside = outside(e); };
    dialog.onclick = e => { if (pressedOutside && outside(e)) cancel(); };
    document.body.append(dialog);

    function show(heading, markup) {
      title.textContent = heading;
      count.hidden = true;
      dialog.removeAttribute('aria-describedby');
      body.innerHTML = markup;
      dialog.scrollTop = 0;
      return body;
    }
    function focus(element) {
      if (!dialog.open) dialog.showModal();
      element.focus();
    }
    async function submit(action, onSuccess = close) {
      if (pending) return;
      pending = true;
      const error = body.querySelector('.plan-dialog-error');
      error.hidden = true;
      const controls = [...dialog.querySelectorAll('input:not(:disabled), button:not(:disabled)')];
      const previous = document.activeElement;
      dialog.setAttribute('aria-busy', 'true');
      for (const control of controls) control.disabled = true;
      try {
        const result = await action();
        for (const control of controls) control.disabled = false;
        onSuccess(result);
      } catch (err) {
        error.hidden = false;
        error.textContent = err?.message || '操作未完成，请重试。';
        for (const control of controls) control.disabled = false;
        (body.querySelector('input') || previous)?.focus();
      } finally {
        pending = false;
        dialog.removeAttribute('aria-busy');
      }
    }
    return {dialog, count, dismiss, show, focus, close, submit};
  }

  function openSave({config, describe, renderRecipe, onSave, trigger, title = '保存为个人方案', nameLabel = '方案名称'}) {
    const sheet = openSheet(trigger);
    if (!sheet) return;
    const body = sheet.show(title, `<form class="plan-save-form">
      <p class="plan-dialog-summary"></p><ul class="plan-recipe"></ul>
      <label>方案名称<input id="plan-name" name="plan-name" autocomplete="off" aria-describedby="plan-name-hint plan-name-count" required></label>
      <div class="plan-name-help"><small id="plan-name-hint">最多 10 个中文字。半角英文、数字和符号各算半个，表情算一个。</small>
      <output id="plan-name-count" for="plan-name">0 / 10</output></div>
      <p class="plan-dialog-error" role="alert" hidden></p>
      <div class="plan-dialog-actions"><button type="button" class="plan-cancel">取消</button>
      <button type="submit" class="plan-commit" disabled>保存</button></div></form>`);
    body.querySelector('.plan-dialog-summary').textContent = describe(config);
    const recipe = body.querySelector('.plan-recipe');
    if (renderRecipe) renderRecipe(recipe, config);
    else recipe.remove();
    body.querySelector('label').firstChild.textContent = nameLabel;
    const input = body.querySelector('input');
    const save = body.querySelector('[type=submit]');
    function updateLength() {
      const length = TablePlans.nameLength(input.value);
      const over = length > TablePlans.NAME_LIMIT;
      input.setAttribute('aria-invalid', String(over));
      body.querySelector('#plan-name-count').textContent = length + ' / ' + TablePlans.NAME_LIMIT;
      save.disabled = over || length === 0;
      body.querySelector('.plan-dialog-error').hidden = true;
    }
    input.oninput = updateLength;
    body.querySelector('.plan-cancel').onclick = sheet.close;
    body.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const name = input.value.trim();
      if (name && TablePlans.nameLength(name) <= TablePlans.NAME_LIMIT) sheet.submit(() => onSave(name));
    };
    sheet.focus(input);
  }

  function openManage({getPlans, describe, onRemove, trigger}) {
    const sheet = openSheet(trigger);
    if (!sheet) return;

    const holdMs = 800;
    const body = sheet.show('管理个人方案', `<ul class="plan-management-list"></ul>
      <p class="plan-manage-status" role="status"></p>
      <p class="plan-dialog-error" role="alert" hidden></p>`);
    const list = body.querySelector('ul');
    const status = body.querySelector('.plan-manage-status');
    const lifetime = new AbortController();
    const options = {signal:lifetime.signal};
    let hold = null;

    function cancelHold() {
      if (!hold) return;
      clearTimeout(hold.timer);
      hold.button.removeAttribute('data-holding');
      hold = null;
    }
    function startHold(button, plan, input) {
      if (hold || button.disabled) return;
      button.setAttribute('data-holding', '');
      hold = {button, input, timer:setTimeout(() => {
        cancelHold();
        if (!sheet.dialog.open || !button.isConnected || document.hidden) return;
        const index = Array.from(list.children).indexOf(button.closest('li'));
        sheet.submit(() => onRemove(plan.id), removed => {
          const remaining = getPlans();
          if (!remaining.length) { sheet.close(); return; }
          showList(remaining[Math.min(index, remaining.length - 1)]?.id);
          status.textContent = removed === false ? '这条个人方案已被删除。' : '已删除「' + plan.name + '」';
        });
      }, holdMs)};
    }
    function setupHold(button, plan) {
      button.style.setProperty('--hold-duration', holdMs + 'ms');
      button.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        button.focus({preventScroll:true});
        button.setPointerCapture(e.pointerId);
        startHold(button, plan, e.pointerId);
      };
      button.onpointermove = e => {
        if (hold?.button !== button || hold.input !== e.pointerId) return;
        const r = button.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) cancelHold();
      };
      button.onpointerup = button.onpointercancel = button.onlostpointercapture = e => {
        if (hold?.input === e.pointerId) cancelHold();
      };
      button.oncontextmenu = e => e.preventDefault();
      button.onkeydown = e => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) startHold(button, plan, e.key);
      };
      button.onkeyup = e => {
        if (hold?.input === e.key) { e.preventDefault(); cancelHold(); }
      };
      button.onblur = () => { if (hold?.button === button) cancelHold(); };
    }
    function showList(returnId) {
      cancelHold();
      const plans = getPlans();
      sheet.count.textContent = plans.length + ' / ' + TablePlans.LIMIT;
      sheet.count.hidden = false;
      let target = sheet.dismiss;
      list.replaceChildren();
      status.textContent = plans.length ? '' : '暂无个人方案';
      for (const plan of plans) {
        const item = document.createElement('li');
        item.innerHTML = `<div><strong></strong><small></small></div>
          <button type="button" class="plan-remove"><span>长按删除</span></button>`;
        item.querySelector('strong').textContent = plan.name;
        item.querySelector('small').textContent = describe(plan.config);
        const remove = item.querySelector('button');
        remove.setAttribute('aria-label', '长按删除「' + plan.name + '」');
        remove.dataset.planId = plan.id;
        setupHold(remove, plan);
        if (plan.id === returnId) target = remove;
        list.append(item);
      }
      sheet.focus(target);
    }
    window.addEventListener('blur', cancelHold, options);
    window.addEventListener('pagehide', cancelHold, options);
    document.addEventListener('visibilitychange', cancelHold, options);
    sheet.dialog.addEventListener('scroll', cancelHold, {capture:true, signal:lifetime.signal});
    window.addEventListener('storage', e => {
      if (TablePlans.isStorageKey(e.key) && sheet.dialog.open && !sheet.dialog.hasAttribute('aria-busy'))
        showList(document.activeElement?.dataset.planId);
    }, options);
    sheet.dialog.addEventListener('close', () => { cancelHold(); lifetime.abort(); }, {once:true});
    showList();
  }

  function openShare({code, link, config, describe, renderRecipe, trigger}) {
    const sheet = openSheet(trigger);
    if (!sheet) return;
    const body = sheet.show('分享当前配置', `<p class="plan-dialog-summary"></p><ul class="plan-recipe"></ul>
      <div class="plan-share-field">
        <label for="plan-link">分享链接</label>
        <textarea id="plan-link" rows="2" readonly spellcheck="false"></textarea>
        <button type="button" class="plan-commit" data-copy="plan-link">复制链接</button>
      </div>
      <div class="plan-share-field">
        <label for="plan-code">配置码</label>
        <textarea id="plan-code" rows="2" readonly spellcheck="false"></textarea>
        <button type="button" class="plan-cancel" data-copy="plan-code">复制配置码</button>
      </div>
      <p class="plan-manage-status" role="status"></p>`);
    body.querySelector('.plan-dialog-summary').textContent = describe(config);
    renderRecipe(body.querySelector('.plan-recipe'),config,true);
    body.querySelector('#plan-link').value = link;
    body.querySelector('#plan-code').value = code;
    const status = body.querySelector('[role=status]');
    for (const button of body.querySelectorAll('[data-copy]')) {
      const field = document.getElementById(button.dataset.copy);
      button.onclick = async () => {
        let copied = false;
        try {
          if (navigator.clipboard) {
            await navigator.clipboard.writeText(field.value);
            copied = true;
          }
        } catch { /* The input can still be selected and copied manually. */ }
        if (!copied) {
          field.focus();
          field.select();
          try { copied = document.execCommand('copy'); }
          catch { /* Keep the field selected for the device's copy command. */ }
        }
        status.textContent = copied ? '已复制' + field.labels[0].textContent + '。' : '已选中文字，请使用设备的复制功能。';
      };
    }
    sheet.focus(body.querySelector('[data-copy]'));
  }

  function openImport({input, describe, renderRecipe, onApply, trigger}) {
    const sheet = openSheet(trigger);
    if (!sheet) return false;

    function edit(value = '', message = '') {
      const body = sheet.show('导入配置', `<form class="plan-save-form">
        <label for="plan-import">分享链接或配置码</label>
        <textarea id="plan-import" rows="3" spellcheck="false" autocapitalize="off" required aria-describedby="plan-import-error"></textarea>
        <p id="plan-import-error" class="plan-dialog-error" role="alert" hidden></p>
        <div class="plan-dialog-actions"><button type="button" class="plan-cancel">取消</button>
        <button type="submit" class="plan-commit">预览配置</button></div></form>`);
      const field = body.querySelector('textarea');
      const error = body.querySelector('.plan-dialog-error');
      const previewButton = body.querySelector('[type=submit]');
      field.value = value;
      error.hidden = !message;
      error.textContent = message;
      if (message) field.setAttribute('aria-invalid','true');
      previewButton.disabled = !value.trim();
      field.oninput = () => {
        field.removeAttribute('aria-invalid');
        error.hidden = true;
        previewButton.disabled = !field.value.trim();
      };
      body.querySelector('.plan-cancel').onclick = sheet.close;
      body.querySelector('form').onsubmit = e => { e.preventDefault(); preview(field.value); };
      sheet.focus(field);
    }

    function preview(value) {
      let config;
      try { config = TablePlans.decodeShare(value); }
      catch (error) { edit(value,error.message); return; }
      const body = sheet.show('确认导入配置', `<form class="plan-save-form">
        <p class="plan-dialog-summary"></p><ul class="plan-recipe"></ul>
        <p class="plan-dialog-summary">应用后可以直接开桌，也可保存为个人方案。</p>
        <p class="plan-dialog-error" role="alert" hidden></p>
        <div class="plan-dialog-actions"><button type="button" class="plan-cancel">返回修改</button>
        <button type="submit" class="plan-commit">应用配置</button></div></form>`);
      body.querySelector('.plan-dialog-summary').textContent = describe(config);
      renderRecipe(body.querySelector('.plan-recipe'),config,true);
      const back = body.querySelector('.plan-cancel');
      back.onclick = () => edit(value);
      body.querySelector('form').onsubmit = e => { e.preventDefault(); sheet.submit(() => onApply(config)); };
      sheet.focus(back);
    }

    if (input) preview(input);
    else edit();
    return true;
  }

  window.PlanDialog = {openSave, openManage, openShare, openImport};
})();
