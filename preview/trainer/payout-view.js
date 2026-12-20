(() => {
  'use strict';

  function potLabel(index, count) {
    if (count === 1) return '底池';
    return index === 0 ? '主池' : '边池 ' + index;
  }

  function describe(state, format = amount => amount + ' BB') {
    const { outcome, hero, seats } = state;
    if (!outcome) return null;
    const pots = outcome.pots.map((pot, index) => ({
      label: potLabel(index, outcome.pots.length),
      amount: pot.amount,
      shared: pot.winners.length > 1,
      winners: pot.winners.slice(),
      awards: pot.awards.map(({ seat, amount }) => ({ seat, amount }))
    }));
    const first = pots[0];
    const sameWinners = pots.every(pot => pot.winners.length === first.winners.length
      && pot.winners.every(id => first.winners.includes(id)));
    const allPotsLabel = pots.length === 1 ? '底池' : '全部底池';
    const sharedCount = pots.filter(pot => pot.shared).length;
    let title;
    if (sameWinners) {
      title = first.shared ? first.winners.length + ' 人平分' + allPotsLabel
        : seats[first.winners[0]].name + '独赢' + allPotsLabel;
    } else if (sharedCount === 0) {
      title = '主池、边池分属不同玩家';
    } else if (sharedCount === pots.length) {
      title = '主池、边池分别平分';
    } else if (pots.length === 2) {
      title = first.shared ? '主池平分，边池独赢' : '主池独赢，边池平分';
    } else {
      title = '分池结算，部分底池平分';
    }

    const seatLabels = seats.map(({ id }) => {
      const won = pots.filter(pot => pot.winners.includes(id));
      if (!won.length) return '';
      if (sameWinners) return (first.shared ? '平分' : '独赢') + allPotsLabel;
      if (won.length === 1) return (won[0].shared ? '平分' : '独赢') + won[0].label;
      const shared = won.filter(pot => pot.shared).length;
      if (shared === 0) return '独赢 ' + won.length + ' 池';
      if (shared === won.length) return '平分 ' + won.length + ' 池';
      return '独赢兼平分';
    });

    const net = outcome.net;
    const sign = net < 0 ? '−' : net > 0 ? '+' : '';
    let detail = '你获池 ' + format(outcome.payouts[hero]) + ' · 本手净变化 ' + sign + format(Math.abs(net));
    if (sameWinners && !first.shared && outcome.showdown) {
      const hand = outcome.handNames?.[first.winners[0]];
      if (hand) detail += ' · ' + hand;
    }
    return { title, detail, seatLabels, pots };
  }

  function textNode(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function renderPots(container, state, resultInfo, format) {
    const sections = resultInfo.pots.map(pot => {
      const section = document.createElement('section');
      const heading = document.createElement('h4');
      heading.append(textNode('span', pot.label), textNode('small', pot.shared ? '平分' : '独赢', 'payout-kind'),
        textNode('strong', format(pot.amount)));
      const shares = document.createElement('dl');
      const baseShare = Math.min(...pot.awards.map(award => award.amount));
      for (const award of pot.awards) {
        const seat = state.seats[award.seat];
        const name = textNode('dt', seat.name);
        name.append(textNode('small', seat.position));
        const amount = textNode('dd', format(award.amount));
        if (award.amount > baseShare) amount.append(textNode('small', '含 ' + format(award.amount - baseShare) + ' 零头'));
        shares.append(name, amount);
      }
      section.append(heading, shares);
      return section;
    });
    container.replaceChildren(...sections);
  }

  globalThis.PayoutView = Object.freeze({ describe, renderPots });
})();
