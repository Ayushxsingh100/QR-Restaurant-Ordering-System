'use client';
import React from 'react';
import { asset, routes } from '../lib/site.js';

/**
 * Site footer.
 */
export default class SiteFooter extends React.Component {
  renderVals() {
    const l = routes;
    return { l };
  }

  override render() {
    const v = this.renderVals();
    return (
      <div className="df">
        <section className="close">
          <img
            className="big"
            src={asset('logo/dineflow-mark-dark.svg')}
            alt=""
          />
          <div className="wrap">
            <h2 className="h2">See it running with your own menu</h2>
            <p className="lede" style={{ color: '#fff', maxWidth: '30em' }}>
              Tell us about your restaurant. We will set up a few of your dishes
              and show you an order going from table to kitchen.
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
        </section>
        <footer className="foot">
          <div className="wrap">
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <a
                href={v.l.home}
                aria-label="DineFlow home"
                style={{
                  display: 'inline-flex',
                  alignSelf: 'flex-start',
                  alignItems: 'center',
                  minHeight: '44px',
                }}
              >
                <img
                  src={asset('logo/dineflow-lockup-light.svg')}
                  alt="DineFlow"
                />
              </a>
              <p className="small" style={{ maxWidth: '24em' }}>
                QR ordering and restaurant management, made in Punjab, India.
              </p>
            </div>
            <div>
              <b>Product</b>
              <a className="f" href={v.l.product}>
                Product tour
              </a>
              <a className="f" href={v.l.features}>
                Features
              </a>
              <a className="f" href={v.l.how}>
                How it works
              </a>
              <a className="f" href={v.l.demo}>
                Try the demo
              </a>
            </div>
            <div>
              <b>Restaurants</b>
              <a className="f" href={v.l.signin}>
                Sign in
              </a>
              <a className="f" href={v.l.invite}>
                Accept an invitation
              </a>
              <a className="f" href={v.l.forgot}>
                Reset your password
              </a>
            </div>
            <div>
              <b>Company</b>
              <a className="f" href={v.l.contact}>
                Talk to us
              </a>
              <a className="f" href={v.l.founder}>
                DineFlow team sign in
              </a>
            </div>
          </div>
        </footer>
      </div>
    );
  }
}
