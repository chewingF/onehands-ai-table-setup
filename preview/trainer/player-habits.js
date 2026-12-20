(() => {
  'use strict';
  // Each list is closed: a player who never handles chips cannot acquire
  // that habit by chance. Times are seconds, independent of betting clocks.
  const profiles = {
    fox:     {idle:['roll','slide','watch','twirl'], span:[5.2,8.7], gap:[.6,1.9], tempo:1.4, side: 1, peeks:['fan','corner','splitPeek'], patience:0.17, lean:0.04, bank:-0.055, tuck:0.7, micro:'smirk', gain:.43},
    leopard: {idle:['cuff','watch','bridge'], span:[2.1,3.4], gap:[2.1,5],  tempo:.80, side:-1, peeks:['shield','corner','stackPeek'], patience:0.73, lean:-0.04, bank:0.035, tuck:-1, micro:'arch',  gain:.41},
    rabbit:  {idle:['drum','watch','stretch'], span:[2.3,4.2], gap:[1.4,3.5],tempo:1.6, side:-1, peeks:['double','fan','splitPeek'], patience:0.09, lean:0.052, bank:0.044, tuck:0.22, micro:'widen', gain:.56},
    bear:    {idle:['lift','slide','cuff','bridge'], span:[4.6,7.4], gap:[1.4,3],  tempo:.73, side: 1, peeks:['corner','fan','slidePeek'], patience:0.67, lean:0.074, bank:-0.014, tuck:-0.43, micro:'squint',gain:.5},
    tiger:   {idle:['slide','drum','roll','twirl'], span:[3.8,6.2], gap:[.7,2.1], tempo:1.1, side: 1, peeks:['fan','double','splitPeek'], patience:0.26, lean:0.034, bank:0.051, tuck:0.95, micro:'arch',  gain:.39},
    wolf:    {idle:['stretch','cuff','drum','watch'], span:[1.8,2.8], gap:[2.6,4.8],tempo:1.1, side: 1, peeks:['slidePeek','shield','double'], patience:0.44, lean:0.06, bank:-0.038, tuck:-0.25, micro:'squint',gain:.46},
    owl:     {idle:['watch','drum','bridge'], span:[3.2,4.5], gap:[2.5,5.5],tempo:.61, side:-1, peeks:['double','corner','stackPeek'], patience:0.84, lean:-0.017, bank:-0.032, tuck:0.82, micro:'glance',gain:.56},
    panther: {idle:['bridge','watch','cuff'], span:[2.5,3.9], gap:[4.3,7.1],tempo:.48, side: 1, peeks:['stackPeek','corner','shield'], patience:0.93, lean:-0.048, bank:0.057, tuck:-0.91, micro:'arch',  gain:.24},
    ram:     {idle:['twirl','watch','slide'], span:[2.6,4.2], gap:[1.8,4.7],tempo:.92, side: 1, peeks:['splitPeek','double','corner'], patience:0.35, lean:0.016, bank:-0.047, tuck:-0.6, micro:'squint',gain:.39},
    deer:    {idle:['smooth','drum','cuff'], span:[2.3,3.7], gap:[2.3,4.4],tempo:.9,  side: 1, peeks:['slidePeek','fan','shield'], patience:0.52, lean:-0.026, bank:-0.055, tuck:0.52, micro:'widen', gain:.38},
    crane:   {idle:['watch','smooth','cuff'], span:[3.5,5.3], gap:[3.6,6.8],tempo:.53, side: 1, peeks:['stackPeek','shield','fan'], patience:0.8, lean:-0.052, bank:0.017, tuck:-0.75, micro:'glance',gain:.43},
    raven:   {idle:['roll','lift','drum','twirl'], span:[3.2,5.2], gap:[1.1,2.6],tempo:1.7, side:-1, peeks:['splitPeek','shield','double'], patience:0.1, lean:0.056, bank:0.06, tuck:0.13, micro:'glance',gain:.51}
  };
  for (const profile of Object.values(profiles)) {
    for (const key of ['idle','span','gap','peeks']) Object.freeze(profile[key]);
    Object.freeze(profile);
  }
  Object.freeze(profiles);
  const chips = new Set(['roll','lift','slide','twirl']);
  // Separate deterministic variation, seeded only from public identifiers.
  // Neither the deck nor the decision model shares this stream.
  function sequence(key) {
    let seed = 2166136261;
    for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0),16777619);
    return (min=0,max=1) => {
      seed = (seed+0x6d2b79f5)|0;
      let x = Math.imul(seed^(seed>>>15),seed|1);
      x ^= x+Math.imul(x^(x>>>7),x|61);
      return min + (max-min)*((x^(x>>>14))>>>0)/4294967296;
    };
  }
  function ease(t,start,end) {
    const x = Math.max(0,Math.min(1,(t-start)/(end-start)));
    return x*x*(3-2*x);
  }
  const pulse = (t,a,b,c,d) => ease(t,a,b)*(1-ease(t,c,d));

  // Visual tendencies only. The remainder after early and late is the
  // chance of watching another player before picking up the cards.
  const attention = {
    rabbit:  {early:.84,late:.03}, fox:     {early:.65,late:.12},
    raven:   {early:.73,late:.07}, tiger:   {early:.50,late:.13},
    ram:     {early:.37,late:.24}, wolf:    {early:.23,late:.40},
    deer:    {early:.19,late:.14}, bear:    {early:.24,late:.29},
    leopard: {early:.10,late:.34}, crane:   {early:.06,late:.29},
    owl:     {early:.04,late:.85}, panther: {early:.02,late:.76}
  };
  function sightPlan(avatar,key) {
    const {early,late}=attention[avatar] ?? attention.owl;
    const random=sequence('sight/'+key), draw=random();
    const mode=draw<early ? 'early' : draw>=1-late ? 'late' : 'observe';
    return Object.freeze({
      mode, pickup:Math.round(random(12,128)), study:Math.round(random(760,2380)),
      approach:Math.round(random(260,895)), waitForTurn:random()<.37,
      neighbour:random()<.47, direction:random()<.5 ? -1 : 1
    });
  }

  function create(avatar,seat,handNumber=0,showcase=false) {
    const profile = Object.hasOwn(profiles,avatar) ? profiles[avatar] : profiles.owl;
    const key = [avatar,seat,handNumber].join('/');
    // A player keeps their bearing across hands, even when their timing changes.
    const settle = sequence('seat/'+avatar+'/'+seat);
    const stance = Object.freeze({lean:profile.lean,bank:profile.bank,tuck:profile.tuck,
      period:settle(10.5,17),offset:settle(0,10),breath:settle(1.42,1.94)});
    const rest = Object.freeze({kind:'rest',amount:0,beat:0,wave:0,side:1,micro:'none',strength:0,stance});
    const idle = sequence('idle/'+key), cards = sequence('peek/'+key);
    const side = profile.side;
    const draw = cards();
    const take = Math.max(0,handNumber-1);
    const peek = profile.peeks[showcase ? take%profile.peeks.length : draw<.2 ? 1 : draw<.41 ? 2 : 0];
    const offset = cards(-.029,.032);
    const accent = profile.gain*cards(.65,1.14);
    const focus = cards(.41,.54);
    const pace = showcase ? 1 : cards(.86,.96)+profile.patience*.04;
    const clips = [];
    let time = showcase ? .06 : idle(.26,1.7);
    for (let i=0; i<32; i++) {
      const options = profile.idle;
      // In the studio, changing hands deliberately steps through the repertoire.
      const index = showcase && !i ? take%options.length
        : idle()<.7 ? 0 : 1+Math.floor(idle(0,options.length-1));
      const kind = options[index];
      const length = kind==='twirl' ? idle(3.45,4.12) : index ? idle(2.1,3.8) : idle(...profile.span);
      clips.push({kind,start:time,end:time+length,tempo:profile.tempo*idle(.81,1.18),
        beats:Math.floor(idle(2,5)),gain:profile.gain*idle(.4,.76)});
      time += length+idle(...profile.gap);
    }
    function sample(scene,seconds,still=false) {
      if (!Number.isFinite(seconds) || seconds<0 || still) return rest;
      if (scene==='recheck') {
        const amount=pulse(seconds,.01,.26+offset,.435+offset,.72);
        return {...rest,kind:'corner',side,amount};
      }
      if (scene==='peek') {
        const t = seconds/pace;
        const strength = accent*pulse(t,focus-.14,focus,focus+.075,focus+.31);
        if (peek==='slidePeek' || peek==='stackPeek' || peek==='splitPeek') {
          const amount = pulse(t,.025,.29+offset,.815,1.055);
          const beat = pulse(t,.23,.46+offset,.675,.89);
          const wave = amount*(2*ease(t,.395,.73)-1);
          return {kind:peek,amount,beat,wave,side,micro:profile.micro,strength,stance};
        }
        const split = peek==='double';
        const amount = pulse(t,.035,.36+offset,split ? .59 : .73+offset,split ? .91 : 1.06);
        const beat = split ? pulse(t,.28+offset,.57+offset,.755,1.06) : 0;
        const wave = peek==='fan' ? amount*(ease(t,.23,.65)-.5) : 0;
        return {kind:peek,amount,beat,wave,side,micro:profile.micro,strength,stance};
      }
      if (scene!=='idle') return rest;
      const t = seconds%time;
      const clip = clips.find(c=>t >= c.start && t < c.end);
      if (!clip) return rest;
      const {kind,start,end,tempo,beats,gain} = clip;
      const approach = chips.has(kind) ? .54 : .43;
      const amount = pulse(t,start,start+approach,end-approach,end);
      const moving = pulse(t,start+approach,start+approach+.21,end-approach-.21,end-approach);
      const progress = Math.max(0,Math.min(1,(t-start-approach)/(end-start-2*approach)));
      const phase = (t-start-approach)*tempo;
      // Cluster taps into short runs, punctuated by a pause. These never
      // call the check action, the knock sound or the table ripple.
      const rhythm = phase*1.61;
      const beat = (rhythm%(beats+1.45)) < beats ? moving*pulse(rhythm%1,0,.52,.62,.94) : 0;
      // One stretch per clip, one pass out and back over the felt. A
      // breathing pause reads differently from drumming or working a chip.
      const wave = kind==='stretch' ? 2*pulse(progress,0,.37,.63,1)-1 :
        kind==='smooth' ? Math.sin(progress*Math.PI*2)*moving :
        kind==='bridge' ? Math.sin(phase*2)*moving : moving*Math.sin(phase*Math.PI*2);
      const strength = pulse(t,start+.18,start+.5,start+.71,start+1.03)*gain;
      return {kind,amount,wave,beat,phase:progress,side:chips.has(kind)?1:side,micro:profile.micro,strength,stance};
    }
    return Object.freeze({sample,profile,peek,sight:sightPlan(avatar,key),first:clips[0].kind,firstEnd:clips[0].end});
  }

  const api = Object.freeze({create});
  if (typeof module==='object' && module.exports) module.exports = api;
  else globalThis.PlayerHabits = api;
})();
