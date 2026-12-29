import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { URL } from 'node:url';

const [origin, revision] = process.argv.slice(2);
if (!origin || !/^[a-f0-9]{40}$/.test(revision ?? ''))
  throw new Error(
    'Usage: node scripts/verify-cloud-release.mjs <origin> <commit-sha>',
  );

const base = new URL(origin);
if (
  base.pathname !== '/' ||
  base.search ||
  base.hash ||
  base.username ||
  base.password ||
  (base.protocol !== 'https:' &&
    !(
      base.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(base.hostname)
    ))
)
  throw new Error(
    'Use the HTTPS Pages origin or a loopback verification server',
  );

async function read(path) {
  const response = await globalThis.fetch(new URL(path, base), {
    cache: 'no-store',
    redirect: 'error',
    signal: globalThis.AbortSignal.timeout(8000),
  });
  if (!response.ok || response.headers.get('x-dineflow-release') !== revision) {
    await response.body?.cancel();
    throw new Error('The expected Edge release is not serving this route');
  }
  return response.json();
}

for (let attempt = 1; ; attempt += 1) {
  try {
    const ready = await read('/health/ready');
    const capability = await read('/v1/capabilities');
    if (
      ready.status !== 'ready' ||
      capability.release !== 'ready' ||
      capability.capabilities?.staffWorkspaces !== 'implemented' ||
      capability.capabilities?.orderSubmission !== 'implemented'
    )
      throw new Error(
        'The database and expected ordering and workspace capabilities must be ready',
      );

    process.stdout.write(
      'Verified Edge release, readiness, ordering and workspace discovery through Pages.\n',
    );
    break;
  } catch {
    if (attempt === 6)
      throw new Error(
        'Cloud release verification failed. Check the Edge revision, migration 0008 and API readiness before uploading Pages.',
      );
    await setTimeout(4000);
  }
}
