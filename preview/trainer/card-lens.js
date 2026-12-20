(() => {
  'use strict';

  const groupSelector = '.oh-community, .oh-showcard, .gto-board, .gto-opponent .gto-cards';
  const boardSelector = '.oh-community, .gto-board';
  const hoverDelay = 420;
  let pending, timer, active, lens, hovering;

  // During a flip the future face already exists inside .hm-card-turn. Only
  // read landed cards, never the hand record, hero rack or concealed cards.
  function visibleFaces(group) {
    if (group.querySelector('.hm-card-turn, [data-hm-in-flight]')) return [];
    const faces = [...group.querySelectorAll(
      ':scope > .oh-slot > .oh-card[data-card], :scope > .oh-card[data-card], :scope > .gto-card[data-card]')];
    const ready = group.matches(boardSelector) ? faces.length >= 3 : faces.length === 2;
    return ready ? faces : [];
  }

  function caption(group, count) {
    if (group.matches(boardSelector)) return '公共牌 · ' + ({3:'翻牌', 4:'转牌', 5:'河牌'})[count];
    const seat = group.closest('.oh-seat, .gto-opponent');
    const name = seat.querySelector('.oh-display-name, .gto-seat-details strong').textContent;
    const position = seat.querySelector('.oh-name small, .gto-seat-details span').textContent.split(' · ')[0];
    return name + ' · ' + position;
  }

  function close() {
    clearTimeout(timer);
    active?.setAttribute('aria-expanded', 'false');
    lens?.remove();
    active = pending = lens = null;
  }

  // Keep the lens inside this table, including the replay dialog. On a
  // large table the clearest space can be between a top seat and the board.
  function position(table, group, count) {
    const area = table.getBoundingClientRect();
    const source = group.getBoundingClientRect();
    const board = table.querySelector(boardSelector).getBoundingClientRect();
    const details = table.closest('.session, .replay-layout')
      ?.querySelector('.pad-extra, #replay-settlement')?.getBoundingClientRect();
    let bottom = details?.height && details.left < area.right && details.right > area.left ?
      Math.min(area.bottom, details.top) : area.bottom;
    const hole = table.querySelector('.oh-hole:not([data-mucked="true"]), .gto-hero .gto-cards');
    if (hole) {
      const bounds = HandMotion.heroCardBounds(table);
      const heroTop = bounds?.length ? Math.min(...bounds.map(card => card.top)) : hole.getBoundingClientRect().top;
      if (heroTop - board.bottom >= 110) bottom = Math.min(bottom, heroTop);
    }
    const upper = Math.min(source.top, board.top) - area.top;
    const between = board.top - source.bottom;
    const lower = bottom - Math.max(source.bottom, board.bottom);
    const above = upper >= 160 || Math.max(upper, between) > lower;
    const space = above ? Math.max(upper, between) : lower;
    const compact = space < 148;
    const gap = compact ? 7 : 12;
    lens.classList.toggle('is-compact', compact);
    lens.style.setProperty('--count', count);
    // Measure the frame without cards. Preserve a margin around the source
    // and the floating payout sheet, even on a short portrait screen.
    const byWidth = (area.width - lens.offsetWidth - 14) / count;
    const byHeight = (space - lens.offsetHeight - gap - 5) * 5 / 7;
    const cardWidth = Math.floor(Math.min(108, byWidth, Math.max(44, byHeight)));
    lens.style.setProperty('--card-width', cardWidth + 'px');
    const height = lens.offsetHeight;
    const edge = between > upper ? board.top - area.top : upper;
    const top = above ? edge - height - gap : bottom - area.top - lower + gap;
    lens.style.top = Math.max(5, Math.min(top, bottom - area.top - height - 5)) + 'px';
  }

  function open(group, hover) {
    close();
    if (TableMode.is3D() || !group.isConnected || !group.getClientRects().length || document.hidden) return;
    const faces = visibleFaces(group);
    if (!faces.length) return;
    const table = group.closest('.play-table, .gto-felt');
    active = group;
    hovering = hover;
    active.setAttribute('aria-expanded', 'true');
    lens = document.createElement('div');
    lens.className = 'card-lens';
    lens.dataset.faceStyle = 'closeup';
    lens.setAttribute('aria-hidden', 'true');
    lens.classList.toggle('is-hover', hover);
    const label = document.createElement('div');
    label.className = 'card-lens-label';
    const title = document.createElement('span');
    title.textContent = caption(group, faces.length);
    label.append(title);
    lens.append(label, ...faces.map(face => TableView.createCard(face.dataset.card)));
    table.append(lens);
    position(table, group, faces.length);
  }

  function target(node) {
    if (!node?.closest || node.closest('.oh-slot-empty, .gto-empty')) return null;
    return node.closest('[data-inspectable]');
  }

  function refresh(table) {
    if ((active && !active.isConnected) || (pending && !pending.isConnected)) close();
    // On the 3D table the same target moves the camera toward the board.
    // Do not place a second hover target or keyboard stop over it.
    if (TableMode.is3D()) return;
    for (const group of table.querySelectorAll(groupSelector)) {
      const faces = visibleFaces(group);
      if (!faces.length) {
        if (group === active || group === pending) close();
        if (group.hasAttribute('data-inspectable')) {
          for (const attr of ['data-inspectable','tabindex','role','aria-label','aria-expanded']) group.removeAttribute(attr);
        }
        continue;
      }
      const text = caption(group, faces.length) + '，' +
        faces.map(face => face.getAttribute('aria-label')).join('、') + '，查看特写';
      if (group.getAttribute('aria-label') === text) continue;
      if (group === active || group === pending) close();
      group.dataset.inspectable = '';
      group.tabIndex = 0;
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', text);
      group.setAttribute('aria-expanded', 'false');
    }
  }

  // Both renderers replace seats, and the animation replaces a wrapper with
  // its face on landing. Ignore chip, clock and lens updates.
  for (const table of document.querySelectorAll('.play-table, .gto-felt')) {
    new MutationObserver(records => {
      if (TableMode.is3D() && !active && !pending) return;
      if (records.some(({target, addedNodes, removedNodes}) =>
        target.matches('.oh-slot, .oh-showcard, .gto-board, .gto-opponent') ||
        [...addedNodes, ...removedNodes].some(node => node.matches?.('.oh-stage, .oh-board, .oh-seat')))) refresh(table);
    }).observe(table, {childList:true, subtree:true});
    refresh(table);
  }

  document.addEventListener('pointerover', event => {
    const group = target(event.target);
    if (event.pointerType !== 'mouse' || event.buttons || !group || group === active || group === pending) return;
    close();
    pending = group;
    timer = setTimeout(() => open(group, true), hoverDelay);
  });
  document.addEventListener('pointerout', event => {
    if (event.pointerType !== 'mouse') return;
    const group = target(event.target);
    if (!group || group === target(event.relatedTarget)) return;
    if (group === pending || (hovering && group === active)) close();
  });
  document.addEventListener('pointerdown', event => {
    if (!lens?.contains(event.target) && target(event.target) !== active) close();
  }, true);
  document.addEventListener('click', event => {
    const group = target(event.target);
    if (group && group !== active) open(group, event.pointerType === 'mouse');
    else close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (active || pending)) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if ((event.key === 'Enter' || event.key === ' ') && target(event.target)) {
      event.preventDefault();
      if (event.repeat) return;
      if (active === event.target) close();
      else open(event.target, false);
    }
  }, true);
  document.addEventListener('focusin', event => {
    if (active && event.target !== active) close();
  });
  document.addEventListener('visibilitychange', close);
  document.addEventListener('close', close, true);
  for (const event of ['blur', 'resize', 'hashchange', 'pagehide']) window.addEventListener(event, close);
})();
