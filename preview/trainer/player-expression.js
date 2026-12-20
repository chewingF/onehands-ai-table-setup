(() => {
  'use strict';
  const mood = typeof module === 'object' && module.exports ? require('./player-mood.js') : globalThis.PlayerMood;
  const clamp = (x, lo=0, hi=1) => Number.isFinite(x) ? Math.min(hi,Math.max(lo,x)) : 0;
  const ease = (t,a,b) => {
    const x = clamp((t-a)/(b-a));
    return x*x*(3-2*x);
  };
  // Channels are normalized, independent of the animal's geometry. Eyes
  // lead the rest of the face and the head follows a fraction later.
  const poses = {
    calm: {},
    curious: {brow:.61,asym:.84,squint:-.33,smile:.21,jaw:.12,ear:.91,lookX:.61,lookY:-.52,tilt:.68,nod:.27,lean:.35},
    focus: {brow:-.87,asym:.45,squint:.74,smile:-.36,ear:.54,lookX:-.54,lookY:-.63,tilt:-.38,nod:.46,lean:.61},
    surprise: {brow:1,asym:.24,squint:-1,smile:-.19,jaw:.96,ear:1,lookX:.52,lookY:.45,tilt:-.23,nod:-.8,lean:-.9},
    resolve: {brow:-.61,asym:.82,squint:.56,smile:.62,ear:.4,lookY:.3,tilt:.53,nod:-.48,lean:.6},
    relief: {brow:.49,asym:.38,squint:.66,smile:1,jaw:.68,ear:.38,lookY:.33,tilt:.45,nod:-.51,lean:-.73},
    disappointed: {brow:.28,asym:-.69,squint:.48,smile:-1,jaw:.17,ear:-1,lookX:-.57,lookY:-1,tilt:-.45,nod:1,lean:-.34}
  };
  // Expressiveness by feature, handedness of the smirk, and reaction speed.
  // A restrained gaze can coexist with very expressive ears or a quick smile.
  const manner = {
    //       eyes mouth ears posture side tempo
    rabbit:  [1.15,1.08,1.32,1.12, 1,1.17],
    leopard: [1.08, .88, .74, .83,-1, .88],
    fox:     [1.02,1.28,1.10,1.02,-1,1.11],
    wolf:    [1.12, .81,1.21, .96, 1, .95],
    panther: [ .94, .72, .86, .77, 1, .86],
    deer:    [1.18, .86,1.17,1.24,-1,1.08],
    owl:     [1.28, .76,1.12,1.33, 1, .93],
    crane:   [ .96, .86, .77,1.28,-1, .82],
    raven:   [1.16,1.12,1.24,1.16,-1,1.19],
    bear:    [ .88,1.21, .75,1.09, 1, .77],
    ram:     [1.13, .96, .7,1.14,-1, .89],
    tiger:   [1.04,1.14, .97, .99, 1,1.02]
  };
  // Signature gestures change the reading of the same cue. A startled
  // rabbit pricks both ears, while the leopard keeps its jaw almost closed.
  const accents = {
    rabbit: {surprise:{ear:1,tilt:.48}, disappointed:{ear:-1,asym:-.14}, relief:{ear:.73}},
    leopard:{surprise:{asym:.99,jaw:.26,lookX:-.62},resolve:{asym:1,smile:.32},relief:{asym:.94,jaw:.22}},
    fox:    {resolve:{smile:.82,asym:1},surprise:{asym:.8,tilt:.52},relief:{asym:.99}},
    wolf:   {focus:{ear:-.78,tilt:.23},resolve:{smile:.14,nod:.42}},
    panther:{surprise:{jaw:.18,squint:-.52,asym:.84},relief:{smile:.71,jaw:.11}},
    deer:   {curious:{ear:1,tilt:-.62},surprise:{lean:-1,tilt:.56}},
    owl:    {curious:{tilt:1,lookX:-.48},focus:{tilt:-.74},surprise:{tilt:.85}},
    crane:  {disappointed:{lean:.4,nod:.78},relief:{tilt:-.74,nod:-.8}},
    raven:  {curious:{lookX:-.93,tilt:.97},resolve:{tilt:-.74,jaw:.28}},
    bear:   {relief:{jaw:.96,asym:0},disappointed:{jaw:.38,tilt:.05}},
    ram:    {focus:{nod:.72,lean:.91},surprise:{jaw:.36,brow:.74}},
    tiger:  {resolve:{jaw:.3,asym:.36,nod:-.86},surprise:{ear:-.75}}
  };
  const channels = ['brow','asym','squint','smile','jaw','ear','lookX','lookY','tilt','nod','lean','blink'];
  function shape(avatar,kind,intensity) {
    const p = {...poses[kind], ...accents[avatar]?.[kind]};
    return stylize(avatar,p,intensity);
  }
  function stylize(avatar,p,intensity) {
    const [eyes,mouth,ears,body,side] = manner[avatar] ?? manner.panther;
    const amount = clamp(intensity);
    const value = (channel,scale) => clamp((p[channel] ?? 0)*scale*amount,-1,1);
    return {
      brow:value('brow',eyes), asym:value('asym',side*eyes), squint:value('squint',eyes),
      smile:value('smile',mouth), jaw:value('jaw',mouth), ear:value('ear',ears),
      lookX:value('lookX',side), lookY:value('lookY',eyes), tilt:value('tilt',body*side),
      nod:value('nod',body), lean:value('lean',body), blink:0
    };
  }
  // A tell is a transient change to a public expression. The animator only
  // receives the visible affect left after the player's attempt to mask it.
  function inflection(avatar,kind,peak,tell) {
    if (!tell || !['surprise','focus','resolve'].includes(kind)) return null;
    const v=clamp(tell.valence,-1,1), tense=clamp(tell.tension);
    if (!v && !tense) return null;
    const [eyes,mouth,ears,body,side]=manner[avatar] ?? manner.panther;
    const pleased=Math.max(0,v), uneasy=Math.max(0,-v);
    // With no strong positive or negative feeling, pressure reads as
    // hesitation. One eyebrow rises and the mouth opens just a little.
    // Scale both inputs down together and the hesitation must fade too.
    const doubt=Math.max(0,tense-Math.abs(v));
    const surprised=kind==='surprise', betting=kind==='resolve';
    return {
      lookX:side*(.86*doubt-.32*uneasy),
      lookY:eyes*(.15*pleased-.34*tense),
      brow:eyes*((surprised ? -.32 : .25)*pleased-(surprised ? .54 : .24)*tense+.46*doubt),
      asym:side*eyes*(.45*pleased-.48*uneasy+1.12*doubt),
      squint:eyes*((surprised ? .68 : -.21)*pleased+.29*tense-.54*doubt),
      // A player betting already wears a confident smile. A bluff under
      // pressure can interrupt it before the practiced expression returns.
      smile:mouth*((betting ? .22 : .74)*pleased-(betting ? .67 : .36)*uneasy-.16*tense),
      jaw:.16*mouth*doubt-peak.jaw*clamp(.44*pleased+.83*tense+.23*uneasy),
      ear:ears*(.13*pleased-.62*tense-.22*uneasy),
      tilt:side*body*(.26*pleased-.26*uneasy+.46*doubt),
      nod:body*(.24*tense-.23*pleased),
      lean:body*(.24*tense-.13*pleased)
    };
  }
  function reveal(face,delta,t,relax=0) {
    if (!delta || t<=.12 || (t>=1.1 && relax===1)) return face;
    // A fleeting glance, a catch of the jaw, then a change in posture.
    // The eyes settle first. Keep the original surprise blink intact.
    const gaze=ease(t,.12,.24)*(1-ease(t,.38,.73));
    // Keep a clenched jaw closed as the public gasp subsides, otherwise it
    // would reopen for a second gasp halfway through the recovery.
    const jaw=ease(t,.16,.30)*(1-(delta.jaw<0 ? relax : ease(t,.47,.86)));
    const expression=ease(t,.18,.34)*(1-ease(t,.53,.99));
    const posture=ease(t,.21,.37)*(1-ease(t,.60,1.1));
    for (const key in delta) {
      const amount=key==='lookX' || key==='lookY' ? gaze : key==='jaw' ? jaw
        : key==='lean' || key==='tilt' || key==='nod' || key==='ear' ? posture : expression;
      face[key]=clamp(face[key]+delta[key]*amount,key==='jaw' ? 0 : -1,1);
    }
    return face;
  }
  // Deliberate acting has a destination pose and, sometimes, a brief
  // unguarded start. The director already filtered what can show through.
  function performance(avatar,kind,peak,tell) {
    if (!tell?.opening || !Number.isFinite(tell.control) ||
        !['surprise','focus','resolve'].includes(kind)) return null;
    const v=clamp(tell.valence,-1,1), tense=clamp(tell.tension), warm=Math.max(0,v);
    if (!v && !tense) return null;
    // Hesitation lifts one brow, lets the ears fall and tips the chin down.
    // Feigned ease softens the eyes and lets the shoulders settle back.
    const target=stylize(avatar,{
      brow:.12*warm+.52*tense, asym:.23*warm+.81*tense,
      squint:.55*warm+.14*tense, smile:.82*v-.36*tense,
      jaw:.14*warm+.21*tense, ear:.34*warm-.78*tense,
      lookX:.14*warm-.52*tense, lookY:.23*warm-.66*tense,
      tilt:.27*warm-.64*tense, nod:-.46*warm+.48*tense, lean:-.88*warm-.19*tense
    },1);
    return {target,opening:inflection(avatar,kind,peak,tell.opening),
      control:clamp(tell.control),weight:clamp((Math.abs(v)+tense)/.75)};
  }
  function perform(face,{target,opening,control,weight},t) {
    if (t<=.055 || t>=1.52) return face;
    // Cross directly from the slip into the acted pose. Dropping the slip
    // too soon would briefly expose the open-mouthed surprise a second time.
    const first=opening ? ease(t,.055,.17)*(1-ease(t,.33,.42)) : 0;
    // A less practised actor catches up late and overcorrects. The mouth
    // moves first, with the eyes and ears following a fraction later.
    const slip=1-control;
    const mouth=ease(t,.12+.09*slip,.34+.03*slip);
    const eyes=ease(t,.09+.16*slip,.31+.09*slip);
    const posture=ease(t,.15+.06*slip,.42);
    const effort=1+.32*slip*ease(t,.31,.44)*(1-ease(t,.53,.79));
    const sustain=weight*(.86+.10*slip)*(1-ease(t,.94-.22*slip,1.52-.21*slip));
    const echo=opening ? .3*ease(t,.76,.89)*(1-ease(t,.93,1.14)) : 0;
    for (const key of channels) {
      if (key==='blink') continue;
      const amount=key==='smile'||key==='jaw' ? mouth
        : key==='lean'||key==='tilt'||key==='nod'||key==='ear' ? posture : eyes;
      const start=face[key]+first*(opening?.[key]??0);
      const v=start+(target[key]*effort-start)*amount*sustain;
      // The stray smile or folded ear returns briefly, without another gasp.
      const tail=key==='smile'||key==='ear'||key==='brow' ? echo*(opening?.[key]??0) : 0;
      face[key]=clamp(v+tail,key==='jaw'?0:-1,1);
    }
    return face;
  }
  function create(avatar,seat,interpret=mood.decide) {
    const speed = (manner[avatar] ?? manner.panther)[5];
    const neutral = shape(avatar,'calm',0);
    let from = neutral, peak = neutral, settle = neutral, start = 0, kind = 'calm', staticPose = true;
    let intensity = 0, delta = null, act = null;
    function sample(seconds,still=false,hold=false) {
      if (still || staticPose) return act ? perform({...peak,still},act,.42) : reveal({...peak,still},delta,.38);
      const age = Math.max(0,seconds-start);
      const t = age*speed;
      const face = {still};
      const attack = kind === 'surprise' ? .21 : .37;
      const release = kind === 'surprise' ? .54 : kind === 'relief' || kind === 'disappointed' ? 1.55 : .96;
      const eyes = ease(t,0,attack*.65);
      const features = ease(t,.035,attack);
      const body = ease(t,.08,attack+.14);
      const relax = hold ? 0 : ease(t,release,release+.84);
      for (const channel of channels) {
        const mix = channel === 'lookX' || channel === 'lookY' ? eyes
          : channel === 'nod' || channel === 'tilt' || channel === 'lean' ? body : features;
        const v = from[channel] + (peak[channel]-from[channel])*mix;
        face[channel] = v + (settle[channel]-v)*relax;
      }
      // Re-open the eyes after a small sigh. Never hold the blink on seek.
      if (kind === 'relief' || kind === 'disappointed' || (kind === 'surprise' && !hold)) {
        const at = kind === 'surprise' ? .58 : .22;
        face.blink = Math.max(face.blink,Math.min(1,intensity*1.5)*ease(t,at,at+.07)*(1-ease(t,at+.09,at+.22)));
      }
      if (act) return perform(face,act,hold ? Math.min(age,.42) : age);
      return reveal(face,delta,hold ? Math.min(age,.38) : age,relax);
    }
    function direct(observation,seconds,snap=false,tell=null) {
      const cue = interpret(observation);
      from = sample(seconds);
      kind = Object.hasOwn(poses,cue?.kind) ? cue.kind : 'calm';
      const rest = Object.hasOwn(poses,cue?.rest) ? cue.rest : 'calm';
      intensity = clamp(cue?.intensity);
      peak = shape(avatar,kind,intensity);
      act = intensity ? performance(avatar,kind,peak,tell) : null;
      delta = intensity && !act ? inflection(avatar,kind,peak,tell) : null;
      settle = shape(avatar,rest,rest === kind ? intensity*.68 : Math.min(.57,intensity));
      start = seconds + (observation.own || observation.turn ? 0 : .04 + (seat*37%11)*.017);
      staticPose = snap;
    }
    return {direct,sample};
  }
  // Brief mannerisms ride on top of the event-driven expression. They
  // don't replace the current cue or enter the next cue's starting pose.
  const nuances = {
    smirk: {smile:.88,asym:.88,squint:.39,tilt:.18},
    arch: {brow:.54,asym:1,lookX:.42},
    widen: {brow:.61,squint:-.77,ear:.69,jaw:.18},
    squint: {squint:.81,brow:-.43,smile:-.29,nod:.26},
    glance: {lookX:1,lookY:.47,asym:.37,tilt:.45}
  };
  function micro(face,gesture,gain=1) {
    const strength = clamp(gesture?.strength*gain);
    if (!strength || !Object.hasOwn(nuances,gesture.micro)) return face;
    const result = {...face};
    const delta = nuances[gesture.micro];
    for (const key in delta) {
      const mirror = key==='asym' || key==='lookX' || key==='tilt';
      const sign = mirror && gesture.side<0 ? -1 : 1;
      result[key] = clamp((face[key]??0) + strength*delta[key]*sign,key==='jaw' ? 0 : -1,1);
    }
    return result;
  }
  const api = Object.freeze({create,micro});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.PlayerExpression = api;
})();
