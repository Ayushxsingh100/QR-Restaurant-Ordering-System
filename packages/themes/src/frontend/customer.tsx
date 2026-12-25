import { createElement, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowDownRight, Leaf, MapPin, Search } from 'lucide-react';
import type { CompiledTheme, ThemeViewProps } from '@dineflow/theme-engine';
import {
  categories,
  customerConcepts,
  fixtureDishes,
  formatMenuPrice,
} from './concepts.ts';
import type { CustomerConcept, FixtureDish } from './concepts.ts';
import { Mark, Photo, PreviewButton, PreviewLabel } from './primitives.tsx';

function MenuEntries({
  items,
  concept,
}: {
  items: readonly FixtureDish[];
  concept: CustomerConcept;
}) {
  return (
    <ul
      className="customer-menu-entries"
      aria-label="Menu items"
      data-layout={concept.id}
    >
      {items.map((item) => (
        <li className="customer-dish" key={item.name}>
          {concept.id !== 'cafe-classic' && (
            <Photo index={item.photo} className="menu-photo" />
          )}
          <div className="dish-description">
            <p className="dish-diet">
              <Leaf size={13} aria-hidden="true" /> {item.diet}
            </p>
            <h3>{item.name}</h3>
            <p>{item.description}</p>
            <strong>{formatMenuPrice(item.price)}</strong>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CustomerScene({
  concept,
  config,
}: {
  concept: CustomerConcept;
  config: ThemeViewProps['config'];
}) {
  const [category, setCategory] = useState('All dishes');
  const [query, setQuery] = useState('');
  const [vegan, setVegan] = useState(false);
  const results = fixtureDishes.filter(
    (item) =>
      (category === 'All dishes' || item.category === category) &&
      (!vegan || item.diet === 'Vegan') &&
      `${item.name} ${item.description}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const style = {
    '--guest-surface': config.tokens.surface,
    '--guest-ink': config.tokens.foreground,
    '--guest-accent': config.tokens.accent,
  } as CSSProperties;

  return (
    <article
      className={`guest-scene guest-${concept.id}`}
      style={style}
      data-density={config.density}
    >
      <header className="guest-header">
        <a className="guest-venue" href="#guest-menu">
          <Leaf size={21} aria-hidden="true" /> Eleven &amp; Olive
        </a>
        <span className="fixture-table">
          <MapPin size={16} aria-hidden="true" /> Table 08 · Preview
        </span>
      </header>
      <div className="guest-content">
        <section
          className="guest-welcome"
          aria-labelledby="guest-welcome-title"
        >
          <div className="guest-welcome-copy">
            <p className="guest-kicker">
              Contemporary Indian kitchen · Dehradun
            </p>
            <h2 id="guest-welcome-title">
              Good food. <em>Good company.</em>
            </h2>
            <p>
              Seasonal plates from our kitchen, made to share around your table.
            </p>
            <a className="guest-menu-link" href="#guest-menu">
              Explore the menu <ArrowDownRight size={18} aria-hidden="true" />
            </a>
          </div>
          <Photo
            className="guest-welcome-photo"
            index={0}
            label="Charred tandoori paneer with mint chutney on a ceramic plate"
          />
        </section>
        <section
          id="guest-menu"
          className="guest-menu"
          aria-labelledby="guest-menu-title"
          tabIndex={-1}
        >
          <header className="guest-menu-header">
            <div>
              <p className="guest-kicker">Eleven &amp; Olive</p>
              <h2 id="guest-menu-title">The menu</h2>
            </div>
            <div className="guest-menu-tools">
              <label className="guest-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search sample dishes"
                  placeholder="Search dishes"
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                />
              </label>
              <PreviewButton
                aria-pressed={vegan}
                onClick={() => setVegan(!vegan)}
              >
                Vegan only
              </PreviewButton>
            </div>
          </header>
          <div className="guest-menu-layout">
            <div
              role="group"
              aria-label="Menu categories"
              className="guest-categories"
            >
              {['All dishes', ...categories].map((label) => (
                <PreviewButton
                  key={label}
                  aria-pressed={category === label}
                  onClick={() => setCategory(label)}
                >
                  {label}
                </PreviewButton>
              ))}
            </div>
            <div className="guest-menu-results">
              <p className="sr-only" role="status">
                {results.length} sample dishes
              </p>
              {results.length ? (
                <MenuEntries items={results} concept={concept} />
              ) : (
                <div className="preview-empty">
                  <h3>No matching dishes</h3>
                  <p>Change the search or clear the filters.</p>
                  <PreviewButton
                    onClick={() => {
                      setCategory('All dishes');
                      setQuery('');
                      setVegan(false);
                    }}
                  >
                    Clear filters
                  </PreviewButton>
                </div>
              )}
            </div>
          </div>
        </section>
        <footer className="guest-footer">
          Illustrative menu and prices for design review.
        </footer>
      </div>
    </article>
  );
}

export const compiledCustomerThemes: readonly CompiledTheme[] =
  customerConcepts.map((concept) => ({
    manifest: {
      id: concept.id,
      version: '1',
      sdkVersion: 1,
      visibility: 'shared',
    },
    View({ config, heading, surface }) {
      if (surface !== 'customer')
        return createElement('main', null, createElement('h1', null, heading));
      return <CustomerScene concept={concept} config={config} />;
    },
  }));

export function CustomerFoundation({
  heading,
  render,
}: {
  heading: string;
  render: (concept: CustomerConcept) => ReactNode;
}) {
  const [themeId, setThemeId] = useState<string>(customerConcepts[0].id);
  const concept =
    customerConcepts.find(({ id }) => id === themeId) ?? customerConcepts[0];
  return (
    <main
      className="df-preview customer-foundation"
      aria-labelledby="customer-foundation-title"
    >
      <a className="skip-preview" href="#guest-menu">
        Skip to menu
      </a>
      <header className="preview-bar">
        <div className="preview-title">
          <Mark />
          <div>
            <h1 id="customer-foundation-title">{heading}</h1>
            <PreviewLabel />
          </div>
        </div>
        <label className="preview-select">
          Customer theme
          <select
            value={concept.id}
            onChange={(event) => setThemeId(event.currentTarget.value)}
          >
            {customerConcepts.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="customer-frame">{render(concept)}</div>
    </main>
  );
}
