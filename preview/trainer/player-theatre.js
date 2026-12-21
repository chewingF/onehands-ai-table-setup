(() => {
  'use strict';

  // The cels contain no cards or hands. The articulated sleeves, gloves and props
  // below are drawn from the pose, so a finger can actually meet the felt.
  const files = {
    panther:['preview/trainer/brand/rig/panther.webp','preview/trainer/brand/rig/panther-down.webp'],
    ram:['preview/trainer/brand/rig/ram.webp','preview/trainer/brand/rig/ram-down.webp'],
    owl:['preview/trainer/brand/rig/owl.webp','preview/trainer/brand/rig/owl-down.webp'],
    crane:['preview/trainer/brand/rig/crane.webp','preview/trainer/brand/rig/crane-down.webp'],
    fox:['preview/trainer/brand/rig/fox.webp','preview/trainer/brand/rig/fox-down.webp'],
    wolf:['preview/trainer/brand/rig/wolf.webp','preview/trainer/brand/rig/wolf-down.webp'],
    leopard:['preview/trainer/brand/rig/leopard.webp','preview/trainer/brand/rig/leopard-down.webp'],
    bear:['preview/trainer/brand/rig/bear.webp','preview/trainer/brand/rig/bear-down.webp'],
    deer:['preview/trainer/brand/rig/deer.webp','preview/trainer/brand/rig/deer-down.webp'],
    rabbit:['preview/trainer/brand/rig/rabbit.webp','preview/trainer/brand/rig/rabbit-down.webp'],
    raven:['preview/trainer/brand/rig/raven.webp','preview/trainer/brand/rig/raven-down.webp'],
    tiger:['preview/trainer/brand/rig/tiger.webp','preview/trainer/brand/rig/tiger-down.webp'],
  };
  const cast = {
    // coat, head size, jaw height, horizontal offset, shoulder span
    panther:[3,226,202,0,284], ram:[0,251,213,0,302], owl:[2,214,202,0,278],
    crane:[5,226,206,27,244], fox:[1,225,204,0,264], wolf:[3,226,205,0,288],
    leopard:[1,220,201,0,284], bear:[0,231,210,0,320], deer:[2,240,219,0,270],
    rabbit:[4,225,211,0,245], raven:[3,224,209,9,268], tiger:[4,233,210,0,305]
  };
  // Only these forward cels are painted in three-quarter profile.
  const profileHeads=new Set(['ram','crane','fox','wolf','leopard','deer','raven']);
  const fabrics = [
    ['#08080a','#302727','#664337','#c4884e'], ['#07140f','#143c2b','#416243','#daa15a'],
    ['#200e0e','#5a171b','#a13a29','#efa757'], ['#674732','#c59865','#ffe0a3','#ffedc0'],
    ['#08070a','#211e1c','#4a4036','#ba8b55'], ['#380e0d','#911e15','#cc4730','#f7ac4b']
  ];
  const pictures = new Map();
  function bitmap(src) {
    if (!pictures.has(src)) {
      const image = new Image();
      image.src = src;
      pictures.set(src, image.decode().then(() => image).catch(error => {
        pictures.delete(src);
        throw error;
      }));
    }
    return pictures.get(src);
  }

  const coats='preview/trainer/brand/rig/coats.webp';

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = n => Math.max(0,Math.min(1,n));
  const mix = (a,b,t) => a+(b-a)*t;
  const ease = n => n*n*(3-2*n);
  const ramp = (time, from, to) => ease(clamp((time-from)/(to-from)));
  const pulse = (time,a,b,c,d) => ramp(time,a,b)*(1-ramp(time,c,d));
  const paint = (c, color, ink = '', weight = 1) => {
    if (color) { c.fillStyle=color; c.fill(); }
    if (ink) { c.strokeStyle=ink; c.lineWidth=weight; c.stroke(); }
  };
  function ellipse(c,x,y,w,h,color,ink,weight) {
    c.beginPath(); c.ellipse(x,y,w,h,0,0,Math.PI*2); paint(c,color,ink,weight);
  }
  function line(c,x,y,x1,y1,color,width) {
    c.beginPath(); c.moveTo(x,y); c.lineTo(x1,y1); paint(c,null,color,width);
  }
  function shade(c,x,y,x1,y1,colors) {
    const g=c.createLinearGradient(x,y,x1,y1);
    colors.forEach((h,i) => g.addColorStop(i/(colors.length-1),h));
    return g;
  }

  // Draw a tapered section between two skeletal joints, in its own local
  // coordinates. The lit edge, pinstripes and cuffs follow the moving elbow.
  function sleeve(c, from, to, radii, coat, forearm) {
    const dx=to[0]-from[0], dy=to[1]-from[1];
    const length=Math.hypot(dx,dy);
    const [r,t]=radii, [dark,mid,light,gold]=fabrics[coat];
    c.save();
    c.translate(...from);
    c.rotate(Math.atan2(dy,dx));
    if (dx < 0) c.scale(1,-1);
    c.beginPath();
    c.moveTo(-r*.86,0);
    c.quadraticCurveTo(-r*.79,-r*1.18,r*.38,-r*.98);
    c.lineTo(length*.69,-t*.97);
    c.lineTo(length*.76,-t*1.08);
    c.lineTo(length,-t);
    c.quadraticCurveTo(length+t*.52,0,length,t);
    c.lineTo(length*.48,t*1.12);
    c.quadraticCurveTo(-r*.95,r*1.36,-r*.86,0);
    paint(c,shade(c,0,-r,0,r,[gold,light,mid,mid,dark,dark]),'#120e0d',4);
    c.save(); c.clip();
    if (coat === 0 || coat === 3) {
      for (let i=-3;i<=3;i++) {
        c.beginPath();c.moveTo(-r,i*r*.262);c.quadraticCurveTo(length*.25,i*r*.35,length+t,i*t*.28);
        paint(c,null,coat===3?'#4b2b1bcc':'#e8bd807f',1.5);
      }
    }
    for (let i=0;i<13;i++) {
      const x=length*.47-i*3;
      line(c,x,t+5,x+19,t*.37+(i%3)*1.8,'#09070877',1.5);
    }
    c.beginPath(); c.moveTo(-r,-r*.5);c.lineTo(length*.48,-t*.36);
    c.lineTo(length*.22,-t*.61);c.lineTo(-r,-r*.64);paint(c,'#10080765');
    line(c,-4,-r*.93,length*.56,-t*.91,'#ffd79791',2);
    c.restore();
    if (forearm) {
      ellipse(c,length,0,9,t,'#140e0a',gold,1.2);
      for (let i=0;i<2;i++) ellipse(c,length-11-i*11,13,4,4,'#a16c38','#130f09',2);
      c.fillStyle='#dfc391';c.fillRect(length,-t*.78,11,1.56*t);
      ellipse(c,length+10,0,6,t*.78,'#39261b','#ffebbc',2);
    }
    c.restore();
  }

  // Four individually curling fingers plus an opposing thumb. The palm
  // rotates about the wrist. Lifting the tapping fingers precedes each knock.
  function glove(c, x,y, mirror,angle,grip, lift, spread, ring) {
    c.save(); c.translate(x,y); c.scale(mirror,1); c.rotate(angle);
    const leather=shade(c,0,-18,0,20,['#916641','#514032','#272221','#110e0e']);
    ellipse(c,22,-11,22,10,'#211917','#100c09',3);
    c.beginPath(); c.moveTo(-7,-13);
    c.bezierCurveTo(7,-20,16,-22,29,-21);
    c.lineTo(45,-16); c.lineTo(44,13);
    c.bezierCurveTo(23,22,10,20,-7,14);
    c.quadraticCurveTo(-13,0,-7,-13);
    paint(c,leather,'#100b09',3);
    line(c,-5,-13,19,-20,'#f4bf79',2.2);
    for (let f=3;f>=0;f--) {
      const start=32-Math.abs(1-f)*2, sy=f*9-14;
      const length=[29,33,29,23][f];
      const flex=grip*(f<2 ? .86 : 1.15);
      const jointX=start+length*.55*Math.cos(flex);
      const jointY=sy-5-lift*(f===0?1:f===1 ? .85 : .28)+spread*(f-1);
      const endX=jointX+length*.48*Math.cos(flex*1.7+.36);
      const endY=jointY+7+12*Math.sin(flex)+2*(f>1);
      for (const [color,weight] of [['#100b09',13],['#483629',9]]) {
        c.beginPath();c.moveTo(start-5,sy);c.lineTo(jointX,jointY);c.lineTo(endX,endY);paint(c,null,color,weight);
      }
      line(c,start-3,sy-4,jointX,jointY-4,f===0?'#ffd597':'#a88258',2);
      line(c,jointX+2,jointY-3,endX+2,endY-2,'#ad8354',1.4);
      line(c,7,sy*.82,start-9,sy,'#100a09b3',2);
      if (ring && f===2) line(c,start-3,sy-5,start-2,sy+3,'#ffcb67',4);
    }
    c.restore();
  }

  const chipStep=5.7, topChipY=353-chipStep;
  function chip(c,x,y,n,red=true) {
    const light=red?'#ec5130':'#258770', dark=red?'#831b11':'#134236';
    for (let i=0;i<n;i++) {
      const cy=y-i*chipStep;
      ellipse(c,x,cy+3,19,7,dark,'#230e0b',2);
      for(const offset of [-13,-2,10]) line(c,x+offset,cy+2,x+offset,cy+8-Math.abs(offset)/4,'#ffdda0',4);
      ellipse(c,x,cy,19,7,light,'#451810',1.7);
      if (i===n-1) {
        ellipse(c,x,cy,13,5,dark,'#ffdb9b',1.6);
        line(c,x-4,cy,x+4,cy,'#f9d199',2);
      }
    }
  }
  function cards(c,p,count) {
    c.save(); c.translate(p.cardX,p.cardY); c.rotate(p.cardAngle);
    // Each hand lifts its own back. Keep the raised corner in front of the
    // other card, including while the two hands trade places on a double look.
    const order=count===1 ? [-1] : p.leftLift>p.rightLift ? [1,-1] : [-1,1];
    for(const sign of order) {
      const lift=sign<0 ? p.leftLift : p.rightLift, tilt=lift+p.cardTilt;
      const high=27+tilt*53, gap=13+tilt*3+p.fan*9;
      c.save();
      c.translate(sign*gap,-lift*90);
      c.rotate(sign*(.08+tilt*.15+p.fan*.12));
      if (sign*p.corner>0) c.transform(1,-.34*p.corner,0,1,0,-9*Math.abs(p.corner));
      c.beginPath();
      c.roundRect(-27,-high,54,high,4);paint(c,'#96261b','#ffe6bd',3.4);
      c.beginPath();c.roundRect(-23,-high+4,46,high-8,2);paint(c,null,'#ffc386',1.2);
      for(let k=0;k<5;k++) line(c,-21+k*8,-high+6,-11+k*8,-6,'#ffc68959',1);
      ellipse(c,0,-high*.5,11,high*.22,'#25150f','#f3c68c',1.5);
      c.fillStyle='#f4c27d';c.font='bold '+Math.round(high*.38)+'px Georgia';c.textAlign='center';c.fillText('♠',0,-high*.39);
      c.restore();
    }
    c.restore();
  }

  const durations = {peek:1080,recheck:760,check:870,call:880,bet:920,raise:990,fold:930,show:1120,win:1380};
  const impact = Object.freeze({check:300, call:440,bet:440,raise:440,fold:440});
  const finish = scene => scene === 'fold' ? 'folded' : ['win','show'].includes(scene) ? 'rest' : 'idle';

  function pose(scene, elapsed, phase, index, habit) {
    const t=elapsed, wave=Math.sin(phase);
    const cycle=(phase*(.82+index*.05)) % 13;
    const glance=scene==='folded' ? pulse(cycle,6,7.3,8.6,10) : 0;
    const peek=scene==='peek' ? Math.max(habit.amount,habit.beat) : 0;
    const think=scene==='think' ? ramp(t,0,350) : 0;
    const win=scene==='win' ? pulse(t,0,390,730,1330) : 0;
    const fold=scene==='fold', checks=scene==='check';
    const retired=scene==='folded'?1:fold?ramp(t,430,900):0;
    const shove=['call','bet','raise'].includes(scene);
    const effort=scene==='raise' ? 1 : scene==='bet' ? .65 : .3;
    const reach=shove ? pulse(t,10,244,456,835) : 0;
    const push=shove ? ramp(t,230,455)*(1-ramp(t,495,870)) : 0;
    const flick=fold ? pulse(t,15,240,454,829) : 0;
    const castOut=fold ? pulse(t,228,460,505,812) : 0;
    const tap=checks ? pulse(t,0,214,555,837) : 0;
    const knock=checks ? pulse(t,25,200,207,300)+pulse(t,300,414,420,495)+pulse(t,495,598,615,840) : 0;
    const show=scene==='show'?pulse(t,0,320,640,1020):0;
    const tilt=peek+think*.66+flick*.48+reach*.37+tap*.24+show*.4;
    const forward=peek*.86+think*.75+tap*.55+reach*(.51+.33*effort)+flick*.6-win*.42-retired;
    const gaze=think>0 ? think*(.74+wave*.13) : tilt+glance*.65;
    // Each seat gets its own cadence, never conditioned on hidden information.
    const breathe=Math.sin(phase*(1+(index%3)*.12));
    const headX=9*Math.sin(phase*.52)+glance*(index%2?10:-9)-flick*9+win*8;
    const headY=4*breathe+glance*13+25*peek+think*16+tap*(6-5*knock)+flick*14+reach*13-win*8;
    const roll=.046*wave-glance*.107+peek*.09-tap*.08+win*.09-retired*.075;
    const rhythm=index%2?1:-1;
    const lw=[
      106+wave*3+glance*10+retired*12+peek*18+flick*10+castOut*61+tap*37+retired*24+show*36,
      325+2*breathe-77*peek-14*flick+36*castOut+6*tap-54*knock-retired*26-show*51,
      .16-.49*peek-.15*tap+.21*castOut-.23*knock, .32+.47*tap-.3*flick-.25*peek, 8*knock, tap*2
    ];
    const rw=[
      309-8*rhythm-28*retired-peek*37-reach*3-push*44-retired*11+win*19,
      318+rhythm*6-65*peek-(19+16*effort)*reach+(48+16*effort)*push-22*retired-96*win+2*breathe,
      .28-.57*peek+.4*reach-.23*push-.94*win,
      .48-.26*peek-(.15+.25*effort)*push+.56*win, 0, push*3
    ];
    const p={peek,retired,forward,gaze,headX,headY,roll,lw,rw,breathe,push,shove,tap,
      cardX:189+castOut*38+peek*9, cardY:362-flick*24+castOut*54,
      cardTilt:flick*.4, cardAngle:-.08+peek*.04+castOut*.39,
      leftLift:peek,rightLift:peek,corner:0,fan:0,cuff:0,brace:0,turn:0,
      chipX:266,chipY:topChipY,chipAngle:0,chipScale:1,active:0};
    const {stance}=habit;
    const shift=pulse(((phase/2.1+stance.offset)%stance.period)/stance.period,.13,.28,.57,.76);
    const bank=stance.bank*(1-1.42*shift)*(1-.76*tilt);
    p.headX-=bank*205;
    p.roll-=bank*.69;
    p.forward+=(stance.lean+.026*shift)*(1-.76*tilt)*4;
    p.bank=bank;
    const tucked=stance.tuck>0 ? p.rw : p.lw;
    const relax=Math.abs(stance.tuck)*(1-Math.min(1,peek+flick+tap+reach+win+show+retired+.37*think));
    tucked[0]=mix(tucked[0],200+Math.sign(stance.tuck)*77,relax);
    tucked[1]=mix(tucked[1],301,relax);
    tucked[2]=mix(tucked[2],.01,relax);
    if (peek) lookAtCards(p,habit);
    if (scene==='recheck') recheckCorner(p,habit);
    if (scene==='idle' && habit.amount) idleGesture(p,habit);
    return p;
  }

  // The same normalized cue drives the 3D table and this 400 px fallback.
  // Offsets below are in the cel's coordinates, never in screen pixels.
  function lookAtCards(p,{kind,amount:a,side,beat,wave}) {
    const near=side>0 ? p.rw : p.lw, far=side>0 ? p.lw : p.rw;
    if (kind==='fan') {
      p.fan=a;
      p.lw[0]-=10*a; p.rw[0]+=10*a;
      p.lw[5]=p.rw[5]=3*a;
    } else if (kind==='shield') {
      p.leftLift=p.rightLift=.62*a;
      near[0]-=side*18*a; near[1]-=3*a; near[2]+=.29*a;
      far[1]+=35*a; far[3]+=.26*a;
      p.headX+=side*16*a;
      p.roll-=side*.12*a;
    } else if (kind==='corner') {
      p.leftLift=p.rightLift=.14*a;
      p.corner=side*a;
      near[0]+=side*6*a; near[1]+=56*a; near[3]+=.28*a;
      far[1]+=83*a; far[2]+=.48*a;
      p.headX+=side*19*a; p.headY+=21*a;
      p.roll+=side*.12*a; p.forward+=.24*a;
    } else if (kind==='double') {
      p.leftLift=side<0 ? a : beat;
      p.rightLift=side<0 ? beat : a;
      near[1]+=77*(p.peek-a); far[1]+=77*(p.peek-beat);
      p.headX+=side*(a-beat)*20;
      p.roll+=side*(a-beat)*.13;
    } else if (kind==='stackPeek' || kind==='slidePeek' || kind==='splitPeek') {
      const stack=kind==='stackPeek', pull=kind==='slidePeek';
      const travel=ramp(a,.32,.94), rise=beat*ramp(a,.78,.97);
      p.fan=travel*(stack ? -1.14 : pull ? -.38 : 1.68);
      p.leftLift=p.rightLift=rise*(stack ? .43 : pull ? .32 : .26);
      p.cardY-=travel*(pull ? 28 : 7);
      p.cardX+=stack ? 16*side*travel : 0;
      p.cardAngle+=stack ? side*travel*.18 : 0;
      for (const sign of [-1,1]) {
        const wrist=sign<0 ? p.lw : p.rw;
        wrist[0]=mix(wrist[0],p.cardX+sign*(68+9*p.fan),a);
        wrist[1]=mix(wrist[1],p.cardY-22-96*p.leftLift,a);
        wrist[2]+=.33*a;
      }
      if (stack) {far[1]-=23*rise; far[2]-=.77*rise; far[3]+=.45*rise;}
      p.headX+=stack ? side*21*a : (pull ? 5 : 19)*wave*rise;
      p.headY+=a*(pull ? 22 : 13);
      p.roll+=stack ? side*.14*a : -.1*wave*rise;
    }
  }

  function recheckCorner(p,{amount:a,side}) {
    const hand=side>0 ? p.rw : p.lw;
    const touch=ramp(a,0,.49), rise=ramp(a,.49,1);
    p.corner=side*.79*rise;
    p.leftLift=p.rightLift=.06*rise;
    hand[0]=mix(hand[0],p.cardX+side*79,touch);
    hand[1]=mix(hand[1],324-15*rise-8*Math.sin(touch*Math.PI),touch);
    hand[2]=mix(hand[2],.1-.08*rise,touch);
    hand[3]=mix(hand[3],.33+.17*rise,touch);
    p.gaze=.83*a;
    p.headX+=side*10*a; p.headY+=20*a;
    p.roll+=side*.07*a; p.forward+=.47*a;
  }

  function idleGesture(p,{kind,amount:a,side,wave,beat,phase}) {
    const hand=side>0 ? p.rw : p.lw, other=side>0 ? p.lw : p.rw;
    p.active=a;
    if (kind==='watch') {
      p.headX+=side*a*(21+wave*4);
      p.roll+=side*a*.16;
      p.headY+=a*(5+beat*4);
    } else if (kind==='drum') {
      // Lift only the fingertips near the sleeve. No forward reach, impact
      // rings or action timing from the check animation.
      hand[0]+=side*11*a; hand[1]+=7*a;
      hand[3]+=.18*a; hand[4]=beat*17*a; hand[5]=2*a;
    } else if (kind==='cuff') {
      p.cuff=side*a;
      hand[0]=mix(hand[0],200+side*(4+wave*6),a);
      hand[1]=mix(hand[1],286+wave*4,a);
      hand[3]+=.3*a;
      other[0]=mix(other[0],200-side*52,a);
      other[1]=mix(other[1],297,a);
      other[2]-=.45*a;
      p.gaze=.72*a; p.headY+=a*13; p.headX-=side*a*9;
    } else if (kind==='bridge') {
      for (const sign of [-1,1]) {
        const wrist=sign<0 ? p.lw : p.rw;
        wrist[0]=mix(wrist[0],200+sign*62,a);
        wrist[1]=mix(wrist[1],306+wave*2,a);
        wrist[2]=mix(wrist[2],.04,a);
        wrist[3]=mix(wrist[3],.11,a);
      }
    } else if (kind==='smooth' || kind==='stretch') {
      const stretch=kind==='stretch';
      hand[0]=mix(hand[0],200+side*(96+wave*(stretch ? 6 : 21)),a);
      hand[1]=mix(hand[1],stretch ? 290-9*wave : 317+wave*3,a);
      hand[2]=mix(hand[2],stretch ? -.26-.2*wave : .05,a);
      hand[3]=mix(hand[3],stretch ? .33-.32*wave : .1,a);
      hand[5]=a*(stretch ? 3*(1+wave) : 1.8);
    } else if (kind==='twirl') {
      const upright=ramp(a,.59,1), spin=ramp(phase,.21,.79)*Math.PI*2;
      p.chipX-=upright*(27+3*wave);
      p.chipY-=upright*14;
      p.chipAngle=upright*Math.PI*.5;
      p.chipScale+=upright*(2.1*Math.abs(Math.cos(spin))-.55);
      p.rw[0]=mix(p.rw[0],p.chipX+53,a);
      p.rw[1]=mix(p.rw[1],p.chipY-23,a);
      p.rw[2]+=.1*a; p.rw[3]-=.26*a;
    } else if (kind==='roll' || kind==='lift' || kind==='slide') {
      // Chips are always stacked at screen right. Carry just the top chip
      // and lock the fingertips to its path back to the stack.
      const roll=kind==='roll', lift=kind==='lift';
      p.chipX+=a*(roll ? -24+wave*5 : lift ? -18 : -9+wave*9);
      p.chipY-=a*(roll ? 42+wave*4 : lift ? 65+wave*5 : 2);
      p.chipAngle=a*(roll ? 1.28+wave*.64 : lift ? -.36+wave*.14 : 0);
      p.chipScale+=a*(roll ? .85 : lift ? .52 : 0);
      p.rw[0]=mix(p.rw[0],p.chipX+48,a);
      p.rw[1]=mix(p.rw[1],p.chipY-19,a);
      p.rw[2]+=a*(roll ? .19+wave*.16 : .08);
      p.rw[3]+=a*(roll ? .23 : lift ? .15 : -.23);
    }
  }

  // Let a glance interrupt the habitual head pose without moving the hands
  // off their props. The right half of the fallback table mirrors the cel.
  function turnToPlay(p,{look,yaw,eyes,lift,brace},facing) {
    const turn=Math.sin(yaw*look)*facing;
    // Eyes lead the head. Release a prior sideways glance first, so even
    // the more restrained characters turn toward the correct seat.
    p.gaze*=1-eyes;
    p.headX=p.headX*(1-eyes)+30*turn;
    p.headY=p.headY*(1-eyes)-11*lift;
    p.roll=p.roll*(1-eyes)+.11*turn;
    p.turn=turn;
    p.brace=brace;
    p.active=Math.max(p.active,look,eyes,lift,brace);
  }

  function watchSeat(p,{look,yaw,eyes},facing) {
    const turn=Math.sin(.63*look*yaw)*facing;
    p.gaze*=1-eyes;
    p.headX=mix(p.headX,32*turn,look);
    p.headY-=4*look;
    p.roll=mix(p.roll,.086*turn,look);
    p.bank-=.041*turn;
    p.turn=turn;
    p.active=Math.max(p.active,look,eyes);
  }

  function blend(a,b,t) {
    for (const k of Object.keys(b)) {
      if (Array.isArray(b[k])) b[k]=b[k].map((v,i) => mix(a[k][i],v,t));
      else if (typeof b[k]==='number') b[k]=mix(a[k],b[k],t);
    }
    return b;
  }

  // The non-WebGL cast has six painted jackets. The pearls follow the
  // embroidered collar and stay behind the chin when a player looks down.
  function pearls(c, width) {
    c.save();
    c.scale(width/280,width/280);
    for (let i=-8;i<=8;i++) {
      const angle=i*.17;
      const x=59*Math.sin(angle), y=50*Math.cos(angle);
      ellipse(c,x,y,6,6,'#f0cf9c','#381512',2);
      ellipse(c,x-1,y-2,3,2,'#fff9df');
    }
    ellipse(c,0,66,11,14,'#ecbc64','#381512',2);
    ellipse(c,0,66,8,11,'#167464','#542615',1.5);
    ellipse(c,-2,63,3,4,'#99edc5');
    c.restore();
  }

  function paintRig(c, actor, p, scene, time, hand) {
    const [front,down,jackets]=actor.sheets;
    const [original,size,jaw,offset,span]=cast[actor.avatar];
    const coat=actor.gender==='female'?5:actor.gender==='male' && original===5?2:original;
    const {forward,headX,headY,gaze,roll,lw,rw,retired,breathe,peek}=p;
    const cx=200+headX*.34, drop=forward*14+breathe*3;
    const scale=1+forward*.055;
    const shoulder=span*(.37-.02*p.brace)*scale;
    const y=213+drop-7*p.brace;
    const upperY=y+21;
    const le=[47+retired*43+p.tap*32+peek*8+Math.max(0,-p.cuff)*64,309-23*retired-9*peek];
    const re=[350-29*retired-16*peek-19*p.push-Math.max(0,p.cuff)*64,309-21*retired-15*peek];
    c.clearRect(0,0,400,400);
    c.lineJoin=c.lineCap='round';
    // Far upper arms, breast, collar and head are drawn in depth order.
    sleeve(c,[cx-shoulder,upperY+shoulder*p.bank],le,[37,39],coat,false);
    sleeve(c,[cx+shoulder,upperY-shoulder*p.bank],re,[37,39],coat,false);
    const w=span*scale;
    c.save();
    c.translate(cx,y);c.rotate(-p.bank);
    c.drawImage(jackets,coat%3*384+2,Math.floor(coat/3)*384+50,380,309,
      -w/2,-52*scale,w,w*309/380);
    if (actor.gender==='female') pearls(c,w);
    c.restore();
    c.save();
    const head=Math.min(size*scale,(jaw+headY+5)/.93);
    const facing=p.turn<-.21 && profileHeads.has(actor.avatar) ? -1 : 1;
    c.translate(200+headX+offset*facing,jaw+headY);
    c.rotate(roll);
    c.scale(facing,1);
    c.drawImage(gaze>.53?down:front,-head*.5,-head*.93,head,head);
    c.restore();

    // Felt just beneath the wrists. The contact plane slopes toward the viewer.
    const shadow=shade(c,0,319,0,390,['#061912','#104938','#092e23','#051c17']);
    c.fillStyle=shadow; c.fillRect(0,320,400,83);
    line(c,0,320,400,320,'#cea76c',3);
    ellipse(c,195,349,144,19,'#04120fb3');
    ellipse(c,64,340,68,11,'#02090785');
    ellipse(c,328,340,68,11,'#02090785');
    const drawArm=(elbow,wrist,right) => {
      const [x,y,ang,grip,lift,spread]=wrist;
      const dx=x-elbow[0],dy=y-elbow[1], distance=Math.hypot(dx,dy)||1;
      sleeve(c,elbow,[x-10*dx/distance,y-10*dy/distance],[41,25],coat,true);
      glove(c,x,y,right?-1:1,ang,grip,lift,spread,actor.index%2===Number(right));
    };
    // A lifted pair sits between the two hands. Only the backs ever face camera.
    const showPair=hand && !['rest','win','show','folded'].includes(scene) &&
      !(scene==='fold' && time>=impact.fold);
    if (showPair) {
      ellipse(c,p.cardX,354,56,9,'#030707aa');
      cards(c,p,hand);
    }
    if (p.cuff>=0) drawArm(le,lw,false);
    drawArm(re,rw,true);
    if (p.cuff<0) drawArm(le,lw,false);
    chip(c,340,350,actor.index%3+3,false);
    chip(c,307,360,actor.index%2+4);
    if (!p.shove && p.chipY<topChipY) {
      chip(c,266,353,1);
      c.save();
      c.translate(p.chipX,p.chipY);
      c.rotate(p.chipAngle);
      c.scale(1,p.chipScale);
      chip(c,0,0,1);
      c.restore();
    } else if (!p.shove || time<impact.call || time>760) {
      const alpha=p.shove&&time>760?ramp(time,760,873):1;
      c.save();c.globalAlpha=alpha;
      chip(c,266-47*p.push,353+33*p.push,scene==='raise'?6:scene==='bet'?4:2);
      c.restore();
    }
    if (scene==='check') {
      for (const hit of [300,495]) {
        const amount=(time-hit)/165;
        if (amount<0 || amount>1) continue;
        c.save(); c.globalAlpha=1-amount;
        ellipse(c,190,355,18+42*amount,4+11*amount,null,'#ffdb78',4-2*amount);
        for (let i=-1;i<=1;i++) line(c,193+i*22,347,201+i*35,329-amount*16,'#ffd678',3.2);
        c.restore();
      }
    }
  }

  const running=new Set();
  let raf=0;
  function tick(now) {
    raf=0;
    for (const actor of running) actor.step(now);
    if (running.size && !raf) raf=requestAnimationFrame(tick);
  }
  function wake(actor) {
    if (!actor.visible || actor.disposed || document.hidden) return;
    running.add(actor);
    if (!raf) raf=requestAnimationFrame(tick);
  }

  function mount(host, {avatar, scene='idle', index=0, modeled=false}) {
    const actor={avatar:files[avatar]?avatar:'owl',gender:host.dataset.gender,index,modeled,visible:true,disposed:false,step};
    let canvas,context,observer,fallbackStarted=false,staticFallback=false;
    let last,previous,started=performance.now(),painted=-Infinity,hand=true,follow,pace=1;
    let handNumber=0, habits=PlayerHabits.create(actor.avatar,index,handNumber);
    const reaction=PlayerReaction.create(actor.avatar,index);
    const facing=Number(host.closest('.oh-seat')?.style.getPropertyValue('--seat-facing')) || 1;
    const seed=index*2.483;
    function play(kind,options={}) {
      const now=performance.now();
      if (options.snap || (scene==='idle' && kind!=='idle')) reaction.reset();
      scene=kind;
      pace=kind==='recheck' ? options.pace ?? 1 : 1;
      started=options.at ?? now;
      follow=options.after;
      previous=options.snap ? null : last;
      host.dataset.motion=scene;
      painted=-Infinity;
      wake(actor);
    }
    function step(now) {
      if (actor.disposed || !host.isConnected) return destroy();
      if (!actor.visible || document.hidden) return running.delete(actor);
      const still=reduced.matches;
      let age=Math.max(0,now-started)/pace;
      const duration=durations[scene];
      if (duration && (still || age>=duration)) {
        play(follow ?? finish(scene),{at:now,snap:still});
        age=0;
      }
      if (now-painted < (duration || age<400 ? 24 : scene==='think' || last?.active>0 ? 42 : 88)) return;
      painted=now;
      if (actor.sheets) {
        const gesture=reaction.sample(habits,scene,age/1000,now/1000,still);
        const p=pose(scene,still?700:age,still?seed:now*.0021+seed,index,gesture);
        if (gesture.reaction) turnToPlay(p,gesture.reaction,facing);
        else if (gesture.observe) watchSeat(p,gesture.observe,facing);
        const settle=scene==='think' ? 260 : 175;
        last=previous && age<settle && !still ? blend(previous,p,ramp(age,0,settle)) : p;
        paintRig(context,actor,last,scene,age,hand);
      }
      const progress=Math.min(1,age/(durations[scene]||850)).toFixed(2);
      if (host.dataset.progress!==progress) host.dataset.progress=progress;
      if ((actor.modeled || actor.sheets) && !host.dataset.ready) host.dataset.ready='true';
      // The scene owns breathing, eye movements and props in the 3D view.
      // After a steady pose settles there is no need for a second frame loop.
      if (still || (!actor.sheets && progress==='1.00' && !duration)) running.delete(actor);
    }
    const refresh=() => {painted=-Infinity;wake(actor);};
    function resetReaction() {
      reaction.reset();
      refresh();
    }
    function useFallback() {
      if (actor.disposed || fallbackStarted) return;
      fallbackStarted=true;
      actor.modeled=false;
      delete host.dataset.ready;
      const placeholder=() => {
        if (actor.disposed) return;
        staticFallback=true;
        canvas.remove();
        host.classList.remove('pt-rig');
      };
      canvas=document.createElement('canvas');
      canvas.width=canvas.height=400;
      canvas.setAttribute('aria-hidden','true');
      context=canvas.getContext('2d');
      if (!context) return placeholder();
      host.append(canvas);
      observer=new IntersectionObserver(([entry]) => {
        actor.visible=entry.isIntersecting;
        if (actor.visible) wake(actor);
        else running.delete(actor);
      });
      observer.observe(host);
      Promise.all([...files[actor.avatar],coats].map(bitmap)).then(images => {
        if (actor.disposed) return;
        actor.sheets=images;
        refresh();
      }).catch(placeholder);
      refresh();
    }
    function destroy() {
      if (actor.disposed) return;
      actor.disposed=true;
      observer?.disconnect();
      running.delete(actor);
      reduced.removeEventListener('change',resetReaction);
      document.removeEventListener('visibilitychange',resetReaction);
      canvas?.remove();
      host.classList.remove('pt-rig');
      delete host.dataset.ready;
      delete host.dataset.motion;
      delete host.dataset.progress;
    }
    reduced.addEventListener('change',resetReaction);
    document.addEventListener('visibilitychange',resetReaction);
    host.classList.add('pt-rig');
    host.dataset.motion=scene;
    if (modeled) wake(actor);
    else useFallback();
    return {
      play,useFallback,destroy,
      setHandNumber(number=0) {
        if (number===handNumber) return;
        handNumber=number;
        habits=PlayerHabits.create(actor.avatar,index,number);
        resetReaction();
      },
      get habits(){return habits;},
      get reaction(){return reaction;},
      setCards(held) { if (hand!==held) {hand=held;refresh();} },
      get motion(){return scene;}, get started(){return started;},
      get pace(){return pace;},
      get held(){return hand;}, get after(){return follow;},
      get ready(){return actor.disposed || staticFallback || !actor.visible || host.dataset.ready==='true';}
    };
  }

  globalThis.PlayerTheatre=Object.freeze({mount,impact,durations});
})();
