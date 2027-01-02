import { lazy, Suspense, useEffect, useState } from 'react';
import { api, StaticFrontend } from './api.ts';
import { Loading, Panel, Workspace, useRead } from './ui.tsx';
import type { AppSurface } from './ui.tsx';
import '../frontend/base.css';
import './system.css';
import './admin.css';
import './workspace-templates.css';

const Preview = lazy(async () => ({
  default: (await import('../index.ts')).FoundationSurface,
}));
const Customer = lazy(() => import('./Customer.tsx'));
const Restaurant = lazy(() => import('./Restaurant.tsx'));
const Kitchen = lazy(() => import('./Kitchen.tsx'));
const Founder = lazy(() => import('./Founder.tsx'));
const params = new URLSearchParams(window.location.search);
function takeQrFragment() {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const token = fragment.get('qr');
  if (token === null) return null;
  window.history.replaceState(
    null,
    '',
    window.location.pathname + window.location.search,
  );
  return token;
}
const initialQr = takeQrFragment();

function Gate({ surface, heading }: { surface: AppSurface; heading: string }) {
  const discovery = useRead(
    (signal) => api('capabilities', { signal }),
    'phase1',
  );
  if (discovery.pending)
    return (
      <Workspace surface={surface}>
        <Loading />
      </Workspace>
    );
  if (discovery.error instanceof StaticFrontend && params.get('live') !== '1')
    return <Preview surface={surface} heading={heading} />;
  if (discovery.data?.release !== 'ready')
    return (
      <Workspace surface={surface}>
        <Panel
          title="Service unavailable"
          intro="We could not connect to this workspace. Check your connection and try again."
        >
          <button type="button" onClick={discovery.reload}>
            Retry connection
          </button>{' '}
          <a href="?preview=1">Open design preview</a>
        </Panel>
      </Workspace>
    );
  if (surface === 'customer') return <Customer qrToken={null} />;
  const ordering =
    discovery.data.capabilities.orderSubmission === 'implemented';
  const business =
    discovery.data.capabilities.founderDirectory === 'implemented';
  const automation =
    discovery.data.capabilities.branchAutomation === 'implemented';
  const workspaceDiscovery =
    discovery.data.capabilities.staffWorkspaces === 'implemented';
  if (surface === 'restaurant-admin')
    return (
      <Restaurant
        ordering={ordering}
        business={business}
        automation={automation}
        workspaceDiscovery={workspaceDiscovery}
      />
    );
  if (surface === 'kitchen')
    return (
      <Kitchen
        ordering={ordering}
        business={business}
        automation={automation}
        workspaceDiscovery={workspaceDiscovery}
        undoAvailable={
          discovery.data.capabilities.kitchenUndo === 'implemented'
        }
      />
    );
  return <Founder business={business} automation={automation} />;
}

function Demo({ heading }: { heading: string }) {
  const request = useRead((signal) => api('publicDemo', { signal }), 'demo');
  if (request.pending)
    return (
      <Workspace surface="customer">
        <Loading />
      </Workspace>
    );
  if (!request.data?.enabled)
    return (
      <Workspace surface="customer">
        <Panel title="Demonstration mode is unavailable">
          <a href="/try-demo">Try the interactive demo</a>
        </Panel>
      </Workspace>
    );
  return (
    <>
      <p className="live-notice" role="status">
        Demonstration mode. Synthetic menu and order data.
      </p>
      <Preview surface="customer" heading={heading} />
    </>
  );
}

export function Application({
  surface,
  heading,
}: {
  surface: AppSurface;
  heading: string;
}) {
  const [scan, setScan] = useState({ token: initialQr, revision: 0 });
  useEffect(() => {
    if (surface !== 'customer') return;
    const scanQr = () => {
      const token = takeQrFragment();
      if (token !== null)
        setScan((previous) => ({ token, revision: previous.revision + 1 }));
    };
    window.addEventListener('hashchange', scanQr);
    return () => window.removeEventListener('hashchange', scanQr);
  }, [surface]);
  return (
    <Suspense
      fallback={
        <Workspace surface={surface}>
          <Loading />
        </Workspace>
      }
    >
      {surface === 'customer' && scan.token !== null ? (
        <Customer key={scan.revision} qrToken={scan.token} />
      ) : surface === 'customer' && params.has('display') ? (
        <Workspace surface="customer">
          <Panel
            title="Scan your table QR"
            intro="This menu display has been retired. Use the permanent QR at your table to browse and order."
          />
        </Workspace>
      ) : surface === 'customer' &&
        (params.get('demo') === '1' ||
          /^\/demo\/?$/.test(window.location.pathname)) ? (
        <Demo heading={heading} />
      ) : params.get('preview') === '1' ? (
        <Preview surface={surface} heading={heading} />
      ) : (
        <Gate surface={surface} heading={heading} />
      )}
    </Suspense>
  );
}
