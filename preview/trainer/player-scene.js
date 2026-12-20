(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const {impact, durations} = PlayerTheatre;

  // Use actual pointer motion, not enter/leave on a moving portrait. The
  // camera projects a different patch of the room under a stationary mouse.
  function hover(stage, changed) {
    const events=new AbortController();
    const opts={signal:events.signal,passive:true};
    const dwell=240, settle=48, slop=3;
    let seat=0,touch=0,timer,x,y,rest,release,overPanel=false;
    const board='board';
    const peeking=()=>stage.hasAttribute('data-hover-board');
    const current=()=>peeking() ? board : seat;
    const enabled=()=>!touch && stage.isConnected && !document.hidden && !reduced.matches &&
      HandPreferences.current().followCamera && (stage.dataset.gaze!=='board' || peeking());
    function set(id) {
      clearTimeout(timer);
      if (current()===id) return;
      if (id) {x=rest.clientX;y=rest.clientY;}
      seat=id===board ? 0 : id;
      stage.toggleAttribute('data-hover-board',id===board);
      if (seat) stage.dataset.hoverSeat=String(seat);
      else delete stage.dataset.hoverSeat;
      changed();
    }
    function reset() {
      overPanel=false;
      rest=null;
      if (!touch && !peeking()) PovRoom.get(stage)?.steer();
      set(0);
    }
    function setTouch(id) {
      if (id===touch) return;
      touch=id;
      stage.toggleAttribute('data-touch-board',id===board);
      if (id && id!==board) stage.dataset.touchSeat=String(id);
      else delete stage.dataset.touchSeat;
      changed();
    }
    const clearTouch=()=>setTouch(0);
    function pause() {
      // Cancel an unfinished dwell without dismissing a confirmed close-up.
      clearTimeout(timer);
      overPanel=false;
      rest=null;
      PovRoom.get(stage)?.steer(null);
    }
    function waitForPanel() {
      // The route to the top or right edge can cross the header or controls.
      // Recenter only when the mouse actually comes to rest inside the app.
      clearTimeout(timer);
      overPanel=true;
      timer=setTimeout(reset,150);
    }
    const atOrigin=e=>seat && Math.hypot(e.clientX-x,e.clientY-y)<22;
    const controls='.oh-hole,.oh-board .pot,.oh-community,.gto-hero,.gto-board,.gto-pot,button';
    const landed='.oh-community > .oh-slot:has(> .oh-card[data-card]),.gto-board > .gto-card[data-card]';
    const nameplates='.oh-seat:not([data-seat="0"]):is(:not([data-outside]),[data-edge]) .oh-identity,'+
      '.gto-opponent:is(:not([data-outside]),[data-edge]) .gto-seat-details';
    // The invisible landing boxes use the same projection as the WebGL cards.
    // A face being dealt is wrapped until its flip has finished.
    function onCard(node) {
      return stage.dataset.renderer==='three' && node.closest(landed);
    }
    function identity(node) {
      if (node?.closest('.gto-opponent')) return 1;
      return Number(node?.closest('.oh-seat')?.dataset.seat) || 0;
    }
    function target(e) {
      if (e.target.closest(controls)) return 0;
      if (atOrigin(e)) return seat;
      const actor=e.target.closest('.oh-portrait-wrap,.oh-look,.gto-opponent .oh-avatar,.gto-opponent .gto-seat-details');
      if (actor) return identity(actor);
      return PovRoom.get(stage)?.hit(e.clientX,e.clientY) || 0;
    }
    function edge(value,dead,span) {
      const t=Math.max(0,Math.min(1,(Math.abs(value)-dead)/span));
      return Math.sign(value)*t*t*(3-2*t);
    }
    function direction(e) {
      const b=stage.getBoundingClientRect();
      const u=(e.clientX-b.left)/b.width,v=(e.clientY-b.top)/b.height;
      // Keep the middle still. Looking down at the rail should not turn
      // the eye sideways as the pointer approaches the cards.
      const weight=Math.max(0,Math.min(1,(.91-v)/.19));
      return {x:edge(1-2*u,.33,.58)*weight,y:edge(2*v-1,.20,.74)};
    }
    function subject(e) {
      if (onCard(e.target)) return board;
      const id=target(e);
      const room=PovRoom.get(stage);
      return id && id!==seat && room && !room.canFocus(id) ? 0 : id;
    }
    function projectedTarget(e,selector,slop) {
      let hit,distance=Infinity;
      for (const node of stage.querySelectorAll(selector)) {
        const r=node.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const dx=Math.abs(e.clientX-(r.left+r.right)/2),dy=Math.abs(e.clientY-(r.top+r.bottom)/2);
        if (dx>r.width/2+slop || dy>r.height/2+slop) continue;
        const d=Math.hypot(dx,dy);
        if (d<distance) {hit=node;distance=d;}
      }
      return hit;
    }
    function touchSubject(e) {
      const room=PovRoom.get(stage);
      if (!room || e.target.closest('.oh-board .pot,.gto-pot,.oh-slot-empty,.gto-empty')) return 0;
      if (onCard(e.target)) return board;
      // The projected cards and plates can be transparent or pass the
      // pointer through to the felt. A nearby card must not mask a nameplate.
      const atBoard=stage.dataset.gaze==='board';
      if (!atBoard) {
        const label=e.target.closest('.oh-identity,.gto-opponent .gto-seat-details') || projectedTarget(e,nameplates,0);
        const id=identity(label) || identity(e.target.closest('.oh-look')) || identity(projectedTarget(e,nameplates,5));
        if (id && (id===touch || room.canFocus(id,true))) return id;
      }
      if (projectedTarget(e,landed,10)) return board;
      if (atBoard) return 0;
      const actor=e.target.closest('.oh-portrait-wrap,.gto-opponent .oh-avatar');
      const id=identity(actor) || room.hit(e.clientX,e.clientY,true) || 0;
      return id && (id===touch || room.canFocus(id,true)) ? id : 0;
    }
    // While turning, the last pointer event can refer to a seat which has
    // already passed underneath it. Re-test against the actual frame.
    function restingSubject() {
      const el=document.elementFromPoint(rest.clientX,rest.clientY);
      return stage.contains(el) ? subject({...rest,target:el}) : 0;
    }
    function settlePointer(revealing,fromBoard=false) {
      if (!enabled()) return reset();
      const room=PovRoom.get(stage);
      const elapsed=performance.now()-rest.start;
      // The last part of a large turn takes longer on a slower display.
      // Wait for the view, not just a fixed delay after the mouse stops.
      if ((revealing && room?.turning && elapsed<400) || (fromBoard && room?.restoringBoardHover && elapsed<750)) {
        timer=setTimeout(settlePointer,24,revealing,fromBoard);
        return;
      }
      const id=restingSubject();
      // A player may be under the cursor once the room comes back into
      // view. Don't re-enter a card which has just slid under the cursor.
      if (fromBoard && id===board) return;
      if (id) room?.steer(null);
      if (id===current()) return;
      timer=setTimeout(()=>{
        if (!enabled()) return reset();
        set(id && restingSubject()===id ? id : 0);
      },Math.max(70,dwell-elapsed));
    }
    stage.addEventListener('pointermove',e=>{
      if (e.pointerType!=='mouse' || e.buttons || !enabled()) return;
      const {clientX,clientY,timeStamp}=e;
      // Releasing capture can send a move over a face. Wait for actual
      // mouse travel before starting another dwell.
      if (release && Math.hypot(clientX-release.x,clientY-release.y)<6) return;
      release=null;
      // Measure total travel from the beginning of the pause. Even a slow
      // sweep made up of one-pixel events must keep resetting the clock.
      if (rest && Math.hypot(clientX-rest.clientX,clientY-rest.clientY)<slop) return;
      const travelling=rest && timeStamp-rest.timeStamp<100;
      rest={clientX,clientY,timeStamp,start:performance.now()};
      clearTimeout(timer);
      if (peeking()) {
        // Leaning moves the board under a stationary pointer. Allow a little
        // motion at the original spot and crossing the gaps in the new row.
        if (Math.hypot(clientX-x,clientY-y)<10 || onCard(e.target) ||
            e.target.matches('.oh-community,.gto-board')) return;
        set(0);
      }
      const room=PovRoom.get(stage);
      if (room?.restoringBoardHover) {
        timer=setTimeout(settlePointer,settle,false,true);
        return;
      }
      const id=subject(e);
      const control=e.target.closest(controls);
      let revealing=false;
      if (room) {
        const hold=id===board || (id && (id===seat || !travelling));
        // Give a hidden chair time to enter a close-up before hit testing.
        revealing=room.steer(hold ? null : control ? undefined : direction(e));
      }
      // Keep one uninterrupted close-up across faces and the gaps between
      // chairs. Returning to the cards or controls dismisses it promptly.
      if (seat && control && id!==board) timer=setTimeout(()=>set(0),130);
      else if (id!==seat || (travelling && revealing)) timer=setTimeout(settlePointer,settle,revealing);
    },opts);
    stage.addEventListener('pointerdown',e=>{
      release=null;
      // A press cancels pending focus. Leave an existing hover in place.
      if (e.pointerType!=='mouse' || peeking() || e.target.closest(controls)) reset();
      else {
        pause();
        if (seat && target(e)!==seat) set(0);
      }
    },{...opts,capture:true});
    stage.addEventListener('pointerleave',e=>{
      if (e.pointerType!=='mouse') return reset();
      pause();
      if (e.relatedTarget) waitForPanel();
    },opts);
    stage.addEventListener('pointerenter',()=>{
      if (overPanel) pause();
    },opts);
    document.addEventListener('pointermove',e=>{
      if (overPanel && e.pointerType==='mouse') waitForPanel();
    },opts);
    document.documentElement.addEventListener('pointerleave',e=>{
      if (overPanel && e.pointerType==='mouse') pause();
    },opts);
    for (const type of ['pointercancel','wheel']) stage.addEventListener(type,reset,{...opts,capture:type==='wheel'});
    window.addEventListener('blur',pause,opts);
    window.addEventListener('resize',reset,opts);
    document.addEventListener('visibilitychange',()=>{
      reset();
      clearTouch();
    },opts);
    document.addEventListener('keydown',e=>{
      if (e.key==='Escape') {
        reset();
        clearTouch();
      }
    },opts);
    reduced.addEventListener('change',reset,opts);
    function afterTurn(e) {
      release=e.pointerType==='mouse' ? {x:e.clientX,y:e.clientY} : null;
    }
    return {get seat(){return touch===board ? 0 : touch || seat;},get touch(){return touch;},
      touchTarget:touchSubject,setTouch,clearTouch,reset,afterTurn,destroy(){
      clearTimeout(timer);
      events.abort();
      delete stage.dataset.hoverSeat;
      delete stage.dataset.hoverBoard;
      delete stage.dataset.touchSeat;
      delete stage.dataset.touchBoard;
    }};
  }

  // Project the hand-painted tabletop (400 × 400) into client space. A seat
  // outside the camera crop retains its fixed lane as a delivery point.
  function anchor(stage,id,kind,index=0) {
    const room=PovRoom.get(stage);
    if (room) return room.anchor(Number(id),kind,index);
    const avatar=stage.querySelector('.oh-seat[data-seat="'+id+'"] .pt-rig');
    if (!avatar) return;
    const r=avatar.getBoundingClientRect();
    const frame=stage.getBoundingClientRect();
    const sign=Number(getComputedStyle(avatar).getPropertyValue('--seat-facing')) || 1;
    const chip=kind==='push', fold=kind==='fold';
    const dx=chip ? 19 : (fold ? 27 : -11) + (index ? 13 : -13);
    const x=r.left+r.width*(.5+sign*dx/400);
    if (!r.width || x<frame.left || x>frame.right) return;
    return {x,y:r.top+r.height*(chip ? .947 : fold ? .916 : .872),
      width:r.width*.135,yaw:180+sign*((index?8:-8)+(fold?17:-4))};
  }

  // The back of the room and the actors share an optical axis, but never
  // move the chips ledger, action buttons or a captured card-peek pointer.
  function create(stage) {
    const rows = [...stage.querySelectorAll('.oh-seat:not([data-seat="0"])')];
    const players = new Map(rows.map(row => {
      const host = row.querySelector('.oh-avatar');
      const index = Number(row.dataset.seat);
      const avatar = host.dataset.avatar;
      return [index, PlayerTheatre.mount(host,{index, avatar, modeled:true})];
    }));
    const timers = new Set();
    // Each player owns their unfinished look, independently of camera cuts.
    const looks=new Map();
    let boardReviews,boardRevealTimer;
    let focus, hand, lastKey, disposed=false;
    const preview=hover(stage,()=>position(focus));
    const useFallback=()=>{
      for (const actor of players.values()) actor.useFallback();
    };
    let room=PovRoom.create(stage,players,() => {
      room=null;
      useFallback();
      position(focus,true);
    });
    if (!room) useFallback();
    const gestures=BoardView.attach(stage,preview);
    const n = rows.length;
    const later = (delay,fn) => {
      const timer=setTimeout(() => {
        timers.delete(timer);
        if (stage.isConnected && !disposed) fn();
      },delay);
      timers.add(timer);
    };
    function stopTimers() {
      timers.forEach(clearTimeout);
      timers.clear();
    }
    function play(id,scene,options = {}) {
      players.get(id)?.play(scene,options);
    }
    function setCards(id, held) {
      players.get(id)?.setCards(held);
    }

    function position(baseSeat, snap=false) {
      focus=baseSeat;
      const id=preview.seat || focus;
      const near=!!preview.seat;
      if (room) return room.position(id,near?'actor':'down',snap);
      const width=stage.clientWidth;
      const height=stage.querySelector('.oh-lights').offsetHeight;
      if (!width || !height) return;
      const follow=HandPreferences.current().followCamera && !reduced.matches;
      const lane=width/n;
      stage.dataset.focus=String(id);
      stage.dataset.lens='wide';
      stage.style.setProperty('--spotlight',((id-.5)/n*100)+'%');
      const base=Math.round(Math.min(height*.966,lane*1.21));
      for (const [i,row] of stage.querySelectorAll('.oh-seat:not([data-seat="0"])').entries()) {
        const slot=i+1;
        const wrap=row.querySelector('.oh-portrait-wrap');
        const w=preview.seat===slot ? base*1.32 : base;
        // The painted face is 62% of the way up from the bottom pivot.
        const y=(w-base)*.62;
        row.dataset.shot=slot===id?'lead':slot<id?'left':'right';
        const target='translateY('+y.toFixed(2)+'px) scale('+(w/height).toFixed(4)+')';
        if (wrap.style.transform!==target) {
          wrap.style.transitionDuration=snap||!follow?'0ms':near?'465ms':'595ms';
          wrap.style.transform=target;
        }
        wrap.style.setProperty('--height',height+'px');
      }
    }
    const resize = new ResizeObserver(() => {
      if (focus) position(focus,true);
    });
    resize.observe(stage);
    function syncPreferences() {
      if (reduced.matches) stopLooks(true);
      gestures.cancel();
      preview.reset();
      room?.gaze();
      if (focus) position(focus,true);
    }
    const unsubscribe=HandPreferences.subscribe((next,old) => {
      if (next.followCamera!==old.followCamera) syncPreferences();
    });
    reduced.addEventListener('change',syncPreferences);
    function update(state, options, follow) {
      const changedHand=hand?.handNumber!==state.handNumber;
      const changedStreet=changedHand || hand?.board.length!==state.board.length;
      hand=state;
      const action=options.actionEvent;
      const key=[state.handNumber,options.publicHistory?.length,state.phase,state.actor,state.board.length].join('/');
      const same=lastKey===key;
      const first=lastKey===undefined;
      lastKey=key;
      const animate=!reduced.matches && !document.hidden;
      const transient=animate && !same && options.previousState && action?.seat>0 &&
        Object.hasOwn(impact,action.action) && options.events?.some(e=>e.seat===action.seat && e.action===action.action);
      const opening=options.deal && animate && first;
      const seek=options.readOnly && !options.previousState;
      const live=animate && !first && !seek && !same && !!options.previousState;
      const wager=live && options.events?.findLast(e=>e.action==='bet' || e.action==='raise');
      if (!same || seek) {
        stopTimers();
        if (changedStreet || seek || !animate || state.outcome || state.phase==='deal') stopLooks();
        boardReviews=live && changedStreet && !state.outcome ? options.rechecks : null;
        if (changedHand || seek) {
          clearTimeout(boardRevealTimer);
          gestures.cancel();
          preview.clearTouch();
          room?.gaze();
        }
      }
      for (const [id,actor] of players) {
        const seat=state.seats[id];
        actor.setHandNumber(state.handNumber);
        if (!options.deal || !same) setCards(id,opening ? 0 : !seat.cards.length && !seat.sittingOut);
        if (same && !seek) continue;
        let hold=0;
        if (!opening) {
          const observation=PlayerMood.observe(state,options.publicHistory,id);
          const tell=options.tells?.[id];
          if (wager && wager.seat===observation.source && actor.motion==='idle' && !state.outcome) {
            // A real contact happens 440 ms into an opponent's push. The
            // local player's action is already visible on submission.
            const yaw=room ? room.turnAngle(id,wager.seat)
              : wager.seat===0 ? ((n+1)/2-id)*.33 : Math.sign(wager.seat-id)*.86;
            const lag=transient ? impact[wager.action]*.001 : 0;
            hold=actor.reaction.start(observation,yaw,performance.now()*.001,lag,undefined,tell);
          }
          // Let the outgoing actor finish the push before the next reaction.
          if (room && transient && (hold || observation.turn) && !seek) {
            later(hold ? impact[wager.action] : 645,()=>room?.express(id,observation,false,tell));
          } else room?.express(id,observation,seek || !animate || first,tell);
        }
        const pending=looks.get(id);
        if (pending && (seat.folded || seat.sittingOut || (seat.allIn && state.board.length) || action?.seat===id)) {
          cancelLook(id);
        } else if (pending && live) pending.facedAction=true;
        if (wager && options.rechecks?.[id]) {
          // The action has already been committed by the model. Wait for
          // the visible push or the listener's flinch, never delay the game.
          const wait=transient ? (id===wager.seat ? durations[wager.action] : impact[wager.action]) : 0;
          scheduleReview(id,options.rechecks[id],wait,hold);
        }
        if (opening) play(id,'waiting');
        else if (transient && action.seat===id) play(id,action.action);
        else if (seat.folded || seat.sittingOut) play(id,'folded',{snap:seek});
        else if (state.outcome) {
          const won=state.outcome.winners.includes(id);
          play(id,animate && !seek && !first ? (won?'win':'show') : 'rest');
        } else if (!['idle','peek','recheck','check','call','raise','bet'].includes(actor.motion) || seek) {
          // The action indicator and expression change with the turn. The
          // hands keep their current rhythm until an actual gesture takes over.
          play(id,'idle',{snap:seek});
        }
      }
      if (live && !state.board.length && !state.outcome) approachTurn();
      if (!same || seek) position(follow,seek||first);
      room?.sync();
      return transient ? durations[action.action] : 0;
    }

    function revealBoard(duration) {
      if (boardReviews && !document.hidden && !reduced.matches) {
        for (const id of players.keys()) {
          if (boardReviews[id]) scheduleReview(id,boardReviews[id],duration);
        }
        boardReviews=null;
      }
      if (!room) return;
      room.gaze('reveal');
      // The board lean ends on the reveal clock, independently of whose turn it is.
      clearTimeout(boardRevealTimer);
      boardRevealTimer=setTimeout(()=>{
        if (stage.isConnected && !disposed) room?.gaze('finish');
      },duration);
    }
    const ready=() => (!room || room.ready) && [...players.values()].every(player => player.ready);

    function cancelLook(id) {
      clearTimeout(looks.get(id)?.timer);
      looks.delete(id);
    }
    function stopLooks(settle=false) {
      boardReviews=null;
      for (const id of looks.keys()) cancelLook(id);
      if (settle) for (const [id,actor] of players) {
        if (['waiting','peek','recheck'].includes(actor.motion)) {
          const seat=hand.seats[id];
          setCards(id,!seat.cards.length && !seat.sittingOut);
          play(id,seat.sittingOut || seat.folded ? 'folded' : 'idle',{snap:true});
        }
      }
    }
    function canReview(id) {
      const seat=hand.seats[id];
      return !seat.sittingOut && !seat.folded && !seat.allIn && !seat.cards.length &&
        !hand.outcome && hand.phase!=='deal';
    }
    function scheduleReview(id,{delay,pace},contact,hold=0) {
      if (!canReview(id)) return;
      // Merge overlapping opportunities. After the hand has settled, a new
      // public card or wager can prompt a fresh look, even on the same street.
      const previous=looks.get(id);
      if (previous && previous.kind!=='recheck') return;
      const start=Math.max(contact+delay,Math.ceil(hold*1000)+45);
      if (previous && !hold && previous.due<=performance.now()+start) return;
      cancelLook(id);
      const look={kind:'recheck',pace};
      looks.set(id,look);
      scheduleLook(id,look,start);
    }
    function scheduleLook(id,look,delay) {
      const due=performance.now()+delay;
      if (look.due<=due) return;
      clearTimeout(look.timer);
      look.due=due;
      look.timer=setTimeout(()=>{
        if (looks.get(id)!==look) return;
        looks.delete(id);
        if (disposed || !stage.isConnected || document.hidden || reduced.matches || hand.outcome) return;
        const actor=players.get(id);
        if (actor.motion!=='idle' || !(actor.held===true || actor.held===2)) return;
        if (look.kind==='recheck') {
          if (!canReview(id) || actor.reaction.busy(performance.now()*.001)) return;
        } else if (!look.facedAction) room?.express(id,PlayerMood.peek(hand.actor===id));
        play(id,look.kind,{pace:look.pace});
      },delay);
    }
    function approachTurn(opening=false) {
      const seats=hand.seats;
      if (!Number.isInteger(hand.actor)) return;
      let next;
      for (let i=1;i<seats.length;i++) {
        const id=(hand.actor+i)%seats.length;
        const seat=seats[id];
        if (!seat.sittingOut && !seat.folded && !seat.allIn) {next=id;break;}
      }
      for (const [id,look] of looks) {
        const {sight}=players.get(id).habits;
        // The opening actor already has a short personal glance scheduled
        // from their own landing. Only a new turn should shorten a wait.
        if (!opening && id===hand.actor) scheduleLook(id,look,sight.pickup);
        else if (id===next && sight.mode==='late' && !sight.waitForTurn) {
          scheduleLook(id,look,sight.approach);
        }
      }
    }
    function studySeat(id,sight,span) {
      const actor=players.get(id);
      let target=hand.actor;
      if (sight.neighbour || target===id || !Number.isInteger(target)) {
        const count=hand.seats.length;
        for (let step=1;step<count;step++) {
          const other=(id+count+step*sight.direction)%count;
          if (!hand.seats[other].sittingOut) {target=other;break;}
        }
      }
      if (target===id || !Number.isInteger(target)) return;
      const yaw=room ? room.turnAngle(id,target) : target===0 ? ((n+1)/2-id)*.33 : Math.sign(target-id)*.86;
      actor.reaction.observe(target,yaw,performance.now()*.001,span*.001);
    }
    function receiveCard(id,round) {
      const actor=players.get(id);
      if (disposed || actor?.motion!=='waiting' || hand.seats[id].sittingOut) return;
      setCards(id,hand.seats[id].cards.length ? 0 : round+1);
      if (round===0) return;
      play(id,'idle');
      if (!actor.held || reduced.matches || document.hidden || hand.outcome) return;
      const {sight}=actor.habits;
      const look={kind:'peek'};
      looks.set(id,look);
      if (sight.mode==='early') return scheduleLook(id,look,sight.pickup);
      if (id===hand.actor || hand.seats[id].allIn) {
        // Even a deliberate first actor has only the current decision window.
        const delay=sight.pickup+195;
        studySeat(id,sight,delay);
        return scheduleLook(id,look,delay);
      }
      studySeat(id,sight,sight.study);
      if (sight.mode==='observe') scheduleLook(id,look,sight.study);
      // A late player has no timer until action actually reaches their end.
    }

    function dealt(completed) {
      if (disposed) return;
      if (!completed || reduced.matches || document.hidden || hand.outcome) return stopLooks(true);
      for (const [id,actor] of players) {
        if (actor.motion!=='waiting') continue;
        const seat=hand.seats[id];
        if (seat.sittingOut || seat.folded) play(id,'folded');
        else receiveCard(id,1);
      }
      approachTurn(true);
    }

    // Do not replay a gesture or a delayed camera cut when a hidden tab resumes.
    function visibility() {
      if (!document.hidden || !hand) return;
      stopTimers();
      stopLooks();
      clearTimeout(boardRevealTimer);
      room?.gaze('finish');
      for (const [id] of players) {
        const seat=hand.seats[id];
        setCards(id,!seat.cards.length && !seat.sittingOut);
        play(id,seat.folded || seat.sittingOut ? 'folded' : hand.outcome ? 'rest' : 'idle',{snap:true});
      }
      if (focus) position(focus,true);
    }
    document.addEventListener('visibilitychange',visibility);
    function destroy() {
      disposed=true;
      clearTimeout(boardRevealTimer);
      stopLooks();
      gestures.destroy();
      preview.destroy();
      room?.destroy();
      document.removeEventListener('visibilitychange',visibility);
      unsubscribe();
      resize.disconnect();
      reduced.removeEventListener('change',syncPreferences);
      stopTimers();
      players.forEach(actor => actor.destroy());
    }
    return {update,destroy,receiveCard,ready,dealt,revealBoard};
  }
  globalThis.PlayerScene=Object.freeze({create,anchor,hover,geometry:stage=>PovRoom.get(stage)?.geometry()});
})();
