(() => {
  'use strict';

  // Local presentation only. The same device can host two tabs at different
  // tables, so never switch a live table in response to another tab.
  const key = 'onehands.table-view.v1';
  const root = document.documentElement;
  const picker = document.getElementById('table-view-switch');
  const choices = picker.querySelectorAll('input');
  const sheets = document.querySelectorAll('[data-table-style]');
  const feedback = document.getElementById('view-feedback');
  const roomLabel = picker.querySelector('.view-3d small');
  let mode = 'classic';
  let loading;
  try {
    if (localStorage.getItem(key) === '3d') mode = '3d';
  } catch { /* Keep the in-page choice when storage is blocked. */ }

  function apply() {
    root.dataset.tableView = mode;
    for (const sheet of sheets) {
      sheet.media = sheet.dataset.tableStyle === mode ? 'all' : 'not all';
    }
    for (const input of choices) input.checked = input.value === mode;
  }

  function remember() {
    try { localStorage.setItem(key, mode); }
    catch { feedback.textContent += '仅本页有效。'; }
  }

  const needsRoom = () => mode === '3d' && !FeatureAssets.ready('room');
  function prepare() {
    if (!needsRoom()) return Promise.resolve();
    if (loading) return loading;
    picker.setAttribute('aria-busy', 'true');
    roomLabel.textContent = '加载中';
    feedback.textContent = '正在读取 3D 牌桌。';
    loading = FeatureAssets.load('room').then(() => {
      if (mode === '3d') feedback.textContent = '已切换到 3D 第一人称牌桌（测试中）。';
    }).catch(() => {
      if (mode !== '3d') return;
      mode = 'classic';
      apply();
      feedback.textContent = '3D 牌桌读取失败，已切换到经典牌桌。';
      const notice = document.getElementById('notice');
      notice.textContent = feedback.textContent;
      notice.hidden = false;
      remember();
    }).finally(() => {
      loading = null;
      picker.removeAttribute('aria-busy');
      roomLabel.textContent = '测试中';
    });
    return loading;
  }

  apply();
  picker.addEventListener('change', event => {
    if (document.getElementById('lobby').hidden) return;
    mode = event.target.value === '3d' ? '3d' : 'classic';
    apply();
    feedback.textContent = mode === '3d' ? '已切换到 3D 第一人称牌桌（测试中）。' : '已切换到经典俯视牌桌。';
    remember();
    if (needsRoom()) void prepare();
    picker.dispatchEvent(new Event('tableviewchange', {bubbles:true}));
  });
  window.TableMode = Object.freeze({is3D: () => mode === '3d', needsRoom, prepare});
})();
