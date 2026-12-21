(() => {
  'use strict';

  // Dimensions in metres. The player faces +Z. Chips and cards never use a
  // private value, hand strength, or the eventual decision to drive a pose.
  const TAU = 2 * Math.PI;
  const gold = 0xe3ad57, brass = 0x9b6034, pearl = 0xffebca, silk = 0xf4e1bd;
  // Wool, satin, accent silk, neck, shoulder width, bow tie, optional pinstripe.
  const wardrobe = {
    panther: [0x273344,0x111a28,0xc4322c,0x242331,1,1,0x687083],
    ram:     [0x75402f,0x321b1c,0x29988a,0xad7750,1.08,0,0xb07850],
    owl:     [0x932239,0x361522,0xdf9b3d,0xbba695,1,1],
    crane:   [0xb33129,0x51171a,0x49ac99,0xe8d7be,.91,0],
    fox:     [0x176451,0x092d2b,0xbe3935,0xfde8ca,.96,1],
    wolf:    [0xcfa774,0x422e2a,0xa32324,0xbeb8af,1.04,0,0x905d40],
    leopard: [0x226066,0x092732,0xd58432,0xe9d8b8,.98,0],
    bear:    [0x4a3541,0x241923,0xd45639,0x743e25,1.1,1],
    deer:    [0x81362a,0x351d20,0x199984,0x986245,.95,0],
    rabbit:  [0x603457,0x28142c,0xcf7441,0xffefda,.91,1,0xaf6485],
    raven:   [0xd8c69f,0x192634,0x248289,0x262439,.94,1],
    tiger:   [0x213f59,0x101d31,0xca4721,0xecc999,1.07,0,0x587598]
  };
  // Custom portraits use the same articulated hands in both cuts. Pin anchors
  // are measured on each animal's temple in millimetres. The crane and the
  // snow leopard already have their own articulated headpieces.
  const eveningWear = {
    panther: {id:'ruby',    silk:0x99122b,fold:0xe43649,glove:0x701328,edge:0xe65665,metal:gold,gem:0xff4559,sash:true,pin:[-108,85,65]},
    ram:     {id:'lagoon',  silk:0x065054,fold:0x129a99,glove:0x07383e,edge:0x52b6a9,metal:gold,gem:0x32edd4,pin:[-72,104,92]},
    owl:     {id:'claret',  silk:0x681636,fold:0xae3151,glove:0x4f162b,edge:0xc85072,metal:gold,gem:0xff9242,pin:[-86,116,48]},
    crane:   {id:'poppy',   silk:0xac1c19,fold:0xe8422c,glove:0x811a1b,edge:0xe26745,metal:gold,gem:0x56d7b6,sash:true},
    fox:     {id:'emerald', silk:0x075138,fold:0x119363,glove:0x063d31,edge:0x36b88c,metal:gold,gem:0x35ecad,pin:[-95,88,68]},
    wolf:    {id:'iris',    silk:0x48347a,fold:0x8063bd,glove:0x342454,edge:0xa184d7,metal:0xcbd8ee,gem:0x8cceff,sash:true,pin:[-114,79,70]},
    leopard: {id:'peacock', silk:0x054557,fold:0x087477,glove:0x093d4d,edge:0x40a69f,metal:0xc7e3e8,gem:0x00d3b3,sash:true},
    bear:    {id:'plum',    silk:0x662453,fold:0xb64781,glove:0x521b40,edge:0xeb86ae,metal:gold,gem:0xff7aa6,pin:[-128,96,57]},
    deer:    {id:'jade',    silk:0x135e53,fold:0x409e88,glove:0x0b4b47,edge:0x70c0aa,metal:gold,gem:0x9bf1ba,sash:true,pin:[-86,87,81]},
    rabbit:  {id:'garnet',  silk:0x841632,fold:0xb92543,glove:0x721331,edge:0xc45360,metal:gold,gem:0xe1203d,pin:[-95,78,76]},
    raven:   {id:'ivory',   silk:0xe4c692,fold:0xffe5b8,glove:0x224354,edge:0x6394a8,metal:gold,gem:0x4cd6cb,pin:[-113,111,74]},
    tiger:   {id:'indigo',  silk:0x163c76,fold:0x2d71c2,glove:0x132c58,edge:0x6b9de6,metal:gold,gem:0x52b7ff,sash:true,pin:[-118,92,63]}
  };
  const mix = (a,b,t) => a + (b-a)*t;
  const clamp = t => Math.min(1,Math.max(0,t));
  function ramp(t,a,b) {
    const s=clamp((t-a)/(b-a));
    return s*s*(3-2*s);
  }
  function pulse(t,a,b,c,d) {
    return ramp(t,a,b)*(1-ramp(t,c,d));
  }

  // Batch the coloured surfaces of each independently moving bone. Normals
  // are smooth around a ring, split at hems, seams and hard panel edges.
  function batch() {
    const pos=[], rgb=[], indices=[], color=new THREE.Color();
    function vertex(x,y,z,c,k=1) {
      color.set(c);
      const id=pos.length/3;
      pos.push(x,y,z);
      rgb.push(color.r*k,color.g*k,color.b*k);
      return id;
    }
    function join(start,n,loop=true) {
      for(let i=0;i<n-(loop?0:1);i++) {
        const a=start+i, b=start+(i+1)%n;
        indices.push(a,b,a+n,b,b+n,a+n);
      }
    }
    // Ring profile [y, radiusX, radiusZ, centreZ, centreX, shade, tint].
    function form(rows,c,n=16) {
      rows.forEach(([y,w,d=w,z=0,x=0,k=1,tint=c],j) => {
        const start=pos.length/3;
        for(let i=0;i<n;i++) {
          const a=TAU*i/n;
          vertex(x+w*Math.sin(a),y,z+d*Math.cos(a),tint,k);
        }
        if(j) join(start-n,n);
      });
    }
    function bead(x,y,z,w,h,d,c,n=8,m=5) {
      const rows=[];
      for(let j=0;j<=m;j++) {
        const a=(j/m-.5)*Math.PI, r=Math.cos(a);
        rows.push([y+h*Math.sin(a),w*r,d*r,z,x,.64+.36*j/m]);
      }
      form(rows,c,n);
    }
    function seam(path,r,c,n=5) {
      const axis=new THREE.Vector3(), u=new THREE.Vector3(), v=new THREE.Vector3();
      const seed = new THREE.Vector3();
      path.forEach(([x,y,z,k=1],j)=>{
        const a=path[Math.max(0,j-1)], b=path[Math.min(path.length-1,j+1)];
        axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
        if(!j) seed.set(Math.abs(axis.x)<.75?1:0,Math.abs(axis.x)<.75?0:1,0);
        u.crossVectors(seed,axis).normalize();
        v.crossVectors(axis,u).normalize();
        seed.copy(v);
        const start=pos.length/3;
        for(let i=0;i<n;i++) {
          const a=TAU*i/n, s=r*Math.sin(a)*k, f=r*Math.cos(a)*k;
          vertex(x+f*u.x+s*v.x,y+f*u.y+s*v.y,z+f*u.z+s*v.z,c);
        }
        if(j) join(start-n,n);
      });
    }
    // Convex cloth panels. An extra vertex along the fold gives the silk
    // a different highlight on each side even without a specular texture.
    function panel(points,c,ridge) {
      // Concave peak lapels can start with a reflex corner. Use the
      // signed area of the whole outline to orient mirrored patterns.
      let area=0;
      for(let i=0;i<points.length;i++) {
        const a=points[i], b=points[(i+1)%points.length];
        area+=a[0]*b[1]-b[0]*a[1];
      }
      const verts=points.map(([x,y,z,k])=>vertex(x,y,z,c,k));
      if(area<0) verts.reverse();
      if(ridge) {
        const [x,y,z,k]=ridge, centre=vertex(x,y,z,c,k);
        verts.forEach((v,i)=>indices.push(centre,v,verts[(i+1)%verts.length]));
      } else for(let i=2;i<verts.length;i++) indices.push(verts[0],verts[i-1],verts[i]);
    }
    function build(parent,material,name,angle=0) {
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
      geometry.setIndex(indices);
      if(angle) geometry.rotateX(angle);
      geometry.computeVertexNormals();
      const mesh=new THREE.Mesh(geometry,material);
      mesh.name=name;
      parent.add(mesh);
      return mesh;
    }
    return {vertex,join,form,bead,seam,panel,build};
  }

  function chair(parent,finish) {
    const g=batch();
    // Fluted leather back, curved about the shoulders, with a wood reveal,
    // stepped crown and an inlaid brass rail. The back has a closed return.
    const ribCount=9, steps=ribCount*4, n=2*(steps+1);
    const layers=[
      [-.32,.28,0,0x2a1210],[-.12,.293,0,0x481d16],[.13,.304,0,0x6a2b1d],
      [.36,.309,0,0x572016],[.437,.309,1,0x742d1e],[.452,.31,1,0x3c1816],
      [.457,.313,1,brass],[.462,.314,1,gold],[.465,.314,1,0x331612],
      [.487,.313,1,0x5e3021],[.491,.309,1,0xa7713b],[.495,.3,1,0x2d1410]
    ];
    const curve=u=>-.192+.124*u*u;
    const crown=u=>.058*(1-Math.pow(Math.abs(u),2));
    let start=0;
    layers.forEach(([y,w,k,c],j)=>{
      for(let i=0;i<n;i++) {
        const front=i<=steps, id=front?i:n-i-1, u=id*2/steps-1;
        const flute=front&&j<5?Math.sin(Math.PI*(id%4)/4):0;
        const z=curve(u)+(front ? .012*flute : -.058);
        const shade=.70+.35*flute;
        const v=g.vertex(u*w,y+k*crown(u),z,c,front?(j<5?shade:1):.51);
        if(!i) start=v;
      }
      if(j) g.join(start-n,n);
    });
    for(let i=0;i<steps;i++) g.panel(
      [[i,0],[i+1,0],[i+1,1],[i,1]].map(([j,b])=>{
        const u=j*2/steps-1;
        return [.3*u,.495+crown(u),curve(u)-.058*b];
      }),0x442017);
    for(const s of [-1,1]) {
      g.seam(layers.map(([y,w])=>[s*w,y,-.074]),.012,0x3b1b14,8);
      g.seam([[-.287*s,-.24,-.063],[-.307*s,.335,-.063],[-.306*s,.451,-.063]],.0039,gold);
      for(let i=0;i<6;i++) g.bead(.307*s,.16+i*.052,-.062,.005,.005,.005,gold,6,3);
    }
    return g.build(parent,finish,'Club chair');
  }

  function fabric(g,rows,n,wool,stripe) {
    g.form(rows,wool,n);
    if(!stripe) return;
    // Cut narrow inset ribbons on the same longitudinal seams as the wool.
    // Two vertices per row keep a complete pinstripe suit in the same mesh.
    for(let i=0;i<n;i++) {
      const a=TAU*i/n, sin=Math.sin(a), cos=Math.cos(a);
      let prev;
      for(const [y,w,d] of rows) {
        if(!w || y<-.08) continue;
        const x=(w+.00039)*sin, z=(d+.00039)*cos;
        const v=g.vertex(x-.00135*cos,y,z+.00135*sin,stripe);
        g.vertex(x+.00135*cos,y,z-.00135*sin,stripe);
        if(prev!==undefined) g.join(prev,2,false);
        prev=v;
      }
    }
  }

  function tailoring(parent,outfit,cloth) {
    const [wool,satin,tie,neck,width,bow,stripe]=outfit;
    const g=batch();
    const rows=[
      [-.33,.17,.1,0,0,.47],[-.065,.175,.113,0,0,.62],[.056,.178,.117,0,0,.79],
      [.175,.208,.128,0,0,1],[.226,.226,.116,0,0,1.05],[.262,.217,.105,0,0,1.1],
      [.284,.179,.094,0,0,.97],[.302,.080,.068,0,0,.62],[.302,0,0]
    ];
    fabric(g,rows,36,wool,stripe);
    g.form([[.26,.081,.073],[.335,.069,.068,.012],[.382,.095,.081,.026]],neck,18);
    // Raised collar, wing tips, pleated bib.
    g.form([[.253,.09,.088],[.269,.089,.087],[.312,.081,.075],[.314,.069,.07]],silk,22);
    g.panel([[-.076,.303,.073],[.076,.303,.073],[.066,.215,.123],[0,.046,.131],[-.066,.215,.123]],silk,[0,.178,.146]);
    g.panel([[-.07,.301,.077],[0,.309,.094],[.07,.301,.077],[.037,.223,.133],[-.037,.223,.133]],silk,[0,.266,.137]);
    for(const s of [-1,1]) {
      const at=(x,y,z,k)=>[s*x,y,z,k];
      // Satin peak lapels with two separate folds and a fine piped edge.
      g.panel([at(.071,.301,.075,.73),at(.151,.236,.108),at(.091,.217,.135),at(.049,.242,.133)],
        satin,at(.085,.254,.128,1.8));
      g.panel([at(.051,.248,.132),at(.094,.218,.136),at(.15,.231,.105),at(.122,.181,.116),at(.006,.028,.132),at(.003,.08,.141)],
        satin,at(.064,.179,.15,2.45));
      g.seam([at(.069,.296,.073),at(.051,.248,.135),at(.032,.181,.148),at(.003,.08,.143)],.00155,gold);
      g.seam([at(.09,.22,.137),at(.15,.233,.106),at(.122,.181,.119),at(.006,.028,.133)],.00135,brass);
      g.panel([at(.007,.28,.138),at(.068,.304,.074),at(.046,.222,.143)],pearl,at(.039,.27,.132));
      for(const y of [-.016,.037,.09]) {
        g.bead(.041*s,y,.12,.008,.008,.005,brass);
        g.bead(.041*s,y+.001,.124,.0056,.0056,.003,gold);
      }
      if(bow) {
        g.panel([at(.002,.279,.139),at(.061,.292,.132),at(.065,.239,.147),at(.004,.253,.147)],
          tie,at(.036,.266,.164,1.25));
        g.panel([at(.011,.267,.154),at(.054,.28,.15),at(.047,.265,.162)],tie,at(.039,.27,.168,.53));
      }
    }
    if(bow) {
      g.bead(0,.269,.158,.019,.02,.013,tie,10,6);
      for(const y of [.211,.18,.148]) g.bead(0,y,.145,.0048,.0048,.003,satin);
    } else {
      g.panel([[-.022,.282,.134],[.022,.282,.134],[.012,.242,.149],[-.012,.242,.149]],tie,[0,.264,.164]);
      g.panel([[-.012,.243,.147],[.012,.243,.147],[.02,.14,.152],[0,.077,.143],[-.02,.14,.152]],tie,[0,.18,.16]);
      g.seam([[-.022,.177,.16],[.023,.179,.16]],.0031,gold);
    }
    // Folded handkerchief in the welt and an enamel pin on the other lapel.
    g.panel([[.111,.144,.117],[.138,.174,.115],[.153,.151,.093]],silk);
    g.panel([[.137,.145,.108],[.164,.168,.087],[.17,.153,.081]],tie);
    g.seam([[.107,.139,.12],[.143,.145,.107],[.174,.15,.082]],.0053,satin);
    g.bead(-.093,.198,.14,.011,.014,.006,gold);
    g.bead(-.093,.199,.146,.006,.008,.004,tie);
    if(!bow) g.seam([[-.093,.198,.149],[-.105,.164,.133],[-.12,.148,.115],[-.135,.141,.103],[-.151,.145,.094],[-.164,.16,.082]],.0019,gold);
    const jacket=g.build(parent,cloth,'Dinner jacket');
    jacket.scale.x=width;
    return jacket;
  }

  // Fit the fur, drape, piping and jewellery to the same elliptical sections.
  // Angle zero faces the table. A raised right seam carries the shoulder sash.
  function eveningGown(parent,width,dress,cloth,finish) {
    const g=batch(), trim=batch();
    const {fur,metal,gem,sash}=dress;
    const sections=[
      [-.33,.19,.119],[-.12,.169,.113],[0,.142,.103],[.07,.148,.108],
      [.135,.17,.127],[.168,.18,.132],[.21,.186,.115],[.248,.18,.096],
      [.262,.161,.087],[.276,.13,.08],[.285,.101,.073],[.3,.072,.064],
      [.32,.065,.061],[.363,.08,.071],[.396,.09,.077]
    ];
    function fit(a,y,offset=0) {
      const i=sections.findIndex(row=>row[0]>=y);
      const [y1,w1,d1]=sections[i], [y0,w0,d0]=sections[Math.max(0,i-1)];
      const t=i ? (y-y0)/(y1-y0) : 0;
      return [Math.sin(a)*(mix(w0,w1,t)+offset),y,Math.cos(a)*(mix(d0,d1,t)+offset)];
    }
    g.form(sections.slice(4),fur,32);
    const neckline=a=>sash ? .202+.037*Math.sin(a)-.015*Math.cos(a)
      : .216-.029*Math.abs(Math.cos(a))+.006*Math.cos(5*a);
    const n=48;
    function drape(rows,color) {
      rows.forEach(([height,r,k],j)=>{
        let first;
        for(let i=0;i<n;i++) {
          const a=TAU*i/n, y=typeof height==='function'?height(a):height;
          const id=g.vertex(...fit(a,y,r),color,k);
          if(i===0) first=id;
        }
        if(j) g.join(first-n,n);
      });
    }
    drape([[-.33,.004,.58],[-.12,.004,.79],[0,.005,.96],[.07,.005,.9],
      [.127,.006,1],[a=>mix(.127,neckline(a),.45),.008,.97],
      [a=>mix(.127,neckline(a),.7),.009,.6],[neckline,.008,1]],dress.silk);
    const waist=a=>.056+.035*Math.sin(sash ? -a : a);
    drape([[a=>waist(a)-.036,.007,.55],[a=>waist(a)-.014,.012,.65],
      [a=>waist(a)-.007,.014,.89],[waist,.009,.5],[a=>waist(a)+.005,.012,1],
      [a=>waist(a)+.013,.004,.65]],dress.silk);
    const pleat=a=>neckline(a)-.041+.014*Math.sin(a+.4);
    drape([[pleat,.009,.52],[a=>pleat(a)+.006,.016,1.05],
      [a=>mix(pleat(a),neckline(a),.55),.017,.65],[a=>neckline(a)-.005,.016,1.15],
      [neckline,.012,.98],[neckline,-.002,.68]],dress.fold);
    const line=(y,r)=>Array.from({length:n+1},(_,i)=>fit(i*TAU/n,y(i*TAU/n),r));
    trim.seam(line(neckline,.013),.0019,metal);
    // Curve the outer edge under the shoulder. The strap's ends tuck inside
    // the neckline, preventing open seams at the side seats.
    if(sash) {
      const path=[[.115,.197,.093,1],[.119,.215,.104,1],[.126,.236,.093,1],
        [.131,.257,.077,1],[.135,.273,.051,.68],[.139,.281,.022,.32],
        [.14,.281,0,0],[.141,.275,-.04,-.56],[.141,.251,-.078,-1],[.14,.213,-.064,-1]];
      const piping=[];
      for(const [i,[x,y,z,d]] of path.entries()) {
        const p=[x-.029,y+.007,z+.011*d];
        piping.push(p);
        const start=g.vertex(...p,dress.fold,.6);
        g.vertex(x-.018,y+.008,z+.012*d,dress.fold,1.3);
        g.vertex(x+.003,y+.002,z,dress.fold,.63);
        g.vertex(x+.016,y-.002,z-.005*d,dress.fold,1.17);
        g.vertex(x+.027,y-.01,z-.02*d,dress.fold,.63);
        g.vertex(x+.029,y-.022,z-.033*d,dress.fold,.4);
        g.vertex(x-.029,y-.017,z-.027*d,dress.fold,.4);
        if(i) g.join(start-7,7);
      }
      trim.seam(piping,.0018,metal);
      if(dress.id==='peacock') for(const [a,y,r] of [[-.86,.242,.008],[-.73,.232,.005],[-.94,.221,.006],
        [-.74,.213,.007],[-.87,.199,.004],[-.57,.225,.005]]) {
        g.bead(...fit(a,y,-.001),r,r*.88,r*.8,0x35242a);
      }
    }
    const chain=a=>.243+.045*(1-Math.cos(a));
    trim.seam(line(chain,.005),.0023,metal);
    trim.seam([[0,.245,.103],[0,.236,.112],[0,.224,.118]],.0025,metal);
    if(!sash) {
      for(let i=-13;i<=13;i++) {
        const a=Math.asin(i*.071), r=.0082-.00017*Math.abs(i);
        trim.bead(...fit(a,chain(a),.005),r,r,r,pearl);
      }
    }
    // A faceted pendant or shoulder pin. Colour breaks survive at table distance.
    function jewel(x,y,z,r,slope=0) {
      const points=[[0,1.45],[-1,0],[0,-1.45],[1,0]];
      const ring=(s,d)=>points.map(([u,v])=>[x+r*s*u,y+r*s*v,z+d-r*s*(u*slope+v*.4)]);
      trim.panel(ring(1.3,0),metal,[x,y,z+.007]);
      const corners=ring(1,.004);
      corners.forEach((p,i)=>{
        const shade=[1.5,.74,.44,1][i];
        trim.panel([[...p,shade],[...corners[(i+1)%4],shade],[x,y,z+.012,shade]],gem);
      });
      trim.bead(x-.003,y+.004,z+.012,.002,.003,.002,pearl);
    }
    if(sash) {
      jewel(.12,.225,.107,.015,.61);
      jewel(0,.232,.113,.008);
    } else jewel(0,.22,.122,.011);
    const gown=g.build(parent,cloth,'Evening gown');
    trim.build(gown,finish,'Evening jewellery');
    gown.scale.x=width;
    return gown;
  }

  // Folded silk leaves and a gilt gem fastened to the head, not the shoulder.
  // One small rigid mesh follows the existing neck, including during a peek.
  function hairpin(head,dress,finish) {
    const g=batch(), {metal,gem,fold,silk}=dress;
    for (const [x,y,width,c] of [[-54,27,12,silk],[-37,65,16,fold],[0,58,11,silk]]) {
      g.form([[-6,1,1,0,0],[y*.38,width*.78,6,-1,x*.4],
        [y*.67,width,5,-4,x*.81],[y,1,1,-8,x]],c,8);
      g.seam([[0,0,6], [x*.45,y*.42,6], [x*.8,y*.72,1],[x,y,-7,.2]],1.8,metal);
    }
    g.bead(0,0,0,23,22,14,metal,10);
    g.bead(0,0,8,17,17,12,gem,8,4);
    g.bead(-5,6,19,4,4,2,pearl);
    for(let i=0;i<4;i++) g.bead(-20-5*i,-8+4*i,8,5,5,5,pearl);
    const pin=g.build(head,finish,'Headpiece');
    pin.scale.setScalar(.001);
    pin.position.fromArray(dress.pin).multiplyScalar(.001);
    pin.rotation.y=-.52;
  }

  function operaGloves(upper,lower,dress) {
    const {fur,glove,fold,metal}=dress;
    upper.form([[-.051,0],[-.043,.026],[-.028,.044],[0,.054],[.029,.053],
      [.065,.049],[.106,.045]],fur);
    upper.form([[.078,.046],[.078,.051],[.082,.052],[.094,.052],[.098,.048],
      [.13,.047],[.18,.045],[.198,.046],[.22,.034],[.232,0]],glove);
    upper.form([[.081,.0525],[.089,.053],[.094,.0525]],fold);
    upper.form([[.081,.053],[.084,.053]],metal);
    lower.form([[-.045,0],[-.034,.033],[-.016,.044],[.007,.047],[.052,.046],
      [.095,.042],[.16,.033],[.188,.032],[.194,.029],[.194,0]],glove);
    for(const y of [.145,.163]) lower.form([[y,.036],[y+.003,.037],[y+.007,.036]],metal);
  }

  function suitSleeves(s,outfit,upper,lower) {
    const [wool,satin,accent,,,,stripe]=outfit;
    fabric(upper,[
      [-.065,0,0],[-.056,.042,.05],[-.041,.062,.064],[-.017,.074,.073],
      [.022,.073,.071],[.085,.063,.063],[.14,.059,.062],[.156,.063,.063],
      [.162,.059,.059,0,0,.74],[.189,.058,.058],[.213,.053,.051],
      [.234,.034,.034,0,0,.64],[.244,0,0]
    ],14,wool,stripe);
    fabric(lower,[
      [-.053,0,0],[-.043,.034,.035],[-.02,.052,.054],[0,.06,.056],
      [.036,.059,.056],[.057,.055,.054,0,0,.81],[.064,.057,.055],
      [.079,.054,.051],[.164,.046,.047],[.17,.046,.046],[.17,0,0,0,0,.42]
    ],14,wool,stripe);
    lower.form([[.161,.0464],[.165,.0465],[.166,.0465]],satin,14);
    lower.form([[.169,.039],[.191,.038],[.195,.036],[.195,0]],silk,14);
    for(let i=0;i<3;i++) lower.bead(s*.032,.15-.019*i,-.036,.0056,.0056,.0056,gold,7,4);
    lower.bead(s*.022,.182,-.032,.009,.007,.006,gold);
    lower.bead(s*.022,.183,-.036,.005,.004,.004,accent);
  }

  // The upper and lower sleeve point along +Z. Both are positioned between
  // joints each frame, so the shirt cuff always meets the moving wrist.
  function makeArm(parent,s,outfit,cloth,leather,dress) {
    const width=outfit[4], accent=dress?.gem??outfit[2], upper=batch(), lower=batch();
    if(dress) operaGloves(upper,lower,dress);
    else suitSleeves(s,outfit,upper,lower);
    const arm=upper.build(parent,cloth,'Upper sleeve',Math.PI/2);
    const sleeve=lower.build(parent,cloth,'Forearm and cuff',Math.PI/2);

    // Thumb and index finger have separate pivots to pinch a chip, and
    // to distinguish a single idle finger from the paired check tap.
    const g=batch(), hide=dress?.glove??0x563c32, edge=dress?.edge??0x976844, seam=dress?.glove??0x2e1b1a;
    g.bead(0,0,.033,.039,.022,.05,hide,12,7);
    g.bead(0,0,.002,.032,.02,.024,seam,10,6);
    g.bead(.029,-.004,.033,.016,.014,.027,hide);
    const thumbShape=batch();
    thumbShape.seam([[-.001,.004,-.012,1.23],[.014,0,.015,1.1],[.018,-.01,.031,.95],[.015,-.019,.045,.78]],.011,hide,8);
    thumbShape.bead(.015,-.019,.045,.009,.009,.01,hide);
    for(let i=-1;i<=1;i++) g.seam([[.009*i,.017,.011],[.012*i,.022,.03],[.014*i,.017,.055]],.0013,edge,4);
    const palm=g.build(parent,leather,'Glove');
    palm.scale.x=-s;
    const thumb=thumbShape.build(palm,leather,'Thumb');
    thumb.position.set(.029,-.004,.033);
    const fingers=[[0],[1],[2,3]].map(indices=>{
      const proximal=batch(), distal=batch();
      for(const i of indices) {
        const x=.026-i*.0175, l=[.03,.034,.029,.022][i];
        const r=i===3?.008:.009;
        proximal.seam([[x,0,-.01],[x,0,.024],[x,.001,.032,.91]],r,hide,8);
        proximal.bead(x,0,0,r*1.05,r*1.12,.0115,hide,8,4);
        distal.bead(x,0,.001,r,r,.01,hide,8,4);
        distal.seam([[x,0,0],[x,-.0005,l*.56,.94],[x,-.003,l,.82]],r,hide,8);
        distal.bead(x,-.003,l,r*.83,r*.85,.008,hide,7,4);
        if(i===2) {
          proximal.seam([[x,0,.006],[x,0,.015]],.0107,dress?.metal??gold,9);
          proximal.bead(x,.009,.011,.006,.004,.007,accent);
        }
      }
      const index=indices[0]===0;
      const base=proximal.build(palm,leather,index?'Index knuckle':'Knuckles');
      const tip=distal.build(base,leather,index?'Index fingertip':'Fingertips');
      base.position.set(0,.001,indices[0]===2 ? .056 : .062);
      tip.position.z=.031;
      return {base,tip};
    });
    const shoulder=new THREE.Vector3(), elbow=new THREE.Vector3(), direction=new THREE.Vector3();
    const forward=new THREE.Vector3(0,0,1);
    function span(mesh,a,b) {
      direction.subVectors(b,a);
      mesh.position.copy(a);
      mesh.scale.z=direction.length()/.19;
      mesh.quaternion.setFromUnitVectors(forward,direction.normalize());
    }
    function bend(i,base,tip,amount=1,spread=0) {
      const f=fingers[i];
      f.base.rotation.x=mix(f.base.rotation.x,base,amount);
      f.base.rotation.y=spread*amount;
      f.tip.rotation.x=mix(f.tip.rotation.x,tip,amount);
    }
    function pose(x,y,z,yaw,pitch,roll,curl,lift) {
      palm.position.set(x,y,z);
      palm.rotation.set(pitch,yaw,roll,'YXZ');
      thumb.rotation.set(0,0,0);
      for(let i=0;i<2;i++) bend(i,.18+.6*curl-.63*lift,.58+.64*curl-.27*lift);
      bend(2,.27+.65*curl-.16*lift,.65+.63*curl);
    }
    function turn(amount,yaw,pitch,roll) {
      const r=palm.rotation;
      r.set(mix(r.x,pitch,amount),mix(r.y,yaw,amount),mix(r.z,roll,amount),'YXZ');
    }
    const target=new THREE.Vector3();
    function move(amount,x,y,z,arc=0) {
      palm.position.lerp(target.set(x,y,z),amount);
      palm.position.y+=arc*4*amount*(1-amount);
    }
    function connect(jacket) {
      const w=palm.position, {y,z}=w;
      if(dress) shoulder.set(s*.167*width,.21,.002);
      else shoulder.set(s*.196*width,.216,.002);
      shoulder.applyQuaternion(jacket.quaternion).add(jacket.position);
      // Brace on the rail during a push and leave room for a lifted card.
      const reach=clamp((z-.292)/.12), up=clamp((y-.045)/.19);
      elbow.set(s*(.257+.017*up-.06*reach),.088+.012*up+.008*reach,.137+.072*up+.08*reach);
      span(arm,shoulder,elbow);
      span(sleeve,elbow,w);
    }
    return {pose,palm,thumb,bend,move,turn,connect};
  }

  function card(parent,finish) {
    const g=batch(), navy=0x33151d, red=0xa22522;
    function corners(w,h,z,r=.005) {
      const path=[];
      for(let i=0;i<4;i++) for(let j=0;j<=2;j++) {
        const a=(i+j/2)*Math.PI/2;
        path.push([(i===0||i===3?w-r:r-w)+r*Math.cos(a),(i<2?h-r:r-h)+r*Math.sin(a),z]);
      }
      return path;
    }
    const back=corners(.041,.059,0), top=corners(.041,.059,.0016);
    back.concat(top).forEach(p=>g.vertex(...p,pearl));
    g.join(0,back.length);
    g.panel(top,pearl);
    g.panel(corners(.038,.056,.0019,.003),red);
    const border=corners(.035,.053,.0022,.002);
    g.seam([...border,border[0]],.0008,gold,4);
    for(const s of [-1,1]) {
      g.panel([[0,.042*s,.0023],[.028,0,.0023],[-.028,0,.0023]],navy);
      g.panel([[0,.03*s,.0025],[.018,0,.0025],[-.018,0,.0025]],gold);
      g.panel([[0,.022*s,.0027],[.012,0,.0027],[-.012,0,.0027]],red);
      for(const k of [-1,1]) g.panel([[.03*k,.046*s,.0026],[.023*k,.046*s,.0026],[.03*k,.037*s,.0026]],gold);
    }
    return g.build(parent,finish,'Face-down card',-Math.PI/2);
  }

  // Edge inserts are individual facets of a common mesh. A fixed visual
  // stack decorates the rail; the numeric balance belongs to the seat UI.
  function stack(g,x,z,n,c) {
    const r=.027, h=.007;
    for(let j=0;j<n;j++) {
      const y=j*h;
      for(let i=0;i<24;i++) {
        const tint=i%4===0?pearl:c;
        let start;
        for(const [dy,k] of [[.0005,.64],[.006,1],[.007,.76]]) {
          for(let m=0;m<2;m++) {
            const a=(i+m+.18*j)*TAU/24;
            const v=g.vertex(x+r*Math.sin(a),y+dy,z+r*Math.cos(a),tint,k);
            if(dy===.0005 && !m) start=v;
          }
        }
        g.join(start,2,false);
        g.join(start+2,2,false);
      }
    }
    const ring=(radius,tint,lift=0)=>[n*h+lift,radius,radius,z,x,1,tint];
    g.form([ring(r,c),ring(.022,c),ring(.021,pearl),ring(.019,pearl),ring(.018,c),ring(0,c)],c,24);
    g.form([ring(.008,gold,.0001),ring(0,gold,.0001)],gold,4);
  }

  function contact(parent,material,w,d) {
    const g=new THREE.BufferGeometry(), points=[0,0,0], colors=[0,0,0,.62], indices=[];
    for(let i=0;i<16;i++) {
      const a=i*TAU/16;
      points.push(w*Math.sin(a),0,d*Math.cos(a));
      colors.push(0,0,0,0);
      indices.push(0,i+1,(i+1)%16+1);
    }
    g.setIndex(indices);
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));
    const mesh=new THREE.Mesh(g,material);
    mesh.name='Contact shadow';
    parent.add(mesh);
    return mesh;
  }

  // Rest the top disc on its stack until the thumb and index have closed.
  // The local midpoint below comes from the two fingertip hinges at grip.
  const gripYaw=.15, gripPitch=.425, gripRoll=.62;
  function chipHandling(hand,loose,edgeShadow) {
    const offset=new THREE.Vector3();
    const grip=new THREE.Quaternion().setFromEuler(new THREE.Euler(gripPitch,gripYaw,gripRoll,'YXZ')).invert();
    grip.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),.61));
    function twirlOnFelt(touch,travel,phase,wave) {
      // Clear the stack before lowering the rim. The circular cross-section
      // gives the centre height at every tilt, including a return mid-spin.
      const tilt=Math.PI/2*ramp(travel,.53,1);
      const clearance=.0218*(1-ramp(travel,.75,1))+.006*pulse(travel,0,.16,.58,.88);
      const y=.027*Math.sin(tilt)+.0035*Math.cos(tilt)+clearance;
      const upright=ramp(travel,.89,1);
      const guide=upright*pulse(phase,0,.21,.79,1);
      const spin=ramp(phase,.21,.79);
      const yaw=.61+TAU*(spin>.5 ? spin-1 : spin)*upright;
      loose.rotation.set(0,yaw,tilt,'YXZ');
      const slide=ramp(travel,.16,.91);
      loose.position.set(-.071*slide+.004*wave*guide,y-.0008,-.034*slide);
      edgeShadow.visible=travel>.71;
      edgeShadow.position.set(.19+loose.position.x,.00045,.407+loose.position.z);
      edgeShadow.rotation.y=yaw;
      edgeShadow.scale.setScalar(ramp(travel,.71,.97));

      // Walk the index pad up the rim while releasing the thumb. During the
      // turn the pad stays on the upper edge. Reverse the arc to regrip.
      const angle=guide*Math.PI/2, sweep=.03355*(1-Math.cos(angle));
      hand.turn(touch,gripYaw,gripPitch,gripRoll);
      hand.thumb.rotation.x-=.23*guide;
      offset.set(-.04527,-.03339,.08029).applyQuaternion(hand.palm.quaternion);
      hand.move(touch,.19+loose.position.x-offset.x-sweep*Math.sin(.61),
        y-offset.y+.03355*Math.sin(angle)+.0005*(1-travel),
        .407+loose.position.z-offset.z-sweep*Math.cos(.61),.032);
    }
    return ({roll,lift,slide,twirl,twirlPhase,wave})=>{
      const amount=roll+lift+slide+twirl, touch=ramp(amount,0,.56);
      const carry=ramp(amount,.59,1), raised=ramp(lift,.59,1), flip=ramp(roll,.59,1);
      edgeShadow.visible=false;
      loose.position.set(0,.0245,0);
      loose.rotation.set(0,.61,0);
      if(!touch) return;
      hand.bend(0,.23,.7,touch);
      hand.bend(1,-.08,.46,touch);
      hand.bend(2,slide ? -.18 : .04,.44,touch);
      if(slide) {
        // Roll the pad across the disc without pulling it off the stack.
        hand.turn(touch,.08+.16*wave*carry,.045,.38);
        loose.position.x=.021*wave*carry;
        loose.position.z=.009*(1-wave*wave)*carry;
        loose.rotation.y+=.94*wave*carry;
        offset.set(-.026,-.0319,.1077).applyQuaternion(hand.palm.quaternion);
        hand.move(touch,.19+loose.position.x-offset.x,.0375-offset.y,.407+loose.position.z-offset.z,.035);
        return;
      }
      hand.thumb.rotation.set(.455*touch,.525*touch,0);
      if(twirl) return twirlOnFelt(touch,carry,twirlPhase,wave);
      hand.turn(touch,gripYaw-1.25*raised+.19*flip+.15*carry*wave,
        gripPitch-1.17*raised-.45*flip,gripRoll+.18*raised+.13*wave*carry);
      loose.position.x=-.114*raised-.043*flip+.012*wave*carry;
      loose.position.y+=raised*(.202+.019*wave)+flip*(.068+.009*wave);
      loose.position.z=-.113*raised-.046*flip;
      offset.set(-.04527,-.03339,.08029).applyQuaternion(hand.palm.quaternion);
      hand.move(touch,.19+loose.position.x-offset.x,.0008+loose.position.y-offset.y,
        .407+loose.position.z-offset.z,.032);
      if(carry) {
        loose.quaternion.copy(hand.palm.quaternion).multiply(grip);
        loose.rotateZ(raised*(.88+.29*wave)+flip*(1.58+1.46*wave));
      }
    };
  }

  function idleHands(left,right,{drum,cuff,bridge,smooth,stretch,side,beat,wave}) {
    const s=side<0 ? -1 : 1, hand=s>0 ? right : left, other=s>0 ? left : right;
    if(bridge) {
      // Little fingers near the felt, both index pads meeting on the midline.
      for(const sign of [-1,1]) {
        const palm=sign<0 ? left : right;
        palm.move(bridge,sign*.114,.0405+.0005*wave,.222+.005*wave,.014);
        palm.turn(bridge,-sign*.83,.02,-sign*.32);
        palm.bend(0,-.11+.045*wave,.40,bridge);
        palm.bend(1,.185,.5,bridge);
        palm.bend(2,.22,.58,bridge);
      }
    }
    if(smooth) {
      // A low, lateral pass on the player's side of the cards, with the
      // palm nearly flat. The thumb opens clear of the felt.
      hand.move(smooth,s*(.128+.041*wave),.034,.194+.009*wave,.007);
      hand.turn(smooth,-s*(.16-.19*wave),.143,0);
      hand.thumb.rotation.set(-.39*smooth,.19*smooth,0);
      hand.bend(0,.05,.08,smooth);
      hand.bend(1,.05,.08,smooth);
      hand.bend(2,.074,.125,smooth);
    }
    if(stretch) {
      // Roll the wrist out and let the fingers uncurl in sequence.
      const open=.5+.5*wave;
      hand.move(stretch,s*(.153+.014*wave),.071+.014*open,.223,.012);
      hand.turn(stretch,-s*(.43+.46*open),-.13-.29*open,s*(.21-.65*open));
      hand.thumb.rotation.set(-.26*stretch*open,.52*stretch*open,0);
      hand.bend(0,.24-.42*open,.59-.5*open,stretch,.25*open);
      hand.bend(1,.32-.44*open,.64-.5*open,stretch,.04*open);
      hand.bend(2,.41-.43*open,.69-.51*open,stretch,-.19*open);
    }
    if(drum) {
      hand.move(drum,s*.163,.041,.217,.015);
      hand.turn(drum,-s*.58,0,s*.03);
      hand.bend(0,.24-.73*beat,.65-.32*beat,drum);
    }
    if(cuff) {
      // Turn the far wrist in and brush the seam with the opposite fingers.
      other.move(cuff,-s*.067,.081,.25,.013);
      other.turn(cuff,s*.94,-.18,-s*.52);
      hand.move(cuff,s*(.004+.012*wave),.155,.197+.009*wave,.041);
      hand.turn(cuff,-s*1.18,.05+.12*wave,s*.2);
      hand.bend(0,.22,.69,cuff);
      hand.bend(1,.2,.65,cuff);
    }
  }

  // Touch the backs first, slide them on the felt, then pivot up from
  // their far edges. The overlapping cards stay parallel throughout.
  function tablePeek(hand,back,s,pose,amount,travel,rise,edge,tip) {
    const {side,wave,slidePeek,stackPeek,splitPeek}=pose;
    const touch=ramp(amount,0,.32);
    const gap=slidePeek ? .029 : stackPeek ? .008 : .079;
    const pull=slidePeek ? .086 : stackPeek ? .032 : .019;
    const pitch=rise*(slidePeek ? .55 : stackPeek ? .98 : .42+.075*s*wave);
    const roll=splitPeek ? s*.14*rise : 0;
    const yaw=-s*mix(.15,splitPeek ? .25 : 0,travel);
    const height=.059*Math.sin(pitch)+.041*Math.abs(Math.sin(roll))*Math.cos(pitch);
    // Yaw is outside the tilt so pitching two cards together won't scissor them.
    back.rotation.set(pitch,yaw,roll,'YXZ');
    back.position.set(s*mix(.023,gap,travel)+(stackPeek ? .018*side*travel : 0),
      (s>0 ? .005 : .001)+height,
      .39+(s>0 ? .002 : 0)-pull*travel+.059*(1-Math.cos(pitch)));

    // Keep the pad of the bent index on the near corner; the remaining
    // fingers are a little flatter so they clear the felt as the wrist turns.
    const pinch=stackPeek && s===side ? travel : 0;
    const grip=pinch*rise, base=.18+.12*grip, curl=.58+.5*grip;
    hand.bend(0,base,curl,touch);
    hand.bend(1,.15,.52,touch);
    hand.bend(2,.18,.49,touch);
    hand.turn(touch,-s*(splitPeek ? .21 : .41),-.33*pitch,s*.24);
    edge.set(s*(.033-.017*pinch),.0095,-.039-.003*grip).applyQuaternion(back.quaternion).add(back.position);
    // With a left-hand grip the pad crosses onto the upper (right) card.
    if(s<0) {edge.y+=.004*pinch;edge.z+=.002*pinch;}
    placeIndex(hand,s,touch,base,curl,edge,tip);
    if(stackPeek && s!==side) {
      // Once the two backs overlap, stand the free hand beside the packet.
      const screen=ramp(travel,.51,1);
      hand.turn(screen,-s*.14,-.29,s*1.32);
      hand.move(screen,s*.077,.073+.015*rise,.274,.025);
    }
  }

  const axisX=new THREE.Vector3(1,0,0);

  // Follow both hinges from the pad back to the wrist (see makeArm).
  function placeIndex(hand,s,touch,base,curl,edge,tip) {
    tip.set(-s*.026,-.003,.03).applyAxisAngle(axisX,curl);
    tip.z+=.031;
    tip.applyAxisAngle(axisX,base);
    tip.y+=.001; tip.z+=.062;
    tip.applyQuaternion(hand.palm.quaternion);
    edge.sub(tip);
    hand.move(touch,edge.x,edge.y,edge.z,.018);
  }

  // One hand checks the near corner. Rotate the packet about the opposite
  // corner on the felt, keeping the two cards parallel and the free hand down.
  function recheckCorner(hand,back,s,signed,edge,tip) {
    const side=Math.sign(signed), amount=Math.abs(signed);
    const touch=ramp(amount,0,.49), rise=ramp(amount,.49,1);
    const x=-side*.052, z=.454;
    back.rotation.set(.224*rise,0,.127*side*rise,'XYZ');
    back.position.set(s*.023-x,s>0 ? .005 : .001,(s>0 ? .392 : .39)-z).applyQuaternion(back.quaternion);
    // The right card lies 4 mm higher. When supporting that side, lower
    // the packet by the small clearance beneath its far corner.
    if(side<0) back.position.y-=.0035*rise;
    back.position.x+=x;
    back.position.z+=z;
    back.rotateY(-s*.15);
    if(s!==side) return;
    const base=.18+.07*rise, curl=.58+.67*rise;
    hand.bend(0,base,curl,touch);
    hand.bend(1,.15,.48,touch);
    hand.bend(2,.17,.5,touch);
    hand.turn(touch,-s*.37,-.08*rise,s*(.24+.13*rise));
    hand.thumb.rotation.set(.52*rise+.16*Math.sin(Math.PI*rise),-.10*rise,0);
    edge.set(s*.026,.0095,-.036+.007*rise).applyQuaternion(back.quaternion).add(back.position);
    placeIndex(hand,s,touch,base,curl,edge,tip);
  }

  // Position the hand relative to the lifted edge of its own card. The
  // occluding hand in a shield peek stands on edge beside both cards.
  function peekHand(hand,back,s,{fan,shield,corner,double,secondCard,side,wave},edge,tip) {
    const amount=fan+shield+corner+Math.max(double,secondCard);
    if(!amount) return;
    const second=s>0, touch=ramp(amount,0,.32);
    const sequential=second ? secondCard : double*(1-.76*secondCard);
    const high=ramp(fan+shield+sequential,.23,1), low=ramp(corner,.23,1);
    const split=ramp(Math.max(double,secondCard),.2,.96);
    const spread=ramp(fan,.21,1), cover=ramp(shield,.21,1), phase=wave*spread;
    const x=1.19*high+.44*low, y=-s*(.15+.31*spread+.064*phase+.1*split-.15*cover-.11*low);
    const z=s*(.09*high*(1-cover)+.23*low);
    // Ground the lowest corner throughout the tilt, including shallow peeks.
    const height=.059*Math.sin(x)*Math.cos(y)+.041*Math.abs(
      Math.cos(x)*Math.sin(z)+Math.sin(x)*Math.sin(y)*Math.cos(z));
    back.position.set(s*(.023+.043*spread+.035*split-.012*cover+.004*phase+.022*low),
      (second ? .005 : .001)+height,.39+(second ? .002+.004*cover : 0)-.049*high-.012*low);
    back.rotation.set(x,y,z,'XYZ');
    if(shield && s*side>0) {
      hand.turn(touch,-s*.15,-.29,s*1.31);
      hand.move(touch,s*.079,.079,.273,.025);
      hand.bend(0,.07,.26,touch);
      hand.bend(1,.07,.3,touch);
      return;
    }
    // The outer corner remains beneath the curved index finger.
    hand.turn(touch,-s*.27,-.39*high-.12*low,s*.22);
    edge.set(s*.038,.008,-.032).applyQuaternion(back.quaternion).add(back.position);
    tip.set(-s*.026,-.027,.113).applyQuaternion(hand.palm.quaternion);
    edge.sub(tip);
    hand.move(touch,edge.x,edge.y,edge.z,.027);
  }

  // Both jacket and neck live in the player's frame (+Z forward, +X positive
  // yaw). Aim from the current pose, even when it was watching another seat.
  // The reaction envelope belongs to the caller; never retime a chip or hand.
  function faceRaiser(jacket,neck,face,down,{yaw=0,look=0,eyes=0,lift=0,brace=0}) {
    const target=Math.max(-1.55,Math.min(1.55,yaw));
    const turn=ramp(look,.14,1), side=Math.sin(target);
    const shoulders=jacket.rotation, head=neck.rotation;
    shoulders.y=mix(shoulders.y,.19*target,turn);
    shoulders.x-=.055*brace+.66*lift*Math.max(0,shoulders.x);
    shoulders.z=mix(shoulders.z,-.022*side,turn);
    jacket.position.y+=.012*brace;
    jacket.position.z-=.011*brace;
    // Pull the shoulders up around the neck without lifting the whole head.
    neck.position.y+=.006*lift-.011*brace;
    neck.position.x=mix(neck.position.x,.009*side,look);
    const aim=mix(head.y,.87*target,look);
    head.y=Math.max(shoulders.y-.94,Math.min(shoulders.y+.94,aim));
    head.x=mix(head.x,-.012,lift)-.024*brace;
    head.z=mix(head.z,-.04*side,look);
    if(!eyes) return face;
    // The pupils lead. As the head catches up, only the residual angle
    // remains. Compensate for the eye rig's downward offset during the lift.
    const horizontal=Math.max(-1,Math.min(1,2.6*(target-head.y)));
    const vertical=clamp(down*(1-lift)+.065+1.75*Math.max(0,head.x));
    return {...face,lookX:mix(face.lookX??0,horizontal,eyes),lookY:mix(face.lookY??0,vertical,eyes)};
  }

  function create(avatar,index=0,head,style='default') {
    const outfit=Object.hasOwn(wardrobe,avatar) ? wardrobe[avatar] : wardrobe.panther;
    // Unspecified seats retain the original cast, including the two evening
    // dresses. Explicit choices are shared with the actor studio.
    const gown=style==='female' || (style==='default' && (avatar==='rabbit' || avatar==='leopard'));
    const dress=gown && Object.hasOwn(eveningWear,avatar)
      ? {...eveningWear[avatar],fur:head.userData.fur??outfit[3]} : null;
    const actor=new THREE.Group(), neck=new THREE.Group();
    actor.name='Player '+avatar;
    actor.userData.wardrobe=dress?.id??'suit';
    actor.add(neck);
    neck.add(head);
    const cloth=new THREE.MeshPhongMaterial({vertexColors:true,shininess:23,specular:0x151213});
    const finish=new THREE.MeshPhongMaterial({vertexColors:true,shininess:53,specular:0x30211c});
    const accessory=head.getObjectByName('Headpiece');
    if (accessory) accessory.visible=style!=='male';
    if (style==='female' && dress?.pin) hairpin(head,dress,finish);
    const leather=new THREE.MeshPhongMaterial({vertexColors:true,shininess:36,specular:0x3a2b25});
    const shadow=new THREE.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false});
    chair(actor,finish);
    const fabric=dress ? new THREE.MeshPhongMaterial({vertexColors:true,shininess:42,specular:0x483233}) : cloth;
    const jacket=dress ? eveningGown(actor,outfit[4],dress,fabric,finish) : tailoring(actor,outfit,cloth);
    const left=makeArm(actor,-1,outfit,fabric,leather,dress), right=makeArm(actor,1,outfit,fabric,leather,dress);
    const backs=[card(actor,cloth),card(actor,cloth)];
    const side=batch(), moving=batch(), token=batch();
    stack(side,.26,.397,9,0xc13423);
    stack(side,.289,.34,6,0x178174);
    stack(side,.247,.456,4,0xe29b36);
    side.build(actor,finish,'Reserve chips');
    stack(moving,0,0,3,0xd2391f);
    const chips=moving.build(actor,finish,'Pushed chips');
    // A turning chip also needs its underside. Rotate about its centre.
    token.form([[0,0],[0,.018],[0,.019,.019,0,0,1,pearl],[0,.021,.021,0,0,1,pearl],[0,.022],[0,.027]],0xd2391f,24);
    stack(token,0,0,1,0xd2391f);
    const loose=token.build(chips,finish,'Top chip');
    loose.geometry.translate(0,-.0035,0);
    const handleChip=chipHandling(right,loose,contact(actor,shadow,.017,.037));
    const edge=new THREE.Vector3(), tip=new THREE.Vector3();
    contact(actor,shadow,.103,.087).position.set(.255,.0006,.368);
    const felt=[contact(actor,shadow,.084,.095),contact(actor,shadow,.084,.095)];
    const cardShadow=contact(actor,shadow,.111,.111), chipShadow=contact(actor,shadow,.06,.056);
    const seed=index*2.399;
    const height=(avatar==='rabbit'||avatar==='deer') ? .464 : .485;
    let lastScene, lastAge=0;
    const pose={}, origin={};

    // Time is wall time in seconds; age starts at the action, even if the
    // camera cuts in late. Blend only the bones, never the release time.
    actor.userData.pose=(scene,t,time,held=0,faceYaw=0,face={},gesture={})=>{
      if(scene!==lastScene || t<lastAge) {
        Object.assign(origin,pose);
        lastScene=scene;
      }
      lastAge=t;
      const {stance}=gesture;
      const u=time*(stance?.breath??1.82)+seed, breath=face.still ? 0 : Math.sin(u);
      const cycle=face.still ? 0 : (time+seed)%10, sweep=face.still ? 0 : Math.sin(u*.46);
      const retired=scene==='folded'?1:scene==='fold'?ramp(t,.43,.9):0;
      const check=scene==='check', fold=scene==='fold', shove=scene==='call'||scene==='bet'||scene==='raise';
      const impact=.44, effort=scene==='raise' ? 1 : scene==='bet' ? .62 : .28;
      const released=t>=impact;
      pose.faceYaw=faceYaw;
      pose.glance=scene==='folded'?pulse(cycle,3.4,4.45,5.25,6.4):0;
      const {kind,amount=0}=gesture;
      if(amount || pose.side===undefined) pose.side=gesture.side??1;
      pose.wave=gesture.wave??0;
      pose.beat=gesture.beat??0;
      // An interrupt lowers the disc at its current angle, without rewinding.
      if(scene==='idle' && kind==='twirl') pose.twirlPhase=gesture.phase??0;
      for(const key of ['roll','lift','slide','twirl','bridge','smooth','stretch','drum','cuff','watch']) {
        pose[key]=scene==='idle' && key===kind ? amount : 0;
      }
      for(const key of ['fan','shield','corner','double','slidePeek','stackPeek','splitPeek']) {
        pose[key]=scene==='peek' && key===kind ? amount : 0;
      }
      pose.secondCard=scene==='peek' && kind==='double' ? pose.beat : 0;
      pose.retired=retired;
      pose.peek=scene==='peek' ? (kind ? Math.max(amount,pose.secondCard) : pulse(t,.045,.39,.74,1.065)) : 0;
      pose.recheck=scene==='recheck' ? amount*pose.side : 0;
      pose.think=scene==='think'?ramp(t,0,.32):0;
      pose.win=scene==='win'?pulse(t,0,.39,.73,1.33):0;
      pose.show=scene==='show'?pulse(t,0,.32,.64,1.02):0;
      pose.tap=check?pulse(t,0,.21,.56,.85):0;
      pose.knock=check?pulse(t,.01,.18,.205,.3)+pulse(t,.3,.404,.42,.495)+.31*pulse(t,.495,.598,.615,.84):0;
      pose.take=fold?pulse(t,.005,.225,.481,.837):0;
      pose.send=fold?pulse(t,.205,impact,.47,.787):0;
      pose.reach=shove?pulse(t,.004,.227,.47,.827):0;
      pose.push=shove?pulse(t,.218,impact,.49,.84):0;
      pose.power=pose.push*effort;
      // An action can interrupt a look. Ease the wrists back to the felt
      // without moving the contact frame of the incoming action.
      const settle=scene==='think' ? .26 : .15;
      if(t<settle) {
        const blend=ramp(t,0,settle);
        for(const k in pose) if(k!=='side') pose[k]=mix(origin[k]??pose[k],pose[k],blend);
      }
      const {glance,peek,think,win,show,tap,knock,take,send,reach,push,power,roll,lift,slide,watch,cuff}=pose;
      const handle=roll+lift+slide+pose.twirl;
      const observe=watch*pose.side;
      const rest=pose.retired;
      const active=peek+.56*Math.abs(pose.recheck)+.68*think+.4*tap+.59*take+.43*reach+.44*push;
      // Keep the gaze over the cards during a forward reach.
      const room=1-.8*clamp(active);
      const tilt=(face.tilt??0)*room, nod=(face.nod??0)*room;
      // Rest the weight on one elbow. Let the shoulders settle across to
      // the other side occasionally, without sliding either hand on the felt.
      const phase=stance && !face.still ? ((time+stance.offset)%stance.period)/stance.period : 0;
      const shift=pulse(phase,.13,.28,.57,.76);
      const bank=(stance?.bank??0)*(1-1.42*shift)*room;
      const bearing=((stance?.lean??0)+.026*shift+.017*pose.bridge+.031*pose.smooth-.024*pose.stretch)*room;
      const lean=.172*active-.106*rest-.086*win+.044*power+.031*(face.lean??0)*room+.056*cuff+.048*pose.corner+bearing;
      jacket.rotation.set(lean,.079*(reach-take)+.108*observe+.075*cuff*pose.side+1.34*bank,-.035*take+.009*tilt+bank);
      jacket.position.set(-.012*take-.22*bank,.004*breath-.019*active+.009*win-.08*Math.abs(bank),.015*active);
      const down=clamp(active+.46*glance*(1-watch)+.48*handle+.62*cuff);
      neck.position.set(.008*sweep,height-.008*active,.02);
      neck.rotation.set(.051+.39*down-.09*win+.073*nod-.31*bearing,.085*sweep-.84*bank+.26*glance*(index%2?1:-1)*(1-watch)+pose.faceYaw+
        .17*handle+.43*observe+.12*pose.shield*pose.side+.14*(pose.secondCard-pose.double*(1-pose.secondCard)),
        .015*breath-.55*bank-.066*peek-.069*tap+.084*win+.088*tilt-.11*observe+.09*pose.corner*pose.side,'YXZ');
      const tableAmount=pose.slidePeek+pose.stackPeek+pose.splitPeek;
      const travel=ramp(tableAmount,.32,.94);
      const rise=clamp(pose.beat)*ramp(tableAmount,.78,.97);
      if(tableAmount) {
        const scan=pose.wave*rise;
        neck.rotation.x+=.105*pose.slidePeek+.056*rise;
        neck.rotation.y+=.15*pose.stackPeek*pose.side+(pose.splitPeek ? .22 : .07)*scan;
        neck.rotation.z+=.115*pose.stackPeek*pose.side-.075*pose.splitPeek*scan;
        neck.position.x+=.024*pose.splitPeek*scan+.016*pose.stackPeek*pose.side;
      }
      if(pose.recheck) {
        neck.rotation.x+=.075*Math.abs(pose.recheck);
        neck.rotation.y+=.107*pose.recheck;
        neck.rotation.z+=.058*pose.recheck;
      }
      // Quiet observation uses less head travel and no flinch. A response
      // to a bet takes over the gaze completely without shifting the wrists.
      const glanceAt=gesture.observe;
      const target=gesture.reaction ?? (glanceAt && {
        yaw:glanceAt.yaw,eyes:glanceAt.eyes,look:.63*glanceAt.look,lift:.41*glanceAt.look
      });
      const expression=target ? faceRaiser(jacket,neck,face,down,target) : face;
      neck.position.applyQuaternion(jacket.quaternion).add(jacket.position);
      head.userData.animate?.(time,down*(1-(target?.lift??0)),expression);

      left.pose(
        -.165+.083*peek+.098*take+.012*send-.017*tap-.047*show+.079*rest,
        .040+.064*peek+.005*take+.011*send+.045*knock+.073*show+.062*rest,
        .29-.042*peek-.013*take+.139*send-.018*tap-.068*rest,
        .37-.064*peek+.125*take-.22*tap+.63*rest-.24*show,
        -.422*peek-.19*knock+.02*take-.65*show-.06*rest,
        -.29*peek+.149*show+.13*rest,
        .02*peek+.06*rest-.02*take,knock);
      right.pose(
        .146-.062*peek+.068*reach-.079*push+.052*win+.063*show-.065*rest,
        .040+.063*peek+.008*reach-.002*push+(.18+.022*breath)*win+.074*show+.026*rest+
          (shove ? .041*effort*pulse(t,0,.123,.147,.229) : 0),
        .291-.039*peek-.022*reach+.118*push-.063*win-.071*rest,
        -.454+.148*peek+.097*reach-.097*push-.64*rest+.3*win+.22*show,
        -.4*peek-.04*reach-.029*power-1.34*win-.64*show,
        .29*peek-.4*win-.12*rest,
        .96*win-.04*reach+.097*rest,0);

      // Tuck one forearm back along the rail. Release it as the player reaches
      // for the cards or chips. The wrist stays planted while the torso shifts.
      const tucked=stance?.tuck??0;
      if(tucked) {
        const side=Math.sign(tucked), hand=side>0 ? right:left;
        const amount=Math.abs(tucked)*(1-clamp(peek+take+tap+reach+win+show+rest+.37*think));
        hand.move(amount,side*.106,.040,.205);
        hand.turn(amount,-side*1.14,0,0);
      }
      idleHands(left,right,pose);
      handleChip(pose);
      const visible=held>0 && scene!=='folded' && scene!=='win' && scene!=='show' && scene!=='rest' && !(fold&&released);
      const cardX=-.015*send, cardZ=.39-.035*peek+.13*send;
      for(let i=0;i<2;i++) {
        const back=backs[i], sign=i?1:-1;
        back.visible=visible && i<held;
        if(!back.visible) continue;
        if(pose.recheck) {
          recheckCorner(i?right:left,back,sign,pose.recheck,edge,tip);
          continue;
        }
        if(tableAmount) {
          tablePeek(i?right:left,back,sign,pose,tableAmount,travel,rise,edge,tip);
          continue;
        }
        back.position.set(cardX+sign*(.023+.007*peek-.014*send),.001+.004*i+.073*peek+.012*send,cardZ+.002*i);
        back.rotation.set(1.17*peek+.065*send,-.15*sign+.37*send,.17*peek*sign,'XYZ');
        peekHand(i?right:left,back,sign,pose,edge,tip);
      }
      for(let i=0;i<2;i++) {
        const hand=i?right:left, w=hand.palm.position;
        hand.connect(jacket);
        felt[i].position.set(w.x+(i?-.022:.022),.00055,w.z+.055);
        felt[i].visible=w.y<.135 && rest<.7;
        felt[i].scale.setScalar(1.14-clamp(w.y*6));
      }
      cardShadow.visible=visible;
      cardShadow.position.set(cardX,.0004,cardZ);
      cardShadow.scale.x=1+travel*(pose.splitPeek ? .54 : pose.stackPeek ? -.27 : 0);
      if(tableAmount && held===2) {
        cardShadow.position.x=(backs[0].position.x+backs[1].position.x)*.5;
        cardShadow.position.z=(backs[0].position.z+backs[1].position.z)*.5;
      }
      chips.visible=chipShadow.visible=!(shove && released);
      chips.position.set(.19-.11*push,.0008,.407+.113*push);
      chipShadow.position.set(chips.position.x,.00045,chips.position.z);
    };
    actor.userData.pose('idle',0,0,0);
    return actor;
  }

  window.PlayerBody={create};
})();
