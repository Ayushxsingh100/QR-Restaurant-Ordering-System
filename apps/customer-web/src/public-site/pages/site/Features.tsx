'use client';
import React from 'react';
import { asset, routes } from '../../lib/site.js';
import SiteFooter from '../../components/SiteFooter.js';
import SiteHeader from '../../components/SiteHeader.js';

/**
 * Features.
 */
export default class Features extends React.Component {
  override state = {
    hi: false,
    veg: true,
    spice: 1,
    at: 1,
    k: 0,
    un: false,
    w: false,
    c: 0,
  };
  renderVals() {
    const l = routes;
    const s = this.state,
      set = <K extends keyof typeof this.state>(
        o: Pick<typeof this.state, K>,
      ) => this.setState(o);
    const C = [
      ['Leaf', '#0F7A3A'],
      ['Kesar', '#A8480F'],
      ['Maroon', '#7A1F2B'],
      ['Indigo', '#2A3F8F'],
      ['Charcoal', '#1D1D1F'],
    ] as const;
    return {
      l,
      g: {
        lang: s.hi ? 'hi' : 'en',
        say: s.hi ? 'पंजाबी समोसे' : 'Punjabi Samosas',
        other: s.hi ? 'English' : 'हिन्दी',
        flip: () => set({ hi: !s.hi }),
        veg: () => set({ veg: !s.veg }),
        vegOn: s.veg,
        vegSay: s.veg ? 'Showing veg dishes' : 'Showing all dishes',
        spice: ['Mild', 'Medium', 'Hot'].map((label, i) => ({
          label,
          on: s.spice === i,
          pick: () => set({ spice: i }),
        })),
        next: () => set({ at: (s.at + 1) % 4 }),
        bars: ['Sent', 'Cooking', 'Ready', 'Served'].map((label, i) => ({
          label,
          cls: i === s.at ? 'on now' : i < s.at ? 'on' : '',
        })),
      },
      k: {
        label: ['Start cooking', 'Food is ready', 'Served'][s.k],
        cls: 'btn big ' + ['', 'white', 'grey'][s.k],
        go: () => set({ k: (s.k + 1) % 3 }),
        toast: s.un ? 'Back to cooking' : 'Table 6 is ready',
        undoLabel: s.un ? 'Done' : 'Undo',
        undo: () => set({ un: !s.un }),
      },
      w: {
        label: s.w ? 'Served, thank you' : 'Served',
        go: () => set({ w: !s.w }),
      },
      o: {
        hex: (C[s.c] ?? C[0])[1],
        cols: C.map(([name, hex], i) => ({
          name,
          hex,
          on: i === s.c,
          pick: () => set({ c: i }),
        })),
      },
    };
  }

  override render() {
    const v = this.renderVals();
    return (
      <div className="df">
        <div className="paper">
          <SiteHeader active="Features" />
          <div className="wrap pt">
            <h1 className="h1">Everything a service needs</h1>
            <p className="lede">Tap the controls to see how each one works.</p>
          </div>
        </div>
        <section className="grp tone-warm">
          <div className="wrap">
            <h2 className="h2">For guests</h2>
            <div className="rows">
              <div className="r">
                <div>
                  <h3 className="h3">Hindi or English</h3>
                  <p>Switch the browsing controls to Hindi or English.</p>
                </div>
                <div className="c">
                  <span className="say" lang={v.g.lang}>
                    {v.g.say}
                  </span>
                  <button className="btn grey" onClick={v.g.flip}>
                    {v.g.other}
                  </button>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Veg only</h3>
                  <p>
                    Hides every non-veg dish. The veg mark is on every dish
                    either way.
                  </p>
                </div>
                <div className="c">
                  <button
                    className="sw"
                    onClick={v.g.veg}
                    aria-pressed={v.g.vegOn}
                  >
                    <i></i>
                    <span>{v.g.vegSay}</span>
                  </button>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Orders linked to the table</h3>
                  <p>
                    Guests can order from their own phones. Each ticket shows
                    the table number.
                  </p>
                </div>
                <div className="c">
                  <ul className="who">
                    <li>
                      <b>Table 12</b> ordered 2 Punjabi Samosas
                    </li>
                    <li>
                      <b>Table 12</b> ordered 1 Masala Chai
                    </li>
                  </ul>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Dish choices and notes</h3>
                  <p>
                    Configured options and guest notes appear on kitchen
                    tickets.
                  </p>
                </div>
                <div className="c">
                  <div className="seg">
                    {v.g.spice.map((s, index) => (
                      <button key={index} onClick={s.pick} aria-pressed={s.on}>
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Live order status</h3>
                  <p>Guests see where their food is without asking anyone.</p>
                </div>
                <div className="c">
                  <button
                    className="prog"
                    onClick={v.g.next}
                    aria-label="Move the order to its next step"
                  >
                    {v.g.bars.map((b, index) => (
                      <span key={index} className={b.cls}>
                        {b.label}
                        <i></i>
                      </span>
                    ))}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="grp tone-green">
          <div className="wrap">
            <h2 className="h2">For the kitchen</h2>
            <div className="rows">
              <div className="r">
                <div>
                  <h3 className="h3">One button per order</h3>
                  <p>
                    Start cooking, food is ready, served. The next step is
                    always the only big button.
                  </p>
                </div>
                <div className="c">
                  <button className={v.k.cls} onClick={v.k.go}>
                    {v.k.label}
                  </button>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Undo</h3>
                  <p>
                    Wet hands tap the wrong thing. Every step can be taken back.
                  </p>
                </div>
                <div className="c">
                  <div className="toast">
                    <span>{v.k.toast}</span>
                    <button onClick={v.k.undo}>{v.k.undoLabel}</button>
                  </div>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Late orders turn red</h3>
                  <p>
                    An order nobody has started is marked, on the kitchen screen
                    and on yours.
                  </p>
                </div>
                <div className="c">
                  <span className="late">
                    <b>18 min</b>
                    <i>Late</i>
                  </span>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Cook in batches</h3>
                  <p>
                    All open orders added together, so the tandoor makes five
                    naan once.
                  </p>
                </div>
                <div className="c">
                  <ul className="sum">
                    <li>
                      <img
                        src={asset('dishes/garlic-butter-naan.webp')}
                        alt=""
                      />
                      Garlic Butter Naan<b>5</b>
                    </li>
                    <li>
                      <img
                        src={asset('dishes/paneer-butter-masala.webp')}
                        alt=""
                      />
                      Paneer Butter Masala<b>3</b>
                    </li>
                  </ul>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">A screen for each station</h3>
                  <p>Starters see starters. Drinks see drinks.</p>
                </div>
                <div className="c">
                  <select id="station" aria-label="Station">
                    <option>All stations</option>
                    <option>Tandoor and starters</option>
                    <option>Drinks and desserts</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="grp tone-warm">
          <div className="wrap">
            <h2 className="h2">For waiters</h2>
            <div className="rows">
              <div className="r">
                <div>
                  <h3 className="h3">Ready to serve</h3>
                  <p>
                    The longest-waiting plate is first, with the table number
                    and what to carry.
                  </p>
                </div>
                <div className="c">
                  <div className="tick">
                    <span>
                      <b>Table 3</b>2 Alphonso Mango Lassi
                    </span>
                    <button className="btn" onClick={v.w.go}>
                      {v.w.label}
                    </button>
                  </div>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Quick sign-in</h3>
                  <p>A mobile number and a four-digit PIN. No email needed.</p>
                </div>
                <div className="c">
                  <span className="pins" aria-label="Four-digit PIN">
                    <i></i>
                    <i></i>
                    <i></i>
                    <i className="e"></i>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="grp tone-green">
          <div className="wrap">
            <h2 className="h2">For owners</h2>
            <div className="rows">
              <div className="r">
                <div>
                  <h3 className="h3">Your colours on the menu</h3>
                  <p>
                    Choose a colour and a menu look. Guests see your restaurant,
                    not ours.
                  </p>
                </div>
                <div className="c">
                  <div className="sws">
                    {v.o.cols.map((c, index) => (
                      <button
                        key={index}
                        style={{ background: c.hex }}
                        onClick={c.pick}
                        aria-pressed={c.on}
                        aria-label={c.name}
                      ></button>
                    ))}
                  </div>
                  <span className="chip" style={{ background: v.o.hex }}>
                    Add to order
                  </span>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">All your branches</h3>
                  <p>
                    One sign-in. Pick the branch by its name and move between
                    them in two taps.
                  </p>
                </div>
                <div className="c">
                  <select id="branch" aria-label="Branch">
                    <option>Kesar & Clay, Sector 22</option>
                    <option>Kesar & Clay, Model Town</option>
                  </select>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Staff by role</h3>
                  <p>
                    Invite people as a manager, kitchen or waiter. Each one
                    lands on their own screen.
                  </p>
                </div>
                <div className="c">
                  <ul className="who">
                    <li>
                      <b>Harpreet</b> Kitchen
                    </li>
                    <li>
                      <b>Meena</b> Waiter
                    </li>
                  </ul>
                </div>
              </div>
              <div className="r">
                <div>
                  <h3 className="h3">Codes you print yourself</h3>
                  <p>
                    A code for every table, ready for a stand card or an A4
                    sheet.
                  </p>
                </div>
                <div className="c">
                  <img
                    className="code"
                    src={asset('logo/table-code-sample.svg')}
                    alt="Sample table code"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
        <SiteFooter />
      </div>
    );
  }
}
