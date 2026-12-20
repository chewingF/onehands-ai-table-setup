(() => {
  'use strict';

  const streets = { preflop:'翻前', flop:'翻牌', turn:'转牌', river:'河牌' };
  const byLength = { 3:'翻牌', 4:'转牌', 5:'河牌' };
  const actions = { fold:'弃牌', check:'过牌', call:'跟注', bet:'下注', raise:'加注' };
  const made = { highCard:'高牌', board:'公牌成牌', underpair:'小口袋对子', bottomPair:'底对',
    middlePair:'中对', topPair:'顶对', overpair:'超对', twoPair:'两对', trips:'三条', straight:'顺子',
    flush:'同花', fullHouse:'葫芦', quads:'四条', straightFlush:'同花顺' };
  const selections = {
    'short-blind-showdown':'跟到摊牌', 'raise-threshold':'达到翻前加注阈值', 'free-check':'可以免费过牌',
    'range-equity-call':'范围权益通过跟注判断', 'range-equity-fold':'范围权益未通过跟注判断',
    'opening-play-threshold':'达到入池阈值', 'below-opening-threshold':'低于入池阈值',
    'locked-chop':'公共牌锁定平分', 'continue-rate':'落在弃牌区间', 'call-after-continue':'跟注继续',
    'nut-quad-kicker':'持公共四条的最大踢脚', 'regular-wager':'选中常规下注或加注',
    'check-instead-of-wager':'落在过牌区间', 'overbet':'选中超池下注', 'check-raise':'选中过牌加注',
    'check-trap':'保留过牌后反加的机会', 'river-bet-response-ev':'根据对手响应及动作 EV 选中下注',
    'river-check-response-ev':'比较下注与过牌后选择过牌', 'river-check-raise-response':'按对方实际加注额比较继续动作'
  };
  const percent = n => (n * 100).toFixed(1) + '%';
  const bb = n => Number(n.toFixed(3)) + ' BB';
  const num = Number.isFinite;
  const suits = { s:'♠', h:'♥', d:'♦', c:'♣' };
  const cardName = c => c[0] + suits[c[1]];
  const metric = (label, n, format) => num(n) ? label + ' ' + format(n) : '';
  const line = (...fields) => fields.filter(Boolean).join(' · ');
  const records = items => Array.isArray(items) ? items.filter(item => item && typeof item === 'object') : [];

  function callingHands(label, groups) {
    const examples = Object.entries(groups ?? {}).filter(([, p]) => num(p) && p > 0)
      .sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([hand, p]) => hand + ' ' + percent(p));
    return examples.length ? label + '（占全部机会）· ' + examples.join('、') : '';
  }

  function actionText(kind, amount, to) {
    const label = actions[kind] ?? kind;
    if (kind === 'raise' && num(to)) return label + '至 ' + bb(to);
    if (kind === 'bet' && num(to)) return label + ' ' + bb(to);
    if (kind === 'call' && num(amount)) return label + ' ' + bb(amount);
    return label;
  }

  function observationText(event, street) {
    if (!event.action) return '';
    const role = { 'first-observed':'先过', 'after-check':'随后过牌', 'closes-street':'过牌收尾' };
    if (event.action === 'check') return street + ' ' + (role[event.checkRole] ?? '过牌');
    if (event.action === 'call' && num(event.to)) return street + ' 跟至 ' + bb(event.to);
    return street + ' ' + actionText(event.action, null, event.to);
  }

  function readText(step) {
    const history = [
      ...records(step.evidence?.preflop).map(e => observationText(e, '翻前')),
      ...records(step.evidence?.postflop).map(e => observationText(e, byLength[e.length] ?? ''))
    ].filter(Boolean);
    const groups = Object.entries(step.made ?? {}).filter(([key, p]) => made[key] && num(p) && p > 0)
      .sort((a, b) => b[1] - a[1]).slice(0, 3);
    const rows = [];
    if (history.length) rows.push(history.join(' → '));
    if (groups.length) {
      rows.push('占比最高的牌型 · ' + groups.map(([key, p]) => made[key] + ' ' + percent(p)).join('、'));
      const d = step.draws ?? {};
      if (d.oneToSevenOuts > 0 || d.eightPlusOuts > 0)
        rows.push(line(metric('1–7 张补牌', d.oneToSevenOuts, percent), metric('8 张以上补牌', d.eightPlusOuts, percent)));
    } else if (Array.isArray(step.preflopTiers) && step.preflopTiers.length === 13) {
      const groups = [1, 4, 7, 10].map(low => {
        const mass = step.preflopTiers.slice(low, low + 3).reduce((sum, p) => sum + p, 0);
        return metric(low + '–' + (low + 2) + ' 档', mass, percent);
      });
      rows.push('起手牌档（1 最强）· ' + line(...groups));
    }
    return rows;
  }

  function describe(entry, seats) {
    const { trace, action } = entry;
    const title = line(streets[entry.street], line(entry.position, seats[entry.seat]?.name),
      actionText(action.kind, action.amountBB, action.totalBB));
    const lines = [], opponents = [], candidates = [];
    if (entry.holeCards?.length === 2) lines.push('行动者底牌 ' + entry.holeCards.map(cardName).join(' '));
    const board = entry.board?.length ? '公共牌 ' + entry.board.map(cardName).join(' ') : '';
    if (board) lines.push(board);
    if (!trace) {
      lines.push('这一步仅保存了实际动作。');
      return {title, lines, opponents, candidates};
    }
    if (trace.policy === 'gto' || trace.policy === 'minimax-all') {
      const model = trace.policy === 'gto' ? '单街近似策略' : '六人桌近似策略';
      lines.push('GTO-lite ' + model + ' · 版本 ' + trace.revision);
      return {title, lines, opponents, candidates};
    }
    lines.push(line(entry.style && '牌风 ' + entry.style, metric('行动前底池', trace.potBB, bb), metric('后手', trace.stackBB, bb)));
    for (const step of records(trace.steps)) {
      if (step.stage === 'opponentRange') {
        opponents.push({ title:line(step.position, seats[step.seat]?.name, num(step.comboCount) && step.comboCount + ' 个候选组合'),
          lines:readText(step) });
      } else if (step.stage === 'starting-hand' || step.stage === 'hand') {
        lines.push(step.handClass ? '起手牌 ' + step.handClass + ' · 第 ' + step.tier + ' 档' :
          made[step.made] ? '当时成牌 · ' + made[step.made] : '');
      } else if (step.stage === 'call-equity' || step.stage === 'callEquity') {
        lines.push(line(metric('范围权益', step.equity, percent), metric('跟注价格', step.price, percent),
          metric('权益兑现率', step.realization, percent)));
      } else if (step.stage === 'riverComparison') {
        lines.push(line(metric('范围权益', step.equity, percent), metric('过牌 EV', step.checkEV, bb),
          step.bestTotal > 0 && metric('选中下注相对过牌', step.bestDelta, bb)));
      } else if (step.stage === 'riverCandidate') {
        const counts = step.counts;
        candidates.push({
          title:line(metric('下注', step.total, bb), metric('估计 EV', step.ev, bb), metric('相对过牌', step.delta, bb)),
          lines:[line(metric('预计弃牌', step.fold, percent), metric('跟注', step.call, percent), metric('反加', step.raise, percent)),
            line(metric('全部机会中差牌跟', step.worseCall, percent), metric('好牌跟', step.betterCall, percent),
              metric('平手跟', step.tieCall, percent)), metric('被跟时权益', step.calledEquity, percent),
            callingHands('较差的跟注牌', step.topWorseCalls), callingHands('较强的跟注牌', step.topBetterCalls),
            num(counts?.opportunities) && line('该对手同类机会 ' + counts.opportunities + ' 次',
              num(counts.fold) && num(counts.call) && num(counts.raise) && '弃 ' + counts.fold + ' / 跟 ' + counts.call + ' / 加 ' + counts.raise),
            step.allowed === false ? '本次牌风抽样排除了这个尺寸' : metric('下注阈值', step.betRate, percent)]
        });
      } else if (step.stage === 'riverContinuation') {
        lines.push(line(metric('对手加注至', step.raiseTo, bb), metric('对反加范围的权益', step.raiseEquity, percent)));
        lines.push(line(metric('弃牌 EV', step.foldRaiseEV, bb), metric('跟注 EV', step.callRaiseEV, bb),
          metric('再加注 EV', step.shoveRaiseEV, bb)) + '（从最初可过牌时计）');
      } else if (step.stage === 'valueRange') {
        lines.push(line(metric('候选下注至', step.targetBB, bb),
          metric(step.measure === 'showdown-equity' ? '假设被跟的摊牌权益' : '假设被跟的当前牌力份额', step.share, percent)));
      } else if (step.stage === 'aggression') {
        lines.push(metric(step.valueKind === 'raise' ? '加注阈值' : '下注阈值', step.rate, percent));
      } else if (step.stage === 'selection' && selections[step.reason]) {
        lines.push('选中依据 · ' + selections[step.reason]);
      }
    }
    lines.push('策略版本 ' + trace.revision + (num(trace.roll) ? ' · 随机取值 ' + trace.roll.toFixed(4) : ''));
    return { title, lines:lines.filter(Boolean), opponents, candidates };
  }

  function render(target, history, seats) {
    const create = (tag, text, cls) => {
      const el = target.ownerDocument.createElement(tag);
      if (text) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    };
    function block(parent, title, rows) {
      const group = create('div', '', 'review-read');
      group.append(create('strong', title), ...rows.filter(Boolean).map(row => create('p', row)));
      parent.append(group);
    }
    const nodes = history.map(entry => {
      const view = describe(entry, seats);
      const details = create('details', '', 'review-action');
      details.append(create('summary', view.title), ...view.lines.map(row => create('p', row)));
      // Review is accessible after settlement. Describe the evidence from
      // the recorded action, never a claim about what the viewer noticed.
      if (globalThis.TableMode?.is3D() && entry.board?.length && ['bet','raise'].includes(entry.action.kind)) {
        const event={seq:entry.seq,seat:entry.seat,street:entry.street,action:entry.action.kind,to:entry.action.totalBB};
        const role=PlayerMind.intent(event,entry.trace);
        const kind=PlayerMind.read(entry.holeCards,entry.board,role);
        const evidence={
          nuts:'此时持有坚果牌，当前没有更大的组合。',
          bluff:'这次下注或加注选中了诈唬分支，遇到反加时压力会上升。',
          value:'这次选中了价值下注分支，有信心，但仍可能面对更强的牌。',
          drawPressure:'听牌贡献占主动下注倾向的大部分，可能带有半诈唬动机。'
        }[kind];
        if (evidence) block(details,'情绪推演',[evidence,'牌手可能掩饰情绪，也可能故意反着演。回放使用当前角色设置。']);
      }
      for (const read of view.opponents) block(details, '对手范围 · ' + read.title, read.lines);
      for (const bet of view.candidates) block(details, bet.title, bet.lines);
      if (entry.trace?.steps?.length && !['gto', 'minimax-all'].includes(entry.trace.policy)) {
        const raw = create('details', '', 'review-raw');
        raw.append(create('summary', '当时记录的全部输入与分支'));
        raw.addEventListener('toggle', () => {
          if (raw.open && raw.childElementCount === 1) raw.append(create('pre', JSON.stringify(entry.trace, null, 2)));
        });
        details.append(raw);
      }
      return details;
    });
    target.replaceChildren(...(nodes.length ? nodes : [create('p', '本手没有电脑行动记录。')]));
  }

  globalThis.DecisionReview = Object.freeze({ render, describe });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.DecisionReview;
})();
