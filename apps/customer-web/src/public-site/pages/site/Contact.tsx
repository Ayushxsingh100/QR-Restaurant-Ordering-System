import { useState } from 'react';
import type { FormEvent } from 'react';
import { brandPhoto } from '@dineflow/themes/brand-photography';
import { routes } from '../../lib/site.js';
import SiteFooter from '../../components/SiteFooter.js';
import SiteHeader from '../../components/SiteHeader.js';

const configuredAddress: unknown =
  import.meta.env.VITE_DINEFLOW_ENQUIRY_EMAIL?.trim();
const enquiryAddress =
  typeof configuredAddress === 'string' &&
  /^[a-z0-9.!_+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(configuredAddress)
    ? configuredAddress
    : undefined;

export default function Contact() {
  const [draftOpened, setDraftOpened] = useState(false);
  function openDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enquiryAddress) return;
    const details = new FormData(event.currentTarget);
    const subject = 'DineFlow restaurant enquiry';
    const body = [...details]
      .map(([label, value]) => label + ': ' + String(value))
      .join('\n');
    window.location.href =
      'mailto:' +
      enquiryAddress +
      '?subject=' +
      encodeURIComponent(subject) +
      '&body=' +
      encodeURIComponent(body);
    setDraftOpened(true);
  }

  return (
    <div className="df">
      <div className="mist">
        <SiteHeader active="Contact" />
        <main className="wrap ct">
          <div>
            <h1 className="h2">Talk to us about your restaurant</h1>
            <p className="lede">
              Tell us how you take orders today and what you would like to set
              up.
            </p>
            <img
              className="ctp only-l"
              {...brandPhoto('guest-phone', '(max-width: 860px) 88vw, 40vw')}
              loading="lazy"
              decoding="async"
              alt="Papad and chutney on a restaurant table while a guest uses a phone"
            />
            <p className="small">
              Already use DineFlow?{' '}
              <a className="lnk" href={routes.signin}>
                Sign in
              </a>
            </p>
          </div>
          {enquiryAddress ? (
            <form className="card" onSubmit={openDraft}>
              <label className="fld">
                <span>Your name</span>
                <input
                  name="Name"
                  autoComplete="name"
                  required
                  maxLength={100}
                />
              </label>
              <div className="pair">
                <label className="fld">
                  <span>Restaurant name</span>
                  <input
                    name="Restaurant"
                    autoComplete="organization"
                    required
                    maxLength={120}
                  />
                </label>
                <label className="fld">
                  <span>City or town</span>
                  <input
                    name="Location"
                    autoComplete="address-level2"
                    maxLength={120}
                  />
                </label>
              </div>
              <label className="fld">
                <span>How many tables?</span>
                <select name="Tables">
                  <option>Up to 10</option>
                  <option>11 to 25</option>
                  <option>26 to 50</option>
                  <option>More than 50</option>
                </select>
              </label>
              <label className="fld">
                <span>Anything we should know?</span>
                <textarea name="Notes" rows={3} maxLength={1000} />
              </label>
              <button className="btn" type="submit">
                Open email draft
              </button>
              <p className="small">
                Your email app opens with these details. Send the enquiry from
                there.
              </p>
              <p className="small">
                You can also email{' '}
                <a className="lnk" href={'mailto:' + enquiryAddress}>
                  {enquiryAddress}
                </a>
                .
              </p>
              {draftOpened && (
                <p className="small" role="status">
                  Check your email app for the draft.
                </p>
              )}
            </form>
          ) : (
            <section className="card">
              <h2 className="h3">Restaurant enquiries</h2>
              <p>Online enquiries are currently unavailable.</p>
              <a className="btn" href={routes.demo}>
                Try the demo
              </a>
            </section>
          )}
        </main>
      </div>
      <SiteFooter />
    </div>
  );
}
