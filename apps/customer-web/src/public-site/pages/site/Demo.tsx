'use client';
import React from 'react';
import { asset, routes } from '../../lib/site.js';
import SiteFooter from '../../components/SiteFooter.js';
import SiteHeader from '../../components/SiteHeader.js';

/**
 * Try the demo.
 */
const D = [
  ['samosa', 'Punjabi Samosas', 150, asset('dishes/punjabi-samosas.webp')],
  [
    'curry',
    'Paneer Butter Masala',
    340,
    asset('dishes/paneer-butter-masala.webp'),
  ],
  ['naan', 'Garlic Butter Naan', 160, asset('dishes/garlic-butter-naan.webp')],
  ['lassi', 'Alphonso Mango Lassi', 260, asset('dishes/mango-lassi.webp')],
  ['chai', 'Masala Chai', 120, asset('dishes/masala-chai.webp')],
] as const;
const fmt = (n: number) => n.toLocaleString('en-IN');
export default class Demo extends React.Component {
  override state: { cart: Record<string, number>; st: number; tab: number } = {
    cart: { samosa: 2 },
    st: 0,
    tab: 0,
  };
  renderVals() {
    const l = routes;
    const { cart, st, tab } = this.state,
      set = <K extends keyof typeof this.state>(
        o: Pick<typeof this.state, K>,
      ) => this.setState(o);
    const add = (id: string, k: number) => {
      const c = { ...cart };
      c[id] = (c[id] || 0) + k;
      if (c[id] <= 0) delete c[id];
      set({ cart: c });
    };
    const lines = D.filter((d) => cart[d[0]]).map((d) => ({
      name: d[1],
      img: d[3],
      q: cart[d[0]] ?? 0,
      sum: fmt((cart[d[0]] ?? 0) * d[2]),
    }));
    const n = lines.reduce((a, x) => a + x.q, 0),
      total = D.reduce((a, d) => a + (cart[d[0]] || 0) * d[2], 0);
    return {
      l,
      lines,
      total: fmt(total),
      empty: !n,
      gridCls: 'dmg show' + tab,
      tabs: ['Guest', 'Kitchen', 'Waiter'].map((label, i) => ({
        label,
        on: tab === i,
        pick: () => set({ tab: i }),
      })),
      tip: [
        'Add a few dishes on the guest’s phone, then send the order.',
        'The order is in the kitchen. Tap “Start cooking” there.',
        'Now it is cooking. Look at the guest’s phone, then tap “Food is ready”.',
        'The waiter’s phone has it. Tap “Served” to finish.',
        'Done. The order is now marked served.',
      ][st],
      picking: st === 0,
      sent: st > 0,
      send: () => n && set({ st: 1, tab: 1 }),
      sendLabel: n ? 'Send to kitchen, ₹' + fmt(total) : 'Add a dish to start',
      dishes: D.map((d) => ({
        name: d[1],
        price: d[2],
        img: d[3],
        q: cart[d[0]] || 0,
        none: !cart[d[0]],
        some: !!cart[d[0]],
        addLabel: 'Add ' + d[1],
        add: () => add(d[0], 1),
        sub: () => add(d[0], -1),
      })),
      hero: lines[0]?.img ?? D[0][3],
      ring:
        'conic-gradient(#0F7A3A ' + [0, 25, 50, 75, 100][st] + '%, #E3E3E8 0)',
      title: [
        '',
        'The kitchen has your order',
        'Your food is cooking',
        'Your food is ready',
        'Enjoy your meal',
      ][st],
      sub: [
        '',
        'They will start soon',
        'This page updates when it is ready',
        'It is on its way to your table',
        'Served at Table 12',
      ][st],
      stages: ['Sent', 'Cooking', 'Ready', 'Served'].map((label, i) => ({
        label,
        cls: i < st ? (i === st - 1 ? 'on now' : 'on') : '',
      })),
      inKitchen: st > 0 && st < 4,
      openCount:
        (st > 0 && st < 4 ? 2 : 1) +
        (st > 0 && st < 4 ? ' open orders' : ' open order'),
      mins: ['', 'Just now', '2 min', '11 min', ''][st],
      kState: ['', 'New order', 'Cooking', 'Ready to serve', ''][st],
      kLabel: [
        '',
        'Start cooking',
        'Food is ready',
        'Waiting for the waiter',
        '',
      ][st],
      kCls: ['', 'btn full', 'btn full ink', 'btn full grey', ''][st],
      kGo: () => st < 3 && set({ st: st + 1, tab: st === 2 ? 2 : 1 }),
      ready: st === 3,
      idle: st !== 3,
      wCount: st === 3 ? '1 table waiting' : 'Nothing waiting',
      wNote:
        st === 4
          ? 'Table 12 is served.'
          : 'Tables show up here when the kitchen marks them ready.',
      serve: () => set({ st: 4, tab: 0 }),
      reset: () => set({ cart: { samosa: 2 }, st: 0, tab: 0 }),
    };
  }

  override render() {
    const v = this.renderVals();
    return (
      <div className="df">
        <div className="mist" style={{ minHeight: '900px' }}>
          <SiteHeader active="Try the demo" />
          <div className="wrap dm">
            <div className="dmh">
              <h1 className="h2">Order something from Table 12</h1>
              <p className="small">Interactive demo with sample orders</p>
              <p className="lede" role="status">
                {v.tip}
              </p>
              <div
                className="seg only-s"
                role="group"
                aria-label="Choose a screen"
              >
                {v.tabs.map((t, index) => (
                  <button key={index} onClick={t.pick} aria-pressed={t.on}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className={v.gridCls}>
              <section className="dv g" aria-label="Guest’s phone">
                <h2>Guest’s phone</h2>
                <div className="scr">
                  {v.picking && (
                    <>
                      <div className="uh">
                        <strong>Kesar & Clay</strong>
                        <span>You are at Table 12</span>
                      </div>
                      <div className="ul">
                        {v.dishes.map((d, index) => (
                          <div key={index} className="ud">
                            <img src={d.img} alt="" />
                            <div>
                              <b>{d.name}</b>
                              <span>₹{d.price}</span>
                            </div>
                            {d.none && (
                              <button
                                className="add"
                                onClick={d.add}
                                aria-label={d.addLabel}
                              >
                                Add
                              </button>
                            )}
                            {d.some && (
                              <div className="qty">
                                <button onClick={d.sub} aria-label="Remove one">
                                  −
                                </button>
                                <b>{d.q}</b>
                                <button onClick={d.add} aria-label="Add one">
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="ub">
                        <button
                          className="btn full"
                          onClick={v.send}
                          disabled={v.empty}
                        >
                          {v.sendLabel}
                        </button>
                      </div>
                    </>
                  )}
                  {v.sent && (
                    <>
                      <div className="us">
                        <div className="ring" style={{ background: v.ring }}>
                          <img src={v.hero} alt="" />
                        </div>
                        <strong>{v.title}</strong>
                        <span>{v.sub}</span>
                        <ol>
                          {v.stages.map((p, index) => (
                            <li key={index} className={p.cls}>
                              {p.label}
                            </li>
                          ))}
                        </ol>
                      </div>
                      <div className="ut">
                        {v.lines.map((x, index) => (
                          <div key={index}>
                            <b>{x.q}</b>
                            <span>{x.name}</span>
                            <span>₹{x.sum}</span>
                          </div>
                        ))}
                        <div className="tot">
                          <span>Order total</span>
                          <span>₹{v.total}</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </section>
              <section className="dv k" aria-label="Kitchen screen">
                <h2>Kitchen screen</h2>
                <div className="scr">
                  <div className="kh">
                    <strong>Kitchen</strong>
                    <span>{v.openCount}</span>
                  </div>
                  <div className="kt">
                    {v.inKitchen && (
                      <article className="new">
                        <header>
                          <strong>Table 12</strong>
                          <span>
                            <b>{v.mins}</b>
                            {v.kState}
                          </span>
                        </header>
                        {v.lines.map((x, index) => (
                          <div key={index} className="kl">
                            <img src={x.img} alt="" />
                            <b>{x.q}</b>
                            <span>{x.name}</span>
                          </div>
                        ))}
                        <button className={v.kCls} onClick={v.kGo}>
                          {v.kLabel}
                        </button>
                      </article>
                    )}
                    <article>
                      <header>
                        <strong>Table 6</strong>
                        <span>
                          <b>12 min</b>Cooking
                        </span>
                      </header>
                      <div className="kl">
                        <img
                          src={asset('dishes/garlic-butter-naan.webp')}
                          alt=""
                        />
                        <b>3</b>
                        <span>Garlic Butter Naan</span>
                      </div>
                      <div className="kl">
                        <img
                          src={asset('dishes/paneer-butter-masala.webp')}
                          alt=""
                        />
                        <b>2</b>
                        <span>Paneer Butter Masala</span>
                      </div>
                      <div className="ghost">Food is ready</div>
                    </article>
                  </div>
                </div>
              </section>
              <section className="dv w" aria-label="Waiter’s phone">
                <h2>Waiter’s phone</h2>
                <div className="scr">
                  <div className="uh">
                    <strong>Ready to serve</strong>
                    <span>{v.wCount}</span>
                  </div>
                  {v.ready && (
                    <article className="wc">
                      <strong>Table 12</strong>
                      {v.lines.map((x, index) => (
                        <div key={index}>
                          <b>{x.q}</b>
                          {x.name}
                        </div>
                      ))}
                      <button className="btn full" onClick={v.serve}>
                        Served
                      </button>
                    </article>
                  )}
                  {v.idle && <p className="wn">{v.wNote}</p>}
                </div>
              </section>
            </div>
            <div className="dmf">
              <p className="small">
                Sample restaurant and prices. Nothing is sent or saved.
              </p>
              <button className="lnk" onClick={v.reset}>
                Start again
              </button>
            </div>
          </div>
        </div>
        <SiteFooter />
      </div>
    );
  }
}
