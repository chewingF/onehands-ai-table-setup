(() => {
  'use strict';
  // All measurements in metres. The origin is the centre of the felt.
  const tau=Math.PI*2;
  const clothCache=new Map();
  function texture(side,draw) {
    const el=document.createElement('canvas');
    el.width=el.height=side;
    draw(el.getContext('2d'),side);
    const t=new THREE.CanvasTexture(el);
    t.colorSpace=THREE.SRGBColorSpace;
    t.anisotropy=4;
    return t;
  }

  function lightFalloff() {
    return texture(128,(c,n) => {
      const g=c.createRadialGradient(64,64,0,64,64,64);
      g.addColorStop(0,'rgba(255,255,255,1)');
      g.addColorStop(.28,'rgba(255,255,255,.65)');
      g.addColorStop(.66,'rgba(255,255,255,.13)');
      g.addColorStop(1,'rgba(255,255,255,0)');
      c.fillStyle=g;c.fillRect(0,0,n,n);
    });
  }
  // Baked silk-screen markings and directional felt fibres. Use an isolated
  // PRNG so visual noise can never influence the deal.
  function baize(count) {
    if (clothCache.has(count)) return clothCache.get(count);
    const map=texture(2048,(c,n) => {
      const r=n*.25;
      c.translate(n/2,n*.28);
      const light=c.createRadialGradient(-r*.09,-r*.06,20,0,.55*r,r*1.62);
      for (const [d,col] of [[0,'#247f69'],[.34,'#196952'],[.65,'#105844'],[.86,'#083d33'],[1,'#062a24']]) light.addColorStop(d,col);
      c.fillStyle=light;c.fillRect(-n/2,-n*.28,n,n);
      function ring(rad,w,color) {
        c.strokeStyle=color;c.lineWidth=w;
        c.beginPath();c.arc(0,0,r*rad,0,tau);c.stroke();
      }
      c.save();
      c.scale(1,1.25);
      ring(.704,3,'#d9c57d73');ring(.695,1,'#f8e5a463');
      ring(.307,2,'#fff4be20');ring(.298,7,'#fff4be15');
      c.fillStyle='#ffe3a83b';
      for(let i=0;i<120;i++){
        c.rotate(tau/120);
        c.fillRect(-1.5,.71*r,3,i%10===9?16:5);
        if(i%10===9) {
          c.beginPath();c.moveTo(-9,.75*r);c.lineTo(0,.733*r);
          c.lineTo(9,.75*r);c.lineTo(0,.767*r);c.fill();
        }
      }
      c.restore();
      c.save();c.scale(.67,.67);
      c.fillStyle='#efe3a615';
      c.beginPath();c.moveTo(0,-165);c.bezierCurveTo(-59,-85,-155,-40,-155,23);
      c.bezierCurveTo(-155,114,-53,122,-17,72);c.quadraticCurveTo(-24,132,-68,150);
      c.lineTo(68,150);c.quadraticCurveTo(24,132,17,72);
      c.bezierCurveTo(53,122,155,114,155,23);c.bezierCurveTo(155,-40,59,-85,0,-165);
      c.fill();c.restore();
      c.font='bold 22px Georgia';c.textAlign='center';c.fillStyle='#ffe7b524';
      c.fillText('O N E H A N D S',0,-r*.09);
      const pixels=c.getImageData(0,0,n,n);
      let seed=721083;
      const noise=() => ((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296;
      for(let i=0;i<pixels.data.length;i+=4) {
        const v=(noise()+noise()-1)*26;
        for(let j=0;j<3;j++) pixels.data[i+j]+=v;
      }
      c.putImageData(pixels,0,0);
    });
    map.wrapS=map.wrapT=THREE.MirroredRepeatWrapping;
    clothCache.set(count,map);
    if (clothCache.size>2) clothCache.delete(clothCache.keys().next().value);
    return map;
  }

  function build(root,seatRadius,seats,edgeZ) {
    const T=THREE;
    const mesh=(shape,material,x=0,y=0,z=0) => {
      const m=new T.Mesh(shape,material);
      m.position.set(x,y,z);
      root.add(m);
      return m;
    };
    const gloss=(color,specular=0xd5985c,shininess=34) => new T.MeshPhongMaterial({color,specular,shininess});
    const flat=(color,options={}) => new T.MeshBasicMaterial({color,...options});
    const rim=gloss(0x492615,0x814821,27);
    const hide=gloss(0x3d1d12,0x6c3727,18);
    const gold=gloss(0xe3aa54,0xffe7b4,58);
    const brassy=flat(0xbf8e4a);
    const nearBlack=flat(0x09171a);
    const glow=lightFalloff();
    const depthWrite=false;
    const occlusion=flat(0x020908,{map:glow,transparent:true,depthWrite,opacity:.93});
    const plane=new T.PlaneGeometry(1,1);
    function shadow(x,z,w,h,angle=0) {
      const m=mesh(plane,occlusion,x,.002,z);
      m.rotation.order='YXZ';m.rotation.x=-Math.PI/2;m.rotation.y=angle;
      m.scale.set(w,h,1);
    }

    const radius=seatRadius-.25;
    const mat=flat(0xffffff,{map:baize(seats.length)});
    const surface=mesh(new T.CircleGeometry(radius,160),mat);
    surface.rotation.x=-Math.PI/2;
    // A racetrack with a circular far end, two straight flanks and a second
    // semicircle at the near end. Parameterise every rail by the same centre
    // line, so that even the leather piping has a constant cross-section.
    const run=edgeZ-radius;
    const railRadius=radius+.041;
    const railTop=.025;
    function seatRail(yaw) {
      // An actor faces the origin. Intersect that axis with the circular far
      // rail, a straight flank, or the circular near rail as appropriate.
      const x=-Math.sin(yaw),z=-Math.cos(yaw);
      const flank=railRadius/Math.abs(x);
      const distance=z<=0 ? railRadius : flank*z<=run ? flank :
        run*z+Math.sqrt(railRadius*railRadius-run*run*x*x);
      return {x:x*distance,y:railTop,z:z*distance};
    }
    function apron(x,z) {
      if (z<=0) return [x,z];
      const r=Math.hypot(x,z);
      const along=Math.atan2(z,Math.abs(x))*(radius+run*2/Math.PI);
      if (along<run) return [Math.sign(x)*r,along];
      const angle=(along-run)/radius;
      return [Math.sign(x)*Math.cos(angle)*r,run+Math.sin(angle)*r];
    }
    function extend(g) {
      const a=g.attributes.position;
      for (let i=0;i<a.count;i++) {
        const [x,z]=apron(a.getX(i),a.getZ(i));
        a.setXYZ(i,x,a.getY(i),z);
      }
      g.computeVertexNormals();
      return g;
    }
    surface.geometry.rotateX(-Math.PI/2);
    surface.rotation.x=0;
    extend(surface.geometry);
    // Planar coordinates keep the weave, lettering and betting line intact
    // over the straight sides as well as both rounded ends.
    const cloth=surface.geometry.attributes;
    for (let i=0;i<cloth.position.count;i++) {
      cloth.uv.setXY(i,.5+.25*cloth.position.getX(i)/radius,.72-.25*cloth.position.getZ(i)/radius);
    }
    const strip=(points,m) => mesh(extend(new T.LatheGeometry(points.map(([d,y])=>new T.Vector2(radius+d,y)),160)),m);
    strip([[0,-.05],[0,.002],[.01,.015],[.022,.021],[.058,.024],[.073,.019],[.082,.009],[.089,-.017],[.089,-.09],[0,-.10]],hide);
    strip([[.082,.01],[.092,.009],[.099,0],[.101,-.09],[.093,-.101]],rim);
    for (const [d,h,w] of [[.005,.009,.004],[.077,.017,.0035],[.097,-.009,.004]]) {
      mesh(extend(new T.TorusGeometry(radius+d,w,6,160).rotateX(Math.PI/2)),gold,0,h,0);
    }
    const diamonds=new T.InstancedMesh(new T.BoxGeometry(.021,.002,.021),gold,40);
    const matrix=new T.Matrix4(),p=new T.Vector3();
    for(let i=0;i<40;i++) {
      const a=i*tau/40;
      const [x,z]=apron(Math.sin(a)*railRadius,Math.cos(a)*railRadius);
      matrix.makeRotationY(a+Math.PI/4).setPosition(p.set(x,railTop,z));
      diamonds.setMatrixAt(i,matrix);
    }
    root.add(diamonds);
    for(const seat of seats) {
      const f=seat.yaw;
      const d=seatRadius-.35;
      shadow(-Math.sin(f)*d,-Math.cos(f)*d,.73,.46,f);
      shadow(-Math.sin(f)*d,-Math.cos(f)*d,.49,.24,f);
    }

    // Panorama is wrapped on the far side of the three-dimensional room.
    // Columns and the pool of light from each pendant are nearer than the glass.
    const viewMaterial=flat(0xf5d7b3,{side:T.DoubleSide});
    const angle=Math.PI*.89;
    const windowWall=new T.CylinderGeometry(5.3,5.3,4.5,96,1,true,Math.PI-angle/2,angle);
    const uv=windowWall.getAttribute('uv');
    for (let i=0;i<uv.count;i++) uv.setX(i,1-uv.getX(i));
    const backdrop=mesh(windowWall,viewMaterial,0,.21,0);
    const url='preview/trainer/brand/salon.webp';
    const local=location.protocol==='file:' && !url.startsWith('data:');
    const backdropMap=local?null:new T.TextureLoader().load(url);
    if (backdropMap) {
      backdropMap.colorSpace=T.SRGBColorSpace;
      viewMaterial.map=backdropMap;
    } else backdrop.visible=false;
    // Brass wainscot rails and pleated insets continue around the side walls.
    // The panorama seams disappear behind the fluted corner pillars.
    const trim=texture(256,(c,n) => {
      const fade=c.createLinearGradient(0,0,n,0);
      for (let i=0;i<=8;i++) {
        const x=i/8;
        fade.addColorStop(x,i%2?'#34221c':'#121419');
      }
      c.fillStyle=fade;c.fillRect(0,0,n,n);
      c.strokeStyle='#a67941';c.lineWidth=2;
      c.strokeRect(16,24,n-32,n-48);c.strokeRect(22,30,n-44,n-60);
      c.fillStyle='#9a5f2f';c.save();c.translate(n/2,n/2);c.rotate(Math.PI/4);
      c.fillRect(-8,-8,16,16);c.restore();
      const shade=c.createLinearGradient(0,0,0,n);
      shade.addColorStop(0,'#06070645');shade.addColorStop(1,'#04070ad0');
      c.fillStyle=shade;c.fillRect(0,0,n,n);
    });
    trim.wrapS=T.RepeatWrapping;trim.repeat.x=29;
    const panel=flat(0xffffff,{map:trim,side:T.BackSide});
    mesh(new T.CylinderGeometry(4.7,4.7,1.5,96,1,true),panel,0,-1.20,0);
    for(const y of [-.43,-.5]) {
      const lip=mesh(new T.TorusGeometry(4.7,.016,5,96),brassy,0,y,0);
      lip.rotation.x=Math.PI/2;
    }
    const back=mesh(new T.CylinderGeometry(5.4,5.4,10,48,1,true),nearBlack);
    nearBlack.side=T.DoubleSide;
    if (local) back.visible=false;
    const ceiling=mesh(new T.CylinderGeometry(5.21,5.21,1.36,96,1,true),panel,0,2.92,0);
    ceiling.rotation.y=.3;
    const floor=mesh(new T.CircleGeometry(5,64),flat(0x120e13),0,-.69,0);
    floor.rotation.x=-Math.PI/2;
    const soft=flat(0xffa03d,{map:glow,side:T.DoubleSide,transparent:true,blending:T.AdditiveBlending,depthWrite,opacity:.42});
    for(const k of [-1,1]) {
      const a=k*1.21,x=3.05*Math.sin(a),z=-3.05*Math.cos(a);
      mesh(new T.CylinderGeometry(.012,.012,1.48,8),brassy,x,2.25,z);
      mesh(new T.LatheGeometry([[.02,-.24],[.095,-.22],[.2,.038],[.162,.12],[.076,.148],[.061,.21]].map(v=>new T.Vector2(...v)),8),
        flat(0xffce80,{side:T.DoubleSide}),x,1.33,z);
      mesh(new T.CylinderGeometry(.165,.186,.045,8),gold,x,1.425,z);
      mesh(new T.CylinderGeometry(.1,.066,.05,8),gold,x,1.098,z);
      const halo=mesh(plane,soft,x,1.26,z+.14);halo.scale.set(1.65,1.88,1);halo.rotation.y=-a*.65;
      for (const s of [.57,1.38,1.58,1.78]) {
        const dir=k*s;
        const loc=[Math.sin(dir)*4.6,.60,-Math.cos(dir)*4.6];
        const col=mesh(new T.BoxGeometry(.14,4,.2),nearBlack,...loc);col.rotation.y=-dir;
        const line=mesh(new T.BoxGeometry(.02,4,.22),brassy,...loc);line.rotation.y=-dir;
      }
    }
    const hemi=new T.HemisphereLight(0xffecd5,0x8d735e,1.23);
    const key=new T.DirectionalLight(0xffe5c2,2.1);
    key.position.set(3,5,3);
    const edge=new T.DirectionalLight(0xffb35c,2.95);
    edge.position.set(-2,3,-4);
    const fill=new T.DirectionalLight(0x87c8df,.94);
    fill.position.set(-3,1,1);
    root.add(hemi,key,edge,fill);
    const spot=new T.PointLight(0xffd08b,0,2.2,2);
    root.add(spot);
    return {spot,backdropMap,local,seatRail};
  }

  globalThis.SalonModel=Object.freeze({build});
})();
