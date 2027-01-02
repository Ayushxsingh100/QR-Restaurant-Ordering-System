'use client';
import React from 'react';
import { brandPhoto } from '@dineflow/themes/brand-photography';
import { routes } from '../../lib/site.js';
import SiteFooter from '../../components/SiteFooter.js';
import SiteHeader from '../../components/SiteHeader.js';

/**
 * How it works.
 */
export default class HowItWorks extends React.Component {
  renderVals() {
    const l = routes;
    return { l };
  }

  override render() {
    const v = this.renderVals();
    return (
      <div className="df">
        <div className="mist">
          <SiteHeader active="How it works" />
          <div className="wrap pt">
            <h1 className="h1">Set up once. Then just cook.</h1>
            <p className="lede">
              You need a phone to set it up, a tablet or laptop in the kitchen,
              and a printer for the codes. Guests use their own phones.
            </p>
          </div>
        </div>
        <section className="mist" style={{ paddingBottom: 'var(--sec)' }}>
          <div className="wrap">
            <h2 className="h2" style={{ marginBottom: '28px' }}>
              Before you open
            </h2>
            <ol className="setup">
              <li>
                <b>1</b>
                <div>
                  <h3 className="h3">Tell us about the restaurant</h3>
                  <p>Name, address and opening hours.</p>
                </div>
              </li>
              <li>
                <b>2</b>
                <div>
                  <h3 className="h3">Make it yours</h3>
                  <p>Add your logo and pick your colour.</p>
                </div>
              </li>
              <li>
                <b>3</b>
                <div>
                  <h3 className="h3">Add your dishes</h3>
                  <p>Name, price, photo, veg or non-veg.</p>
                </div>
              </li>
              <li>
                <b>4</b>
                <div>
                  <h3 className="h3">Print the table codes</h3>
                  <p>One for each table, with its number.</p>
                </div>
              </li>
              <li>
                <b>5</b>
                <div>
                  <h3 className="h3">Invite your staff</h3>
                  <p>They get a link and choose a PIN.</p>
                </div>
              </li>
            </ol>
            <div className="acts" style={{ marginTop: '36px' }}>
              <a className="btn" href={v.l.owner}>
                Walk through setup
              </a>
            </div>
          </div>
        </section>
        <section className="photo wideimg">
          <img
            {...brandPhoto('dining-room', '100vw')}
            loading="lazy"
            decoding="async"
            alt="Indian dishes on a table overlooking a sunlit restaurant dining room"
          />
        </section>
        <section className="dark sec">
          <div className="wrap">
            <h2 className="h2">Every order after that</h2>
            <ol className="path">
              <li>
                <span className="who2">Guest</span>
                <h3 className="h3">Scans the code</h3>
                <p>The menu opens on their phone, set to their table.</p>
              </li>
              <li>
                <span className="who2">Guest</span>
                <h3 className="h3">Sends the order</h3>
                <p>Guests can send orders from their phones.</p>
              </li>
              <li>
                <span className="who2">Kitchen</span>
                <h3 className="h3">Starts cooking</h3>
                <p>The guest’s phone changes to “Cooking”.</p>
              </li>
              <li>
                <span className="who2">Kitchen</span>
                <h3 className="h3">Marks it ready</h3>
                <p>The table appears on the waiter’s phone.</p>
              </li>
              <li>
                <span className="who2">Waiter</span>
                <h3 className="h3">Serves the table</h3>
                <p>The order is marked served.</p>
              </li>
            </ol>
            <div className="acts" style={{ marginTop: '48px' }}>
              <a className="btn white" href={v.l.demo}>
                Try it yourself
              </a>
            </div>
          </div>
        </section>
        <SiteFooter />
      </div>
    );
  }
}
