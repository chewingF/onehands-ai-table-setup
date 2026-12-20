(() => {
  'use strict';

  const groups = new Map();
  const assetLoads = new WeakMap();
  const template = document.getElementById('deferred-assets');
  const optionalScripts = template?.content.querySelectorAll('script[data-feature][src]') ?? [];
  const assets = [
    ...document.querySelectorAll('link[data-feature][data-href]'),
    ...optionalScripts
  ];
  for (const asset of assets) {
    const name = asset.dataset.feature;
    if (!groups.has(name)) groups.set(name, {styles:[], scripts:[], ready:false, pending:null});
    groups.get(name)[asset.tagName === 'LINK' ? 'styles' : 'scripts'].push(asset);
  }

  function once(asset, element, start) {
    if (assetLoads.has(asset)) return assetLoads.get(asset);
    const pending = new Promise((resolve, reject) => {
      function finish(error) {
        element.removeEventListener('load', loaded);
        element.removeEventListener('error', failed);
        if (error) reject(error);
        else resolve();
      }
      const loaded = () => finish();
      const failed = () => finish(new Error('无法读取 ' +
        (asset.getAttribute('src') ?? asset.dataset.href)));
      element.addEventListener('load', loaded);
      element.addEventListener('error', failed);
      start();
    }).catch(error => {
      assetLoads.delete(asset);
      if (element === asset) element.removeAttribute('href');
      else element.remove();
      throw error;
    });
    assetLoads.set(asset, pending);
    return pending;
  }

  async function execute(scripts) {
    // Transfer a feature's modules in parallel, but execute dependencies in
    // order so a failed download can be retried without running its consumers.
    const preloads = scripts.filter(asset => !assetLoads.has(asset)).map(asset => {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.href = asset.getAttribute('src');
      document.head.append(link);
      return link;
    });
    try {
      for (const asset of scripts) {
        const script = document.createElement('script');
        script.src = asset.getAttribute('src');
        await once(asset, script, () => document.head.append(script));
      }
    } finally {
      preloads.forEach(link => link.remove());
    }
  }

  function ready(name) {
    // The standalone HTML has already embedded and ordered these assets.
    return groups.get(name)?.ready ?? true;
  }

  function load(name) {
    const group = groups.get(name);
    if (!group || group.ready) return Promise.resolve();
    group.pending ??= Promise.all([
      ...group.styles.map(link => once(link, link, () => { link.href = link.dataset.href; })),
      execute(group.scripts)
    ]).then(() => { group.ready = true; }).finally(() => { group.pending = null; });
    return group.pending;
  }

  window.FeatureAssets = Object.freeze({ready, load});

  const cast = document.getElementById('open-cast');
  async function openCast() {
    if (cast.disabled || document.getElementById('lobby').hidden) return;
    cast.disabled = true;
    cast.setAttribute('aria-busy', 'true');
    try {
      await load('room');
      await load('studio');
      window.CastView.open();
    } catch {
      const notice = document.getElementById('notice');
      notice.textContent = '角色试演加载失败，请再试一次。';
      notice.hidden = false;
    } finally {
      cast.disabled = false;
      cast.removeAttribute('aria-busy');
    }
  }
  cast.addEventListener('click', openCast);
  document.addEventListener('DOMContentLoaded', () => {
    if (location.hash === '#lobby' && new URLSearchParams(location.search).has('cast')) openCast();
  }, {once:true});
})();
