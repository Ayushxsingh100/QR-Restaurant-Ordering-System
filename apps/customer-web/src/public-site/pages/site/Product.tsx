'use client';
import { asset } from '../../lib/site.js';
import SiteFooter from '../../components/SiteFooter.js';
import SiteHeader from '../../components/SiteHeader.js';

export default function Product() {
  return (
    <div className="df">
      <div className="mist">
        <SiteHeader active="Product" />
        <div className="wrap pt">
          <h1 className="h1">Four screens, one order</h1>
          <div>
            <p className="lede">
              Each person sees only what they need to do next. When one of them
              taps, the others are up to date.
            </p>
            <nav className="jump" aria-label="On this page">
              <a href="#guests">Guests</a>
              <a href="#kitchen">Kitchen</a>
              <a href="#waiters">Waiters</a>
              <a href="#owners">Owners</a>
            </nav>
          </div>
        </div>
      </div>
      <section className="steel guests" id="guests">
        <div className="wrap">
          <div className="two">
            <h2 className="h2">A menu guests can read at a glance</h2>
            <p className="lede">
              Photos, prices and a veg mark on every dish. Spice level and notes
              go to the kitchen with the order, and the guest can see when the
              food is cooking.
            </p>
          </div>
          <div className="phones clip">
            <img
              src={asset('screens/guest-dish.webp')}
              alt="A dish page with menu details and ordering options"
            />
            <img
              className="device"
              src={asset('screens/guest-menu.webp')}
              alt="The menu with categories and dish photos"
            />
            <img
              src={asset('screens/guest-status.webp')}
              alt="Order status showing that the food is cooking"
            />
          </div>
        </div>
      </section>
      <section className="dark sec bleed clip" id="kitchen">
        <div className="wrap">
          <div className="t">
            <h2 className="h2">Big enough to read from the stove</h2>
            <p className="lede">
              Table, dish, quantity, minutes waiting. One button moves the order
              on.
            </p>
            <p className="lede">
              Split the screen by station, so drinks and tandoor each see their
              own work.
            </p>
          </div>
        </div>
        <picture className="shot">
          <source
            media="(max-width: 620px)"
            srcSet={asset('screens/kitchen-flat.webp')}
          />
          <img
            className="scene"
            src={asset('screens/kitchen.webp')}
            alt="The kitchen screen with orders for tables 1, 4, 6, 2 and 3"
          />
        </picture>
      </section>
      <section className="white" id="waiters">
        <div className="wrap wait">
          <div className="ph steel scene">
            <picture className="shot">
              <source
                media="(max-width: 620px)"
                srcSet={asset('screens/waiter-flat.webp')}
              />
              <img
                src={asset('screens/waiter.webp')}
                alt="The waiter’s Live service screen with tables ready to serve"
              />
            </picture>
          </div>
          <div className="t">
            <h2 className="h2">Waiters go where they are needed</h2>
            <p className="lede">
              No walking back to check. Tables that are ready come to the top,
              with what to carry and how long it has been waiting.
            </p>
            <p className="lede">
              Below that, everything still cooking, so a waiter can answer “how
              much longer?” at the table.
            </p>
          </div>
        </div>
      </section>
      <section className="mist sec own" id="owners">
        <div className="wrap">
          <div className="two">
            <h2 className="h2">
              Know how tonight is going without standing at the counter
            </h2>
            <p className="lede">
              Open tables, order totals, popular dishes and when you are
              busiest. A table that has waited too long is the first thing you
              see.
            </p>
          </div>
          <picture className="shot">
            <source
              media="(max-width: 620px)"
              srcSet={asset('screens/owner-today-flat.webp')}
            />
            <img
              className="scene"
              src={asset('screens/owner-today.webp')}
              alt="The owner’s Today page with tables, order totals, popular dishes and busy hours"
            />
          </picture>
          <p className="small">
            Screens show sample data from a sample restaurant.
          </p>
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}
