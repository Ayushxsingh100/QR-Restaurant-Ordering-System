'use client';
import React from 'react';
import { brandPhoto } from '@dineflow/themes/brand-photography';
import { asset, routes } from '../../lib/site.js';

/**
 * Sign in.
 */
export default class SignIn extends React.Component {
  renderVals() {
    const l = routes;
    return { l };
  }

  override render() {
    const v = this.renderVals();
    return (
      <div className="df">
        <div className="au">
          <div className="f">
            <a className="lg" href={v.l.home} aria-label="DineFlow home">
              <img
                src={asset('logo/dineflow-lockup-light.svg')}
                alt="DineFlow"
              />
            </a>
            <div className="b wide">
              <h1 className="h2">Who is signing in?</h1>
              <div className="pick">
                <a href={v.l.owner}>
                  <span>
                    <strong>Owner or manager</strong>Sales, menu, tables and
                    staff
                  </span>
                  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </a>
                <a href={v.l.kitchen}>
                  <span>
                    <strong>Kitchen</strong>Orders to cook
                  </span>
                  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </a>
                <a href={v.l.waiter}>
                  <span>
                    <strong>Waiter</strong>Tables ready to serve
                  </span>
                  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </a>
              </div>
              <p>
                Got an invitation?{' '}
                <a className="lnk" href={v.l.invite}>
                  Accept it here
                </a>
              </p>
            </div>
            <div className="e">
              <a className="lnk q" href={v.l.founder}>
                DineFlow team
              </a>
              <span>
                New to DineFlow?{' '}
                <a className="lnk" href={v.l.contact}>
                  Talk to us
                </a>
              </span>
            </div>
          </div>
          <img
            className="im"
            {...brandPhoto('cafe-booth', '(max-width: 860px) 100vw, 50vw')}
            alt="A corner café table beneath woven pendant lamps"
          />
        </div>
      </div>
    );
  }
}
