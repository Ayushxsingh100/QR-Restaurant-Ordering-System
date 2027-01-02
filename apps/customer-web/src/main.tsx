import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const Product = lazy(async () => ({
  default: (await import('@dineflow/themes/phase1')).Application,
}));
const Site = lazy(() => import('./public-site/Site.js'));

function isProductLink() {
  const params = new URLSearchParams(window.location.search);
  return (
    window.location.pathname.replace(/\/$/, '') === '/demo' ||
    ['preview', 'live', 'demo', 'display'].some((name) => params.has(name)) ||
    new URLSearchParams(window.location.hash.slice(1)).has('qr')
  );
}

function Entry() {
  const [product, openProduct] = useState(isProductLink);
  useEffect(() => {
    const onHashChange = () => {
      if (isProductLink()) openProduct(true);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return (
    <Suspense fallback={<p role="status">Loading DineFlow…</p>}>
      {product ? (
        <Product surface="customer" heading="DineFlow QR" />
      ) : (
        <Site />
      )}
    </Suspense>
  );
}

const aliases: Record<string, string> = {
  '/sign-in/owner': '/restaurant/?role=owner',
  '/sign-in/kitchen': '/kitchen/',
  '/sign-in/waiter': '/restaurant/?role=waiter',
  '/sign-in/founder': '/founder/',
  '/invite': '/restaurant/?auth=invite',
  '/forgot-password': '/restaurant/?auth=recover',
  '/reset-password': '/restaurant/?auth=recover',
  '/verify': '/founder/',
  '/workspace': '/restaurant/',
  '/setup': '/restaurant/?setup=1&role=owner',
};

const alias = aliases[window.location.pathname.replace(/\/+$/, '')];
if (alias && !isProductLink()) {
  const target = new URL(alias, window.location.origin);
  const current = new URL(window.location.href);
  for (const key of ['restaurant', 'location']) {
    const value = current.searchParams.get(key);
    if (value) target.searchParams.set(key, value);
  }
  target.hash = current.hash;
  const invite = current.searchParams.get('token');
  if (target.searchParams.get('auth') === 'invite') {
    const role = current.searchParams.get('role');
    if (role === 'kitchen') target.pathname = '/kitchen/';
    if (role === 'owner' || role === 'manager' || role === 'waiter')
      target.searchParams.set('role', role === 'manager' ? 'owner' : role);
  }
  if (target.searchParams.get('auth') === 'invite' && invite) {
    target.hash = new URLSearchParams({ invite }).toString();
  }
  window.location.replace(target);
}

const container = document.getElementById('root');
if (!container) throw new Error('Application root is missing');
if (!alias || isProductLink()) createRoot(container).render(<Entry />);
