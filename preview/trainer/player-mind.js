(() => {
  'use strict';
  const node = typeof module==='object' && module.exports;
  const reader = node ? require('./postflop-hand.js') : globalThis.PostflopHand;
  const profiles = node ? require('./player-profiles.js') : globalThis.PlayerProfiles;
  const mood = node ? require('./player-mood.js') : globalThis.PlayerMood;
  // These are performance choices. They never enter an opponent's policy.
  const cast = {
    // temperament, composure, willingness to act, acting skill, tendency to recheck
    fox:['bold',32,76,82,.28], rabbit:['sensitive',14,12,25,.62], leopard:['calm',79,44,90,.22], bear:['calm',41,8,35,.52],
    owl:['calm',66,0,72,.26], tiger:['bold',21,67,24,.36], ram:['calm',52,16,54,.37], deer:['sensitive',43,24,47,.62],
    crane:['sensitive',61,29,74,.34], raven:['bold',47,58,67,.48], wolf:['bold',36,48,43,.29], panther:['calm',89,32,96,.16]
  };
  const percent = n=>Number.isInteger(n) && n>=0 && n<=100;
  function preferences(group,fromRow,valid,select) {
    const defaults=Object.freeze(Object.fromEntries(Object.entries(cast).map(([id,row])=>[id,Object.freeze(fromRow(row))])));
    const key=avatar=>'onehands.'+group+'.v1.'+avatar;
    const memory=new Map();
    function get(avatar) {
      if (memory.has(avatar)) return memory.get(avatar);
      try {
        const stored=JSON.parse(globalThis.localStorage.getItem(key(avatar)));
        if (valid(stored)) return Object.freeze(select(stored));
      } catch { /* The offline file may run without persistent storage. */ }
      return Object.hasOwn(defaults,avatar) ? defaults[avatar] : defaults.owl;
    }
    function set(avatar,config) {
      if (!Object.hasOwn(defaults,avatar) || config!==null && !valid(config)) throw RangeError('无效的角色设置');
      const value=config===null ? defaults[avatar] : Object.freeze(select(config));
      try {
        if (config===null) globalThis.localStorage.removeItem(key(avatar));
        else globalThis.localStorage.setItem(key(avatar),JSON.stringify(value));
        memory.delete(avatar);
        return true;
      } catch {
        memory.set(avatar,value);
        return false;
      }
    }
    return {get,set,defaults};
  }
  const {get:preference,set:save,defaults}=preferences('composure',([temper,mask])=>({temper,mask}),
    p=>['bold','sensitive','calm'].includes(p?.temper) && percent(p.mask),({temper,mask})=>({temper,mask}));
  const {get:acting,set:saveActing}=preferences('acting',([,,willingness,skill])=>({willingness,skill}),
    p=>percent(p?.willingness) && percent(p.skill),({willingness,skill})=>({willingness,skill}));

  const wager = e => e?.action==='bet' || e?.action==='raise';
  // Only the branch selected for an already committed wager counts.
  // Never call choose(), inspect the next choice or reuse its random roll.
  function intent(event,trace) {
    if (!wager(event) || trace?.policy!=='postflop' || trace.seq!==event.seq ||
        trace.seat!==event.seat || ![2,3].includes(trace.revision) || !Array.isArray(trace.steps)) return null;
    const selection = trace.steps.at(-1);
    if (selection?.stage!=='selection') return null;
    const step = name=>trace.steps.find(s=>s?.stage===name);
    switch (selection.reason) {
      case 'river-bet-response-ev': {
        if (event.action!=='bet' || event.street!=='river' || !(event.to>0) ||
            step('riverComparison')?.bestTotal!==event.to) return null;
        const picked = trace.steps.find(s=>s?.stage==='riverCandidate' && s.total===event.to && s.allowed===true);
        if (picked?.value===true) return 'value';
        return picked?.value===false && picked.betterFold>0 ? 'bluff' : null;
      }
      case 'overbet':
      case 'check-raise': {
        const role = step('polar')?.role;
        const over = selection.reason==='overbet';
        const gate = step(over ? 'overbetGate' : 'checkRaise');
        if (!gate?.hit || (over ? gate.role!==role : event.action!=='raise')) return null;
        return ['value','bluff'].includes(role) ? role : null;
      }
      case 'regular-wager': {
        const a = step('aggression');
        // A mix is not a statement of intent. Only lean on the draw when
        // that term dominates the selected aggression and no pair is made.
        if (a?.valueKind===event.action && step('hand')?.made==='highCard' &&
            step('situation')?.drawOuts>0 && a.semiBluff*a.semiBluffMultiplier>0 &&
            a.valueFraction>=0 && a.valueFraction<.5) return 'drawPressure';
        return null;
      }
      default: return null;
    }
  }

  const deck = [...'cdhs'].flatMap(suit=>[...'23456789TJQKA'].map(rank=>rank+suit));
  // Current street only. Unknown cards include every opponent's cards.
  // A tie is possible, but playing a shared board is not personal strength.
  function unbeatable(hole,board,hand) {
    if (hand.category<3 || hand.playsBoard) return false;
    const known = [...board,...hole];
    const mine = reader.evaluate(known).value;
    const unseen = deck.filter(c=>!known.includes(c));
    for (let i=0;i<unseen.length-1;i++) {
      for (let j=i+1;j<unseen.length;j++) {
        if (reader.evaluate([...board,unseen[i],unseen[j]]).value>mine) return false;
      }
    }
    return true;
  }
  function holding(hole,board) {
    if (hole?.length!==2 || ![3,4,5].includes(board?.length) ||
        new Set([...board,...hole]).size!==board.length+2 || ![...board,...hole].every(c=>deck.includes(c))) return null;
    const hand=reader.analyze(hole,board);
    return hand.lockedChop ? null : hand;
  }
  function read(hole,board,role) {
    const hand=holding(hole,board);
    if (!hand) return null;
    if (unbeatable(hole,board,hand)) return 'nuts';
    if (role==='bluff') return 'bluff';
    if (role==='drawPressure' && hand.drawOuts>0) return 'drawPressure';
    if (role==='value') return 'value';
    if (hand.playsBoard) return null;
    if (hand.category>=3) return 'made';
    if (hand.drawOuts>=8) return 'draw';
    return 'uncertain';
  }

  const clamp = x=>Math.min(1,Math.max(0,x));
  // A public event fixes an independent performance take. Varying how
  // much the actor conceals cannot consume a deal or decision random draw.
  function sample(key) {
    let n=2166136261;
    for (const ch of key) n=Math.imul(n^ch.charCodeAt(0),16777619);
    n=Math.imul(n^(n>>>16),0x7feb352d);
    n=Math.imul(n^(n>>>15),0x846ca68b);
    return ((n^(n>>>16))>>>0)/4294967296;
  }
  // Felt affect, before the player tries to hide it. The same bluff can be
  // exhilarating to launch, then stressful once another seat raises.
  function feel(kind,observation,temper) {
    const own=observation.own;
    const pressure=clamp(.17+.51*Math.min(1.25,observation.sizing)+.075*Math.min(3,observation.pressure));
    const [joy,stress] = {bold:[1.15,.81],sensitive:[1.03,1.19],calm:[.79,.71]}[temper];
    let v,t;
    switch (kind) {
      case 'nuts': v=own ? .45 : .49+.48*pressure; t=own ? .16 : .12; break;
      case 'value': v=own ? .42 : .4-.25*pressure; t=own ? .19 : .22+.32*pressure; break;
      case 'bluff': v=own ? (temper==='bold' ? .27 : -.26) : -.26-.66*pressure; t=own ? .58 : .34+.66*pressure; break;
      case 'drawPressure': v=own ? .12 : -.14-.34*pressure; t=own ? .43 : .29+.44*pressure; break;
      case 'made': v=own ? .27 : .28-.16*pressure; t=.16+.2*pressure; break;
      case 'draw': v=own ? .08 : -.17*pressure; t=.18+.33*pressure; break;
      case 'uncertain': v=own ? 0 : -.31*pressure; t=own ? .18 : .18+.45*pressure; break;
      default: return null;
    }
    return {valence:Math.max(-1,Math.min(1,v*(v>0?joy:stress))),tension:clamp(t*stress)};
  }
  function spontaneous(kind,observation,config,take) {
    const felt = feel(kind,observation,config.temper);
    const mask=config.mask/100;
    if (!felt || mask===1) return null;
    // Hiding an expression can suppress the entire beat. Otherwise soften
    // it, with a little independent variation even on identical holdings.
    if (sample('cover/'+take)<mask*mask*.87) return null;
    const amount=(1-mask*.88)*(.85+.15*sample('amount/'+take));
    return Object.freeze({valence:felt.valence*amount,tension:felt.tension*amount});
  }
  function perform(kind,observation,config,take,acting,plan=take) {
    const natural=spontaneous(kind,observation,config,take);
    if (!acting || (kind!=='nuts' && kind!=='bluff') || sample('act/'+plan)>=acting.willingness/100) return natural;
    // Hiding a reflex and offering a false read are independent. The rig
    // receives only the visible onset, target and transition control.
    const control=acting.skill/100;
    const slip=natural ? (1-control)**1.35 : 0;
    const opening=Object.freeze({valence:slip ? natural.valence*slip : 0,tension:slip ? natural.tension*slip : 0});
    const style={calm:.85,bold:1.04,sensitive:.98}[config.temper];
    const emphasis=style*(.92+.12*sample('emphasis/'+take)+.10*(1-control));
    const hesitant=kind==='nuts';
    return Object.freeze({
      valence:(hesitant ? -.29 : .74)*emphasis,
      tension:hesitant ? clamp(.83*emphasis) : .10,opening,control
    });
  }

  function committedRole(game,state,history,id) {
    const own=history.findLast(e=>e.street===state.street && e.seat===id);
    const trace=wager(own) && game.decisionTraces?.version===1
      ? game.decisionTraces.entries?.find(t=>t.seq===own.seq && t.seat===id) : null;
    return intent(own,trace);
  }

  // Local single-player boundary. Replay supplies the saved record but
  // only the current frame's public board, seats and prefix of actions.
  // Raw cards, model roles and internal feelings never leave this function.
  function project(game,state=game,history=game.events) {
    const result={};
    const event=history.at(-1);
    if (!wager(event) || state.outcome || state.phase==='result' || state.board.length<3 ||
        event.street!==state.street || !Number.isSafeInteger(event.seq)) return result;
    for (const seat of state.seats) {
      const id=seat.id;
      if (id===state.hero || seat.folded || seat.sittingOut || seat.allIn || seat.stack<=0) continue;
      const avatar=seat.avatar ?? profiles.AVATARS[id]?.id;
      const config=preference(avatar);
      const performance=acting(avatar);
      if (config.mask===100 && performance.willingness===0) continue;
      const player=game.seats[id];
      const kind=read(player.holeCards ?? player.cards,state.board,committedRole(game,state,history,id));
      const observation=mood.observe(state,history,id);
      // Keep the same intention through the wager and its re-raise.
      // Each public beat can still vary in intensity and composure.
      const street=[avatar,state.handNumber,state.dealer,id,state.street].join('/');
      const tell=perform(kind,observation,config,street+'/'+event.seq,performance,street+'/'+state.board.join(''));
      if (tell) result[id]=tell;
    }
    return Object.freeze(result);
  }

  // An opportunity belongs to a particular public event, not a preselected
  // street. On a deal, only the new suit can cross the three/four-card mark.
  // A blank river after a three-flush turn must not trigger it again.
  function rechecks(game,state=game,history=game.events) {
    const result={};
    const event=history.at(-1), board=state.board;
    const deal=event?.action==='deal';
    if ((!deal && !wager(event)) || state.outcome || ['result','deal'].includes(state.phase) ||
        event.street!==state.street || !Number.isSafeInteger(event.seq) ||
        ![3,4,5].includes(board?.length) || board.length!==({flop:3,turn:4,river:5})[state.street] ||
        !board.every(card=>deck.includes(card))) return result;
    const suit=board.at(-1)[1];
    const suited=board.filter(card=>card[1]===suit).length;
    const flushChange=deal && (suited===3 || suited===4);
    for (const seat of state.seats) {
      const id=seat.id;
      if (id===state.hero || seat.folded || seat.sittingOut || seat.allIn || seat.stack<=0) continue;
      // The bettor can offer a false tell after committing. Only the player
      // actually facing a new price can spontaneously re-evaluate that price.
      if (!deal && event.seat!==id && state.actor!==id) continue;
      const avatar=seat.avatar ?? profiles.AVATARS[id]?.id;
      const tendency=(cast[avatar] ?? cast.owl)[4];
      const {temper,mask}=preference(avatar);
      const {willingness,skill}=acting(avatar);
      if (mask===100 && willingness===0) continue;
      const player=game.seats[id], hole=player.holeCards ?? player.cards;
      const hand=holding(hole,board);
      if (!hand) continue;
      const plan=[avatar,state.handNumber,state.dealer,id,state.street,board.join('')].join('/');
      const key=plan+'/'+event.seq;
      const sameSuit=hole.filter(c=>c[1]===suit).length;
      const role=deal ? null : committedRole(game,state,history,id);
      const previous=deal && board.length>3 ? reader.analyze(hole,board.slice(0,-1)) : null;
      const madeFlush=!!hand.flushRank || hand.category===8 && !hand.playsBoard;
      const draw=hand.flushOuts>0 || hand.straightOuts>0;
      const run=hand.fourStraight && !previous?.fourStraight;
      let urge=.13;
      if (flushChange) {
        // A single suited card is easy to forget. Two matching cards are
        // often remembered together. Allow checks even without that suit.
        urge=sameSuit===1 ? 1.34 : sameSuit===2 ? .69 : .46;
        if (hand.nutFlushDraw || madeFlush) urge+=.13;
      } else if (deal) {
        if (run) urge=hand.category===4 || hand.straightOuts ? .92 : .51;
        else if (draw && (!previous || hand.drawOuts!==previous.drawOuts)) urge=.54;
        else if (previous?.drawOuts && !draw) urge=.35;
      } else {
        const pressure=clamp(mood.observe(state,history,id).sizing);
        urge=event.seat===id ? 0 : (.16+.47*pressure)*(draw || role==='drawPressure' ? 1.35 : .75);
      }
      const sensitivity=temper==='sensitive' ? 1.12 : temper==='calm' ? .90 : 1;
      const cover=mask/100;
      const reflex=sample('confirm/'+key)<clamp(urge*tendency*sensitivity*(1-cover)*(1+.35*cover));

      // Use the same street intention as the face. A made hand can look
      // uncertain, an empty suit can suggest a draw. Only a selected wager
      // can be called a bluff. No future action or decision roll is sampled.
      const stage=sample('act/'+plan)<willingness/100;
      const show=stage && (flushChange && (madeFlush || (!sameSuit && sample('represent/'+key)<.38)) ||
        deal && run && hand.category===4 && !hand.playsBoard ||
        !deal && (role==='bluff' || role==='value' && madeFlush));
      if (!show && !reflex) continue;
      // Inexperienced acting can be late and a little too deliberate.
      // Timing ranges overlap. No reason, suit, cards or acting flag leave.
      const excess=show ? (1-skill/100)*sample('linger/'+key) : 0;
      const delay=Math.round(155+sample('notice/'+key)*(state.actor===id ? 185 : 870)+180*excess);
      const pace=.83+.30*sample('tempo/'+key)+.21*excess;
      result[id]=Object.freeze({delay,pace});
    }
    return Object.freeze(result);
  }

  const api=Object.freeze({intent,read,feel,perform,project,rechecks,preference,defaults,save,acting,saveActing});
  if (node) module.exports=api;
  else globalThis.PlayerMind=api;
})();
