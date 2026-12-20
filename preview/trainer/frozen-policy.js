(() => {
  'use strict';

  const commonJS = typeof module === 'object' && Boolean(module.exports);
  const strategies = commonJS ? require('./frozen-strategies.js') : globalThis.FrozenStrategies;
  const node = commonJS ? require('./frozen-node.cjs') : null;
  let startup;
  let pythonQuery;

  // Draw once per seat and hand, in the option order used by the frozen archive.
  function component(position, roll) {
    if (!Object.hasOwn(strategies.weights, position) || !Number.isFinite(roll) || roll < 0 || roll >= 1)
      throw new RangeError('无效的研究策略位置或随机取值');
    const row = strategies.weights[position];
    // Each of the six released rows sums to exactly 1.0 in the Python sampler.
    let cumulative = 0;
    for (const [label, probability] of row) {
      cumulative += probability;
      if (roll < cumulative) return label;
    }
    return row[row.length - 1][0];
  }

  function unpackBytes(encoded) {
    if (commonJS) return new Uint8Array(Buffer.from(encoded, 'base64'));
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(encoded);
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function startPython() {
    if (!commonJS) await globalThis.FeatureAssets?.load('research');
    const loader = commonJS ? require('./frozen-wasm.js') : globalThis.FrozenWasm;
    const bundle = commonJS ? require('./frozen-bundle.js') : globalThis.FrozenStrategyBundle;
    if (!loader || !bundle) throw new Error('研究策略资源尚未载入');
    const runtime = await loader.ready();
    const directory = '/home/pyodide/onehands';
    runtime.unpackArchive(unpackBytes(bundle), 'zip', {extractDir:directory});
    pythonQuery = runtime.runPython([
      'import sys',
      `sys.path.insert(0, '${directory}')`,
      'from frozen_runtime import distribution_json, load_graph',
      'load_graph()',
      'distribution_json'
    ].join('\n'));
  }

  function ready() {
    if (node && !node.engineWorker) return node.ready();
    if (!startup) startup = startPython().catch(error => { startup = null; throw error; });
    return startup;
  }

  function distribution(snapshot, selectedComponent) {
    if (node && !node.engineWorker) return node.distribution(snapshot, selectedComponent);
    if (!pythonQuery) throw new Error('研究策略尚未载入');
    return JSON.parse(pythonQuery(JSON.stringify(snapshot), selectedComponent));
  }

  const api = Object.freeze({version:strategies.version, revision:strategies.revision, component, ready, distribution});
  globalThis.FrozenPolicy = api;
  if (commonJS) module.exports = api;
})();
