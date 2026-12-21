// The Night Club cast. Coordinates in this file are millimetres; the exported
// pivots use metres, +Y up, +Z forward. All hard surfaces are actual geometry.
(() => {
  'use strict';

  const T = window.THREE;
  const { sin, cos, PI } = Math;
  const ink = 0x15121c, brass = 0xf3b34f, ivory = 0xffe3b2;
  const sides = [-1, 1];
  const library = new Map();
  const colors = new Map();
  function tint(value) {
    if (!colors.has(value)) colors.set(value, new T.Color(value));
    return colors.get(value);
  }

  // A shared set of lighting responses. Markings, fur, feathers, etc. use
  // vertex pigments instead of an individual material or texture per mark.
  const materials = {
    fur: new T.MeshPhongMaterial({vertexColors:true, specular:0x211d1a, shininess:15}),
    enamel: new T.MeshPhongMaterial({vertexColors:true, specular:0x665042, shininess:48}),
    gold: new T.MeshPhongMaterial({vertexColors:true, specular:0xffdf9a, shininess:36}),
    light: new T.MeshBasicMaterial({vertexColors:true})
  };

  // Merge each rigid part by finish. Seats share geometry but not transforms.
  class Sculpture {
    batches = {};
    add(geometry, color, finish = 'fur', bevel = .27) {
      const batch = this.batches[finish] ??= {positions:[], normals:[], colors:[]};
      const pos = geometry.attributes.position;
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const normals = geometry.attributes.normal;
      const idx = geometry.index?.array;
      const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
      const flat = new T.Vector3(), n = new T.Vector3();
      const count = idx ? idx.length : pos.count;
      for (let i = 0; i < count; i += 3) {
        a.fromBufferAttribute(pos, idx?.[i] ?? i);
        b.fromBufferAttribute(pos, idx?.[i+1] ?? i+1);
        c.fromBufferAttribute(pos, idx?.[i+2] ?? i+2);
        flat.crossVectors(b.sub(a), c.sub(a));
        if (flat.lengthSq() < 1e-8) continue;
        flat.normalize();
        for (let k = i; k < i + 3; k++) {
          const j = idx?.[k] ?? k;
          n.fromBufferAttribute(normals,j).lerp(flat,bevel).normalize();
          const col = tint(typeof color === 'function' ? color(j) : color);
          batch.positions.push(pos.getX(j)/1000,pos.getY(j)/1000,pos.getZ(j)/1000);
          batch.normals.push(n.x,n.y,n.z);
          batch.colors.push(col.r,col.g,col.b);
        }
      }
    }

    // Sweep elliptical sections, from chin to crown. Each station is
    // [height, half width, depth radius, centre z, centre x, pigment].
    loft(rows, color, count = 16, finish = 'fur', bevel = .36) {
      const points = [], indices = [];
      for (const [y,w,d,z=0,x=0] of rows) {
        for (let i = 0; i < count; ++i) {
          const a = i*2*PI/count;
          points.push(x+w*sin(a), y, z+d*cos(a));
        }
      }
      for (let row=0;row<rows.length-1;row++) {
        for (let i=0;i<count;i++) {
          const p = row*count+i, q = row*count+(i+1)%count;
          indices.push(p,q,p+count,q,q+count,p+count);
        }
      }
      const end = (rows.length-1)*count;
      for (let i=1;i<count-1;i++) indices.push(0,i+1,i,end,end+i,end+i+1);
      const g = new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(points,3));
      g.setIndex(indices);
      this.add(g, i => rows[Math.floor(i/count)][5] ?? color, finish, bevel);
    }

    oval(color, x,y,z, w,h,d, angle=0, yaw=0, finish='fur', segments=12) {
      const g = new T.SphereGeometry(1, segments, Math.max(5,segments/2));
      g.scale(w,h,d).rotateZ(angle).rotateY(yaw).translate(x,y,z);
      this.add(g,color,finish,finish === 'fur' ? .24 : .08);
    }

    // Tapered sculpting stroke. Control points include a radius. The local
    // normal follows the curve, so it works for antlers and fine whiskers.
    stroke(color, points, finish='fur', sides=7, divisions=points.length-1) {
      const curve = new T.CatmullRomCurve3(points.map(([x,y,z]) => new T.Vector3(x,y,z)));
      const geometry = new T.TubeGeometry(curve,divisions,1,sides,false);
      const pos = geometry.attributes.position;
      for (let step=0;step<=divisions;step++) {
        const t = curve.getUtoTmapping(step/divisions)*(points.length-1);
        const index = Math.min(points.length-2, Math.floor(t));
        const r = T.MathUtils.lerp(points[index][3],points[index+1][3],t-index);
        const center = curve.getPointAt(step/divisions);
        for (let i=0;i<=sides;i++) {
          const k = (sides+1)*step+i;
          pos.setXYZ(k,center.x+(pos.getX(k)-center.x)*r,
            center.y+(pos.getY(k)-center.y)*r, center.z+(pos.getZ(k)-center.z)*r);
        }
      }
      this.add(geometry,color,finish,.34);
    }

    ring(color,x,y,z,r,tube,rx=0,ry=0,rz=0,stretch=1) {
      const g = new T.TorusGeometry(r,tube,6,24);
      g.scale(1,stretch,1).rotateZ(rz).rotateX(rx).rotateY(ry).translate(x,y,z);
      this.add(g,color,'gold',.15);
    }

    finish(parent, origin) {
      for (const [type,data] of Object.entries(this.batches)) {
        const g = new T.BufferGeometry();
        for (const [name,values] of [['position',data.positions],['normal',data.normals],['color',data.colors]]) {
          g.setAttribute(name,new T.Float32BufferAttribute(values,3));
        }
        const mesh = new T.Mesh(g,materials[type]);
        if (origin) mesh.position.copy(origin).multiplyScalar(-1);
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
      }
    }
  }

  const coats = {
    // base, shadow, highlight, cheek, iris
    panther:[0x302d3d,0x13121f,0x504e63,0x504954,0xffad28],
    ram:[0xb47d58,0x774329,0xdba774,0xffdfaa,0xeaa650],
    owl:[0x827774,0x453839,0xb1a9a0,0xffe6b9,0xff940e],
    crane:[0xf9edcf,0x27212b,0xffffff,0xf8e3bc,0xe53513],
    fox:[0xe05018,0x9c3014,0xff8731,0xffe8c4,0xedbd52],
    wolf:[0x77737a,0x494756,0xa8a5a4,0xffeac8,0xa8d6db],
    leopard:[0xefddc0,0xbca890,0xffedcf,0xfff6df,0x77c891],
    bear:[0x854522,0x442019,0xac6634,0xd99b61,0xffaf45],
    deer:[0xa55e34,0x572d20,0xd49454,0xffdea9,0xe59a42],
    rabbit:[0xf9e5c9,0xc79e86,0xfff0d8,0xfff2de,0xb55c38],
    raven:[0x302b42,0x181622,0x595570,0x484866,0xffd050],
    tiger:[0xf07b1d,0xb54514,0xffae41,0xffebbc,0xffae22]
  };

  // Rebase a sculpture around a joint while keeping the original model space.
  function joint(head, model, name, x,y,z) {
    const pivot = new T.Group();
    pivot.name = name;
    pivot.position.set(x/1000,y/1000,z/1000);
    model.finish(pivot,pivot.position);
    head.add(pivot);
    return pivot;
  }

  // Keep the original jewellery on its own joint so one instance can wear
  // a different outfit without changing the cached head or its siblings.
  function headpiece(parent, model, origin) {
    const piece = new T.Group();
    piece.name = 'Headpiece';
    model.finish(piece,origin);
    parent.add(piece);
  }

  const sideName = (s,name) => (s===1?'right-':'left-')+name;

  // Eye whites, pupils and the dark outline share the same lid angle.
  function lens(model, color, w,h,z, finish='fur') {
    const points=[], indices=[];
    for (let i=0;i<=12;i++) {
      const u=i/6-1;
      const height=Math.max(.001,1-u*u);
      for (let j=0;j<5;j++) {
        const v=j/2-1;
        points.push(u*w,(v*height-.12*u*u)*h,z+4*height*(1-v*v));
        if (i<12 && j<4) {
          const p=i*5+j;
          indices.push(p,p+5,p+1,p+1,p+5,p+6);
        }
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points,3));
    g.setIndex(indices);
    model.add(g,color,finish,.1);
  }

  function eyes(head, id, options) {
    const {x,y,z,w,h,tilt=.24,yaw=.32} = options;
    const [,,,,iris] = coats[id];
    const round = id==='owl';
    const sclera = id==='owl' ? iris : id==='rabbit' ? 0xffdeac : 0xffda99;
    for (const s of sides) {
      const lid = new T.Group(), pupil = new T.Group(), white = new T.Group();
      lid.name = sideName(s,'lid');
      lid.position.set(s*x/1000,y/1000,z/1000);
      lid.rotation.order = 'YXZ';
      lid.rotation.y = s*yaw;
      lid.rotation.z = s*tilt;
      const outline = new Sculpture(), mask = new Sculpture(), eye = new Sculpture();
      const r = h*.92;
      outline.oval(ink,0,0,-9,w+6,h+7,10,0,0,'fur',16);
      if (round) {
        mask.oval(sclera,0,0,1,w,h,4,0,0,'fur',16);
      } else {
        lens(outline,ink,w+11,h+7,0);
        lens(mask,sclera,w,h,2,'light');
      }
      pupil.name = sideName(s,'eye');
      white.name = sideName(s,'white');
      const u = -s*r*.27;
      eye.oval(ink,u,0,6.4,r+1,r+1,1,0,0,'light',14);
      eye.oval(iris,u,0,7,r,r,1,0,0,'light',16);
      eye.oval(0x100e13,u,0,8,r*.68,r*.91,1,0,0,'light',12);
      eye.oval(0xfffad9,u-r*.38,r*.37,9,r*.24,r*.24,1,0,0,'light',9);
      outline.finish(lid);
      mask.finish(white);
      eye.finish(pupil);
      white.add(pupil);
      lid.add(white);
      head.add(lid);
    }
  }

  // The tufts are convex, swept solids instead of double-sided planes.
  function tuft(b,s,color,x,y,z,length,drop,width,depth) {
    b.loft([[y-drop-1,1,1,z-6,s*(x+length)],
      [y-drop*.49,width*.52,depth*.64,z+3,s*(x+length*.58)],
      [y,width,depth,z,s*x],[y+width*.93,6,5,z-9,s*(x-9)]],color,7);
  }

  function ears(head,id) {
    const [base,shadow,highlight,cheek] = coats[id];
    for (const s of sides) {
      const b = new Sculpture();
      if (id==='rabbit') {
        b.loft([[71,20,20,-12,52*s],[131,35,28,-26,69*s],
          [211,48,24,-50,98*s],[274,40,20,-62,122*s],[303,24,13,-65,132*s],
          [314,7,5,-65,134*s]],base,12);
        b.loft([[106,2,2,5,62*s],[189,29,10,-16,92*s,0xd37565],
          [255,26,9,-36,116*s],[293,5,5,-45,130*s]],0xf6aa94,10);
      } else if (id==='ram' || id==='deer') {
        b.oval(base,148*s,49,-1,72,36,23,s*.42,s*.23);
        b.oval(shadow,151*s,51,10,56,21,13,s*.42,s*.23);
        b.oval(cheek,154*s,42,21,45,7,7,s*.42,s*.23);
      } else if (['tiger','leopard','bear'].includes(id)) {
        const u = id==='bear' ? 63 : 47;
        b.oval(id==='tiger'?ink:base,s*119,109,-22,u,u*.94,32,s*.6,s*.47);
        b.oval(id==='leopard'?ink:shadow,s*120,110,2,u*.73,u*.73,19,s*.6,s*.47);
        b.oval(id==='tiger'?ivory:highlight,s*126,129,10,u*.53,9,9,-s*.36,s*.47);
      } else {
        const cat = id==='panther', h = cat?162:id==='fox'?230:194;
        const center = cat ? 145 : id==='fox' ? 122 : 147;
        const color = cat ? base : ink;
        b.loft([[39,43,32,-23,s*85],[90,60,36,-27,s*103],
          [h-57,46,31,-33,s*116],[h-13,19,16,-33,s*center],[h,3,3,-33,s*(center+7)]],color,10);
        b.loft([[66,26,12,6,s*88],[95,44,15,4,s*107],
          [h-47,28,10,-9,s*117],[h-16,3,3,-15,s*center]],cat?0x645060:cheek,8);
        b.loft([[78,27,10,15,s*100],[h-56,17,7,3,s*116],[h-28,1,1,-7,s*center]],
          cat?0x342637:shadow,8);
      }
      const low = id==='ram' || id==='deer';
      const ear = joint(head,b,sideName(s,'ear'),s*(low?93:80),low?29:80,-12);
      if (id==='leopard' && s===1) {
        const cuffs = new Sculpture();
        cuffs.ring(brass,156,98,14,30,6,0,.65,.2,.87);
        cuffs.ring(brass,168,110,7,23,5,0,.65,.2,.87);
        headpiece(ear,cuffs,ear.position);
      }
    }
  }

  function mammal(head,b,id) {
    const [base,shadow,highlight,cheek] = coats[id];
    const hare = id==='rabbit', bear = id==='bear', feline = ['panther','leopard','tiger'].includes(id);
    const dog = id==='fox' || id==='wolf', hoof = id==='ram' || id==='deer';
    const broad = bear || id==='tiger', w = bear ? 175 : hoof ? 126 : hare ? 132 : id==='fox' ? 135 : 150;
    const tip = dog ? 212 : hoof ? 214 : bear ? 190 : hare ? 161 : 176;
    const ny = hoof ? -61 : dog ? -53 : hare ? -32 : -33;
    ears(head,id);

    b.loft([[-150,53,50,32,0,shadow],[-129,w*.60,111,31,0,shadow],
      [-82,w*.87,135,10],[-32,w,150,-7],[25,w*.98,147,-5],
      [81,w*.89,125,-7],[119,w*.68,106,-15,0,highlight],
      [142,w*.39,63,-20],[150,12,14,-20]],base,20);
    for (const s of sides) {
      if (dog || broad) {
        const color = dog ? cheek : base;
        tuft(b,s,shadow,w*.78,-20,0,53,58,48,78);
        tuft(b,s,color,w*.73,-42,23,56,68,51,67);
        tuft(b,s,dog ? 0xceb398:shadow,w*.62,-70,5,45,62,51,54);
        tuft(b,s,dog ? base:highlight,w*.84,9,13,47,43,32,58);
      }
      // Malar plane and eyebrow ridge.
      if (!hoof && !bear) {
        const color = dog || (feline && id!=='panther') ? cheek:base;
        b.loft([[-110,15,22,95,s*44,shadow],
          [-79,w*.42,54,98,s*w*.43],
          [-46,w*.49,53,95,s*w*.51],
          [-18,w*.43,42,89,s*w*.55],
          [2,w*.24,25,70,s*w*.58]],color,11);
      }
      const ex = hoof ? 70 : hare ? 63 : bear ? 73 : 64;
      const ey = hare ? 15 : hoof ? 28 : bear ? 20 : 17;
      const ez = hoof ? 117 : hare ? 126 : 133;
      const tilt = bear ? -.10 : hare ? -.12 : dog ? .27 : hoof ? .11 : .25;
      const ew = hoof ? 34 : hare ? 30 : bear ? 32 : 39;
      const eh = hare ? 19 : hoof ? 12 : bear ? 12 : id==='fox' ? 11 : 15;
      const yaw = hoof ? .53 : hare ? .47 : .4;
      if (s===1) eyes(head,id,{x:ex,y:ey,z:ez,w:ew,h:eh,tilt,yaw});
      const arch = new Sculpture();
      if (hare) {
        arch.stroke(0x643326,[[s*36,46,133,1.8],[s*62,52,119,5.7],[s*93,46,90,1.5]],'fur',6,8);
      } else if (bear) {
        arch.oval(0xd89b62,s*79,60,107,29,9,13,-s*.17,s*.46);
      } else {
        const brow = feline && id!=='panther' ? cheek : highlight;
        arch.oval(brow,s*ex,ey+eh+14,ez-15,ew+18,14,18,tilt*s,yaw*s);
        arch.stroke(ink,[[s*(ex-ew-4),ey+eh-7,ez+15,1.1],[s*(ex-7),ey+eh+6,ez+6,5.7],
          [s*(ex+ew-14),ey+eh+10,ez-8,6.7],[s*(ex+ew+20),ey+eh+24,ez-39,1.5]],'fur',7,8);
      }
      joint(head,arch,sideName(s,'brow'),s*ex,ey+eh+12,ez-9);
      if (dog || hoof) {
        b.oval(id==='fox'?shadow:cheek,s*68,74,hoof?96:102,24,7,10,s*.28,s*.63);
        b.stroke(shadow,[[s*37,6,132,4],[s*54,-14,137,8],[s*91,-36,120,1]]);
      }
    }

    // Lower jaw, nasal bridge, two rounded whisker pads and the nose leather.
    const mw = bear ? 84 : hare ? 57 : hoof ? 56 : dog ? 55 : 70;
    const chin = ny-(bear?98:81);
    const lip = ny-(bear?51:42);
    const jaw = new Sculpture(), mouth = new Sculpture();
    jaw.loft([[chin-8,26,46,tip-103],[chin+1,mw*.79,77,tip-85],
      [lip-10,mw*1.04,88,tip-85],[lip-4,mw,88,tip-85]],cheek,14);
    jaw.oval(0xbc5352,0,lip-3,tip-22,mw*.54,9,24);
    joint(head,jaw,'jaw',0,lip+6,tip-95);
    mouth.loft([[lip-12,mw*.71,70,tip-80],[lip-5,mw*.87,78,tip-79,0,0x481f25],
      [lip+2,mw*.98,81,tip-76],[lip+10,mw*.8,74,tip-77]],ink,16);
    joint(head,mouth,'mouth',0,lip+6,tip-95);
    const bridge = feline || hare ? 15 : 38;
    b.loft([[ny-34,mw,76,tip-77],[ny-6,mw*.95,76,tip-74,0,highlight],
      [ny+16,mw*.68,62,tip-66],[15,30,bridge,124],[57,20,14,112],[74,8,8,100]],base,12);

    for (const s of sides) {
      const pad = new Sculpture();
      pad.oval(cheek,s*mw*.43,lip+19,tip-51,mw*.76,28,65,s*.17,s*.24);
      pad.stroke(ink,[[0,lip+1,tip+8,2],[s*mw*.52,lip-2,tip+8,3.6],
        [s*mw*.94,lip+3,tip-3,3.9],[s*mw*1.14,lip+11,tip-28,1.5]],'fur',7,10);
      if (dog || feline) {
        for (let i=0;i<3;i++) {
          const offset = i*7;
          pad.oval(shadow,s*(mw*.75+offset),ny-28+i*5,tip+2-i*4,2.8,2.2,2.5,0,0,'fur',6);
          pad.stroke(id==='panther'?0xc9b087:0x704635,[[s*(mw*.79+offset),ny-29+i*5,tip+5-i*5,1.2],
            [s*(mw+40),ny-31+offset,tip+6,1.1],[s*(mw+75+i*8),ny-49+i*13,tip-28,.2]],'fur',4,4);
        }
      }
      joint(head,pad,sideName(s,'cheek'),0,lip,tip+8);
    }

    const nose = hare ? 0xcc746c : id==='leopard' || id==='tiger' ? 0x773533 : 0x21191d;
    const nw = bear||hoof ? 42 : hare ? 20 : 31;
    b.loft([[ny-25,4,6,tip+8],[ny-17,nw*.68,14,tip+9],
      [ny-4,nw,24,tip+2],[ny+9,nw*.92,18,tip-1],[ny+15,nw*.52,10,tip-9]],nose,10,'enamel');
    for (const s of sides) b.oval(0x110f18,s*nw*.54,ny-5,tip+21,nw*.23,4,4,s*.38,s*.31);
    b.stroke(ink,[[0,ny-21,tip+13,3],[0,ny-37,tip+6,2],[0,lip,tip+8,1.5]]);
    if (hare) for (const s of sides) {
      b.loft([[lip-19,6,4,tip+9,s*8],[lip-15,8,5,tip+9,s*9],[lip+1,8,5,tip+8,s*9]],0xfffcef,8);
    }
    if (dog || id==='deer' || id==='ram' || id==='panther') crest(b,id);
    if (id==='panther') glasses(b);
    if (id==='ram' || id==='deer') horns(b,id);
    if (id==='tiger' || id==='leopard') markings(b,id);
  }

  function crest(b,id) {
    const [,shadow,highlight,cheek] = coats[id];
    if (id==='fox' || id==='wolf') {
      const wolf = id==='wolf';
      for (const s of sides) {
        b.stroke(wolf ? shadow : highlight,[[s*8,52,136,1],[s*22,88,118,10],[s*52,117,77,16],[s*91,135,36,1]],'fur',8,10);
        b.stroke(wolf ? highlight : shadow,[[s*46,86,107,1],[s*61,102,91,7],[s*76,120,61,1]],'fur',6,8);
        tuft(b,s,cheek,115,-20,67,wolf?66:70,23,30,43);
        tuft(b,s,cheek,109,-46,53,wolf?67:61,40,42,37);
      }
      b.loft([[48,1,2,143],[94,27,28,94],[120,47,38,60],[147,27,28,22,14],
        [162,1,1,6,34]],wolf ? 0x43434e:0xf87324,8);
      if (wolf) {
        for (const s of sides) {
          tuft(b,s,shadow,113,33,24,52,22,31,58);
          tuft(b,s,shadow,100,-20,-54,54,91,48,52);
        }
      }
    } else if (id==='deer') {
      b.loft([[29,2,2,141],[79,17,13,115],[125,5,7,81]],cheek,7);
      for (const s of sides) {
        for (const [x,y,z] of [[41,86,104],[59,101,90],[29,114,93]]) {
          b.oval(cheek,s*x,y,z-5,5,7,11,s*.15,0,'fur',7);
        }
      }
    } else if (id==='ram') {
      b.loft([[18,2,2,145],[68,29,19,116],[108,48,23,83],
        [134,28,18,63],[147,3,3,31]],highlight,10);
      for (const s of sides) {
        b.oval(0xe7bf8a,s*44,106,73,19,42,16,s*.6,s*.16);
      }
    } else {
      for (const s of sides) {
        b.stroke(shadow,[[s*10,59,133,1],[s*38,95,104,9],[s*95,112,51,1]],'fur',8,8);
        b.stroke(highlight,[[s*40,87,112,1],[s*71,89,100,4],[s*102,79,76,1]],'fur',5,6);
      }
    }
  }

  function glasses(b) {
    for (const s of sides) {
      b.ring(brass,s*72,-31,172,45,3.5,0,s*.34,s*.07,.89);
      b.oval(0x9b0919,s*72,-31,172,43,39,6,s*.07,s*.34,'enamel',24);
      b.stroke(0xef3430,[[s*42,-44,190,1],[s*72,-30,179,2],[s*96,-19,170,1]],'light',4);
      b.stroke(brass,[[s*115,-29,158,3.5],[s*141,5,84,3.5],[s*139,33,-15,3]],'gold',6,6);
      b.oval(brass,s*117,-29,156,8,5,6,0,0,'gold',8);
    }
    b.stroke(brass,[[-30,-15,186,3],[0,-7,193,3],[30,-15,186,3]],'gold',7,6);
  }

  function horns(b,id) {
    for (const s of sides) {
      if (id==='deer') {
        const wood = 0x60351d;
        const branch = (...p) => b.stroke(wood,p.map(([x,y,z,r]) => [s*x,y,z,r]),'fur',7,p.length*2);
        branch([65,99,-18,23],[103,153,-21,20],[193,180,-28,16],[226,223,-18,10],[229,276,14,1]);
        branch([117,157,-26,16],[151,208,-29,12],[144,248,9,8],[125,282,48,1]);
        branch([196,184,-26,12],[186,223,-20,9],[192,269,19,1]);
        branch([92,140,-19,15],[75,186,6,11],[50,213,53,1]);
        b.stroke(0xcb8c47,[[s*80,114,-1,3],[s*116,166,-3,4],[s*181,177,-12,1]]);
      } else {
        const points = [];
        for (let i=0;i<=28;i++) {
          const t=i/28, a=PI*(-.7+t*1.97);
          const r = 103-54*t*t;
          const x = 151+r*sin(a);
          points.push([s*x,14+r*cos(a),-22+t*93,46*(1-t*t)+2]);
        }
        b.stroke(0xd5964b,points,'fur',12);
        for (let i=3;i<27;i+=2) {
          const [x,y,z,r] = points[i];
          const next=points[i+1];
          b.stroke(0x7f4529,[[x,y,z,r+1],[x+(next[0]-x)*.25,y+(next[1]-y)*.25,z+1,r+1.4]],'fur',10);
        }
      }
    }
  }

  function markings(b,id) {
    for (const s of sides) {
      if (id==='tiger') {
        b.stroke(ink,[[s*27,61,134,1],[s*76,71,114,11],[s*115,81,69,8],[s*129,97,13,1]]);
        b.stroke(ink,[[s*14,90,114,1],[s*44,103,103,9],[s*89,111,62,1]]);
        b.stroke(ink,[[s*34,5,135,3],[s*54,-29,142,7],[s*85,-51,130,1]]);
        for (let i=0;i<3;i++) {
          b.stroke(ink,[[s*(79+i*6),-18-i*25,129-i*4,1],[s*(139-i*8),8-i*28,99-i*5,12],
            [s*160,29-i*28,23,8],[s*124,24-i*29,-75,1]],'fur',7,8);
        }
      } else {
        for (const [x,y,z,r] of [[27,77,117,8],[64,94,102,10],[95,76,84,9],[101,49,103,8],
          [107,6,112,7],[127,18,76,10],[73,-15,122,6],[94,-43,122,8],[115,-58,108,6],
          [116,73,54,9],[133,42,40,7],[47,127,73,9],[76,119,53,7],[20,118,90,6]]) {
          b.oval(ink,s*x,y,z,r,r*.79,r*.52,0,s*x*.007,'fur',7);
        }
      }
    }
    if (id==='tiger') b.stroke(ink,[[0,39,141,1],[0,75,123,8],[0,117,97,11],[0,149,6,2]],'fur',8,8);
  }

  function bird(head,b,id) {
    const [base,shadow,highlight,cheek] = coats[id];
    const jaw = new Sculpture(), bill = new Sculpture();
    if (id==='owl') {
      b.loft([[-157,21,36,26],[-125,89,84,13],[-76,136,114,5],
        [29,153,133,-9],[84,134,110,-8],[126,91,75,-7],[143,19,29,-4]],base,20);
      for (const s of sides) {
        for (let i=0;i<4;i++) {
          tuft(b,s,i%2===0?shadow:base,120-i*12,3-i*35,24,51-i*5,65-i*3,41,68);
          tuft(b,s,i%2===0?highlight:cheek,76-i*11,-27-i*23,81,44-i*5,53,35,49);
        }
        b.oval(shadow,s*68,4,94,79,79,38,s*.28,s*.47);
        b.oval(cheek,s*65,-1,113,70,67,30,s*.28,s*.47);
        const plume = new Sculpture(), arch = new Sculpture();
        plume.loft([[30,34,19,82,s*82],[85,48,27,47,s*107],[154,29,13,22,s*143],[198,1,1,7,s*175]],shadow,9);
        plume.stroke(cheek,[[s*112,85,78,8],[s*142,139,48,13],[s*168,199,11,1]],'fur',8,8);
        joint(head,plume,sideName(s,'ear'),s*90,62,72);
        arch.stroke(ink,[[s*5,2,161,4],[s*35,21,165,18],[s*83,59,142,21],[s*135,94,89,12],[s*149,133,54,1]],'fur',8,8);
        arch.stroke(cheek,[[s*4,8,181,2],[s*38,32,175,11],[s*85,70,150,15],[s*126,107,96,8],[s*145,140,44,1]],'fur',8,8);
        joint(head,arch,sideName(s,'brow'),s*82,65,139);
        for (let i=0;i<3;i++) b.oval(shadow,s*(16+i*14),64+i*18,119-i*9,6,13,7,s*.28,0,'fur',7);
      }
      eyes(head,id,{x:65,y:0,z:149,w:41,h:34,tilt:.27,yaw:.34});
      bill.loft([[-99,1,1,181],[-52,24,25,181],[-26,27,36,159],[5,6,8,143]],ink,8,'enamel');
      joint(head,bill,'bill',0,-22,134);
      jaw.loft([[-100,2,3,169],[-73,20,32,144],[-47,25,35,137]],0x39313a,9);
      jaw.oval(0xa34740,0,-59,151,17,7,23);
      joint(head,jaw,'jaw',0,-42,103);
      return;
    }

    const crane = id==='crane';
    b.loft([[-155,49,50,-28],[-110,77,87,-24],[-42,122,132,-14],[28,131,141,-8],
      [78,119,124,-10],[111,86,99,-13],[138,38,44,-18]],base,18);
    for (const s of sides) {
      const arch = new Sculpture(), plume = new Sculpture();
      if (crane) {
        b.stroke(ink,[[s*22,19,128,5],[s*67,18,111,19],[s*112,19,55,26],[s*98,-48,-57,24],[s*50,-130,-65,12]],'fur',8,10);
        plume.stroke(shadow,[[s*92,7,89,14],[s*110,-21,43,25],[s*66,-88,52,29],[s*35,-136,16,13]],'fur',9,8);
      } else {
        for (let i=0;i<4;i++) {
          tuft(plume,s,i%2?shadow:base,100-10*i,-i*29,0,60,80-i*5,53,78);
          tuft(plume,s,i%2?base:highlight,65-i*7,-i*19-22,70,46,67,36,43);
        }
      }
      joint(head,plume,sideName(s,'ear'),s*83,0,61);
      arch.oval(crane?ink:highlight,s*57,38,115,51,9,15,s*.38,s*.42);
      joint(head,arch,sideName(s,'brow'),s*57,38,115);
    }
    eyes(head,id,{x:62,y:16,z:123,w:31,h:15,tilt:.32,yaw:.42});
    const tip = crane ? 275 : 250;
    // Two mandibles with a dark cutting line.
    bill.loft([[-114,1,1,tip],[-61,25,52,tip-64],[-31,47,74,tip-109],[0,40,49,136],[23,13,23,118]],
      crane?0xc89c71:0x332d42,9,'enamel');
    jaw.loft([[-118,1,1,tip-2],[-79,29,60,tip-88],[-56,45,65,tip-133],[-37,39,64,tip-137]],
      crane?0x82624a:ink,9);
    jaw.oval(0xae4441,0,-52,tip-130,33,9,64);
    joint(head,jaw,'jaw',0,-42,110);
    for (const s of sides) {
      bill.stroke(ink,[[s*38,-24,128,5],[s*35,-48,181,4],[s*21,-70,tip-52,2],[0,-113,tip,1]]);
      bill.oval(ink,29*s,-11,171,4,13,6,-s*.17,s*.32);
    }
    joint(head,bill,'bill',0,-22,121);
    if (crane) {
      b.oval(0xc91513,0,104,-2,104,54,119,-.1);
      const flower = new Sculpture();
      for (let i=0;i<7;i++) {
        const a = i*2*PI/7;
        flower.oval(i%2?0xe1231a:0xa6171b,-111+sin(a)*29,73+cos(a)*29,72,20,32,16,-a,-.42);
      }
      flower.oval(brass,-115,73,89,21,21,15,0,0,'gold');
      for (const x of [-154,-171]) {
        const y = x===-154 ? -84 : -51;
        flower.stroke(brass,[[-125,77,71,3],[x,40,36,3],[x,y,32,2]],'gold');
        flower.oval(brass,x,y,33,10,10,10,0,0,'gold',8);
        flower.loft([[y-54,13,13,32,x],[y-28,10,9,32,x],[y-5,5,5,32,x]],0xe21a1d,8);
      }
      headpiece(head,flower);
    } else {
      const hat = new Sculpture();
      hat.loft([[-4,180,164,0],[1,191,173,0],[10,181,169,0],
        [15,133,127,0],[87,116,109,-8],[101,99,92,-9],
        [105,81,71,-10],[84,62,54,-12]],ivory,24);
      hat.loft([[14,137,130],[47,131,126]],ink,24);
      hat.loft([[16,139,132],[20,138,131]],brass,24,'gold');
      const crown = new T.Group();
      hat.finish(crown);
      crown.rotation.set(.08,0,-.13);
      crown.position.set(0,.074,-.02);
      head.add(crown);
    }
  }

  function sculpt(id) {
    const head = new T.Group(), b = new Sculpture();
    if (id==='crane' || id==='raven' || id==='owl') bird(head,b,id);
    else mammal(head,b,id);
    b.finish(head);
    head.name='mask-'+id;
    return head;
  }

  const {clamp, smoothstep} = T.MathUtils;
  const neutral = {};
  function create(id) {
    if (!Object.hasOwn(coats,id)) id='panther';
    if (!library.has(id)) library.set(id,sculpt(id));
    const head = library.get(id).clone();
    head.userData.fur = coats[id][0];
    // Resolve joints once per actor. Updating a pose doesn't allocate geometry
    // or touch the templates, even when two seats use the same character.
    const jaw = head.getObjectByName('jaw'), mouth = head.getObjectByName('mouth');
    const bill = head.getObjectByName('bill');
    const halves = sides.map(s => {
      const get = name => head.getObjectByName(sideName(s,name));
      const brow = get('brow'), lid = get('lid');
      return {s,lid,white:get('white'),eye:get('eye'),brow,ear:get('ear'),pad:get('cheek'),
        tilt:lid.rotation.z, origin:brow.position.clone()};
    });
    const owl = id==='owl', bird = !mouth, hare = id==='rabbit';
    // Heavy brow feathers already overlap the eyes at rest. Reserve most of
    // their travel for lifting, so a frown never hides the owl's pupils.
    const lift = owl ? .024 : hare || id==='bear' ? .018 : id==='raven' ? .009 : .014;
    const depress = owl ? .003 : hare || id==='bear' ? .018 : .007;
    const spread = owl ? .26 : bird ? .125 : hare ? .16 : .32;
    const phase = Object.keys(coats).indexOf(id)*1.371;
    head.userData.animate = (time=0,gaze=0,face=neutral) => {
      const t = time + phase;
      const {still, brow=0, asym=0, squint=0, smile=0, ear=0, lookX=0, lookY=0} = face;
      const blink = Math.max(face.blink || 0,still ? 0 : 1-smoothstep(Math.abs((t+1.23)%4.87-2.4),0,.11));
      const glance = still ? 0 : (1-gaze)*(.1*sin(t*.87)+.32*smoothstep(sin(t*.94),.83,.96));
      const dx = clamp(lookX+glance,-1,1), dy = clamp(lookY-gaze,-1,1);
      const flick = still ? 0 : Math.max(0,sin(t*1.29)) ** 22;
      const open = clamp((face.jaw || 0) + (bird ? .1*Math.max(0,smile) : 0),0,1);
      jaw.rotation.x = (owl ? .43 : bird ? .29 : .255)*open;
      if (bill) bill.rotation.x = -.14*open;
      if (mouth) {
        // Stretch the inside of the mouth behind the descending, receding lip.
        mouth.scale.y = 1 + 1.65*open;
        mouth.position.z = jaw.position.z - .007*open;
        mouth.scale.x = jaw.scale.x = 1 + .09*smile - .11*open;
      }
      for (const h of halves) {
        const {s,lid,eye,white,brow:arch,origin,ear:pinna,pad} = h;
        const skew = s*asym;
        const raise = clamp(brow+.73*skew+(bird ? smile*.23 : 0),-1,1);
        const tight = clamp(squint-.16*skew,-1,1);
        const aperture = clamp(1-tight*(tight<0 ? .29 : .52)-gaze*.16,.42,1.32);
        lid.scale.y = Math.max(owl ? .065 : .13,aperture*(1-blink));
        lid.rotation.z = h.tilt-s*.12*raise;
        white.visible = blink < .86;
        eye.position.x = dx*(owl ? .009 : .011);
        eye.position.y = dy*(owl ? .006 : .0035);
        arch.position.y = origin.y+raise*(raise<0 ? depress : lift);
        arch.position.z = origin.z-raise*(owl ? .003 : .006);
        arch.rotation.z = -s*raise*(owl ? (raise<0 ? .11 : .18) : .26);
        if (owl) arch.position.x = origin.x+s*.011*raise;
        pinna.rotation.z = s*(spread*ear+.05*skew-gaze*(hare ? .11 : .06)
          -(s<0 ? .095*flick : .06*blink));
        pinna.rotation.x = ear*(bird ? .08 : .17);
        if (pad) {
          const curl = clamp(smile+.6*skew,-1,1);
          pad.rotation.z = s*(curl*.238+.026*open);
          pad.rotation.y = -s*.06*curl;
        }
      }
    };
    return head;
  }

  function dispose() {
    for (const group of library.values()) group.traverse(o => o.geometry?.dispose());
    library.clear();
    for (const material of Object.values(materials)) material.dispose();
  }

  window.AnimalModels = { create, dispose };
})();
