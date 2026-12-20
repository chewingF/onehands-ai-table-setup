(() => {
  'use strict';
  const interactive='button,a,input,select,textarea,label,summary,[role=button],[contenteditable],'+
    '.oh-hole,.gto-hero .gto-cards,.gto-ranges,.feed-scroll,.payout-list,#pad-details,.replay-timeline';
  // Test the projected paper, including the gap between the two cards.
  // No hit layer over the felt: the ordinary click and drag handlers keep
  // their targets, even as the cards move toward the pointer.
  function handPreview(stage,signal,extend) {
    const paper='.oh-hole[data-held]:not([data-offscreen]) .hm-hand[data-spread-open=true],'+
      '.gto-hero:not([data-folded=true]) .gto-cards:has([data-card])';
    let raised=false,hold,timer;
    function near(e,margin) {
      const rect=stage.querySelector(paper)?.getBoundingClientRect();
      return rect?.width && e.clientX>=rect.left-margin && e.clientX<=rect.right+margin &&
        e.clientY>=rect.top-margin && e.clientY<=rect.bottom+margin;
    }
    function show(value) {
      raised=!!value;
      extend(raised);
    }
    function release() {
      clearTimeout(timer);
      hold=null;
      if (raised) show(false);
    }
    const options={signal,passive:true,capture:true};
    stage.addEventListener('pointermove',e=>{
      if (e.pointerType==='mouse') {
        if (!e.buttons && !hold) show(near(e,raised ? 22:14));
      } else if (e.pointerId===hold?.id && Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>10) release();
    },options);
    stage.addEventListener('pointerdown',e=>{
      if (e.pointerType==='mouse') return;
      release();
      if (!e.isPrimary || !near(e,0)) return;
      hold={id:e.pointerId,x:e.clientX,y:e.clientY};
      timer=setTimeout(()=>show(true),325);
    },options);
    for (const type of ['pointerup','pointercancel','lostpointercapture']) {
      stage.addEventListener(type,e=>{if (hold?.id===e.pointerId) release();},options);
    }
    stage.addEventListener('pointerleave',release,{signal});
    window.addEventListener('blur',release,{signal});
    document.addEventListener('visibilitychange',release,{signal});
    signal.addEventListener('abort',release,{once:true});
  }
  function attach(stage,preview) {
    const events=new AbortController();
    const options={signal:events.signal};
    const surface=stage.closest('#work,#hand-replay,#gto-work') ?? stage;
    handPreview(stage,events.signal,raised=>PovRoom.get(stage)?.extendHand(raised));
    let drag,holdTimer;
    function finish(commit) {
      if (!drag) return;
      const {id,axis,held,previousTouch}=drag;
      drag=null;
      clearTimeout(holdTimer);
      if (held) preview.setTouch(previousTouch);
      if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
      if (axis) PovRoom.get(stage)?.endTurn(commit);
    }
    const cancel=()=>finish(false);
    function start(e) {
      if (!e.isPrimary) return cancel();
      if (e.button!==0 || e.defaultPrevented || e.target.closest(interactive)) return;
      if (!PovRoom.get(stage) || !stage.getClientRects().length) return;
      // Read-only and lifted cards may have no pointer target of their own.
      const paper=stage.querySelector('.oh-hole:not([data-offscreen],[data-mucked=true]) .hm-hand')?.getBoundingClientRect();
      if (paper?.width && e.clientX>=paper.left && e.clientX<=paper.right &&
          e.clientY>=paper.top && e.clientY<=paper.bottom) return;
      const onTable=stage.contains(e.target);
      const mouse=e.pointerType==='mouse';
      const touch=onTable && !mouse;
      const subject=touch ? preview.touchTarget(e) : 0;
      drag={id:e.pointerId,mouse,touch,subject,x:e.clientX,y:e.clientY,onTable};
      stage.setPointerCapture(e.pointerId);
      if (subject) {
        holdTimer=setTimeout(()=>{
          drag.held=true;
          drag.previousTouch=preview.touch;
          preview.setTouch(subject);
        },350);
      }
    }
    // Allow a turn to start on empty chrome and beside the action controls.
    // Keep vertical camera gestures on the felt and never cross into a dialog.
    surface.addEventListener('pointerdown',start,options);
    if (surface.matches('#work,#gto-work')) {
      document.querySelector('.nav')?.addEventListener('pointerdown',start,options);
    }
    function travel(e) {
      if (drag?.id!==e.pointerId) return;
      // Pointer capture can keep delivering off-window coordinates.
      if (drag.mouse && (e.clientX<0 || e.clientY<0 || e.clientX>=innerWidth || e.clientY>=innerHeight)) {
        finish(true);
        return;
      }
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      const x=Math.abs(dx),y=Math.abs(dy);
      if (!drag.axis && Math.max(x,y)>9) {
        drag.moved=true;
        clearTimeout(holdTimer);
        if (drag.onTable && y>x*1.25) drag.axis='y';
        else if (x>y*1.25) drag.axis='x';
        if (drag.axis==='x' || (drag.axis==='y' && drag.touch)) {
          drag.held=false;
          preview.clearTouch();
          preview.reset();
        }
      }
      if (drag.axis==='x') PovRoom.get(stage)?.turn(dx,!drag.mouse);
      if (drag.axis==='y' && drag.touch) PovRoom.get(stage)?.tilt(dy);
    }
    stage.addEventListener('pointermove',travel,options);
    stage.addEventListener('pointerup',e=>{
      travel(e);
      if (drag?.id!==e.pointerId) return;
      const {axis,touch,subject,moved,held,x,y}=drag;
      finish(true);
      if (axis==='y' && !touch) {
        const dx=e.clientX-x,dy=e.clientY-y;
        if (Math.abs(dy)>=26 && Math.abs(dy)>1.25*Math.abs(dx)) {
          preview.clearTouch();
          preview.reset();
          PovRoom.get(stage)?.gaze(dy<0?'board':'down');
        }
        return;
      }
      if (axis) preview.afterTurn(e);
      if (touch && !moved && !held) preview.setTouch(subject===preview.touch ? 0 : subject);
    },options);
    stage.addEventListener('contextmenu',e=>{
      if (drag?.touch || e.pointerType==='touch') e.preventDefault();
    },options);
    for (const type of ['pointercancel','lostpointercapture']) {
      stage.addEventListener(type,e=>{if (drag?.id===e.pointerId) cancel();},options);
    }
    window.addEventListener('blur',()=>finish(drag?.mouse),options);
    window.addEventListener('resize',cancel,options);
    document.addEventListener('visibilitychange',cancel,options);
    return {cancel,destroy(){cancel();events.abort();}};
  }
  window.BoardView=Object.freeze({attach});
})();
