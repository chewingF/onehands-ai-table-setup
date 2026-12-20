(() => {
  'use strict';

  // One unit is the diameter of a ceramic chip. The draw range ends at a
  // complete chip, so changing the public pot never allocates new geometry.
  const stacks = [
    // x, z, edge, inlay, enamel
    [0, -.23, 0xd22a19, 0xffecd3, 0xb32113],
    [.99, .20, 0xf5ad28, 0x8f2017, 0xdf8316],
    [-1, .14, 0xffefca, 0xcb281b, 0xf2cb87]
  ];
  const order = [0, 1, 0, 2, 0, 1, 2, 0, 2, 0, 1, 0, 2, 1, 0, 2, 0, 1, 2, 0, 1, 2, 0, 2];
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  function ceramic() {
    const T = THREE;
    const xyz = [], rgb = [], sides = [], caps = [];
    const color = new T.Color();
    const levels = [0, 0, 0];
    const sections = 32, delta = 2*Math.PI/sections;
    const thickness = .107;
    for (const column of order) {
      const cap=[];
      caps.push(cap);
      const [x,z,base,inlay,center] = stacks[column];
      const dy = levels[column]++ * thickness;
      const angle = levels[column]*.74 + Math.sin(levels[column]*1.3+column)*.21;
      for (let i=0; i<sections; ++i) {
        const a = angle+i*delta;
        const band = i%4 === 0 ? inlay : base;
        // Bevels, side inserts, a narrow brass ring and the centre plaque.
        const profile = [
          [.484,0,band,.17], [.5,.016,band,.83], [.5,.087,band,.98],
          [.486,thickness,band,1], [.371,thickness,band,1],
          [.368,thickness,0x421d13,.9], [.343,thickness,0x421d13,.9],
          [.337,thickness,0xffdb83,1], [.302,thickness,0xffdb83,1],
          [.296,.105,center,.87], [.106,.105,center,.77],
          [.103,.105,0xffe6a3,1], [0,.105,0xffe6a3,1]
        ];
        for (let row=0;row<profile.length;row++) {
          const [r, h, pigment, k] = profile[row];
          const start=xyz.length/3;
          color.set(pigment);
          for (const t of [a, a+delta]) {
            xyz.push(x+r*Math.sin(t),dy+h,z+r*Math.cos(t));
            rgb.push(color.r*k,color.g*k,color.b*k);
          }
          if (row) (row<4?sides:cap).push(start-2,start-1,start,start-1,start+1,start);
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    const edgesAt=caps.length*caps[0].length;
    geometry.setIndex(caps.flat().concat(sides));
    geometry.computeVertexNormals();
    // Only the three exposed faces need drawing. Leave every edge in the
    // index buffer and write the top faces just before those edges.
    const edgeCount=sides.length/order.length;
    const indices=geometry.index;
    indices.setUsage(T.DynamicDrawUsage);
    function expose(count) {
      const tops=[-1,-1,-1];
      for (let i=0;i<count;i++) tops[order[i]]=i;
      let start=edgesAt;
      for (const i of tops) {
        if (i<0) continue;
        start-=caps[i].length;
        indices.array.set(caps[i],start);
      }
      geometry.setDrawRange(start,edgesAt-start+count*edgeCount);
      indices.needsUpdate=true;
    }
    const mesh=new T.Mesh(geometry,new T.MeshPhongMaterial({
      vertexColors:true, specular:0x56402b, shininess:31
    }));
    mesh.name='Pot · ceramic';
    return {mesh,expose};
  }

  // An elliptical falloff on the same plane as the chips keeps the contact
  // patch beneath the pile even when the side of the table comes into view.
  function shadow() {
    const points=[], rgba=[], indices=[];
    for (const [x,z] of stacks) {
      const start=points.length/3;
      for (const [r,a] of [[.01,.83],[.47,.76],[.60,.37],[.89,0]]) {
        for (let i=0;i<24;i++) {
          const t=i*Math.PI/12;
          points.push(x+r*Math.sin(t)+.078,-.01,z+r*Math.cos(t)+.085);
          rgba.push(.002,.009,.006,a);
        }
      }
      for (let j=0;j<3;j++) for (let i=0;i<24;i++) {
        const k=start+j*24+i, n=start+j*24+(i+1)%24;
        indices.push(k,k+24,n,n,k+24,n+24);
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
    g.setIndex(indices);
    const shade=new THREE.Mesh(g,new THREE.MeshBasicMaterial({
      vertexColors:true,transparent:true,depthWrite:false
    }));
    shade.name='Pot · felt shadow';
    return shade;
  }

  function create(scene, stage, wake, at) {
    const pile = new THREE.Group();
    const chips=ceramic(), shade=shadow();
    pile.add(chips.mesh,shade);
    pile.position.set(at.x,at.y,at.z);
    pile.scale.setScalar(at.width);
    scene.add(pile);
    pile.name='Pot';
    pile.visible=false;
    const shadowFaces=shade.geometry.index.count/stacks.length;
    let label, value, count=-1;

    // ChipMotion owns the amount, including the pause while money is in the
    // air and the final total during awards. Never reveal a future value.
    function sync() {
      const next=stage.querySelector('.oh-board .pot,.gto-pot');
      if (!next) return;
      if (next!==label) {
        label=next;
        updates.disconnect();
        updates.observe(stage,{childList:true,attributes:true,attributeFilter:['data-big-blind']});
        updates.observe(label,{childList:true,subtree:true,characterData:true});
      }
      value=label.querySelector('strong');
      if (!value) {
        count=0;
        pile.visible=false;
        wake?.();
        return;
      }
      const units=label.querySelector('small').textContent.trim();
      const blind=units==='BB' ? 1 : Number(stage.dataset.bigBlind)||1;
      const bb=Number(value.textContent)/blind;
      const n=bb>0 ? clamp(Math.ceil(2.25*Math.log2(1+bb)),1,order.length) : 0;
      if (n!==count) {
        if (count>0 && n>count && !document.hidden &&
            !matchMedia('(prefers-reduced-motion: reduce)').matches &&
            window.HandPreferences?.current().tableEffects!==false) {
          value.animate?.([{scale:1},{scale:1.09,offset:.28},{scale:1}],{duration:230,easing:'ease-out'});
        }
        count=n;
        chips.expose(count);
        shade.geometry.setDrawRange(0,(count===1?1:count<4?2:3)*shadowFaces);
        pile.visible=count>0;
      }
      wake?.();
    }
    // Watch the value itself and replacement of the board at street changes.
    // Avoid reading layout on every CSS frame or opponent replacement.
    const updates=new MutationObserver(records=>{
      if (records.some(r=>r.target!==stage || r.type==='attributes' ||
          [...r.addedNodes].some(node=>node.classList?.contains('oh-board')))) sync();
    });
    function destroy() {
      updates.disconnect();
      stage.removeAttribute('data-felt-pot');
    }
    stage.setAttribute('data-felt-pot','');
    sync();
    return {destroy};
  }

  window.FeltPot=Object.freeze({create});
})();
