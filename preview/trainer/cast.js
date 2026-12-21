(() => {
  'use strict';
  const dialog = document.getElementById('cast');
  const byId = id => document.getElementById('cast-'+id);
  const stage = dialog.querySelector('.cast-stage');
  const role = byId('role'), gain = byId('gain'), cycle = byId('cycle'), change = byId('change');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const roles = ['rabbit','leopard','fox','owl','crane','raven','panther','wolf','bear','ram','deer','tiger'];
  const names = new Map(PlayerProfiles.AVATARS.map(({id,label})=>[id,label]));
  const costumes = {rabbit:'石榴红 · 珍珠晚礼服', leopard:'孔雀青 · 单肩晚礼服'};
  const moves = {roll:'指间转筹',lift:'捏起筹码',slide:'拨动筹码',drum:'指尖轻叩',cuff:'整理袖口',
    watch:'环顾邻座',twirl:'立筹轻转',bridge:'指尖轻搭',stretch:'舒展手指',smooth:'轻抚桌布',
    fan:'双手展开',shield:'掩手护牌',corner:'掀角低看',double:'逐张查看',
    slidePeek:'贴桌拉近',stackPeek:'拢牌遮看',splitPeek:'分牌低看',study:'先看对手',recheck:'复看牌角'};
  const picker = byId('move');
  const micro = byId('micro'), detail = byId('detail');
  const response = byId('response'), sensitivity = byId('sensitivity'), wager = byId('wager');
  const choices = dialog.querySelectorAll('.cast-sizes button');
  const cues = [
    ['curious','观察','翻开公共牌','peek'],
    ['focus','思索','轮到行动','think'],
    ['surprise','意外','对手加注','idle'],
    ['resolve','笃定','推出筹码','raise'],
    ['relief','释然','赢得底池','win'],
    ['disappointed','失落','摊牌落败','show']
  ];
  for (const id of roles) role.add(new Option(names.get(id),id));
  for (const [kind,label,event] of cues) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.kind = kind;
    const small = document.createElement('small');
    small.textContent = event;
    button.append(label,small);
    button.onclick = () => {continuous(false);play(kind);};
    byId('cues').append(button);
  }

  // An isolated portrait set. Only the explicit reaction preferences may
  // persist. Neither the studio nor its scripted wager touches a real hand.
  function studio() {
    const T = window.THREE;
    const renderer = new T.WebGLRenderer({alpha:true,antialias:true});
    const canvas = renderer.domElement;
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(27,1,.04,8);
    scene.add(new T.HemisphereLight(0xffedd7,0x9e7773,1.28));
    for (const [tint,power,x,y,z] of [[0xffecd4,1.95,3,4,3],[0xffba69,3.25,-2,3,-4],
      [0x83daee,1.04,-3,1,1],[0xffe5bc,.65,0,0,4]]) {
      const light = new T.DirectionalLight(tint,power);
      light.position.set(x,y,z);
      scene.add(light);
    }
    const felt = new T.Mesh(new T.PlaneGeometry(6,3),new T.MeshPhongMaterial({color:0x115b47,shininess:4}));
    felt.rotation.x = -Math.PI/2;
    felt.position.set(0,-.001,1.625);
    scene.add(felt);
    const rail = new T.Mesh(new T.CylinderGeometry(.043,.043,6,20),new T.MeshPhongMaterial({color:0x3f221d}));
    rail.position.set(0,-.018,.122);
    rail.rotation.z = Math.PI/2;
    scene.add(rail);
    let body;
    function clear(root) {
      const resources = new Set();
      root.traverse(node=>{
        if (node.geometry) resources.add(node.geometry);
        if (node.material) resources.add(node.material);
      });
      resources.forEach(resource=>resource.dispose());
      root.removeFromParent();
    }
    function dress() {
      if (body) clear(body);
      body = PlayerBody.create(role.value,1,AnimalModels.create(role.value),selectedGender());
      scene.add(body);
      canvas.setAttribute('aria-label',names.get(role.value)+'，左右方向键转动视角');
    }
    function fit() {
      const w = stage.clientWidth, h = stage.clientHeight;
      camera.aspect = w/Math.max(h,1);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio,2));
      renderer.setSize(w,h,false);
    }
    function paint(motion,age,time,face,gesture) {
      const tall = role.value === 'rabbit' || role.value === 'deer';
      const close = magnification*magnification*(3-2*magnification);
      // Frame the actual work area: chips on the right, cards in the
      // middle, the tapping hand on its own side, or the face for a glance.
      const move = action==='idle' ? habits.first : action==='study' ? 'watch' : habits.peek;
      const watch = move==='watch', chip = ['lift','roll','slide','twirl'].includes(move);
      const oneHand = ['drum','smooth','stretch'].includes(move);
      const x = (chip ? .125 : oneHand ? .102*habits.profile.side : 0)*close;
      const z = (watch ? .04 : ['cuff','bridge','smooth','stretch'].includes(move) ? .215 : .322)*close;
      const high = move==='lift' || move==='cuff' || move==='stretch';
      const center = (tall ? .344 : .284)*(1-close)+(watch ? .468 : high ? .105 : .066)*close;
      const distance = Math.max(tall ? 2.19 : 1.98,1.64/camera.aspect)*(1-close)
        + (watch ? Math.max(1,1.04/camera.aspect) : Math.max(high ? .81 : .68,1.05/camera.aspect))*close;
      camera.position.set(x+distance*Math.sin(angle),center+.29+(watch ? -.22 : .028)*close,z+distance*Math.cos(angle));
      camera.lookAt(x,center,z);
      body.userData.pose(motion,age,time,2,.18*angle,face,gesture);
      renderer.render(scene,camera);
    }
    const lost = event => {event.preventDefault();fail();};
    canvas.addEventListener('webglcontextlost',lost);
    canvas.tabIndex = 0;
    canvas.setAttribute('role','img');
    stage.replaceChildren(canvas);
    return {dress,fit,paint,destroy() {
      canvas.removeEventListener('webglcontextlost',lost);
      clear(scene);
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    }};
  }

  let view, expression, scene, selected = 'relief', gender, angle = 0;
  const selectedGender = () => gender ?? PlayerProfiles.genderOf({avatar:role.value});
  let frame, previous, age = 0, elapsed = 0, drag;
  let habits, study, take = 1, studying = false, action = 'idle', magnification = 0;
  let pressure = false, direction = 1, size = 1.25, trial;
  const fixture = PlayerMindFixture, temper = byId('temper'), mask = byId('mask');
  let mind = false, hand = 'nuts', frozen = false;
  const willingness = byId('willingness'), skill = byId('skill');
  let acting = false, attempt = 0, moment = 'peak';
  const signalAt = 1.18;
  const running = () => cycle.getAttribute('aria-pressed') === 'true';
  const closeUp = () => studying && detail.getAttribute('aria-pressed')==='true';
  const pressed = (id,on) => byId(id).setAttribute('aria-pressed',String(on));
  function continuous(on) {
    cycle.setAttribute('aria-pressed',String(on && !reduced.matches));
    cycle.disabled = byId('repeat').disabled = reduced.matches;
  }
  function play(kind) {
    selected = kind;
    for (const b of byId('cues').children) b.setAttribute('aria-pressed',String(b.dataset.kind === kind));
    scene = cues.find(cue=>cue[0]===kind)[3];
    age = 0;
    // The manual viewer holds the strongest readable pose after its entrance.
    expression = PlayerExpression.create(role.value,1,()=>({kind,intensity:1}));
    expression.direct({own:true},0);
    draw();
  }
  function demonstrate(next=action) {
    action = next;
    age = 0;
    pressed('idle',action==='idle');
    pressed('peek',action!=='idle');
    byId('peek').querySelector('b').textContent = moves[action==='study' || action==='recheck' ? action : habits.peek];
    const watch = action==='study' || action==='idle' && habits.first==='watch';
    detail.querySelector('span').textContent = closeUp() ? '回到半身' :
      watch ? '面部特写' : '手部特写';
    draw();
  }
  function variation(reset=false) {
    habits = PlayerHabits.create(role.value,1,take,true);
    study = PlayerReaction.create(role.value,1);
    study.observe(2,habits.profile.side*1.15,.12,1.35);
    if (reset || !picker.options.length) {
      micro.value = habits.profile.micro;
      const hint = new Option('选动作','');
      hint.disabled = true;
      picker.replaceChildren(hint);
      for (const [label,list] of [['等候时',habits.profile.idle],['看牌时',habits.profile.peeks],
          ['看牌时机',['study','recheck']]]) {
        const group = document.createElement('optgroup');
        group.label = label;
        for (const kind of list) group.append(new Option(moves[kind],kind));
        picker.append(group);
      }
    }
    picker.value = '';
    byId('idle').querySelector('b').textContent = moves[habits.first];
    byId('take').textContent = '第 '+take+' 手';
  }
  function settings() {
    return {mode:response.value,threshold:Number(sensitivity.value)};
  }
  function loadSettings() {
    const saved = PlayerReaction.preference(role.value);
    response.value = saved.mode;
    sensitivity.value = String(saved.threshold);
    byId('saved').textContent = '按跟平后的底池计算';
  }
  function loadMind() {
    const saved = PlayerMind.preference(role.value);
    temper.value = saved.temper;
    mask.value = String(saved.mask);
    delete byId('mind-saved').dataset.status;
    byId('mind-saved').textContent = '掩饰越强，越难读懂';
  }
  function personality() {
    return {temper:temper.value,mask:mask.valueAsNumber};
  }
  function loadActing() {
    const saved = PlayerMind.acting(role.value);
    willingness.value = saved.willingness;
    skill.value = saved.skill;
    delete byId('acting-saved').dataset.status;
    byId('acting-saved').textContent = '意愿决定演不演，演技决定破绽多少';
  }
  function performanceSettings() {
    return {willingness:willingness.valueAsNumber,skill:skill.valueAsNumber};
  }
  function cards(host,codes) {
    host.replaceChildren(...codes.map(code=>{
      const card = document.createElement('span');
      const suit = code[1];
      card.className = 'cast-card';
      card.dataset.suit = suit;
      card.textContent = code[0]+({h:'♥',s:'♠',d:'♦',c:'♣'})[suit];
      return card;
    }));
  }
  cards(byId('board'),fixture.board);
  for (const key of ['nuts','bluff']) cards(byId(key).lastElementChild,fixture[key].cards);
  byId('bet-line').textContent = '河牌下注 '+fixture.bet+' BB';

  // The two studio hands share the same board, public bet, reaction time
  // and variation seed. Changing the holding isolates the private response.
  function previewMind() {
    const {pot,bet,raise,board} = fixture;
    const {cards,trace} = fixture[hand];
    const price = {seq:1,street:'river',action:'bet',seat:1,to:bet,pot:pot+bet};
    const ledger = [{seq:0,street:'river',action:'check',seat:0,to:0,pot},price,
      {seq:2,street:'river',action:'raise',seat:0,to:raise,pot:pot+bet+raise}];
    const observation = PlayerMood.observe({street:'river',phase:'opponent',actor:1,seats:[{},{}]},ledger,1);
    const kind = PlayerMind.read(cards,board,PlayerMind.intent(price,trace));
    // Compare against the saved temperament. A draft on the other tab
    // should never make this audition differ from the applied settings.
    const profile = acting ? PlayerMind.preference(role.value) : personality();
    const key = acting && attempt ? 'studio/'+attempt : 'studio';
    const tell = PlayerMind.perform(kind,observation,profile,key,acting ? performanceSettings() : null);
    const felt = PlayerMind.feel(kind,observation,profile.temper);
    byId('feeling').textContent = kind==='nuts' ? (felt.valence>.95 ? '正中下怀' : '暗自欣喜')
      : felt.tension>.9 ? '心里一紧' : '担心被识破';
    byId('visible').textContent = !tell ? '没露出破绽' :
      Math.max(Math.abs(tell.valence),tell.tension)<.28 ? '神色变化很轻' :
      kind==='nuts' ? '嘴角微微上扬' : '收紧下巴，绷住表情';
    byId('mask-value').value = mask.value+'%';
    if (acting) {
      byId('willingness-value').value = willingness.value+'%';
      byId('skill-value').value = skill.value+'%';
      const paused = frozen || reduced.matches;
      const first = tell?.opening;
      const slip = first && paused && moment==='early' && Math.max(Math.abs(first.valence),first.tension)>.32;
      const outer = !first ? '这次没演' : slip ? (kind==='nuts' ? '先露喜色' : '先是一紧')
        : (kind==='nuts' ? '故作纠结' : '佯装轻松');
      byId('visible').textContent = '第 '+(attempt+1)+' 次 · '+outer;
      for (const id of ['early','peak']) pressed(id,paused && moment===id);
    }
    pressed('nuts',hand==='nuts');
    pressed('bluff',hand==='bluff');
    pressed('freeze',frozen || reduced.matches);
    byId('freeze').disabled = reduced.matches;
    byId('freeze').textContent = reduced.matches ? '静态对比' : frozen ? '继续播放' : '定格对比';
    const facial = PlayerExpression.create(role.value,1);
    const actor = PlayerReaction.create(role.value,1);
    actor.start(observation,.49,signalAt,0,undefined,tell);
    facial.direct(observation,signalAt,false,tell);
    trial = {actor,facial,habits:PlayerHabits.create(role.value,1,1,true)};
    age = 0;
    announce('对手',raise);
    draw();
  }
  function announce(side,total) {
    const amount = document.createElement('b');
    amount.textContent = total+' BB';
    wager.replaceChildren(side+'加注至 ',amount);
    wager.dataset.side = side==='左侧' ? 'left' : 'right';
  }
  function previewRaise() {
    // Model a 20 BB pot after matching a 4 BB bet. Feed the very same
    // public ledger and relative angle used by a live seat to the director.
    const source = direction===1 ? 2 : 0;
    const ledger = [{street:'turn',action:'bet',seat:1,to:4,pot:16},
      {street:'turn',action:'raise',seat:source,to:4+20*size,pot:20+20*size}];
    const observation = PlayerMood.observe({street:'turn',phase:'opponent',actor:1,seats:[{},{},{}]},ledger,1);
    const actor = PlayerReaction.create(role.value,1);
    const facial = PlayerExpression.create(role.value,1);
    actor.start(observation,.95*direction,signalAt,0,settings());
    facial.direct(observation,signalAt);
    trial = {actor,facial,habits:PlayerHabits.create(role.value,1,1,true)};
    age = 0;
    for (const button of choices) button.setAttribute('aria-pressed',String(size===Number(button.dataset.size)));
    sensitivity.disabled = response.value==='steady';
    const side = direction===1 ? '右侧' : '左侧';
    byId('side').querySelector('span').textContent = side;
    announce(side,ledger[1].to);
    draw();
  }
  function drawRaise(still) {
    const t = still ? signalAt+(acting ? (moment==='early' ? .20 : .42) : .39) : age%3.6;
    const {actor,facial,habits:sequence} = trial;
    wager.hidden = t<signalAt || t>signalAt+1.34;
    let gesture = actor.sample(sequence,'idle',t,t);
    // Return the chip before looping, even for an eight-second roll.
    if (t>2.88) {
      const x = Math.min(1,(t-2.88)/.58);
      gesture = {...gesture,amount:gesture.amount*(1-x*x*(3-2*x))};
    }
    const face = PlayerExpression.micro(facial.sample(t),gesture);
    view.paint('idle',t,still ? 0 : elapsed,{...face,still},gesture);
  }
  const tabs = ['reactions','habits','pressure','mind','acting'];
  let current = 'reactions';
  function panel(tab=current) {
    current = tab;
    studying = tab==='habits';
    pressure = tab==='pressure';
    acting = tab==='acting';
    mind = tab==='mind' || acting;
    for (const name of tabs) pressed(name,tab===name);
    cycle.hidden = byId('cues').hidden = tab!=='reactions';
    byId('pressure-controls').hidden = byId('save').hidden = byId('side').hidden = !pressure;
    byId('mind-controls').hidden = byId('freeze').hidden = !mind;
    for (const part of ['settings','saved','save','default']) {
      byId('mind-'+part).hidden = tab!=='mind';
      byId('acting-'+part).hidden = !acting;
    }
    byId('timing').hidden = byId('retake').hidden = !acting;
    dialog.querySelector('.cast-tune').hidden = pressure || mind;
    wager.hidden = true;
    detail.hidden = byId('routine').hidden = byId('deal').hidden = !studying;
    if (mind) previewMind();
    else if (pressure) previewRaise();
    else if (studying) demonstrate();
    else play(selected);
  }
  function draw() {
    if (!view) return;
    const still = reduced.matches || (mind && frozen);
    if (still) magnification = Number(closeUp());
    const strength = gain.valueAsNumber/100;
    if (pressure || mind) drawRaise(still);
    else if (studying) {
      // Study the same eye/neck response as at the table, then show the
      // selected player's normal peek. The second look is much shorter.
      const observing = action==='study' && (still || age%4.35<1.47);
      const motion = action==='study' ? (observing ? 'idle' : 'peek') : action;
      const pose = ['twirl','stretch'].includes(habits.first) ? habits.firstEnd/2 : .78;
      let t;
      if (observing) t=still ? .75 : age%4.35;
      else if (motion==='recheck') t=still ? .36 : age%2.4/1.65;
      else if (motion==='peek') t=still ? .535 : (action==='study' ? age%4.35-1.47 : age%2.8)/1.65;
      else t=still ? pose : age%(habits.firstEnd+.85);
      const gesture = observing ? study.sample(habits,motion,t,t) : habits.sample(motion,t);
      const face = PlayerExpression.micro({still},{...gesture,micro:micro.value},strength);
      view.paint(motion,t,still ? 0 : elapsed,face,gesture);
    } else {
      const t = still ? .45 : age;
      const face = expression.sample(t,still,!running());
      for (const key in face) if (typeof face[key] === 'number') face[key] *= strength;
      view.paint(scene,t,still ? 0 : elapsed,face,scene==='peek' ? habits.sample('peek',t) : undefined);
    }
    if (!still && !frame && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    if (!view || document.hidden) return;
    const delta = previous ? Math.min((now-previous)*.001,.2) : 0;
    previous = now;
    age += delta;
    elapsed += delta;
    magnification = Math.max(0,Math.min(1,magnification+(closeUp()?1:-1)*delta/.38));
    if (current==='reactions' && running() && age >= 2.85) play(cues[(cues.findIndex(cue=>cue[0]===selected)+1)%cues.length][0]);
    else draw();
  }
  function wardrobe(reset=false) {
    if (!view) return;
    const suit = selectedGender() === 'male';
    change.textContent = suit ? '换礼服' : '换西装';
    byId('outfit').textContent = suit ? '俱乐部西装' : costumes[role.value] ?? '俱乐部晚礼服';
    dialog.querySelector('.cast-number span').textContent = 'CAST   '+String(role.selectedIndex+1).padStart(2,'0')+'  /  '+roles.length;
    variation(reset);
    if (reset) {loadSettings();loadMind();loadActing();}
    view.dress();
    panel();
  }
  function turn(value) {
    angle = Math.max(-.92,Math.min(.92,value));
    byId('center').hidden = Math.abs(angle)<.01;
    dialog.querySelector('.cast-angle span').hidden = !byId('center').hidden;
    draw();
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = previous = elapsed = age = 0;
    drag = null;
    view?.destroy();
    view = null;
  }
  function fail() {
    stop();
    byId('failed').hidden = false;
    byId('timing').hidden = true;
    dialog.querySelector('.cast-controls').inert = true;
    dialog.querySelector('.cast-angle').hidden = true;
  }
  function open() {
    if (dialog.open || document.getElementById('lobby').hidden) return;
    dialog.showModal();
    byId('failed').hidden = true;
    dialog.querySelector('.cast-controls').inert = false;
    dialog.querySelector('.cast-angle').hidden = false;
    turn(0);
    continuous(true);
    try {
      view = studio();
      view.fit();
      wardrobe(true);
    } catch (error) {
      console.warn('3D 试演不可用',error);
      fail();
    }
  }
  function selectRole(step=0) {
    role.selectedIndex = (role.selectedIndex + roles.length + step)%roles.length;
    gender = undefined;
    take = 1;
    wardrobe(true);
  }
  byId('prev').onclick = () => selectRole(-1);
  byId('next').onclick = () => selectRole(1);
  role.onchange = () => selectRole();
  change.onclick = () => {gender = selectedGender() === 'male' ? 'female' : 'male';wardrobe();};
  for (const name of tabs) byId(name).onclick = () => panel(name);
  function compare() {
    // Small screens share a row between the save confirmation and the
    // current performance. Bring it back on the next comparison.
    const note = byId(acting ? 'acting-saved' : 'mind-saved');
    if (note.dataset.status==='saved') delete note.dataset.status;
    previewMind();
  }
  byId('freeze').onclick = () => { frozen=!frozen;moment='peak';compare(); };
  for (const id of ['early','peak']) byId(id).onclick = () => {moment=id;frozen=true;compare();};
  byId('retake').onclick = () => {attempt++;compare();};
  for (const key of ['nuts','bluff']) byId(key).onclick = () => {hand=key;compare();};
  temper.onchange = mask.oninput = e => {
    if (e.target===mask && !reduced.matches) frozen=true;
    byId('mind-saved').dataset.status = 'draft';
    byId('mind-saved').textContent = '仅试演，尚未应用';
    previewMind();
  };
  function persistMind(reset) {
    const stored = PlayerMind.save(role.value,reset ? null : personality());
    loadMind();
    byId('mind-saved').dataset.status = 'saved';
    byId('mind-saved').textContent = stored ? (reset ? '已恢复默认性格' : '已应用到本机实战') : '仅本页有效，未能保存';
    previewMind();
  }
  byId('mind-save').onclick = () => persistMind(false);
  byId('mind-default').onclick = () => persistMind(true);
  willingness.oninput = skill.oninput = () => {
    if (!reduced.matches) frozen=true;
    byId('acting-saved').dataset.status = 'draft';
    byId('acting-saved').textContent = '仅试演，尚未应用';
    previewMind();
  };
  function persistActing(reset) {
    const stored = PlayerMind.saveActing(role.value,reset ? null : performanceSettings());
    loadActing();
    byId('acting-saved').dataset.status = 'saved';
    byId('acting-saved').textContent = stored ? (reset ? '已恢复默认演技' : '已应用到本机实战') : '仅本页有效，未能保存';
    previewMind();
  }
  byId('acting-save').onclick = () => persistActing(false);
  byId('acting-default').onclick = () => persistActing(true);
  byId('side').onclick = () => {direction *= -1;previewRaise();};
  for (const button of choices) button.onclick = () => {size=Number(button.dataset.size);previewRaise();};
  response.onchange = sensitivity.onchange = () => {
    byId('saved').textContent = '仅试演，尚未应用';
    previewRaise();
  };
  function persist(reset) {
    const stored = PlayerReaction.save(role.value,reset ? null : settings());
    loadSettings();
    byId('saved').textContent = stored ? (reset ? '已恢复默认反应' : '已应用到本机实战') : '仅本页有效，未能保存';
    previewRaise();
  }
  byId('save').onclick = () => persist(false);
  byId('default').onclick = () => persist(true);
  byId('idle').onclick = () => demonstrate('idle');
  byId('peek').onclick = () => demonstrate('peek');
  byId('deal').onclick = () => {take++;variation();demonstrate();};
  picker.onchange = () => {
    if (picker.value==='study' || picker.value==='recheck') {
      demonstrate(picker.value);
      picker.value='';
      return;
    }
    const idle = habits.profile.idle.includes(picker.value);
    take = (idle ? habits.profile.idle : habits.profile.peeks).indexOf(picker.value)+1;
    variation();
    demonstrate(idle ? 'idle' : 'peek');
  };
  micro.onchange = () => demonstrate();
  detail.onclick = () => {
    pressed('detail',!closeUp());
    demonstrate();
  };
  byId('repeat').onclick = () => {
    if (mind) frozen=false;
    panel();
  };
  cycle.onclick = () => {continuous(!running());play(selected);};
  gain.oninput = () => {byId('value').value = gain.value+'%';draw();};
  byId('center').onclick = () => turn(0);
  stage.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = {x:e.clientX,angle};
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove = e => {
    if (!drag || !stage.hasPointerCapture(e.pointerId)) return;
    turn(drag.angle - 2.8*(e.clientX-drag.x)/stage.clientWidth);
  };
  stage.onlostpointercapture = () => {drag = null;};
  stage.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight','Home'].includes(e.key)) return;
    e.preventDefault();
    turn(e.key==='Home' ? 0 : angle + (e.key==='ArrowLeft' ? -.12 : .12));
  };
  new ResizeObserver(()=>{if (view && dialog.open) {view.fit();draw();}}).observe(stage);
  document.addEventListener('visibilitychange',()=>{previous = 0;if (!document.hidden) draw();});
  reduced.addEventListener('change',()=>{if (view) {continuous(false);panel();}});
  byId('close').onclick = () => dialog.close();
  dialog.onclose = () => {
    stop();
    const url = new URL(location.href);
    if (url.searchParams.has('cast')) {
      url.searchParams.delete('cast');
      url.searchParams.delete('move');
      if (location.protocol !== 'file:') history.replaceState(history.state,'',url);
    }
  };
  const entry = new URLSearchParams(location.search).get('cast');
  if (tabs.includes(entry) && entry!=='reactions') {
    role.value = 'fox';
    current = entry;
    const move = new URLSearchParams(location.search).get('move');
    if (entry==='habits' && ['study','recheck'].includes(move)) action=move;
  }
  window.CastView = Object.freeze({open});
})();
