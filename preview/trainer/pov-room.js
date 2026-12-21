(() => {
  'use strict';
  const rooms=new WeakMap();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const clamp=(x,a,b) => Math.max(a,Math.min(b,x));
  const mix=(a,b,t)=>a+(b-a)*t;
  const radians=d=>d*Math.PI/180;
  const opp='.oh-seat:not([data-seat="0"])';

  function create(stage,players,onFallback) {
    if (!window.THREE || !window.PlayerBody || !window.AnimalModels || !window.SalonModel) return null;
    const T=THREE;
    const canvas=document.createElement('canvas');
    canvas.className='pov-canvas';
    canvas.setAttribute('aria-hidden','true');
    let renderer;
    try {
      const config={alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'};
      const context=canvas.getContext('webgl2',config)||canvas.getContext('webgl',config);
      if (!context) return null;
      renderer=new T.WebGLRenderer({canvas,context,...config});
    } catch {return null;}
    const scene=new T.Scene();
    scene.background=new T.Color(0x081b19);
    const camera=new T.PerspectiveCamera(60,1,.035,24);
    camera.rotation.order='YXZ';
    const n=players.size;
    const single=n===1;
    const R=single?1.06:1.13+(n-5)*.174;
    const arc=radians(93+(n-5)*.9);
    const seats=[];
    const ripple=new T.Mesh(new T.RingGeometry(.83,1,36),new T.MeshBasicMaterial({
      color:0xffd989,transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending
    }));
    ripple.rotation.x=-Math.PI/2;
    ripple.visible=false;
    scene.add(ripple);
    const eye=.875+(R-1.13)*.38;
    // Keep a natural forearm's reach between the eye and the cards.
    // Only the eye moves back. The felt, hands and objects stay on the table.
    const edgeZ=R*1.23;
    const scale=eye/.875;
    const cameraZ=edgeZ+.50*scale;
    let decor,world,worldCards;
    try {
      for(const row of stage.querySelectorAll(single?'.gto-opponent':opp)) {
        const id=single?1:Number(row.dataset.seat);
        const yaw=single?0:arc*(1-2*(id-1)/(n-1));
        const {avatar,gender}=row.querySelector('.oh-avatar').dataset;
        const body=PlayerBody.create(avatar,id,AnimalModels.create(avatar),gender);
        body.position.set(-Math.sin(yaw)*R,0,-Math.cos(yaw)*R);
        body.rotation.y=yaw;
        scene.add(body);
        const dyes=new Map();
        body.traverse(node=>{
          const m=node.material;
          if (!m?.color || m.transparent || m.map) return;
          if (!dyes.has(m)) dyes.set(m,m.clone());
          node.material=dyes.get(m);
        });
        seats.push({id,yaw,body,player:players.get(id),row,wrap:row.querySelector('.oh-portrait-wrap'),dyes,brightness:1,
          expression:PlayerExpression.create(avatar,id)});
      }
      decor=SalonModel.build(scene,R,seats,edgeZ);
      for (const seat of seats) seat.rail=decor.seatRail(seat.yaw);
      world=TableSpace.create(scene,camera,seats,eye,edgeZ,R-.25);
    } catch (error) {
      console.warn('三维牌室未能初始化',error);
      renderer.dispose(); renderer.forceContextLoss();
      return null;
    }
    if (decor.local) {
      scene.background=null;
      canvas.classList.add('local-map');
    }
    stage.prepend(canvas);
    stage.dataset.renderer='three';
    let W=0,H=0,frameId=0,disposed=false,look,view,transition,layoutDirty=true,poseDirty=true;
    const redraw=()=>{poseDirty=true;wake();};
    const plaques=SeatPlates.create(stage,world,cameraZ,redraw);
    const feltPot=window.FeltPot?.create(scene,stage,redraw,world.pile);
    if (!single) worldCards=window.WorldCards?.create(stage,world,redraw);
    let painted=-Infinity,focus=1,framing='down',lastTime=0;
    const cache=[];
    const project=new T.Vector3();
    let boardPinned=false,revealing=false,hoveringBoard=false,resized=false;
    let reach=0,extension=null;
    function extendHand(raised) {
      const target=raised && view?.lift ? 1:0;
      if (disposed || (extension?.to ?? reach)===target) return;
      extension={from:reach,to:target,start:performance.now(),duration:target?185:245};
      wake();
    }
    function projectHand(onlyHand=false) {
      if (!view.lift) {reach=0;extension=null;}
      world.hand.frame(W,H,view,downView(),reach);
      if (single) window.GtoHandView?.project(stage,world,W,H,view.lift);
      else if (onlyHand) window.HandMotion?.project(stage.parentElement);
      else window.TableCard3D?.project?.(stage.parentElement);
    }
    const bearing=s=>Math.atan2(-s.body.position.x,cameraZ-s.body.position.z);
    const edgeBearing=single ? .36 : Math.abs(bearing(seats[0]));
    const manualYawLimit=single || n>6 ? edgeBearing : Math.min(edgeBearing,radians(19+(n-5)*3));
    const fullHandLift=single ? .42 : Math.min(.42,manualYawLimit);
    function size() {
      const w=stage.clientWidth,h=stage.clientHeight;
      if (!w || !h) return false;
      if (w!==W || h!==H) {
        W=w;H=h;resized=true;
        renderer.setPixelRatio(Math.max(.72,Math.min(Math.max(devicePixelRatio,1.5),2,Math.sqrt(1450000/(W*H)))));
        renderer.setSize(W,H,false);
        layoutDirty=true;
      }
      return true;
    }
    const automatic=()=>HandPreferences.current().followCamera && !reduced.matches;
    const basePitch=.54;
    const maxTilt=radians(1.4);
    const manualPitchLimit=radians(6);
    let direction=0,tilt=0,portrait,manual=null,drag;
    // Mouse steering reaches 90% of a turn in about 290 ms. Direct
    // dragging and deliberate changes of shot have their own timing.
    const mouseFollowMs=125;
    function sideRange(f) {
      // Enough travel to see the near chair on a narrow table. A wide
      // viewport already contains that chair and only needs a small turn.
      const extent=Math.abs(bearing(seats[0]))-Math.atan(.34*W/f);
      return clamp(extent,.118,.34);
    }
    // A neutral point recentres the eye. Null holds the actual rendered
    // direction, even if the pointer left before the easing finished.
    function steer(point={x:0,y:0}) {
      // A dragged heading is the new resting direction, including after
      // leaving a hover. Edge following resumes on the next view change.
      // The pointer movement leaving a board preview should not overwrite
      // the heading we're returning to halfway through the same gesture.
      if (manual || transition?.fromBoardHover) return;
      const amount=point?.x ?? 0;
      if (point) {
        direction=amount;
        tilt=point.y*maxTilt;
      }
      if (single || !view || !automatic()) return;
      if (portrait) {
        // Keep the lens still between visible faces. At the edge of a
        // close-up let a sweep reveal the next chair, even on narrow tables.
        const sign=Math.sign(amount);
        const strength=clamp((Math.abs(amount)-.52)/.26,0,1);
        const outer=sign>0 ? seats[0] : seats.at(-1);
        const inset=sign>0 ? .145 : .855;
        const edge=bearing(outer)+Math.atan((inset-view.cx)*W/view.f);
        const turn=sign*Math.max(0,sign*(edge-view.yaw));
        look.yaw=view.yaw+turn*strength;
      } else {
        if (stage.dataset.gaze!=='down') return;
        if (point) {
          look.yaw=direction*sideRange(look.f);
          look.pitch=basePitch+tilt;
        } else if (!transition) {
          look.yaw=view.yaw;
          look.pitch=view.pitch;
          direction=view.yaw/sideRange(view.f);
          tilt=view.pitch-basePitch;
        }
      }
      if (transition && look.yaw===view.yaw) transition.from.yaw=view.yaw;
      if (look.yaw!==view.yaw || look.pitch!==view.pitch) wake();
      const remaining=look.yaw-view.yaw;
      if (portrait) return Math.abs(remaining)>.01;
      // A quick sweep on a tall screen can end over the previous face or
      // an empty gap before the outer chair has entered the frame.
      return amount*remaining>0 && !canFocus(amount>0 ? 1 : n);
    }
    function canFocus(id,touch=false) {
      // An offscreen neighbour's shoulder may already be under the mouse.
      // Leave room to turn until the face itself can anchor a close-up.
      const face=cache[id-1];
      if (touch) return face?.depth>.14;
      return face?.visible && Math.min(face.x,W-face.x)>.2*face.width;
    }
    function magnify() {
      const touch=stage.hasAttribute('data-touch-seat');
      if (portrait?.id===focus && portrait.touch===touch) return portrait.pose;
      const face=cache[focus-1];
      const x=face.x/W,y=face.y/H;
      // Touch can explicitly choose a seat on the edge. Bring the face into
      // the frame before zooming rather than magnifying a cropped shoulder.
      const targetX=touch ? clamp(x,.22,.78) : x;
      const targetY=touch ? clamp(y,.18,.60) : y;
      const margin=Math.min(targetX*W,(1-targetX)*W,targetY*H);
      const fit=Math.min(.20*H,.33*W,margin*1.62)/face.width;
      // One optical push per close-up. Transfer attention with the light
      // and the nameplate, preserving the same framing on every revisit.
      const factor=portrait ? portrait.pose.f/view.f : clamp(fit,1.28,1.92);
      // Optical zoom about a fixed point in the image. Scale focal length
      // and the offset of the principal point by the same amount. With the
      // eye and orientation unchanged this holds for every eased frame.
      const pose={...view, f:view.f*factor,
        cx:targetX+(view.cx-x)*factor, dy:targetY-.5+(view.dy+.5-y)*factor,
        light:seats[focus-1].yaw,accent:1,lift:1};
      portrait={id:focus,touch,pose};
      return pose;
    }
    // This is also the starting pose for bringing a pair of open cards up
    // to the eye. Keep the hand and the room on the same ease and clock.
    function downView() {
      const pitch=basePitch, f=Math.min(H*.855,W*1.37);
      const down=Math.atan2(eye-world.hero.y,cameraZ-world.hero.z);
      const dy=.317-f/H*Math.tan(down-pitch);
      return {yaw:0,pitch,dy,f,cx:.5,light:0,accent:0,lift:0,eyeY:eye,eyeZ:cameraZ};
    }
    function boardView() {
      const narrow=W/H<1;
      // Keep all five slots in frame, even before the cards arrive.
      const target=world.board[2];
      const eyeY=1.1*scale,eyeZ=target.z+.79*scale;
      const pitch=Math.atan2(eyeY-target.y,eyeZ-target.z);
      const range=Math.hypot(eyeY-target.y,eyeZ-target.z);
      const span=world.board[4].x-world.board[0].x+target.width;
      // Allow for the stock on the left and the raised hand below the pot.
      const width=Math.min(W*(narrow?.90:.64),H*1.02,Math.max(148,(H-136)/.58));
      const f=width*range/span;
      const cx=narrow?.5:.5+.143*width/W;
      const dy=narrow ? -.065 : Math.max((54+width*.11)/H-.5,-.12-clamp((520-H)*.14,0,32)/H);
      return {yaw:0,pitch,eyeY,eyeZ,dy,f,cx,light:0,accent:0,lift:1};
    }
    // Interpolate lens and yaw in camera space. No actor is repositioned in
    // world space to frame a shot, even when looking across the near seats.
    function move(snap=false) {
      if (!size()) return;
      const touchSeat=stage.hasAttribute('data-touch-seat');
      const touchBoard=stage.hasAttribute('data-touch-board');
      const pinned=framing==='actor' && (touchSeat || !touchBoard && stage.hasAttribute('data-hover-seat')) && cache[focus-1];
      if (touchSeat || touchBoard) revealing=false;
      // Keep the resting pose underneath a temporary close-up.
      const wasHovering=hoveringBoard;
      hoveringBoard=touchBoard || !touchSeat && stage.hasAttribute('data-hover-board');
      const mode=pinned ? 'actor' : hoveringBoard || revealing || boardPinned ? 'board' : 'down';
      if (!pinned) portrait=null;
      const next=pinned ? magnify() : mode==='board' ? boardView() : downView();
      if (manual && (mode==='down' || (boardPinned && !hoveringBoard && mode==='board'))) aim(next,mode);
      else if (!single && automatic() && mode==='down') {
        next.yaw=direction*sideRange(next.f);
        next.pitch+=tilt;
      }
      stage.dataset.gaze=mode;
      stage.dataset.lens=mode==='actor'?'near':'wide';
      if (snap || !view || !automatic()) {
        transition=null;view={...next};
      } else if (!look || Object.keys(next).some(k=>Math.abs(next[k]-look[k])>.00001)) {
        const turn=Math.abs(next.yaw-view.yaw);
        transition={from:{...view},start:performance.now(),fromBoardHover:wasHovering && mode==='down',
          duration:pinned?355:clamp(390+turn*200,435,665)};
      }
      look=next;
      layoutDirty=true;
      // ResizeObserver runs after animation callbacks. A size change clears
      // the WebGL buffer, so repaint before the browser presents this frame.
      if (resized && lastTime && !document.hidden && stage.isConnected) {
        cancelAnimationFrame(frameId);
        frame(performance.now());
      } else {
        wake();
        if (!transition) layout();
      }
    }
    function gaze(mode) {
      if (mode==='finish' && !revealing) return;
      if (mode==='reveal' && (framing==='actor' || hoveringBoard || drag || manual || boardPinned || document.hidden || !automatic())) return;
      revealing=mode==='reveal';
      if (mode==='board' || mode==='down' || !mode) {
        boardPinned=mode==='board';
        delete stage.dataset.hoverBoard;
        direction=tilt=0;
        manual=null;
      }
      move();
    }
    function position(id,mode,snap) {
      focus=id;
      framing=mode;
      size();
      stage.dataset.focus=String(id);
      if (!single) for (const s of seats) {
        s.row=stage.querySelector('.oh-seat[data-seat="'+s.id+'"]');
        s.row.style.setProperty('--arc',((W/H<1?5.6:8.4)*(s.yaw/arc)**2)+'cqh');
        s.row.dataset.shot=s.id===id?'lead':s.id<id?'left':'right';
      }
      move(snap);
    }
    function express(id,observation,snap,tell) {
      const seat=seats.find(s=>s.id===id);
      seat?.expression.direct(observation,performance.now()*.001,snap,tell);
    }
    function turnAngle(id,source) {
      const seat=seats.find(s=>s.id===id);
      if (!seat) return 0;
      if (source===0) return bearing(seat)-seat.yaw;
      const target=seats.find(s=>s.id===source);
      if (!target) return 0;
      const a=seat.body.position,b=target.body.position;
      const angle=Math.atan2(b.x-a.x,b.z-a.z)-seat.yaw;
      return Math.atan2(Math.sin(angle),Math.cos(angle));
    }
    function sync() {
      plaques.refresh();
      worldCards?.project();
      if (!single) for (const s of seats) s.row=stage.querySelector('.oh-seat[data-seat="'+s.id+'"]');
      layoutDirty=poseDirty=true;
      wake();
    }
    function aim(pose,mode) {
      pose.yaw=manual.yaw;
      if (mode!=='down') return;
      pose.pitch=manual.pitch;
      const t=clamp(Math.abs(manual.yaw)/fullHandLift,0,1);
      pose.lift=t*t*(3-2*t);
    }
    function dragAngle(axis,distance,scale,center,limit,keepBoard=false) {
      if (!view) return;
      if (!drag) {
        drag={previous:manual,previousBoard:boardPinned,distance:0,scale};
        // Start from the resting angles if a close-up is still easing out.
        const resting=stage.dataset.gaze==='down' ? (transition ? look : view) : downView();
        manual=manual ? {...manual} : {yaw:resting.yaw,pitch:resting.pitch};
        boardPinned=boardPinned && keepBoard;
        revealing=false;
        move();
      }
      manual[axis]=clamp(manual[axis]+(distance-drag.distance)/drag.scale,center-limit,center+limit);
      drag.distance=distance;
      const mode=stage.dataset.gaze;
      aim(look,mode);
      // Let any lens transition finish while the dragged axis follows directly.
      if (transition) {
        transition.from[axis]=manual[axis];
        view[axis]=manual[axis];
      } else aim(view,mode);
      layoutDirty=true;
      wake();
    }
    function turn(dx,touch=false) {
      if (look) dragAngle('yaw',dx,Math.max(look.f,W*.82),0,manualYawLimit,!touch);
    }
    function tiltView(dy) {
      dragAngle('pitch',dy,Math.max(H,280)/.55,basePitch,manualPitchLimit);
    }
    function endTurn(commit) {
      if (!drag) return;
      const {previous,previousBoard}=drag;
      drag=null;
      if (!commit) {
        manual=previous;
        boardPinned=previousBoard;
        move();
      }
    }
    function hit(clientX,clientY,touch=false) {
      if (!view || stage.dataset.gaze==='board') return;
      const rect=stage.getBoundingClientRect();
      const x=clientX-rect.left,y=clientY-rect.top;
      // Neighbouring shoulders can overlap. Prefer the closest face.
      let hit, distance=Infinity;
      for (const s of cache) {
        if (!s.visible || Math.abs(x-s.x)>=s.width*(touch?1.02:.78) ||
          y<=s.y-.61*s.width || y>=Math.min(s.railY,H*(touch?.70:.455))) continue;
        const d=Math.hypot(x-s.x,y-s.y)/s.width;
        if (d<distance) {distance=d;hit=s.id;}
      }
      return hit;
    }

    // Use the camera's actual view-projection matrix for aim points, taps,
    // captions, the hand-off to the 3D playing cards and the chip flights.
    function point(s,x,y,z) {
      project.set(x,y,z).applyMatrix4(s.body.matrixWorld);
      project.applyMatrix4(camera.matrixWorldInverse);
      const depth=-project.z;
      project.applyMatrix4(camera.projectionMatrix);
      return {x:(project.x+1)*.5*W,y:(1-project.y)*.5*H,depth};
    }
    function layout() {
      if (!view || !W || !H) return;
      if (decor.local) canvas.style.backgroundPositionX=(50+view.yaw*48)+'%';

      camera.position.set(0,view.eyeY,view.eyeZ);
      camera.rotation.set(-view.pitch,view.yaw,0,'YXZ');
      camera.aspect=W/H;
      camera.fov=Math.atan(H/(2*view.f))*360/Math.PI;
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8]=1-2*view.cx;
      camera.projectionMatrix.elements[9]=view.dy*2;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.updateMatrixWorld();
      world.layout(stage,W,H);
      worldCards?.project();
      decor.spot.position.set(-Math.sin(view.light)*R*.65,1.24,-Math.cos(view.light)*R*.65);
      decor.spot.intensity=.14+.42*view.accent;
      for (const s of seats) {
        s.body.updateMatrixWorld();
        const p=point(s,0,.485,.012);
        const rail=world.project(s.rail,W,H);
        const w=view.f*.325/Math.max(.1,p.depth);
        const visible=p.depth>.14 && p.x>-w && p.x<W+w;
        cache[s.id-1]={id:s.id,x:p.x,y:p.y,depth:p.depth,width:w,
          railX:rail.x,railY:rail.y,railDepth:rail.depth,yaw:s.yaw,visible};
        if (single) continue;
        // Transparent hit regions always follow the projected faces.
        const tw=clamp(w*1.32,44,W*.46);
        const th=clamp(w*1.32,44,H*.35);
        s.wrap.style.setProperty('--eye-x','0px');
        s.wrap.style.setProperty('--eye-y',p.y.toFixed(2)+'px');
        s.wrap.style.setProperty('--head-w',tw.toFixed(2)+'px');
        s.wrap.style.setProperty('--head-h',th.toFixed(2)+'px');
        s.wrap.style.visibility=visible?'visible':'hidden';
      }
      plaques.layout(W,H,cache);
      if (!single) {
        const speaker=seats.find(s=>s.row.dataset.speaking==='true');
        const bubble=speaker?.row.querySelector('.oh-speech');
        if (bubble) {
          const face=cache[speaker.id-1], half=bubble.offsetWidth/2;
          const x=face.x, y=face.y-face.width*.77-bubble.offsetHeight-4;
          const center=clamp(x,5+half,W-5-half);
          bubble.style.setProperty('--callout-x',(center-face.x)+'px');
          bubble.style.setProperty('--callout-y',Math.max(6,y)+'px');
          bubble.style.setProperty('--tip',clamp(x-center+half,7,2*half-7)+'px');
          bubble.dataset.tail='down';
        }
      }
      projectHand();
      // Dragging and instant camera cuts have no transition. They still
      // require a new scene in the same frame as the hand and billboards.
      poseDirty=true;
      layoutDirty=false;
    }
    function geometry() {
      if (!view) return;
      const b=stage.getBoundingClientRect();
      return {yaw:view.yaw,pitch:view.pitch,fov:radians(camera.fov),seats:cache.map(s=>({...s,
        x:b.left+s.x,y:b.top+s.y,railX:b.left+s.railX,railY:b.top+s.railY}))};
    }
    function anchor(id,kind,index=0) {
      if (!view) return;
      const s=seats[id-1];
      if (!s || !cache[id-1]?.visible) return;
      const chip=kind==='push',fold=kind==='fold';
      const p=kind==='check' ? point(s,-.143,.003,.38) :
        point(s,chip ? .08 : (fold?-.015:0)+(index ? .015:-.015),.019,chip||fold ? .52:.39);
      if (p.x<0 || p.x>W || p.depth<.1) return;
      const b=stage.getBoundingClientRect();
      return {x:b.left+p.x,y:b.top+p.y,width:Math.max(10,.079*view.f/p.depth),
        yaw:180+(index?9:-9)-(s.yaw-view.yaw)*180/Math.PI};
    }
    function wake() {
      if (!frameId && !disposed && !document.hidden && stage.isConnected) frameId=requestAnimationFrame(frame);
    }
    function frame(now) {
      frameId=0;
      if (disposed || !view || !stage.isConnected || document.hidden || !stage.clientWidth) return;
      const moving=!!transition || (look && (look.yaw!==view.yaw || look.pitch!==view.pitch));
      if (transition) {
        const t=clamp((now-transition.start)/transition.duration,0,1);
        const ease=t*t*(3-2*t);
        for (const k of Object.keys(look)) view[k]=mix(transition.from[k],look[k],ease);
        if (t>=1) {Object.assign(view,look);transition=null;}
        layoutDirty=true;
      } else if (moving) {
        // Follow a continuously moving mouse without restarting a tween
        // for each input event. The response is independent of frame rate.
        const dt=clamp(now-lastTime,0,50);
        const follow=1-Math.exp(-dt/mouseFollowMs);
        view.yaw=mix(view.yaw,look.yaw,follow);
        view.pitch=mix(view.pitch,look.pitch,follow);
        if (Math.abs(view.yaw-look.yaw)<.00008) view.yaw=look.yaw;
        if (Math.abs(view.pitch-look.pitch)<.00008) view.pitch=look.pitch;
        layoutDirty=true;
      }
      const still=reduced.matches;
      if (extension) {
        const t=still ? 1:clamp((now-extension.start)/extension.duration,0,1);
        reach=mix(extension.from,extension.to,t*t*(3-2*t));
        if (t>=1) extension=null;
        if (!layoutDirty) projectHand(true);
      }
      if (layoutDirty) layout();
      const performing=seats.some(s=>Object.hasOwn(PlayerTheatre.durations,s.player.motion));
      if (!moving && !poseDirty && now-painted<(performing ? 17:46)) return wake();
      const time=still?0:now*.001;
      ripple.visible=false;
      for (const seat of seats) {
        const {body,player,yaw}=seat;
        const scene=player.motion;
        const age=still?1:Math.max(0,now-player.started)*.001/player.pace;
        if (scene==='check' && !still) {
          const t=(age-(age>=.495 ? .495 : .3))/.17;
          if (t>=0 && t<=1) {
            ripple.position.set(-.143,.003,.38).applyMatrix4(body.matrixWorld);
            ripple.scale.setScalar(.015+t*.064);
            ripple.material.opacity=1-t*t;
            ripple.visible=true;
          }
        }
        const folded=scene==='folded';
        // Crossfade directly between subjects, without a bright flash on
        // every chair in between when the pointer skips several seats.
        const focusLight=portrait
          ? 1.10-.45*clamp(Math.abs(yaw-portrait.pose.light)/.95,0,1)
          : 1-.23*clamp(Math.abs(yaw-view.light)/1.1,0,1);
        const light=folded ? .46:mix(1,focusLight,view.accent);
        const delta=light-seat.brightness;
        if (Math.abs(delta)>.001) {
          seat.brightness+=still || !lastTime ? delta : delta*clamp((now-lastTime)/150,0,1);
          for (const [original,instance] of seat.dyes)
            instance.color.copy(original.color).multiplyScalar(seat.brightness);
        }
        const faceYaw=clamp((bearing(seat)-yaw)*(.23+(scene==='think' ? .21:0)),-.5,.5);
        const gesture=player.reaction.sample(player.habits,scene,age,time,still);
        const face=PlayerExpression.micro(seat.expression.sample(time,still),gesture);
        body.userData.pose(scene,age,time,player.held===true?2:Number(player.held),faceYaw,face,gesture);
      }
      worldCards?.layout();
      renderer.render(scene,camera);
      resized=false;
      lastTime=now;
      painted=now;
      poseDirty=false;
      if (!still) wake();
    }

    function destroy() {
      if (disposed) return;
      disposed=true;
      rooms.delete(stage);
      resize?.disconnect();
      canvas.removeEventListener('webglcontextlost',lost);
      document.removeEventListener('visibilitychange',wake);
      cancelAnimationFrame(frameId);
      canvas.remove();
      delete stage.dataset.renderer;
      delete stage.dataset.gaze;
      delete stage.dataset.hoverBoard;
      delete stage.dataset.touchBoard;
      delete stage.dataset.touchSeat;
      delete stage.dataset.bankAway;
      delete stage.dataset.smallPot;
      worldCards?.destroy();
      feltPot?.destroy();
      plaques.destroy();
      if (!single) {
        if (stage.isConnected) window.TableCard3D?.project?.(stage.parentElement);
      }
      for (const {wrap} of seats) if (wrap) {
        wrap.style.removeProperty('visibility');
        for (const key of ['--eye-x','--eye-y','--head-w','--head-h']) wrap.style.removeProperty(key);
      }
      const resources=new Set();
      scene.traverse(node=>{
        if (node.geometry) resources.add(node.geometry);
        for (const item of [node.material].flat()) if (item) {
          resources.add(item);
          if (item.map) resources.add(item.map);
        }
        if (node.isInstancedMesh) node.dispose();
      });
      resources.forEach(r=>r.dispose());
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    }
    function lost(e) {
      e.preventDefault();
      destroy();onFallback();
    }
    document.addEventListener('visibilitychange',wake);
    canvas.addEventListener('webglcontextlost',lost);
    const resize=single ? new ResizeObserver(()=>move(true)) : null;
    resize?.observe(stage);
    const room={world,position,gaze,sync,express,turnAngle,turn,tilt:tiltView,endTurn,steer,canFocus,hit,anchor,geometry,extendHand,destroy,
      get restoringBoardHover(){return !!transition?.fromBoardHover;},
      get turning(){return look && Math.abs(look.yaw-view.yaw)>.014;},
      get ready(){return lastTime>0;}};
    rooms.set(stage,room);
    return room;
  }

  function solo(stage,theatre) {
    return create(stage,new Map([[1,theatre]]),()=>theatre.useFallback());
  }
  globalThis.PovRoom=Object.freeze({create,solo,get:stage=>rooms.get(stage)});
})();
