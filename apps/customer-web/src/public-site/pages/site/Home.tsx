'use client';
import React from 'react';
import {
  brandPhoto,
  sampleTablePhotoAlt,
} from '@dineflow/themes/brand-photography';
import { asset, routes } from '../../lib/site.js';
import SiteFooter from '../../components/SiteFooter.js';
import SiteHeader from '../../components/SiteHeader.js';

/**
 * Home.
 */
export default class Home extends React.Component {
  override state = { i: 0 };
  renderVals() {
    const l = routes;
    const S = [
      [
        'The guest orders',
        'Table 12 scans the code, picks two plates of samosas and sends the order.',
        asset('screens/guest-menu.webp'),
        'Menu on a guest’s phone at Table 12',
      ],
      [
        'The kitchen starts',
        'A ticket appears with the table, the dishes and how long it has waited.',
        asset('screens/kitchen.webp'),
        'Kitchen screen with five open orders',
      ],
      [
        'The waiter serves',
        'When the kitchen marks it ready, the table shows up on the waiter’s screen.',
        asset('screens/waiter.webp'),
        'Waiter’s Live service screen listing tables ready to serve',
      ],
      [
        'You see the day',
        'Order totals, open tables, popular dishes and busy hours update during service.',
        asset('screens/owner-today.webp'),
        'Owner’s Today page',
      ],
    ];
    const i = this.state.i;
    return {
      l,
      img: (S[i] ?? S[0]!)[2],
      alt: (S[i] ?? S[0]!)[3],
      device: i === 0,
      flat: [null, 'kitchen', 'waiter', 'owner-today'][i],
      steps: S.map((s, k) => ({
        n: k + 1,
        title: s[0],
        text: s[1],
        on: k === i,
        pick: () => this.setState({ i: k }),
      })),
    };
  }

  override render() {
    const v = this.renderVals();
    const phone = brandPhoto('pass-phone', '100vw');
    const kitchenPhone = brandPhoto('kitchen-screen-phone', '100vw');
    return (
      <div className="df">
        <section className="hero">
          <picture>
            <source
              media="(max-width: 860px)"
              srcSet={phone.srcSet}
              sizes={phone.sizes}
            />
            <img
              className="bg"
              {...brandPhoto('pass-wide', '100vw')}
              fetchPriority="high"
              alt="A Kesar & Clay table card and ordering phone beside chai, samosas and paneer"
            />
          </picture>
          <div className="in2">
            <SiteHeader over={true} />
            <div className="wrap">
              <div className="copy">
                <h1 className="h1">From the table straight to the kitchen</h1>
                <p className="lede">
                  Guests scan the code and order from their phone. Your kitchen
                  sees it at once, and your waiters know the moment it is ready.
                </p>
                <div className="acts">
                  <a className="btn white" href={v.l.contact}>
                    Talk to us
                  </a>
                  <a className="btn line" href={v.l.demo}>
                    Try the demo
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mist sec">
          <div className="wrap roles">
            <div>
              <h2 className="h2">Follow one order</h2>
              <div className="list" role="group" aria-label="Follow the order">
                {v.steps.map((s, index) => (
                  <button key={index} onClick={s.pick} aria-pressed={s.on}>
                    <span className="n">{s.n}</span>
                    <span>
                      <strong>{s.title}</strong>
                      <span className="d">{s.text}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="stage">
              <picture className="shot">
                {v.flat && (
                  <source
                    media="(max-width: 620px)"
                    srcSet={asset(`screens/${v.flat}-flat.webp`)}
                  />
                )}
                <img
                  className={v.device ? 'ph device' : 'scene'}
                  src={v.img}
                  alt={v.alt}
                />
              </picture>
            </div>
          </div>
        </section>

        <section className="photo kit">
          <picture>
            <source
              media="(max-width: 860px)"
              srcSet={kitchenPhone.srcSet}
              sizes={kitchenPhone.sizes}
            />
            <img
              {...brandPhoto('kitchen-screen', '100vw')}
              loading="lazy"
              decoding="async"
              alt="A tablet showing the kitchen order screen on a restaurant table"
            />
          </picture>
          <div className="wrap">
            <div className="t">
              <h2 className="h2">
                No paper slips. No shouting across the pass.
              </h2>
              <p className="lede">
                The longest wait is always first. Anything running late turns
                red before a guest has to ask.
              </p>
              <a className="btn white" href={v.l.product}>
                See every screen
              </a>
            </div>
          </div>
        </section>

        <section className="split steel">
          <div>
            <h2 className="h2">Every table has its own code</h2>
            <p className="lede">
              The order arrives with the table number already on it, so nobody
              asks “which table was this?” Print the codes yourself, with your
              restaurant’s name on each one.
            </p>
            <div className="acts">
              <a className="btn ink" href={v.l.how}>
                How it works
              </a>
            </div>
          </div>
          <img
            {...brandPhoto('table-code', '(max-width: 860px) 100vw, 50vw')}
            loading="lazy"
            decoding="async"
            alt={sampleTablePhotoAlt}
          />
        </section>

        <section className="paper sec">
          <div className="wrap qa">
            <h2 className="h2">What owners ask us first</h2>
            <dl>
              <div>
                <dt>Do my guests need to download an app?</dt>
                <dd>
                  No. The phone camera opens your menu in the browser, already
                  set to the right table.
                </dd>
              </div>
              <div>
                <dt>Will my kitchen staff manage it?</dt>
                <dd>
                  Each order has one large button for its next step. The screen
                  works in Hindi or English, and a wrong tap can be undone.
                </dd>
              </div>
              <div>
                <dt>What if a family orders from four phones?</dt>
                <dd>
                  Guests can order from their own phones. Each order arrives
                  with the same table number.
                </dd>
              </div>
              <div>
                <dt>
                  I have more than one branch. Do I need separate accounts?
                </dt>
                <dd>No. You sign in once and choose the branch by name.</dd>
              </div>
            </dl>
          </div>
        </section>
        <SiteFooter />
      </div>
    );
  }
}
