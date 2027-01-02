import type { ComponentType } from 'react';
import { lazy } from 'react';
import SiteHeader from './components/SiteHeader.js';
import SiteFooter from './components/SiteFooter.js';
import './styles/fonts.css';
import './styles/dineflow.css';

const pages: Record<string, readonly [string, ComponentType]> = {
  '/': ['Restaurant QR ordering', lazy(() => import('./pages/site/Home.js'))],
  '/product': ['Product', lazy(() => import('./pages/site/Product.js'))],
  '/features': ['Features', lazy(() => import('./pages/site/Features.js'))],
  '/how-it-works': [
    'How it works',
    lazy(() => import('./pages/site/HowItWorks.js')),
  ],
  '/try-demo': ['Interactive demo', lazy(() => import('./pages/site/Demo.js'))],
  '/contact': ['Contact', lazy(() => import('./pages/site/Contact.js'))],
  '/sign-in': ['Sign in', lazy(() => import('./pages/auth/SignIn.js'))],
};

function MissingPage() {
  return (
    <div className="df">
      <SiteHeader />
      <main className="wrap dm">
        <h1 className="h2">Page not found</h1>
        <a className="btn" href="/">
          Back to DineFlow
        </a>
      </main>
      <SiteFooter />
    </div>
  );
}

export default function Site() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const [title, Page] = pages[path] ?? ['Page not found', MissingPage];
  document.title = title + ' | DineFlow QR';
  return <Page />;
}
