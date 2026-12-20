(() => {
  'use strict';
  const mood = typeof module==='object' && module.exports ? require('./player-mood.js') : globalThis.PlayerMood;
  // Delay, duration of the held beat, head turn and chin lift are character traits.
  const cast = {
    fox:     ['pause', .75,.050,.48,.93,.98],
    bear:    ['slow',  .75,.118,.56,.72,.80],
    rabbit:  ['pause', .5, .042,.42,.90,1],
    leopard: ['glance',.75,.081,.37,.68,.78],
    owl:     ['pause', .75,.074,.41,1,1],
    ram:     ['slow',  1,  .104,.44,.70,.81],
    wolf:    ['pause', .75,.075,.38,.84,.85],
    tiger:   ['slow',  .75,.090,.41,.78,.93],
    crane:   ['glance',.5, .093,.44,.87,.79],
    deer:    ['pause', .5, .064,.52,.86,.94],
    raven:   ['slow',  .5, .049,.36,.92,.89],
    panther: ['glance',1,  .122,.32,.55,.64]
  };
  const defaults = Object.fromEntries(Object.entries(cast).map(([avatar,[mode,threshold]])=>
    [avatar,Object.freeze({mode,threshold})]));
  const valid = config => ['pause','slow','glance','steady'].includes(config?.mode)
    && [.5,.75,1].includes(config.threshold);
  const key = avatar => 'onehands.reaction.v1.'+avatar;
  const memory = new Map();
  function preference(avatar) {
    const fallback = defaults[avatar] ?? defaults.owl;
    if (memory.has(avatar)) return memory.get(avatar);
    try {
      const data = JSON.parse(globalThis.localStorage.getItem(key(avatar)));
      if (valid(data)) return Object.freeze({mode:data.mode,threshold:data.threshold});
    } catch { /* Storage is optional in file and private contexts. */ }
    return fallback;
  }
  function save(avatar,config) {
    if (!Object.hasOwn(cast,avatar) || (config!==null && !valid(config))) throw RangeError('无效的牌手反应设置');
    const settings = config===null ? defaults[avatar] : Object.freeze({mode:config.mode,threshold:config.threshold});
    try {
      if (config===null) globalThis.localStorage.removeItem(key(avatar));
      else globalThis.localStorage.setItem(key(avatar),JSON.stringify(settings));
      memory.delete(avatar);
      return true;
    } catch {
      memory.set(avatar,settings);
      return false;
    }
  }
  const clamp = x => Math.max(0,Math.min(1,x));
  function smooth(t,d) {
    const x = clamp(t/d);
    return x*x*(3-2*x);
  }
  // Integral of smoothstep. Subtracting the time lost to braking and
  // holding lets the fingers resume from the same chip angle at any FPS.
  function integral(t,d) {
    if (t<=0) return 0;
    if (t>=d) return t-d/2;
    const x=t/d;
    return d*x*x*x*(1-x/2);
  }
  const brake = .07, release = .19;
  function lost(beat,now) {
    if (!beat) return 0;
    const t = now-beat.at;
    const start = integral(t,brake), end = integral(t-beat.hold,release);
    if (!beat.acting) return beat.depth*(start-end);
    // Crossfade two speeds by integrating their common transition. A chip
    // never snaps back to its original angle when the player regains control.
    const {at,span,opening} = beat.acting;
    const change = integral(t-at,span);
    return opening.depth*(start-change)+beat.depth*(change-end);
  }

  // The opening is already the visible slip. Control affects the timing of
  // the correction, never the size of the slip or the next player's clock.
  function actingPose(signal,mode,strength,lift) {
    const tension=clamp(signal.tension), ease=clamp(signal.valence);
    const stop=mode==='pause' ? 1 : mode==='glance' ? 0 : .49+.17*strength+.24*tension;
    return {
      depth:stop*(1-.97*ease),
      brace:stop*strength*clamp(.37+.82*tension-.56*ease),
      lift:lift*clamp(1-.56*tension+.12*ease)
    };
  }

  function create(avatar,seat) {
    const [,,delay,hold,turn,lift] = cast[avatar] ?? cast.owl;
    let beat, study, skipped = 0;
    function reset() { beat = study = undefined; skipped = 0; }
    function observe(target,yaw,now,span) {
      study={target,yaw,at:now,duration:span};
    }
    function busy(now) {
      return !!beat && now<beat.at+beat.hold+release;
    }
    function start(observation,yaw,now,lag=0,config=preference(avatar),tell) {
      const s = observation;
      if (!s || s.out || s.folded || s.allIn || s.verdict || s.own || !Number.isInteger(s.source)
        || s.source<0 || !valid(config) || config.mode==='steady' || !Number.isFinite(now) || !Number.isFinite(lag)
        || !Number.isFinite(s.sizing) || s.sizing<config.threshold || !Number.isFinite(yaw)
        || !['bet','raise'].includes(s.event)) return 0;
      const cue = mood.decide(s);
      if (cue.kind!=='surprise') return 0;
      study=undefined;
      const strength = clamp(cue.intensity + .09*Math.min(1,s.sizing-config.threshold));
      // The public gesture still begins on contact. The visible residue
      // of tension changes the grip, shoulders and release, never the turn timer.
      const tension = clamp(tell?.tension ?? 0);
      const ease = clamp(tell?.valence ?? 0);
      const glance = config.mode==='glance';
      const duration = brake+hold*(.72+.44*strength)*(glance ? .77 : 1);
      const depth = config.mode==='pause' ? 1 : glance ? 0 : clamp(.58+.21*strength+.14*tension-.16*ease);
      // Take the already consumed delay forward if a second raise arrives.
      skipped += lost(beat,now);
      const response = delay+(seat%4)*.009;
      const latency = Math.max(0,lag)+response;
      beat = {
        at:now+latency, target:s.source, yaw, depth, strength,
        hold:duration*(1-.21*ease),
        brace:strength*depth*(1-.55*ease+.22*tension),
        turn:turn*(glance ? .68 : 1), lift:lift*(glance ? .7 : 1)*(1-.2*tension)
      };
      if (tell?.opening && Number.isFinite(tell.control)) {
        const control=clamp(tell.control), chin=lift*(glance ? .7 : 1);
        const opening=actingPose(tell.opening,config.mode,strength,chin);
        // Leave a perceptible first beat before a late attempt to cover up.
        // Even slow responders finish the correction before the public release.
        const at=Math.max(brake,.205-response-.13*control);
        const span=.138-.043*control;
        Object.assign(beat,actingPose(tell,config.mode,strength,chin),{
          acting:{at,span,opening}, hold:Math.max(beat.hold,at+span)
        });
      }
      return latency+duration+release;
    }
    function sample(habits,scene,age,now,still=false) {
      if (still || scene!=='idle') return habits.sample(scene,age,still);
      if (study && now>=study.at && now<study.at+study.duration) {
        const {at,duration,yaw,target}=study;
        const t=now-at, left=duration-t;
        const eyes=smooth(t,.105)*smooth(left,.155);
        const look=smooth(t-.064,.24)*smooth(left,.24);
        const gesture=habits.sample(scene,age);
        // The player can still fiddle with chips while studying a neighbour.
        // Suppress a second, unrelated head turn during this glance.
        return {...gesture,amount:gesture.kind==='watch' ? gesture.amount*(1-look) : gesture.amount,
          observe:{target,yaw,eyes,look}};
      }
      if (!beat) return habits.sample(scene,age);
      const t = now-beat.at;
      const adjusted = Math.max(0,age-skipped-lost(beat,now));
      const gesture = habits.sample(scene,adjusted);
      if (t<=0 || t>=beat.hold+release) return gesture;
      const fade = 1-smooth(t-beat.hold,release);
      const eyes = smooth(t,.10)*fade;
      const head = smooth(t-.045,.20)*fade;
      const weight = .48+.52*beat.strength;
      let lift=beat.lift, brace=head*clamp(beat.brace);
      if (beat.acting) {
        const {at,span,opening}=beat.acting;
        const cover=smooth(t-at,span);
        lift=opening.lift+(beat.lift-opening.lift)*cover;
        // The shoulders flinch before the chin follows the eyes.
        brace=eyes*(opening.brace+(beat.brace-opening.brace)*cover);
      }
      return {...gesture,strength:gesture.strength*(1-eyes),reaction:{
        target:beat.target,yaw:beat.yaw,eyes,look:head*weight*beat.turn,
        lift:head*weight*lift,brace
      }};
    }
    return {start,reset,sample,observe,busy};
  }

  const api = Object.freeze({create,preference,save,defaults:Object.freeze(defaults)});
  if (typeof module==='object' && module.exports) module.exports=api;
  else globalThis.PlayerReaction=api;
})();
