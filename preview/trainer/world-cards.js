(() => {
  'use strict';

  const ratio = 10 / 7;
  const mix = (a,b,t) => a + (b-a)*t;
  const airborne = node => node?.hasAttribute('data-hm-in-flight');
  const progress = animation => animation ? animation.effect.getComputedTiming().progress ?? 0 : 1;

  // Card space is X right, +Y up from the felt, +Z towards the observer.
  // Geometry, the table markings and the remaining deck share a cut radius.
  function stock(T) {
    const outline = new T.Shape();
    const r = .068, h = ratio/2, a = .5-r, b = h-r;
    outline.moveTo(-a,-h);
    outline.lineTo(a,-h);
    outline.quadraticCurveTo(.5,-h,.5,-b);
    outline.lineTo(.5,b);
    outline.quadraticCurveTo(.5,h,a,h);
    outline.lineTo(-a,h);
    outline.quadraticCurveTo(-.5,h,-.5,b);
    outline.lineTo(-.5,-b);
    outline.quadraticCurveTo(-.5,-h,-a,-h);
    const paper = new T.ShapeGeometry(outline,6);
    const {position,uv} = paper.attributes;
    for (let i=0;i<position.count;i++) uv.setXY(i,position.getX(i)+.5,position.getY(i)/ratio+.5);
    paper.rotateX(-Math.PI/2);
    const block = new T.ExtrudeGeometry(outline,{curveSegments:6,depth:1,bevelEnabled:false});
    block.rotateX(-Math.PI/2);
    return {paper,block};
  }

  function print(draw) {
    const image = document.createElement('canvas');
    image.width=224; image.height=320;
    draw(image.getContext('2d'));
    return image;
  }

  function create(stage,world,wake) {
    if (!window.PeekTextures || !window.PeekCards) return;
    const T=THREE, art=PeekTextures;
    const large={...art.trainer,...art.closeup};
    const {paper,block}=stock(T);
    const ground=new T.PlaneGeometry(1,ratio).rotateX(-Math.PI/2);
    const root=new T.Group();
    root.name='Dealer and community cards';
    world.scene.add(root);
    const resources=new Set([ground,paper,block]);
    function ink(image) {
      const map=new T.CanvasTexture(image);
      map.colorSpace=T.SRGBColorSpace;
      map.anisotropy=4;
      return map;
    }
    function paint(image,opacity=1) {
      const map=ink(image);
      const mat=new T.MeshBasicMaterial({map,transparent:opacity<1,opacity,depthWrite:opacity===1});
      resources.add(map);
      resources.add(mat);
      return mat;
    }
    const back=paint(art.createArtwork([],art.trainer).back);
    const slot=paint(print(ctx=>{
      ctx.beginPath();
      ctx.roundRect(3,3,218,314,15);
      ctx.fillStyle='#00231e30';
      ctx.fill();
      ctx.lineWidth=5;
      ctx.strokeStyle='#d2d4a4a8';
      ctx.stroke();
    }),.72);
    const contact=paint(print(ctx=>{
      ctx.fillStyle='#011711';
      ctx.shadowColor='#00110d';
      ctx.shadowBlur=11;
      ctx.beginPath();
      ctx.roundRect(21,31,182,258,13);
      ctx.fill();
    }),.77);
    const cut=ink(print(ctx=>{
      ctx.fillStyle='#eee2cb';
      ctx.fillRect(0,0,224,320);
      ctx.fillStyle='#af9675';
      for (let i=0;i<320;i+=32) ctx.fillRect(0,i,224,6);
    }));
    const edge=new T.MeshLambertMaterial({map:cut});
    resources.add(cut);
    resources.add(edge);
    function mesh(name,material,geometry=paper) {
      const obj=new T.Mesh(geometry,material);
      obj.name=name;
      root.add(obj);
      return obj;
    }
    function place(obj,{x,y,z,width,yaw=0},roll=0) {
      obj.position.set(x,y,z);
      obj.rotation.set(0,-yaw,roll,'YZX');
      obj.scale.setScalar(width);
    }
    function shade(obj,p) {
      place(obj,p);
      obj.position.y=.00032;
      obj.position.z+=p.width*.028+p.y*.25;
      obj.position.x+=p.width*.013+p.y*.1;
      obj.scale.multiplyScalar(1.24);
    }
    const stack=mesh('Deck',back);
    const sides=mesh('Cut edges',edge,block);
    const stackShadow=mesh('Deck shadow',contact,ground);
    const discardShadow=mesh('Discard shadow',contact,ground);
    shade(discardShadow,{...world.muck,width:world.muck.width*1.29});
    const row=Array.from({length:5},(_,i)=>({
      mark:mesh('Card space '+(i+1),slot),
      card:mesh('Community '+(i+1),back),
      reverse:mesh('Reverse '+(i+1),back),
      shadow:mesh('Paper shadow',contact,ground)
    }));
    const discard=[],pool=[];
    let count=0,dirty=true,board,deck,pile=[],moves=[];

    // HandMotion seeds the scatter by hand ID. Read it even for cards still
    // airborne so the player's own animated paper has the same destination.
    function muckAt(index) {
      const node=stage.querySelector('.hm-muck')?.children[index];
      const value=k=>parseFloat(node?.style.getPropertyValue(k)) || 0;
      const p=world.muck;
      return {x:p.x+p.width*value('--scatter-x'),z:p.z+p.width*value('--scatter-y'),
        y:p.y+.00065*(index+1),width:p.width,yaw:(p.yaw||0)+value('--card-yaw')*Math.PI/180};
    }
    function deckAt() {
      const p=world.deck;
      const left=52-2*Number(stage.dataset.seatCount)-count-Math.max(0,count-2);
      return {...p,y:p.y*left/40,yaw:p.yaw||0};
    }
    world.deckAt=deckAt;
    world.muckAt=muckAt;

    // Match the actual hand pose in PlayerBody at deal / release. A half
    // turn is visually identical for this back, so use the shorter rotation.
    function playerCard(seat,i,fold) {
      const sign=i?1:-1;
      const v=new T.Vector3(fold ? -.015+sign*.009 : sign*.023,
        (fold ? .014 : .002)+.004*i,(fold ? .52 : .39)+.002*i).applyMatrix4(seat.body.matrixWorld);
      return {x:v.x,y:v.y,z:v.z,width:.082,yaw:-seat.yaw+.15*sign-(fold ? .37 : 0)};
    }
    function flights() {
      for (const item of pool) item.visible=false;
      moves=[];
      const add=(node,from,to)=>{
        const animation=node.getAnimations()[0];
        if (!animation || !to) return;
        const i=moves.length;
        const obj=pool[i]??=mesh('Flying card',back);
        node.dataset.worldFlight='';
        const overRail=node.dataset.kind==='deal' || node.dataset.kind==='fold';
        moves.push({obj,animation,from,to,overRail});
      };
      const all=kind=>[...stage.querySelectorAll('.hm-card-flight[data-kind="'+kind+'"]')];
      const origin=deckAt();
      const targets=world.board.filter((_,i)=>airborne(row[i].turn));
      all('board').forEach((node,i)=>add(node,origin,targets[i]));
      all('burn').forEach(node=>add(node,origin,pile.at(-1)?.point));
      const fold=all('fold');
      if (fold.length) {
        const seat=world.seats.find(s=>s.player.motion==='fold');
        if (seat) fold.forEach((node,i)=>{
          const index=i-fold.length;
          add(node,playerCard(seat,2+index,true),pile.at(index)?.point);
        });
      }
      const deal=all('deal');
      if (!deal.length) return;
      const dealer=Number(stage.querySelector('.oh-seat[data-dealer=true]')?.dataset.seat);
      const seats=world.seats.slice().sort((a,b)=>(a.id<=dealer)-(b.id<=dealer)||a.id-b.id);
      const hands=[];
      for (let i=0;i<2;i++) for (const seat of seats) {
        const rack=stage.querySelector('.hm-opponent-rack[data-seat="'+seat.id+'"]');
        if (airborne(rack?.children[i])) hands.push(playerCard(seat,i,false));
      }
      if (hands.length===deal.length) deal.forEach((node,i)=>add(node,origin,hands[i]));
    }

    function refresh() {
      board=stage.querySelector('.oh-community');
      deck=stage.querySelector('.hm-deck');
      count=0;
      for (const [i,r] of row.entries()) {
        const node=board.children[i];
        r.turn=node.querySelector('.hm-card-turn');
        r.flip=r.turn?.getAnimations()[0];
        const code=node.querySelector('.oh-card')?.dataset.card;
        const style=stage.dataset.faceStyle;
        if (code) count++;
        if (r.code===code && r.style===style) continue;
        r.code=code;
        r.style=style;
        r.face?.map.dispose();
        r.face?.dispose();
        r.face=null;
        if (!code) continue;
        // Never consult the deck or the hidden seats for a face.
        const {face}=PeekCards.fromCode(code);
        const skin=style==='closeup'?large:art.trainer;
        const map=ink(art.createFaceImage(face,{width:256,height:384,skin}));
        r.face=new T.MeshBasicMaterial({map});
      }
      for (const obj of discard) obj.visible=false;
      pile=[...stage.querySelectorAll('.hm-muck > .hm-back')].map((node,i)=>{
        const point=muckAt(i);
        const obj=discard[i]??=mesh('Discard '+(i+1),back);
        obj.visible=!airborne(node);
        place(obj,point);
        return {node,point};
      });
      discardShadow.visible=discard.some(card=>card.visible);
      flights();
      dirty=false;
    }

    // Keep the invisible DOM landing boxes at the same projected corners.
    // All visual rendering and depth tests happen in the main scene.
    const vp=new T.Matrix4(),last=new T.Matrix4();
    let width=0,height=0;
    function project(force=false) {
      // A replay seek can replace the board and immediately ask for a
      // landing point, before the mutation observer or the next paint.
      if (!board?.isConnected) {
        board=stage.querySelector('.oh-community');
        force=true;
      }
      const camera=world.camera;
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      const w=stage.clientWidth,h=stage.clientHeight;
      if (!force && vp.equals(last) && w===width && h===height) return;
      width=w; height=h; last.copy(vp);
      const middle=world.board[2], step=world.board[1].x-world.board[0].x;
      board.style.setProperty('--world-gap',70*(step/middle.width-1)+'px');
      const map=(node,p)=>world.layOnFelt(node,{...p,yaw:-p.yaw},w,h);
      map(board,{...middle,width:4*step+middle.width});
      map(deck,deckAt());
      for (const {node,point} of pile) map(node,point);
    }

    function layout() {
      const changed=dirty;
      if (changed) {
        refresh();
        project(true);
      }
      const top=deckAt();
      place(stack,top);
      shade(stackShadow,top);
      place(sides,top);
      sides.position.y=0;
      sides.scale.y=top.y-.00022;
      for (const [i,r] of row.entries()) {
        const at=world.board[i];
        const show=r.face && !airborne(r.turn);
        r.mark.visible=!show;
        r.reverse.visible=false;
        r.card.visible=r.shadow.visible=!!show;
        if (!show) {
          place(r.mark,at);
          continue;
        }
        const t=progress(r.flip);
        const roll=(1-t)*Math.PI;
        r.card.material=r.face;
        place(r.card,at,roll);
        r.card.position.y+=Math.sin(roll)*at.width*.56;
        if (t<1) {
          r.reverse.visible=true;
          place(r.reverse,at,roll-Math.PI);
          r.reverse.position.y=r.card.position.y;
        }
        shade(r.shadow,at);
        r.shadow.scale.x*=.12+.88*Math.abs(Math.cos(roll));
      }
      for (const {obj,animation,from,to,overRail} of moves) {
        const t=progress(animation);
        obj.visible=t>0;
        if (!obj.visible) continue;
        const lift=Math.sin(t*Math.PI);
        const diff=to.yaw-from.yaw;
        const angle=diff-Math.round(diff/Math.PI)*Math.PI;
        // Cards crossing a seat clear the hands and chip stacks by a little more.
        const rise=overRail ? .17*Math.sqrt(lift) : .081*lift;
        obj.position.set(mix(from.x,to.x,t),mix(from.y,to.y,t)+rise,mix(from.z,to.z,t));
        obj.rotation.set(-lift*.12,-from.yaw-angle*t+lift*.12,.085*lift,'YZX');
        obj.scale.setScalar(mix(from.width,to.width,t));
      }
    }

    stage.dataset.worldCards='';
    const changes=new MutationObserver(entries=>{
      if (entries.some(({target,attributeName,addedNodes,removedNodes})=>target===stage ?
        attributeName==='data-face-style' || [...addedNodes,...removedNodes].some(node=>
          node.matches?.('.oh-board,.hm-deck,.hm-muck,.hm-card-flight')) :
        target.closest('.oh-community,.hm-muck,.hm-opponent-rack'))) {
        dirty=true;
        // Claim each flight before the overlay renderer's first animation frame.
        if (stage.querySelector('.hm-card-flight:not([data-world-flight])')) {
          refresh();
          project(true);
        }
        wake();
      }
    });
    changes.observe(stage,{subtree:true,childList:true,attributes:true,attributeFilter:['data-hm-in-flight','data-face-style']});

    function destroy() {
      changes.disconnect();
      delete stage.dataset.worldCards;
      delete world.deckAt;
      delete world.muckAt;
      root.removeFromParent();
      for (const r of row) {
        r.face?.map.dispose();
        r.face?.dispose();
      }
      resources.forEach(r=>r.dispose());
    }
    return {project,layout,destroy};
  }
  window.WorldCards=Object.freeze({create});
})();
