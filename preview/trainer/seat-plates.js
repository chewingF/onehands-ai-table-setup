(() => {
  'use strict';

  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const mix=(a,b,t)=>a+(b-a)*t;
  const set=(row,key,value)=>row.style.setProperty('--bill-'+key,value.toFixed(2)+'px');
  const keys=['x','y','width','height','correction','cards','text'];
  const placement=['data-edge','data-outside','data-compact','data-dense'];

  function copyPlacement(from,to) {
    for (const key of keys) {
      const name='--bill-'+key;
      const value=from.style.getPropertyValue(name);
      if (value) to.style.setProperty(name,value);
    }
    for (const attr of placement) {
      if (from.hasAttribute(attr)) to.setAttribute(attr,from.getAttribute(attr));
    }
  }

  function distribute(positions,W,w,gap) {
    const inset=6+w/2;
    const ordered=[...positions].sort((a,b)=>a.anchorX-b.anchorX);
    let total=0;
    for (let i=1;i<ordered.length;i++) {
      const p=ordered[i], before=ordered[i-1];
      const stack=p.side===before.side ? Math.min(p.edgeWeight,before.edgeWeight) : 0;
      p.spacing=(w+gap)*(1-stack);
      total+=p.spacing;
    }
    // Include all seats in both passes. Moving past a frame edge changes
    // the spacing continuously, so the other nameplates do not change lanes.
    const fit=clamp((W-2*inset)/Math.max(total,1),0,1);
    let left=inset;
    for (let i=0;i<ordered.length;i++) {
      const p=ordered[i];
      p.x=Math.max(p.x,left);
      left=p.x+(ordered[i+1]?.spacing ?? 0)*fit;
    }
    let right=W-inset;
    for (let i=ordered.length-1;i>=0;i--) {
      const p=ordered[i];
      p.x=Math.min(p.x,right);
      right=p.x-(p.spacing ?? 0)*fit;
    }
    return ordered;
  }

  function stackEdges(ordered,H,w,h,gap) {
    for (const side of ['left','right']) {
      const stack=ordered.filter(p=>p.side===side);
      if (side==='left') stack.reverse();
      if (!stack.length) continue;
      stack[0].floor=6;
      for (let i=1;i<stack.length;i++) {
        const p=stack[i],before=stack[i-1];
        const overlap=clamp((w-Math.abs(p.x-before.x))/8,0,1);
        p.drop=(h+gap)*overlap;
        p.floor=overlap ? before.floor+p.drop:6;
        if (overlap) p.top=Math.max(p.top,before.top+p.drop);
      }
      let bottom=H-h-7;
      for (let i=stack.length-1;i>=0;i--) {
        const p=stack[i];
        // Board clearance is preferred. On narrow tables a stack may need
        // more rows than fit above the board, but its labels must stay separate.
        const cap=Math.max(p.floor,Math.min(bottom,p.limit));
        p.top=clamp(p.top,p.floor,cap);
        bottom=p.drop>0 ? p.top-p.drop:H-h-7;
      }
    }
  }

  // Reuse the live seat text. ChipMotion writes the amount at the instant
  // that chips arrive, and the same DOM supplies the accessible seat name.
  function create(stage,world) {
    const {seats,camera}=world;
    const solo=seats.length===1;
    let hero,rows,reveal;
    function refresh() {
      hero=stage.querySelector(solo ? '.gto-hero':'.oh-seat[data-seat="0"]');
      rows=seats.map(s=>stage.querySelector(solo ? '.gto-opponent':'.oh-seat[data-seat="'+s.id+'"]'));
      reveal=!solo && !!stage.querySelector('.oh-showcard');
    }
    refresh();

    function place(row,x,y,width,height,away,edge='') {
      row.toggleAttribute('data-outside',away);
      if (edge) row.dataset.edge=edge;
      else delete row.dataset.edge;
      set(row,'x',x);
      set(row,'y',y);
      set(row,'width',width);
      set(row,'height',height);
      set(row,'text',clamp(width*(solo ? .132 : .157),11,17));
      row.toggleAttribute('data-compact',width<73);
      row.toggleAttribute('data-dense',width<56);
    }

    function layout(W,H,projections) {
      const mode=reveal?'reveal':'world';
      if (stage.dataset.plates!==mode) stage.dataset.plates=mode;
      const n=seats.length;
      const deck=world.project({...world.deck,z:world.deck.z-world.deck.width*.72},W,H);
      const boardEdge=world.board.map(card=>world.project({...card,z:card.z-card.width*5/7},W,H));
      const aboveCards=(x,w)=>{
        let edge=Infinity;
        for (const p of boardEdge) if (Math.abs(x-p.x)<(p.width+w)/2+2) edge=Math.min(edge,p.y);
        return edge;
      };
      const base=clamp(Math.min(H*.15,W*.216),64,132);
      const height=clamp(Math.round(base*.69),42,80);
      const gap=clamp(Math.round(H*.008),3,8);
      if (hero) {
        const bank=world.project(world.bank,W,H);
        const w=solo ? clamp(bank.width,72,Math.min(W*.21,108)) : clamp(bank.width,58,138);
        const h=solo ? (hero.querySelector('.gto-seat-details span')?70:54) : clamp(w*.73,52,85);
        place(hero,clamp(bank.x-10,w/2+5,W-w/2-5),clamp(bank.y-h/2,2,H-h-4),w,h,
          bank.depth<=camera.near || bank.x<0 || bank.x>W || bank.y<0 || bank.y>H+.33*h);
      }

      if (solo) {
        if (!rows[0]) return;
        const [face]=projections;
        // The opposite shoulder leaves room for the opponent's reveal.
        const w=clamp(Math.min(W*.31,H*.22),96,150);
        const inset=6+w/2;
        const side=face.x<W/2?'left':'right';
        const edgeX=side==='left'?inset:W-inset;
        const margin=Math.min(face.x,W-face.x);
        const away=margin<0 || face.depth<=camera.near || face.railY>=H || face.railY+height<=0;
        const edgeWeight=away ? 1:1-clamp(margin/36,0,1);
        const x=clamp(mix(face.x-face.width*1.1-w/2,edgeX,edgeWeight),inset,W-inset);
        const top=clamp(Math.min(face.y+face.width*.62,aboveCards(x,w)-68),54,H-height-7);
        place(rows[0],x,top,w,height,away,away?side:'');
        return;
      }

      const w=clamp((W-12-gap*(n-1))/n,52,base);
      const h=clamp(w*.69,44,80);
      const inset=6+w/2;
      const pot=world.project(world.pot,W,H);
      pot.y-=12;
      pot.width=Math.min(pot.width,W*.38);
      const positions=projections.map((face,i)=>{
        const side=face.x<W/2?'left':'right';
        const edgeX=side==='left'?inset:W-inset;
        const margin=Math.min(face.x,W-face.x,face.y+face.width/2,H-face.y+face.width/2);
        const away=margin<0 || face.depth<=camera.near;
        const edgeWeight=away ? 1:1-clamp(margin/Math.min(36,face.width*.55),0,1);
        const anchorX=face.railX;
        const x=clamp(mix(anchorX,edgeX,edgeWeight),inset,W-inset);
        const top=clamp(face.railY-h/2,6,H-h-7);
        // Keep the edge column above the exposed top corners of the hero hand.
        const limit=mix(H-h-7,H*.80-h,edgeWeight);
        return {row:rows[i],face,side,away,edgeWeight,anchorX,x,top,limit};
      });
      const ordered=distribute(positions,W,w,gap);
      for (const p of ordered) {
        if (!p.row) continue;
        const cards=p.row.querySelector('.oh-showcard');
        const clearance=cards ? clamp(H*.07,25,65):0;
        const avoid=(target,space)=>{
          if (target.depth<=camera.near) return;
          const overlap=(w+target.width)/2+6-Math.abs(target.x-p.x);
          const weight=clamp(overlap/12,0,1);
          const cap=target.y-h-gap-space;
          if (!p.away) {
            const aboveFace=Math.max(p.face.y+p.face.width*.56,cap);
            p.top=mix(p.top,Math.min(p.top,aboveFace),weight);
          }
          p.limit=mix(p.limit,Math.min(p.limit,cap),weight*p.edgeWeight);
        };
        for (const edge of boardEdge) avoid(edge,clearance);
        avoid(pot,0);
        if (deck.y>p.face.y) avoid(deck,0);
      }
      stackEdges(ordered,H,w,h,gap);
      for (const {row,face,x,top,away,side} of positions) {
        if (!row) continue;
        set(row,'correction',face.x-x);
        set(row,'cards',h+clamp(H*.031,14,30));
        place(row,x,top,w,h,away,away?side:'');
      }
    }
    function destroy() {
      delete stage.dataset.plates;
      for (const row of [hero,...rows]) {
        if (!row) continue;
        for (const attr of placement) row.removeAttribute(attr);
        for (const key of keys) row.style.removeProperty('--bill-'+key);
      }
    }
    return {layout,refresh,destroy};
  }

  window.SeatPlates=Object.freeze({create,copyPlacement});
})();
