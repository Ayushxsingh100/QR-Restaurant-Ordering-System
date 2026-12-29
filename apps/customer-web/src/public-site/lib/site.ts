/**
 * The only two things that tie these screens to your app: where assets are served from,
 * and what each route is called. Change them here and nowhere else.
 */
export const ASSET_BASE = '/dineflow/';
export const asset = (file: string) => ASSET_BASE + file;

export const routes = {
  home: '/',
  product: '/product',
  features: '/features',
  how: '/how-it-works',
  demo: '/try-demo',
  contact: '/contact',
  signin: '/sign-in',
  owner: '/restaurant/?role=owner',
  kitchen: '/kitchen/',
  waiter: '/restaurant/?role=waiter',
  founder: '/founder/',
  forgot: '/forgot-password',
  reset: '/reset-password',
  mfa: '/verify',
  invite: '/invite',
  work: '/workspace',
  setup: '/setup',
};
