(() => {
  'use strict';

  // The chip pile spans one model unit. +Z faces the player.
  const tau=2*Math.PI;
  const ivory=0xffe9c4, gold=0xf5b554, dark=0x291215, red=0xb52318, green=0x095951;
  const point=(r,y,a)=>[r*Math.sin(a),y,r*Math.cos(a)];
  function surface() {
    const positions=[], colors=[], faces=[];
    const color=new THREE.Color(), v=new THREE.Vector3();
    let transform;
    function add(p,tint,amount=1) {
      const id=positions.length/3;
      v.fromArray(p);
      if(transform) v.applyMatrix4(transform);
      positions.push(v.x,v.y,v.z);
      color.set(tint);
      colors.push(color.r*amount,color.g*amount,color.b*amount);
      return id;
    }
    function tri(a,b,c,tint,k) {
      faces.push(add(a,tint,k),add(b,tint,k),add(c,tint,k));
    }
    // Turn a radial section around the Y axis. Ascend on the outside, then
    // travel inward to close the top. Split at bevels for crisp reflections.
    function lathe(rows,segments=64) {
      for(let j=0;j<rows.length;j++) {
        const [r,h,tint,k]=rows[j], start=positions.length/3;
        for(let i=0;i<segments;i++) add(point(r,h,tau*i/segments),tint,k);
        if(!j) continue;
        for(let i=0;i<segments;i++) {
          const a=start+i, b=start+(i+1)%segments;
          faces.push(a-segments,b-segments,a,b-segments,b,a);
        }
      }
    }
    // Split inlaid sectors at their radial boundaries. Inlays continue down
    // the bevel onto the cylindrical edge of each ceramic poker chip.
    function sectors(rows,count,base,insert,span=1) {
      for(let i=0;i<count;i++) {
        const tint=i%4<span ? insert : base;
        const a=tau*i/count, b=tau*(i+1)/count;
        rows.forEach(([r,y,k],j)=>{
          const p=add(point(r,y,a),tint,k);
          add(point(r,y,b),tint,k);
          if(j) faces.push(p-2,p-1,p,p-1,p+1,p);
        });
      }
    }
    function mesh(parent,material,name) {
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      g.setIndex(faces);
      g.computeVertexNormals();
      const m=new THREE.Mesh(g,material);
      m.name=name;
      parent.add(m);
      return m;
    }
    return {tri,lathe,sectors,mesh,place:m=>{transform=m;}};
  }

  // Several overlapping falloff discs share one draw. No shadow maps.
  function shadows(parent,discs) {
    const g=new THREE.BufferGeometry(), pos=[], rgba=[], faces=[];
    for(const [x,z,w,d,alpha] of discs) {
      for(const [scale,k] of [[0,1],[.55,.92],[.76,.47],[1,0]]) {
        for(let i=0;i<32;i++) {
          const angle=i*tau/32;
          pos.push(x+w*scale*Math.sin(angle),.001,z+d*scale*Math.cos(angle));
          rgba.push(.003,.003,.002,alpha*k);
          if(scale) {
            const a=pos.length/3-1, b=i===31?a-31:a+1;
            faces.push(a-32,a,b,b,b-32,a-32);
          }
        }
      }
    }
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
    g.setIndex(faces);
    const shade=new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}));
    shade.name='Contact shadows';
    shade.renderOrder=-1;
    parent.add(shade);
  }

  function ceramic(parent,gloss) {
    const chips=surface(), h=.045;
    const stacks=[
      // axis X, Z, radius, count, ceramic, inserts
      [.038,-.249,.184,20,red,ivory],
      [-.293,-.044,.17,15,ivory,red],
      [.333,-.006,.166,12,green,ivory],
      [-.329,.302,.17,5,red,ivory],
      [.227,.318,.159,4,0xf4ba57,red]
    ];
    const transform=new THREE.Matrix4();
    function face(r,base,insert,emblem=false) {
      const ring=(f,dy,c,k)=>[r*f,h+dy,c,k];
      chips.sectors([[r,h-.004,.83],[r*.987,h-.001,1],[r*.967,h,.96],[r*.735,h,1]],32,base,insert,insert===red?2:1);
      chips.lathe([ring(.74,0,dark),ring(.713,.0007,base),ring(.70,.001,gold),ring(.676,.001,gold),
        ring(.668,-.0004,dark),ring(.641,-.001,base),ring(0,-.001,base,emblem?1:.68)],48);
      // Short radial gold studs around the centre plaque.
      for(let i=0;i<12;i++) {
        const a=i*tau/12, y=h+.0012;
        chips.tri(point(r*.68,y,a-.038),point(r*.68,y,a+.038),point(r*.63,y,a),ivory);
        chips.tri(point(r*.68,y,a+.038),point(r*.68,y,a-.038),point(r*.727,y,a),ivory);
      }
    }
    for(const [x,z,r,n,base,insert] of stacks) {
      for(let i=0;i<n;i++) {
        const angle=i*.31+Math.sin(i*3.32+n)*.38;
        transform.makeRotationY(angle);
        transform.setPosition(x+.001*Math.sin(i),.001+i*h,z+.002*Math.cos(i*2.2));
        chips.place(transform);
        const ao=.55+.45*(i+1)/n;
        chips.sectors([[r*.976,.0002,.22*ao],[r,.003,.78*ao],[r,h-.003,ao],[r*.98,h-.0005,.28*ao]],32,
          base,insert,insert===red?2:1);
        if(i===n-1) face(r,base,insert);
      }
    }
    // A loose chip leans against the stacks. Its spade is solid geometry.
    const radius=.179, tilt=1.18;
    transform.makeRotationX(tilt);
    transform.setPosition(-.036,radius*Math.sin(tilt)+.0008,.404);
    chips.sectors([[radius*.97,0,.38],[radius,.004,.84],[radius,h-.004,1]],32,red,ivory);
    face(radius,red,ivory,true);
    const mark=(x,z)=>[x,h+.0013,z];
    // Ivory centre, black enamel spade, flared stem.
    chips.lathe([[radius*.618,h,ivory],[0,h,ivory]],48);
    for(const s of [-1,1]) {
      const rim=[[-.002,-.082],[.03,-.049],[.055,-.026],[.065,-.009],[.068,.007],[.064,.022],
        [.052,.035],[.038,.039],[.024,.038],[.014,.033],[0,.017]];
      for(let i=1;i<rim.length;i++) {
        const a=rim[i-1], b=rim[i];
        chips.tri(mark(0,-.012),mark(a[0]*s,a[1]),mark(b[0]*s,b[1]),0x1a1013);
      }
      chips.tri(mark(-.002,0),mark(.014*s,.046),mark(.03*s,.065),0x1a1013);
      chips.tri(mark(-.002,0),mark(.03*s,.065),mark(-.002,.065),0x1a1013);
    }
    const pile=chips.mesh(parent,gloss,'Ceramic chips and spade inlay');
    pile.position.y=-.0012;
    shadows(parent,[[.008,-.018,.665,.636,.51],[-.074,-.11,.697,.612,.29],
      ...stacks.map(([x,z,r])=>[x-.016,z+.006,r*1.52,r*1.48,.9]),[-.03,.43,.228,.085,.67]]);
    // Include the leaning spade in the footprint when centring the pivot.
    for(const child of parent.children) child.position.z=-.0385;
  }

  function create() {
    const chips=new THREE.Group();
    const gloss=new THREE.MeshPhongMaterial({vertexColors:true,specular:0x6e4e31,shininess:35,side:THREE.DoubleSide});
    ceramic(chips,gloss);
    return {chips};
  }
  window.HeroProps=Object.freeze({create});
})();
