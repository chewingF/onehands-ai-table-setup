(() => {
  'use strict';

  const pinned = .10;
  const coverThreshold = 24; // CSS pixels
  // A reveal already turns through 90 degrees. An additional quarter-turn
  // lays the face on the felt, while the upright pose only leans toward us.
  const openLean = {upright:Math.PI / 15, flat:Math.PI / 2};
  // Hold the revealed packet at 62° to the felt. Move its foot a little
  // closer to the rail as it rises, leaving the full board in view.
  const standingLean = 28*Math.PI/180;
  const turnDuration = 395;
  const holdDelay = 315;
  const clamp = n => Math.max(0, Math.min(1, n));
  const smooth = n => n*n*(3-2*n);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const now = () => performance.now();

  function tween(from, to, duration) {
    return {from, to, start:now(), duration:reduced.matches ? 0 : duration};
  }

  function progress(animation, time) {
    return animation.duration ? clamp((time-animation.start)/animation.duration) : 1;
  }

  function sample(animation, time) {
    return animation.from + (animation.to-animation.from)*smooth(progress(animation,time));
  }

  function node(tag, className) {
    const element = document.createElement(tag);
    element.className = className;
    return element;
  }

  function cardArtwork(cards, faceStyle) {
    return PeekTextures.createArtwork(cards, faceStyle === 'closeup' ? PeekTextures.closeup : PeekTextures.trainer);
  }

  function attach(hole, hand, {remember, measureOpenBottom, onCardsMove, projectFallback}) {
    const faces = [...hole.querySelectorAll('.oh-card')];
    const stage = hole.closest('.oh-stage');
    if (!stage || faces.length !== 2 || !window.CardPeekRenderer) return null;
    const canvas = node('canvas','hm-hero-canvas');
    canvas.setAttribute('aria-hidden','true');
    let renderer, art;
    try {
      // The renderer's upper sheet comes first. The hand is dealt bottom first.
      const cards = faces.reverse().map(face => PeekCards.fromCode(face.dataset.card));
      art = cardArtwork(cards, HandPreferences.current().faceStyle);
      renderer = CardPeekRenderer.create(canvas,art,cards);
      return mount(cards);
    } catch (error) {
      canvas.remove();
      renderer?.destroy();
      console.warn('底牌 3D 视图未能启动。',error);
      return null;
    }

    function mount(cards) {
      let preferences = HandPreferences.current();
      const button = node('button','hm-hand hm-hero-input');
      button.type = 'button';
      for (const face of faces) {
        const unit = node('span','hm-unit');
        const sheet = node('span','hm-sheet');
        const back = node('span','hm-back');
        const curl = node('span','hm-curl');
        unit.setAttribute('aria-hidden','true');
        sheet.append(face,back,curl);
        unit.append(sheet);
        button.append(unit);
      }
      hole.replaceChildren(button);
      hole.classList.add('hm-hole','hm-hero-hole');
      stage.append(canvas);

      const initialFlip = Number(hand.open);
      const poses = cards.map(card => ({
        card, peel:0, flip:initialFlip, grip:renderer.defaultGrip, lift:null, turn:null
      }));
      let press, holdTimer, frameId = 0, frame, tablePitch, world, dirtySize = true;
      let active = 0, grouped = true, slide = 1, slideTween;
      let keyboardPeek = false, mucked = false, deals = null, folding = null, showing = null;
      let contextLost = false, disposed = false;
      const showOpenStack = () => !hand.autoOpened && preferences.keepOpenStack && preferences.faceStyle !== 'closeup';
      const spread = () => !grouped || !showOpenStack();

      function canCover(index) {
        return !hand.readOnly && preferences.allowClose && poses[index].flip === 1 && !poses[index].turn;
      }

      function syncButton() {
        const names = poses.filter((pose,index) => pose.flip === 1 || pose.turn?.to === 1 ||
          (pose.peel > 0 && (grouped || active === index))).map(pose => pose.card.label);
        const peeking = poses.some(pose => pose.peel > 0 && pose.flip === 0 && !pose.turn);
        const coverable = poses.some((_,index) => canCover(index));
        button.dataset.open = String(Boolean(hand.open));
        button.dataset.openPose = preferences.openPose === 'flat' ? 'flat' : 'upright';
        button.dataset.peeking = String(peeking);
        button.dataset.canCover = String(coverable);
        button.dataset.spreadOpen = String(hand.open && spread());
        button.setAttribute('aria-disabled',String(Boolean(hand.readOnly || (hand.open && !coverable))));
        button.setAttribute('aria-label', '你的底牌。' + (names.length ? names.join('、') + '。' : '') +
          (hand.open ? '' : '轻点或按回车翻开，按住向上方向键捻看。') +
          (coverable ? '轻点、下滑或按向下方向键盖回。' : ''));
      }

      function measure() {
        const rect = canvas.getBoundingClientRect();
        const handRect = button.getBoundingClientRect();
        const home = hole.getBoundingClientRect();
        const openBottom = measureOpenBottom();
        if (!rect.width || !rect.height || !handRect.width) return false;
        const width = handRect.width*.94;
        const height = handRect.height*(handRect.height <= 56 ? 1.65 : 1.8);
        const style = getComputedStyle(button);
        const coveredY = parseFloat(style.getPropertyValue('--hero-covered-y')) || 0;
        const dealOffset = parseFloat(style.getPropertyValue('--hero-deal-offset')) || 0;
        const closedBottom = home.top + handRect.height * 1.28 + coveredY;
        const coveredDrop = Math.max(0, Math.min(handRect.height * .36, openBottom + 12 - closedBottom));
        button.style.setProperty('--hero-covered-drop', coveredDrop + 'px');
        frame = {
          x:home.left-rect.left+(home.width-width)/2,
          y:home.top-rect.top+handRect.height*.52-height*.67,
          width,height,openBottom: openBottom-rect.top,
          coveredX: parseFloat(style.getPropertyValue('--hero-covered-x')) || 0,
          coveredY:coveredY + coveredDrop + dealOffset
        };
        tablePitch = parseFloat(getComputedStyle(stage).getPropertyValue('--table-pitch'));
        dirtySize = false;
        return true;
      }

      function repaint() {
        if (!frameId && !disposed) frameId = requestAnimationFrame(draw);
      }

      function flightPose(index, target, t, lift) {
        if (world) {
          const anchor = folding ? world.muckAt?.(target.discard) ?? world.muck : world.deckAt?.() ?? world.deck;
          return anchor ? {target:anchor,t} : {};
        }
        const rect = renderer.bounds(index);
        if (!rect) return {};
        if (Number.isFinite(target.yaw)) {
          const posed = renderer.flightBounds(index,target.yaw,t);
          const fromX = (rect.left + rect.right) / 2;
          const fromY = (rect.top + rect.bottom) / 2;
          const scale = (rect.width + (target.width - rect.width) * t) / Math.max(1, posed.width);
          return {
            dx:fromX + (target.x - fromX) * t - posed.x + (1-scale) * (posed.x-fromX),
            dy:fromY + (target.y - fromY) * t - posed.y + (1-scale) * (posed.y-fromY) - Math.sin(t*Math.PI)*lift,
            scale, yaw:posed.yaw
          };
        }
        return {
          dx:(target.x-(rect.left+rect.right)/2)*t,
          dy:(target.y-(rect.top+rect.bottom)/2)*t - Math.sin(t*Math.PI)*lift,
          scale:1+(Math.min(1,target.width/Math.max(1,rect.width))-1)*t,
          yaw:(index ? .21 : -.16)*t
        };
      }

      function flightTrack(start, duration, target) {
        let resolve;
        const finished = new Promise(done => { resolve = done; });
        return {start,duration,target,finished,cancel:resolve};
      }

      function flightsAt(time) {
        if (folding) {
          const {track,targets,landed} = folding;
          if (time < track.start) return undefined;
          if (landed) {
            folding = null;
            return [null,null];
          }
          const t = progress(track,time);
          if (t === 1) {
            // Keep the final pose visible until the table can paint the landed backs.
            folding.landed = true;
            track.cancel();
          }
          return poses.map((_,i) => flightPose(i,targets[i],t*(2-t),11));
        }
        if (mucked) return [null,null];
        if (!deals) return undefined;
        const flight = deals.map((track,i) => {
          if (!track || time < track.start) return null;
          const t = progress(track,time);
          if (t < 1) return flightPose(i,track.target,(1-t)**2,8);
          track.cancel();
          return {};
        });
        if (deals.every(track => track && time >= track.start+track.duration)) {
          deals = null;
          return undefined;
        }
        return flight;
      }

      function finishLayout() {
        slideTween = null;
        if (slide === 2) {
          poses.reverse();
          active = 1-active;
          slide = 0;
        }
      }

      function settleLayout(target) {
        if (slide === target || reduced.matches) {
          slide = target;
          finishLayout();
        } else {
          slideTween = tween(slide,target,170);
        }
        repaint();
      }

      function cardBounds() {
        if (mucked || deals) return;
        if (contextLost) return [...button.querySelectorAll('.hm-sheet')].map(sheet => sheet.getBoundingClientRect());
        if (!frame && !world) return;
        return [renderer.bounds(0), renderer.bounds(1)].filter(Boolean);
      }

      function syncFocusBounds(bounds) {
        button.toggleAttribute('data-standing-focus', Boolean(bounds?.length));
        if (!bounds?.length) return;
        const {top, right, bottom, left} = button.getBoundingClientRect();
        const gap = 4;
        const inset = [Math.min(...bounds.map(box => box.top)) - top,
          right - Math.max(...bounds.map(box => box.right)),
          bottom - Math.max(...bounds.map(box => box.bottom)),
          Math.min(...bounds.map(box => box.left)) - left];
        button.style.setProperty('--hm-focus-inset', inset.map(value => (value - gap) + 'px').join(' '));
      }

      function notifyCardsMove(bounds) {
        if (hole.parentElement.dataset.speaking === 'true') onCardsMove?.(bounds);
      }

      function placeTarget(bounds) {
        // Only the invisible control follows the clipped screen bounds. The
        // paper itself, its normals and its shadow live in the room's space.
        hole.toggleAttribute('data-offscreen',!bounds?.length);
        if (!bounds?.length) return;
        const seat = hole.parentElement.getBoundingClientRect();
        const left = Math.min(...bounds.map(b=>b.left)), right = Math.max(...bounds.map(b=>b.right));
        const top = Math.min(...bounds.map(b=>b.top)), bottom = Math.max(...bounds.map(b=>b.bottom));
        hole.parentElement.style.setProperty('--hand-top',(top-seat.top)+'px');
        hole.parentElement.style.setProperty('--hand-left',(left-seat.left)+'px');
        hole.style.setProperty('--hand-x',(left+right)/2-seat.left+'px');
        hole.style.setProperty('--hand-y',(top+bottom)/2-seat.top+'px');
        hole.style.setProperty('--hand-width',right-left+'px');
        hole.style.setProperty('--hand-height',bottom-top+'px');
      }

      function syncWorld() {
        const scene = !contextLost && stage.dataset.renderer === 'three' && window.PovRoom?.get(stage)?.world;
        const next = scene?.hero && scene.camera ? scene : null;
        if (world && !next) {
          hole.removeAttribute('data-offscreen');
          dirtySize = true;
        }
        world = next;
        hole.toggleAttribute('data-world',Boolean(world));
      }

      function draw(time) {
        frameId = 0;
        for (const pose of poses) {
          if (pose.lift) {
            pose.peel = sample(pose.lift,time);
            if (progress(pose.lift,time) === 1) pose.lift = null;
          }
          if (pose.turn) {
            pose.flip = sample(pose.turn,time);
            if (progress(pose.turn,time) === 1) {
              pose.turn = null;
              pose.peel = 0;
            }
          }
        }
        if (showing && poses.every(pose => pose.flip === 1 && !pose.turn)) {
          showing.cancel();
          showing = null;
        }
        if (slideTween) {
          slide = sample(slideTween,time);
          if (progress(slideTween,time) === 1) finishLayout();
        }
        if (!grouped && !slideTween && !mucked && preferences.keepOpenStack &&
            poses.every(pose => pose.flip === 1 && !pose.turn)) {
          grouped = true;
          settleLayout(1);
        }
        const turning = poses.some(pose => pose.turn || pose.lift);
        const moving = Boolean(press || turning || slideTween || deals || folding);
        syncWorld();
        // Only a committed reveal may follow the gaze. Read the actual flip
        // angles so covering or discarding eases the pair back to the felt.
        const carried=world && spread() && !deals && (!mucked || folding) &&
          (hand.open || poses.some(p=>p.turn?.to===0)) ?
          smooth(clamp((Math.min(poses[0].flip,poses[1].flip)-.48)/.52)) : 0;
        hole.toggleAttribute('data-held',Boolean(carried && world.hand?.lift));
        if (contextLost) projectFallback?.();
        if (!world && !contextLost && dirtySize) measure();
        if ((frame || world) && !contextLost && (!mucked || folding)) {
          const flight = flightsAt(time);
          const standing = world && preferences.openPose !== 'flat';
          // A peek bends only the gripped edge in both views. Only a real
          // flip can fan the cards out, tilt them or draw them off the felt.
          const lean = standing ? standingLean : openLean[button.dataset.openPose];
          renderer.render(poses,0,pinned,Math.min(1,slide),active,1,Math.max(0,slide-1),
            {fixedCamera:true,tablePitch,keepOpenStack:showOpenStack(),frame:world ? null : frame,
              flight,world,openLean:lean,edgePull:standing ? .30 : 0,carried});
          const revealed = poses.every(pose => pose.flip === 1 && !pose.turn);
          const bounds = world || revealed || hole.parentElement.dataset.speaking === 'true' ? cardBounds() : undefined;
          if (world) placeTarget(bounds);
          syncFocusBounds(!world && revealed ? bounds : undefined);
          notifyCardsMove(bounds);
        } else {
          flightsAt(time);
          if (contextLost) notifyCardsMove(cardBounds());
        }
        canvas.hidden = contextLost || (mucked && !folding);
        if (!moving || turning) syncButton();
        if (turning || slideTween || folding || deals?.some(track =>
          track && time < track.start+track.duration)) repaint();
      }

      function affected(index) {
        return grouped ? poses : [poses[index]];
      }

      function setPeel(index, amount, grip) {
        const set = affected(index);
        for (const pose of set) {
          pose.lift = null;
          pose.peel = clamp(amount);
          if (grip) pose.grip = grip;
        }
        button.style.setProperty('--peel-x', Math.min(100,amount*123)+'%');
        button.style.setProperty('--peel-y', Math.min(100,amount*100)+'%');
        syncButton();
        repaint();
      }

      function closePeek() {
        for (const pose of poses) {
          if (pose.peel && !pose.flip && !pose.turn) pose.lift = tween(pose.peel,0,205);
        }
        button.style.setProperty('--peel-x','0%');
        button.style.setProperty('--peel-y','0%');
        repaint();
      }

      function finishPeekReturn() {
        const returning = poses.filter(pose => pose.lift);
        if (!returning.length) return false;
        for (const pose of returning) {
          pose.peel = 0;
          pose.lift = null;
        }
        cancelAnimationFrame(frameId);
        draw(now());
        return true;
      }

      function open(index, automatic = false) {
        if (button.disabled || mucked || slideTween || folding) return;
        if (poses[index].flip || poses[index].turn) return;
        active = index;
        for (const pose of affected(index)) pose.turn = tween(pose.flip,1,turnDuration);
        if (poses.every(pose => pose.flip === 1 || pose.turn?.to === 1)) remember(true, automatic);
        syncButton();
        repaint();
      }

      function cover(index) {
        if (button.disabled || mucked || slideTween || folding || !canCover(index)) return;
        for (const pose of affected(index)) {
          pose.peel = 0;
          pose.lift = null;
          pose.turn = tween(pose.flip,0,250);
        }
        remember(false);
        syncButton();
        repaint();
      }

      function reveal() {
        cancel();
        const track = showing = flightTrack(now(),turnDuration);
        for (const pose of poses) {
          if (pose.flip < 1 || pose.turn) pose.turn = tween(pose.flip,1,turnDuration);
        }
        remember();
        syncButton();
        repaint();
        return {duration:turnDuration, finished:track.finished, cancel() {
          if (showing !== track) return;
          showing = null;
          track.cancel();
          resting();
        }};
      }

      function release() {
        clearTimeout(holdTimer);
        const capture = press?.id;
        press = undefined;
        button.dataset.dragging = 'false';
        if (capture !== undefined && button.hasPointerCapture(capture)) button.releasePointerCapture(capture);
      }

      function cancel() {
        const sliding = press?.mode === 'slide';
        release();
        keyboardPeek = false;
        if (sliding) settleLayout(Number(grouped));
        closePeek();
      }

      function resting() {
        if (hand.open && !mucked) {
          for (const pose of poses) {
            pose.turn = pose.lift = null;
            pose.flip = 1;
            pose.peel = 0;
          }
        }
        syncButton();
        repaint();
      }

      function pick(event) {
        if (!contextLost) {
          const hit = renderer.hitTest(event.clientX,event.clientY);
          if (hit || hand.open || deals) return hit;
          // The near rim is foreshortened on a phone. Accept a finger just
          // below that rim and grab the actual edge, never the table behind it.
          const sheet = cardBounds()?.find(box => event.clientX >= box.left && event.clientX <= box.right &&
            event.clientY >= box.bottom - 2 && event.clientY <= box.bottom + 8);
          return sheet ? renderer.hitTest(event.clientX,sheet.bottom - 4) : null;
        }
        const rect = button.getBoundingClientRect();
        return {index:event.clientX < rect.left+rect.width/2 ? 0 : 1,
          grip:event.clientY >= rect.top+rect.height/2 ? renderer.defaultGrip : null};
      }

      const events = new AbortController();
      const on = (target,name,listener) => target.addEventListener(name,listener,{signal:events.signal});

      on(stage,'pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || button.disabled || mucked || press || slideTween) return;
        const withinButton = button.contains(event.target);
        if (!withinButton && (contextLost || !cardBounds()?.some(box => event.clientX >= box.left &&
            event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom + 8))) return;
        let hit = pick(event);
        const hitPose = hit && poses[hit.index];
        // On a quick re-grab, the returning rim may still be above the finger.
        // Finish that return and test the resting cards before rejecting the press.
        if (withinButton && !contextLost && !hit?.grip && !hitPose?.flip && !hitPose?.turn && finishPeekReturn()) {
          hit = pick(event) ?? hit;
        }
        if (!hit || poses[hit.index].turn) return;
        const covering = canCover(hit.index);
        if (!covering && poses[hit.index].flip) return;
        event.preventDefault();
        button.dataset.pointerFocus = '';
        button.focus({preventScroll:true});
        if (keyboardPeek) cancel();
        active = hit.index;
        press = {id:event.pointerId,x:event.clientX,y:event.clientY,grip:hit.grip,startedAt:event.timeStamp,
          touch:event.pointerType === 'touch',mode:covering ? 'cover' : 'pending',base:0,moved:false,held:false};
        button.setPointerCapture(event.pointerId);
        button.dataset.dragging = 'true';
        if (covering) return;
        holdTimer = setTimeout(() => {
          if (!press || press.moved) return;
          press.held = true;
          if (!press.grip) return;
          press.mode = 'peel';
          press.base = .70;
          setPeel(active,press.base,press.grip);
        },holdDelay);
      });

      function startSlide() {
        const direction = active ? -1 : 1;
        let distance = Math.max(25,renderer.gatherSpan(active));
        let crossing = Math.max(30,renderer.crossSpan(active));
        const room = direction > 0 ? window.innerWidth-press.x-6 : press.x-6;
        if (!grouped) {
          const scale = Math.min(1,Math.max(1,room)/(distance+crossing));
          distance *= scale;
          crossing *= scale;
        }
        Object.assign(press,{mode:'slide',direction,distance,crossing});
      }

      function track(event) {
        const dx = event.clientX-press.x, rise = press.y-event.clientY;
        const enoughMotion = Math.hypot(dx,rise) >= (press.touch ? 7 : 4);
        if (press.mode === 'cover') {
          press.moved ||= enoughMotion;
          if (-rise >= coverThreshold && -rise > Math.abs(dx)*1.3) {
            cover(active);
            release();
          }
          return;
        }
        if (!press.moved && !enoughMotion) return;
        press.moved = true;
        clearTimeout(holdTimer);
        if (press.mode === 'pending') {
          if (Math.abs(dx) > Math.abs(rise)*1.3) {
            if (preferences.allowSplit && poses.every(pose => !pose.flip && !pose.turn && !pose.peel) && !contextLost) startSlide();
            else press.mode = 'ignore';
          } else if (Math.abs(rise) > Math.abs(dx)*1.3) {
            press.mode = press.grip ? 'peel' : 'ignore';
          }
        }
        if (press.mode === 'slide') {
          const pastStack = press.direction*dx - (grouped ? 0 : press.distance);
          slide = 1+Math.max(-1,Math.min(1,pastStack/(pastStack > 0 ? press.crossing : press.distance)));
          repaint();
        } else if (press.mode === 'peel') {
          press.distance ??= Math.max(press.touch ? 64 : 52,
            Math.min(88,.64*renderer.dragSpan(active,press.grip,pinned,Number(grouped))));
          const travel = rise/press.distance;
          // The near lip gains enough angle to read early, while the end of
          // the stroke retains a separate, deliberate travel to turn it over.
          const amount = press.base + (press.held || travel <= 0 ?
            .75*travel : 1-(1-clamp(travel))**2);
          if (amount >= 1) {
            open(active);
            release();
          } else setPeel(active,Math.max(0,amount),press.grip);
        }
      }

      on(button,'pointermove', event => { if (event.pointerId === press?.id) track(event); });
      on(button,'pointerup', event => {
        if (event.pointerId !== press?.id) return;
        track(event);
        if (!press) return;
        const {mode, moved, held, startedAt} = press;
        release();
        if (mode === 'slide') {
          const target = slide > 1.5 ? 2 : slide < .5 ? 0 : 1;
          grouped = target === 1;
          settleLayout(target);
        } else if (mode === 'cover') {
          if (!moved && event.timeStamp-startedAt < holdDelay) cover(active);
        } else if (!moved && !held) open(active);
        else closePeek();
      });
      for (const type of ['pointercancel','lostpointercapture']) {
        on(button,type,event => { if (event.pointerId === press?.id) cancel(); });
      }
      on(button,'contextmenu', event => event.preventDefault());
      on(button,'transitionend', event => {
        if (contextLost && event.target === button && event.propertyName === 'translate') notifyCardsMove(cardBounds());
      });
      on(button,'click', event => {
        if (event.detail !== 0) return;
        if (canCover(active)) cover(active);
        else open(active);
      });
      on(button,'keydown', event => {
        delete button.dataset.pointerFocus;
        if (event.key === 'Escape') cancel();
        if (press || button.disabled || mucked || slideTween) return;
        if (!grouped && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault();
          if (keyboardPeek) closePeek();
          active = Number(event.key === 'ArrowRight');
        }
        if (event.key === 'ArrowDown' && canCover(active)) {
          event.preventDefault();
          cover(active);
        }
        if (event.key === 'ArrowUp' && !poses[active].flip && !poses[active].turn) {
          event.preventDefault();
          if (event.repeat) return;
          keyboardPeek = true;
          setPeel(active,.70,renderer.defaultGrip);
        }
      });
      on(button,'keyup', event => {
        if (keyboardPeek && event.key === 'ArrowUp') {
          keyboardPeek = false;
          closePeek();
        }
      });
      on(button,'blur', () => {
        delete button.dataset.pointerFocus;
        if (keyboardPeek || press) cancel();
      });

      function spot(element) {
        const rect = element.getBoundingClientRect();
        const center = element.querySelector('.oh-projection-center')?.getBoundingClientRect() ?? rect;
        return {x:center.left+center.width/2,y:center.top+center.height/2,width:rect.width};
      }

      function startDeal() {
        deals = [null,null];
        repaint();
      }

      function deal(round, deck, {delay,duration}) {
        const track = flightTrack(now()+delay,duration,spot(deck));
        deals[1-round] = track;
        repaint();
        return track;
      }

      function finishDeal() {
        deals?.forEach(track => track?.cancel());
        deals = null;
        repaint();
      }

      function fold(arrivals) {
        cancel();
        finishDeal();
        if (reduced.matches || contextLost) {
          setMucked(true);
          return null;
        }
        const targets = arrivals.map(card => ({
          ...spot(card),
          discard:Array.prototype.indexOf.call(card.parentElement.children,card),
          yaw: parseFloat(getComputedStyle(card).getPropertyValue('--card-yaw')) * Math.PI / 180
        }));
        const turning = poses.some(pose => pose.flip || pose.turn);
        for (const pose of poses) {
          pose.peel = 0;
          pose.lift = null;
          pose.turn = turning ? tween(pose.flip,0,145) : null;
        }
        const track = flightTrack(now()+(turning ? 150 : 0),360);
        folding = {track,targets,arrivals};
        mucked = true;
        button.disabled = true;
        repaint();
        return {finished:track.finished,cancel() {
          if (folding?.track === track) folding = null;
          track.cancel();
          repaint();
        }};
      }

      function setMucked(value) {
        if (mucked === value) return;
        mucked = value;
        if (mucked) cancel();
        repaint();
      }

      const observer = new ResizeObserver(entries => {
        if (world && entries.every(({target}) => target === button)) return;
        dirtySize = true;
        if (press && entries.some(({target}) => target === stage || (!world && target === button))) cancel();
        repaint();
      });
      observer.observe(stage);
      observer.observe(button);
      observer.observe(hole.parentElement);
      const unsubscribe = HandPreferences.subscribe((next, previous) => {
        preferences = next;
        if (next.faceStyle !== previous.faceStyle) {
          syncButton();
          try {
            art = cardArtwork(cards, next.faceStyle);
            if (!contextLost) renderer.setArtwork(art);
            repaint();
          } catch (error) {
            console.warn('底牌牌面未能切换。', error);
          }
        }
        if (next.allowSplit === previous.allowSplit && next.keepOpenStack === previous.keepOpenStack &&
            next.allowClose === previous.allowClose && next.openPose === previous.openPose) return;
        cancel();
        if (!preferences.allowSplit && !grouped) {
          grouped = true;
          for (const pose of poses) {
            pose.flip = Number(hand.open);
            pose.peel = 0;
            pose.lift = pose.turn = null;
          }
          settleLayout(1);
        }
        syncButton();
      });
      on(canvas,'webglcontextlost',event => {
        event.preventDefault();
        contextLost = true;
        button.classList.add('hm-hero-fallback');
        cancel();
      });
      on(canvas,'webglcontextrestored',() => {
        try {
          renderer = CardPeekRenderer.create(canvas,art,cards);
          contextLost = false;
          canvas.hidden = mucked && !folding;
          dirtySize = true;
          hole.removeAttribute('data-paper');
          button.classList.remove('hm-hero-fallback');
          repaint();
        } catch { /* Keep the DOM cards usable. */ }
      });

      function destroy() {
        disposed = true;
        cancel();
        finishDeal();
        folding?.track.cancel();
        events.abort();
        unsubscribe();
        observer.disconnect();
        cancelAnimationFrame(frameId);
        renderer.destroy();
        canvas.remove();
      }

      resting();
      function project() {
        if (disposed) return;
        if (world || window.PovRoom?.get(stage)?.world?.hero) {
          // The room is about to paint this exact camera. Avoid scheduling a
          // second animation frame, which would leave the hand one cut behind.
          cancelAnimationFrame(frameId);
          draw(now());
          return;
        }
        if (folding) folding.arrivals.forEach((card,i) => {
          if (card.isConnected) Object.assign(folding.targets[i],spot(card));
        });
        dirtySize = true;
        repaint();
      }
      return {button,resting,cancel,destroy,fold,setMucked,startDeal,deal,finishDeal,cardBounds,autoOpen:() => open(0,true),reveal,project};
    }
  }

  window.HeroHand3D = Object.freeze({attach});
})();
