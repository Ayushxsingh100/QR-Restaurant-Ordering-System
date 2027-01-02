'use client';
import React from 'react';
import { asset, routes } from '../lib/site.js';

/**
 * Site header.
 * Props: active (label of the current page), over (true when it sits on a photo).
 */
export default class SiteHeader extends React.Component<{
  active?: string;
  over?: boolean;
}> {
  override state = { open: false };
  renderVals() {
    const l = routes;
    const o = this.state.open,
      light = this.props.over && !o;
    return {
      open: o,
      toggle: () => this.setState({ open: !o }),
      menuLabel: o ? 'Close menu' : 'Open menu',
      icon: o ? 'M6 6l12 12M18 6L6 18' : 'M4 8h16M4 16h16',
      cls: 'top' + (this.props.over ? ' over' : '') + (o ? ' open' : ''),
      cta: light ? 'btn white' : 'btn',
      logo: light
        ? asset('logo/dineflow-lockup-dark.svg')
        : asset('logo/dineflow-lockup-light.svg'),
      l,
      items: (
        [
          ['Product', l.product],
          ['Features', l.features],
          ['How it works', l.how],
          ['Try the demo', l.demo],
        ] as const
      ).map(([label, href]) => ({
        label,
        href,
        cur: label === this.props.active ? ('page' as const) : undefined,
      })),
    };
  }

  override render() {
    const v = this.renderVals();
    return (
      <div
        className="df"
        style={{
          background: 'transparent',
          position: 'relative',
          zIndex: '30',
          overflow: 'visible',
        }}
      >
        <header className={v.cls}>
          <div className="wrap bar">
            <a className="logo" href={v.l.home} aria-label="DineFlow home">
              <img src={v.logo} alt="DineFlow" width={160} height={29} />
            </a>
            <nav aria-label="Main">
              {v.items.map((i, index) => (
                <a key={index} href={i.href} aria-current={i.cur}>
                  {i.label}
                </a>
              ))}
            </nav>
            <a className="in" href={v.l.signin}>
              Sign in
            </a>
            <a className={v.cta} href={v.l.contact}>
              Talk to us
            </a>
            <button
              className="menu"
              onClick={v.toggle}
              aria-expanded={v.open}
              aria-label={v.menuLabel}
            >
              <svg
                className="ic"
                viewBox="0 0 24 24"
                aria-hidden="true"
                style={{ width: '28px', height: '28px' }}
              >
                <path d={v.icon} />
              </svg>
            </button>
          </div>
          <div className="sheet">
            {v.items.map((i, index) => (
              <a key={index} className="r" href={i.href}>
                {i.label}
              </a>
            ))}
            <div className="acts">
              <a className="btn" href={v.l.contact}>
                Talk to us
              </a>
              <a className="btn white" href={v.l.signin}>
                Sign in
              </a>
            </div>
          </div>
        </header>
      </div>
    );
  }
}
