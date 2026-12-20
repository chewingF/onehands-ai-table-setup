(() => {
  'use strict';

  const tables = new WeakMap();
  const radians = degrees => degrees * Math.PI / 180;
  const heldFace = radians(102);

  function backPose(style) {
    return {
      yaw: radians(parseFloat(style.getPropertyValue('--card-yaw')) || 0),
      scale: parseFloat(style.getPropertyValue('--card-scale')) || 1
    };
  }

  function measureTable(stage) {
    const art = getComputedStyle(stage.querySelector('.oh-table-art'));
    let [originX, originY] = art.transformOrigin.split(' ').map(parseFloat);
    const matrix = new DOMMatrixReadOnly(art.transform);
    const distance = 1 / Math.hypot(matrix.m34, matrix.m24);
    const row = getComputedStyle(stage.querySelector('.oh-community'));
    const boardScale = parseFloat(row.getPropertyValue('--board-card-scale')) || 1;
    const pitch = parseFloat(getComputedStyle(stage).getPropertyValue('--table-pitch'));
    const boardYaw = stage.dataset.renderer === 'three' ? backPose(row).yaw : 0;
    if (row.translate && row.translate !== 'none') {
      const [dx,dy] = row.translate.split(' ').map(parseFloat);
      originX += dx || 0;
      originY += dy || 0;
    }
    return {originX, originY, distance, boardScale, boardYaw, pitch, resting: new WeakMap()};
  }

  function collectCards(stage, area, {originX, originY, distance, boardScale, boardYaw, pitch, resting}) {
    const cards = [];
    const world = stage.hasAttribute('data-world-cards');

    function at(node, tilt, yaw, width, code = null) {
      const box = (node.querySelector('.oh-projection-center') ?? node).getBoundingClientRect();
      return {x:box.left + box.width / 2 - area.left, y:box.top + box.height / 2 - area.top,
        distance, width, tilt, yaw, code};
    }

    function restingCard(node, measure) {
      if (!resting.has(node)) resting.set(node, measure());
      return resting.get(node);
    }

    function restingBack(card, rack = false) {
      return restingCard(card, () => {
        const {yaw, scale} = backPose(getComputedStyle(card));
        return at(card, 0, yaw, card.offsetWidth * (rack ? scale : 1));
      });
    }

    if (!world) for (const card of stage.querySelectorAll('.hm-muck > .hm-back:not([data-hm-in-flight])')) {
      cards.push(restingBack(card));
    }
    for (const rack of stage.querySelectorAll('.hm-opponent-rack:not([data-mucked="true"],[data-held])')) {
      for (const unit of rack.children) {
        if (unit.hasAttribute('data-hm-in-flight')) continue;
        cards.push(restingBack(unit.firstElementChild, true));
      }
    }

    // The existing slots and motion elements supply positions and timing. Only cards
    // already exposed by the rules are given a face texture, including during a turn.
    const faces = world ? '.oh-showcard .oh-card' : '.oh-community .oh-card, .oh-showcard .oh-card';
    for (const face of stage.querySelectorAll(faces)) {
      const turn = face.closest('.hm-card-turn');
      if (turn?.hasAttribute('data-hm-in-flight')) continue;
      const measure = () => {
        const node = turn ?? face;
        const slotCenter = node.closest('.oh-slot')?.querySelector('.oh-projection-center');
        const progress = turn ? turn.getAnimations()[0]?.effect.getComputedTiming().progress ?? 1 : 1;
        const code = face.dataset.card;
        if (!slotCenter) {
          return at(node, heldFace * progress, radians(node.previousElementSibling ? 3 : -3), node.offsetWidth, code);
        }
        const box = slotCenter.getBoundingClientRect();
        // As the camera pans the two outside cards sit at different depths.
        // Recover each paper's scale from its own projected centre.
        const y = box.y - area.top;
        const scale = boardYaw ? 1 + (y - originY) * Math.tan(radians(pitch)) / distance : boardScale;
        return {x:box.x - area.left, y, originX, originY, distance,
          width:node.offsetWidth * scale, tilt:Math.PI * progress, yaw:boardYaw, code};
      };
      cards.push(turn ? measure() : restingCard(face, measure));
    }

    function addFlight(flight) {
      if (world && flight.hasAttribute('data-world-flight')) return;
      const style = getComputedStyle(flight);
      if (Number(style.opacity) < .05) return;
      const scale = parseFloat(style.getPropertyValue('--hm-flight-scale')) || 1;
      const {yaw} = backPose(style);
      cards.push(at(flight.firstElementChild, 0, yaw, flight.offsetWidth * scale));
    }
    // Later cards occupy closer depth ranges. The deck covers discards even
    // during a fold or burn, while cards being dealt can lift off the top.
    const discarded = '[data-kind="burn"], [data-kind="fold"]';
    for (const flight of stage.querySelectorAll('.hm-card-flight:is(' + discarded + ')')) addFlight(flight);
    const deck = !world && stage.querySelector('.hm-deck > .hm-back');
    if (deck) {
      const card = restingBack(deck);
      cards.push({...card, y:card.y + 3}, {...card, y:card.y + 1.5}, card);
    }
    for (const flight of stage.querySelectorAll('.hm-card-flight:not(' + discarded + ')')) addFlight(flight);
    return cards;
  }

  function create() {
    let stage, renderer, projection, frame = 0;
    const canvas = document.createElement('canvas');
    canvas.className = 'hm-table-card-canvas';
    canvas.setAttribute('aria-hidden', 'true');

    function useFallback() {
      cancelAnimationFrame(frame);
      frame = 0;
      stage?.classList.remove('has-table-card-3d');
      canvas.hidden = true;
    }

    function draw() {
      frame = 0;
      // A concealed table is fully painted by the main camera. Keep the
      // overlay available for explicitly shown opponents and fallback hands.
      const world = stage.hasAttribute('data-world-cards');
      const flights = world ? '.hm-card-flight:not([data-world-flight]), .oh-showcard .hm-card-turn'
        : '.hm-card-flight, .hm-card-turn';
      if (world && !stage.querySelector(flights + ', .oh-showcard .oh-card, .hm-opponent-rack:not([data-mucked="true"],[data-held])')) {
        canvas.style.visibility = 'hidden';
        stage.classList.add('has-table-card-3d');
        return;
      }
      canvas.style.visibility = '';
      const area = stage.getBoundingClientRect();
      if (!area.width || !area.height) return;
      try {
        projection ??= measureTable(stage);
        renderer.draw(collectCards(stage, area, projection), projection.pitch, stage.dataset.faceStyle);
        stage.classList.add('has-table-card-3d');
      } catch {
        renderer.destroy();
        renderer = null;
        useFallback();
        return;
      }
      if (stage.querySelector(flights)) requestDraw();
    }

    function requestDraw() {
      if (renderer && !frame) frame = requestAnimationFrame(draw);
    }

    function invalidate() {
      projection = null;
      requestDraw();
    }

    function start() {
      try { renderer = window.CardPeekRenderer?.createTable(canvas, window.PeekTextures?.trainer); }
      catch { renderer = null; }
      canvas.hidden = !renderer;
      invalidate();
    }

    function contextLost(event) {
      event.preventDefault();
      renderer = null;
      useFallback();
    }

    canvas.addEventListener('webglcontextlost', contextLost);
    canvas.addEventListener('webglcontextrestored', start);
    window.addEventListener('resize', invalidate);
    const resize = new ResizeObserver(invalidate);
    // A landing only changes visibility. Its position is measured on its first visible frame.
    const land = new MutationObserver(requestDraw);
    const unsubscribe = HandPreferences.subscribe((next, previous) => {
      if (!stage || next.faceStyle === previous.faceStyle) return;
      stage.dataset.faceStyle = stage.parentElement?.dataset.faceStyle ?? next.faceStyle;
      invalidate();
    });
    start();

    return {
      invalidate,
      update(next) {
        if (stage !== next) {
          stage = next;
          stage.dataset.faceStyle = stage.parentElement.dataset.faceStyle ?? HandPreferences.current().faceStyle;
          stage.append(canvas);
          land.disconnect();
          land.observe(stage, {subtree: true, attributes: true, attributeFilter: ['data-hm-in-flight']});
        }
        resize.disconnect();
        resize.observe(stage);
        for (const node of stage.querySelectorAll('.oh-board, .oh-seat')) resize.observe(node);
        invalidate();
      },
      destroy() {
        unsubscribe();
        window.removeEventListener('resize', invalidate);
        resize.disconnect();
        land.disconnect();
        canvas.removeEventListener('webglcontextlost', contextLost);
        canvas.removeEventListener('webglcontextrestored', start);
        useFallback();
        renderer?.destroy();
        canvas.remove();
      }
    };
  }

  function render(element) {
    let view = tables.get(element);
    if (!view) {
      view = create();
      tables.set(element, view);
    }
    view.update(element.querySelector('.oh-stage'));
  }

  function finish(element) {
    tables.get(element)?.destroy();
    tables.delete(element);
  }

  function project(element) {
    tables.get(element)?.invalidate();
    window.HandMotion?.project(element);
  }

  window.TableCard3D = {render, finish, project};
})();
