import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import type { Pool } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { phase1Endpoints } from '@dineflow/contracts';
import type { Phase1Operation } from '@dineflow/contracts';
import { buildApp } from '../../apps/cloud-api/src/app.ts';
import {
  digest,
  hashPassword,
  newSecret,
} from '../../apps/cloud-api/src/phase1/secrets.ts';
import {
  startupRoleCheck,
  transaction,
} from '../../apps/cloud-api/src/phase1/runtime.ts';
import type {
  Runtime,
  Sql,
  Transaction,
} from '../../apps/cloud-api/src/phase1/runtime.ts';

const requireApi = createRequire(
  new URL('../../apps/cloud-api/package.json', import.meta.url),
);
const { URI } = requireApi('otpauth') as {
  URI: { parse: (uri: string) => { generate: () => string } };
};
const sharp = requireApi('sharp') as (config: {
  create: {
    width: number;
    height: number;
    channels: number;
    background: string;
  };
}) => { png: () => { toBuffer: () => Promise<Buffer> } };
const passphrase = 'Synthetic test passphrase 12!';
const founderEmail = 'founder@example.test';
const ownerEmail = 'owner@example.test';
const secondEmail = 'second-owner@example.test';
const managerEmail = 'manager@example.test';
const setupCode = newSecret();
const files = new Map<string, Uint8Array>();
const key = Buffer.alloc(32, 6);
const pgUrl = process.env.DINEFLOW_TEST_POSTGRES_URL;
type Response<K extends Phase1Operation> = ReturnType<
  (typeof phase1Endpoints)[K]['response']['parse']
>;
let pool: Pool | undefined;
let runtimePool: Pool | undefined;
let lookupPool: Pool | undefined;
let embedded: PGlite | undefined;
let admin: Sql;
let api: Awaited<ReturnType<typeof buildApp>>;
let founder: string;
let owner: string;
let second: string;
let manager: string;
let otp: { generate: () => string };
let a: { id: string; branch: string };
let b: { id: string; branch: string };
let branchB: string;

const profile = (slug: string) => ({
  name: slug,
  slug,
  contactEmail: null,
  contactPhone: null,
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  language: 'en-IN',
  hours: [],
  branding: {
    displayName: slug,
    tagline: 'Synthetic restaurant',
    logoMediaId: null,
  },
});
const room = {
  name: 'Main dining room',
  timezone: 'Asia/Kolkata',
  active: true,
};
const tableBody = {
  label: 'Table 08',
  seats: 4,
  active: true,
  available: true,
  sortOrder: 1,
  floor: { x: 40, y: 20 },
};
const at = ({ id, branch }: typeof a) =>
  `/v1/restaurants/${id}/branches/${branch}`;

async function request<K extends Phase1Operation>(
  key: K,
  options: {
    path?: string;
    token?: string;
    branch?: string;
    key?: string;
    body?: object;
    query?: string;
    error?: [number, string];
  } = {},
): Promise<Response<K>> {
  const spec = phase1Endpoints[key];
  const response = await api.inject({
    method: spec.method,
    url: (options.path ?? spec.path) + (options.query ?? ''),
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.branch ? { 'x-dineflow-branch': options.branch } : {}),
      ...(options.key ? { 'idempotency-key': options.key } : {}),
    },
    ...(options.body ? { payload: options.body } : {}),
  });
  if (options.error) {
    expect(response.statusCode, response.body).toBe(options.error[0]);
    expect(response.json()).toMatchObject({ code: options.error[1] });
    return undefined as never;
  }
  expect(response.statusCode, response.body).toBe(
    'code' in spec ? spec.code : 200,
  );
  expect(response.headers['cache-control']).toBe('no-store');
  return spec.response.parse(response.json()) as Response<K>;
}

async function migrate() {
  for (const name of [
    '0001_foundation',
    '0002_phase1',
    '0008_workspace_discovery',
  ]) {
    const sql = await readFile(
      new URL(`../../infrastructure/migrations/${name}.sql`, import.meta.url),
      'utf8',
    );
    if (embedded) await embedded.exec(sql);
    else {
      if (!pool) throw new Error('Missing test database pool');
      await pool.query(sql);
    }
  }
}

async function signIn(email: string, password = passphrase) {
  const result = await request('login', { body: { email, password } });
  if (result.status !== 'authenticated')
    throw new Error('Expected a staff session');
  return result.accessToken;
}

async function onboard(
  name: string,
  email: string,
  key: string,
  mode: 'standalone' | 'smartdukaan' = 'standalone',
) {
  return request('onboard', {
    token: founder,
    key,
    body: {
      profile: profile(name),
      branch: room,
      owner: { email, name: 'Synthetic owner' },
      mode,
    },
  });
}

beforeAll(async () => {
  function roleRun(role: 'dineflow_runtime' | 'dineflow_lookup'): Transaction {
    const restricted = role === 'dineflow_runtime' ? runtimePool : lookupPool;
    if (restricted) return transaction(restricted);
    if (!embedded) throw new Error('Missing embedded database');
    const db = embedded;
    return (operation) =>
      db.transaction(async (client) => {
        await client.query(`SET LOCAL ROLE ${role}`);
        return operation(client);
      });
  }

  if (pgUrl) {
    const url = new URL(pgUrl);
    if (
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      !url.pathname.startsWith('/dineflow_phase1_test')
    ) {
      throw new Error(
        'Use a fresh, explicitly named local Phase 1 test database',
      );
    }
    const NodePool = (requireApi('pg') as { Pool: typeof Pool }).Pool;
    const native = new NodePool({ connectionString: pgUrl, max: 12 });
    pool = native;
    admin = native;
    const { rows } = await admin.query<{ existing: string | null }>(
      "SELECT to_regnamespace('dineflow') AS existing",
    );
    if (rows[0]?.existing)
      throw new Error('Native test database must start empty');
  } else {
    embedded = new PGlite();
    admin = embedded;
  }

  await migrate();
  if (pgUrl) {
    const NodePool = (requireApi('pg') as { Pool: typeof Pool }).Pool;
    const suffix = digest(newSecret()).slice(0, 12);
    const fixtureLogin = async (kind: 'runtime' | 'lookup') => {
      const login = `df_${kind}_${suffix}`;
      const password = newSecret();
      // Both interpolated values are generated from a restricted alphabet in this isolated fixture.
      await admin.query(
        `CREATE ROLE ${login} LOGIN PASSWORD '${password}' IN ROLE dineflow_${kind}`,
      );
      const url = new URL(pgUrl);
      url.username = login;
      url.password = password;
      const result = new NodePool({ connectionString: url.href, max: 5 });
      await startupRoleCheck(result, kind);
      return result;
    };
    runtimePool = await fixtureLogin('runtime');
    lookupPool = await fixtureLogin('lookup');
  }
  await admin.query(
    "INSERT INTO dineflow.identities (email,kind,password_hash,mfa_setup_digest) VALUES ($1,'founder',$2,$3)",
    [founderEmail, await hashPassword(passphrase), digest(setupCode)],
  );
  const runtime: Runtime = {
    workspaceDiscovery: true,
    run: roleRun('dineflow_runtime'),
    lookup: roleRun('dineflow_lookup'),
    key,
    publicUrl: new URL('http://localhost:4171/'),
    media: {
      async put(id, data) {
        files.set(id, data);
      },
      async get(id) {
        return files.get(id);
      },
      async remove(id) {
        files.delete(id);
      },
    },
  };
  api = await buildApp(false, runtime);
  const login = await request('login', {
    body: { email: founderEmail, password: passphrase },
  });
  if (login.status !== 'mfa-enrollment')
    throw new Error('Expected founder enrollment');
  await request('enrollMfa', {
    body: { challenge: login.challenge, setupCode: newSecret() },
    error: [401, 'INVALID_CREDENTIALS'],
  });
  const enrollment = await request('enrollMfa', {
    body: { challenge: login.challenge, setupCode },
  });
  otp = URI.parse(enrollment.uri);
  const minted = await request('verifyMfa', {
    body: { challenge: login.challenge, code: otp.generate() },
  });
  founder = minted.accessToken;

  const first = await onboard(
    'eleven-and-olive',
    ownerEmail,
    'onboarding-key-one-123',
  );
  a = { id: first.restaurant.id, branch: first.branch.id };
  await request('acceptInvite', {
    body: {
      invitationToken: first.ownerInvitation.invitationToken,
      password: passphrase,
    },
  });
  owner = await signIn(ownerEmail);

  const unrelated = await onboard(
    'another-restaurant',
    secondEmail,
    'onboarding-key-two-123',
  );
  b = { id: unrelated.restaurant.id, branch: unrelated.branch.id };
  await request('acceptInvite', {
    body: {
      invitationToken: unrelated.ownerInvitation.invitationToken,
      password: passphrase,
    },
  });
  second = await signIn(secondEmail);
  branchB = (
    await request('createBranch', {
      path: `/v1/restaurants/${a.id}/branches`,
      token: owner,
      branch: a.branch,
      body: { ...room, name: 'Second branch' },
    })
  ).id;

  const managerInvite = await request('inviteStaff', {
    path: `${at(a)}/staff/invitations`,
    token: owner,
    body: { email: managerEmail, name: 'Synthetic manager', role: 'manager' },
  });
  await request('acceptInvite', {
    body: {
      invitationToken: managerInvite.invitationToken,
      password: passphrase,
    },
  });
  manager = await signIn(managerEmail);
}, 60_000);

afterAll(async () => {
  await api?.close();
  await embedded?.close();
  await runtimePool?.end();
  await lookupPool?.end();
  await pool?.end();
});

it('discovers only the locations granted to the authenticated staff identity', async () => {
  await request('staffWorkspaces', { error: [401, 'AUTHENTICATION_REQUIRED'] });
  await request('staffWorkspaces', {
    token: founder,
    error: [403, 'FORBIDDEN'],
  });
  const ownerLocations = await request('staffWorkspaces', { token: owner });
  expect(ownerLocations.items.map((item) => item.branchId).sort()).toEqual(
    [a.branch, branchB].sort(),
  );
  const managerLocations = await request('staffWorkspaces', { token: manager });
  expect(managerLocations.items).toMatchObject([
    { restaurantId: a.id, branchId: a.branch, roles: ['manager'] },
  ]);
  const otherLocations = await request('staffWorkspaces', { token: second });
  expect(otherLocations.items.map((item) => item.restaurantId)).toEqual([b.id]);
});

it('requires a founder factor, rejects OTP/challenge replay and revokes authenticated sessions', async () => {
  const pending = await request('login', {
    body: { email: founderEmail, password: passphrase },
  });
  expect(pending.status).toBe('mfa-verification');
  if (pending.status !== 'mfa-verification')
    throw new Error('Expected a founder challenge');
  await request('authSession', {
    token: pending.challenge,
    error: [401, 'AUTHENTICATION_REQUIRED'],
  });
  await request('verifyMfa', {
    body: { challenge: pending.challenge, code: '000000' },
    error: [401, 'INVALID_CREDENTIALS'],
  });
  const replay = otp.generate();
  const { rows } = await admin.query<{ step: string }>(
    'SELECT mfa_last_step AS step FROM dineflow.identities WHERE email=$1',
    [founderEmail],
  );
  if (Number(rows[0]?.step) === Math.floor(Date.now() / 30000)) {
    await request('verifyMfa', {
      body: { challenge: pending.challenge, code: replay },
      error: [401, 'INVALID_CREDENTIALS'],
    });
  } else {
    const fresh = await request('verifyMfa', {
      body: { challenge: pending.challenge, code: replay },
    });
    await request('verifyMfa', {
      body: { challenge: pending.challenge, code: replay },
      error: [401, 'INVALID_CREDENTIALS'],
    });
    await request('logout', { token: fresh.accessToken });
  }
  const session = await signIn(ownerEmail);
  await request('logout', { token: session });
  await request('authSession', {
    token: session,
    error: [401, 'AUTHENTICATION_REQUIRED'],
  });
});

it('publishes the implemented API capabilities and keeps later phases disabled', async () => {
  const discovery = await request('capabilities');
  expect(discovery.release).toBe('ready');
  expect(discovery.capabilities).toMatchObject({
    publicMenu: 'implemented',
    inviteStaff: 'implemented',
    orderSubmission: 'planned',
    smartDukaanKitchenProcessing: 'unsupported',
  });
  const spec = await api.inject('/v1/openapi.json');
  expect(spec.json()).toMatchObject({
    info: { version: '1.0.0' },
    paths: { '/v1/public/menu': { post: { operationId: 'publicMenu' } } },
  });
});

it('creates one transactional onboarding receipt, enforces restaurant and branch scope and blocks staff escalation', async () => {
  const retry = await onboard(
    'eleven-and-olive',
    ownerEmail,
    'onboarding-key-one-123',
  );
  expect(retry.restaurant.id).toBe(a.id);
  await request('onboard', {
    token: founder,
    key: 'onboarding-key-one-123',
    body: {
      profile: profile('different-request'),
      mode: 'standalone',
      branch: room,
      owner: { email: ownerEmail, name: 'Synthetic owner' },
    },
    error: [409, 'CONFLICT'],
  });
  await request('getRestaurant', {
    path: `/v1/restaurants/${b.id}`,
    token: owner,
    branch: b.branch,
    error: [403, 'FORBIDDEN'],
  });
  await request('listStaff', {
    path: `${at(a)}/staff`,
    token: second,
    error: [403, 'FORBIDDEN'],
  });
  await request('createCategory', {
    path: `${at({ id: a.id, branch: branchB })}/menu/categories`,
    token: manager,
    body: { name: 'Unscoped', sortOrder: 1, visible: true },
    error: [403, 'FORBIDDEN'],
  });
  await request('inviteStaff', {
    path: `${at(a)}/staff/invitations`,
    token: manager,
    body: { email: 'staff@example.test', name: 'Staff', role: 'manager' },
    error: [403, 'FORBIDDEN'],
  });
  await request('inviteStaff', {
    path: `${at(a)}/staff/invitations`,
    token: owner,
    body: { email: 'staff@example.test', name: 'Staff', role: 'owner' },
    error: [400, 'INVALID_INPUT'],
  });
  const listed = await request('listBranches', {
    path: `/v1/restaurants/${a.id}/branches`,
    token: owner,
    branch: a.branch,
  });
  expect(listed.items.map((entry) => entry.id)).toContain(branchB);
  const policy = await request('restaurantPolicy', {
    path: `/v1/restaurants/${a.id}/policy`,
    token: founder,
    body: {
      status: 'active',
      customization: 'founder-only',
      branding: {
        displayName: 'Eleven & Olive',
        tagline: 'Synthetic service',
        logoMediaId: null,
      },
    },
  });
  expect(policy.branding.displayName).toBe('Eleven & Olive');
  const staff = await request('listStaff', {
    path: `${at(a)}/staff`,
    token: owner,
  });
  const managerId = staff.items.find(({ role }) => role === 'manager')?.staffId;
  expect(managerId).toBeTruthy();
  await request('updateStaff', {
    path: `${at(a)}/staff/${managerId}`,
    token: owner,
    body: { role: 'manager', active: false },
  });
  await request('listMenu', {
    path: `${at(a)}/menu`,
    token: manager,
    error: [403, 'FORBIDDEN'],
  });
  await request('updateStaff', {
    path: `${at(a)}/staff/${managerId}`,
    token: owner,
    body: { role: 'manager', active: true },
  });
});

it('validates menu aggregates and image content, hides private fields and rejects connected price writes', async () => {
  const category = await request('createCategory', {
    path: `${at(a)}/menu/categories`,
    token: manager,
    body: { name: 'Mains', sortOrder: 1, visible: true },
  });
  const validImage = await sharp({
    create: { width: 64, height: 32, channels: 3, background: '#334455' },
  })
    .png()
    .toBuffer();
  await request('uploadMedia', {
    path: `${at(a)}/media`,
    token: manager,
    body: { filename: 'fake.png', data: 'bm90IGFuIGltYWdl' },
    error: [400, 'INVALID_INPUT'],
  });
  const image = await request('uploadMedia', {
    path: `${at(a)}/media`,
    token: manager,
    body: { filename: 'menu.png', data: validImage.toString('base64') },
  });
  expect(image.contentType).toBe('image/webp');
  const item = {
    categoryId: category.id,
    name: 'Paneer tikka',
    description: 'Smoked paneer',
    priceMinor: 32500,
    sortOrder: 0,
    diet: 'vegetarian',
    allergens: ['Milk'],
    imageId: image.id,
    visible: true,
    available: true,
    unavailableUntil: null,
    weeklyAvailability: [],
    variants: [{ name: 'Large', priceDeltaMinor: 8500 }],
    modifierGroups: [
      {
        name: 'Sides',
        minimum: 0,
        maximum: 1,
        options: [{ name: 'Chutney', priceDeltaMinor: 0 }],
      },
    ],
  };
  await request('createItem', {
    path: `${at(a)}/menu/items`,
    token: manager,
    body: {
      ...item,
      modifierGroups: [{ ...item.modifierGroups[0], maximum: 2 }],
    },
    error: [400, 'INVALID_INPUT'],
  });
  await request('createItem', {
    path: `${at(a)}/menu/items`,
    token: manager,
    body: { ...item, variants: [{ name: 'Invalid', priceDeltaMinor: -40000 }] },
    error: [400, 'INVALID_INPUT'],
  });
  const created = await request('createItem', {
    path: `${at(a)}/menu/items`,
    token: manager,
    body: item,
  });
  expect(created.modifierGroups[0]?.options[0]?.name).toBe('Chutney');
  const table = await request('createTable', {
    path: `${at(a)}/tables`,
    token: owner,
    body: tableBody,
  });
  const qr = await request('getQr', {
    path: `${at(a)}/tables/${table.id}/qr`,
    token: owner,
  });
  const publicMenu = await request('publicMenu', {
    body: { qrToken: qr.token },
  });
  expect(
    publicMenu.menu.items.some((entry) => entry.name === 'Paneer tikka'),
  ).toBe(true);
  const publicEntry = publicMenu.menu.items.find(
    (entry) => entry.name === 'Paneer tikka',
  );
  expect(publicEntry).not.toHaveProperty('imageId');
  expect(publicMenu.restaurant).not.toHaveProperty('contactEmail');
  expect(publicMenu.table).toEqual({ label: table.label });
  const media = new URL(publicEntry?.imageUrl ?? '');
  const binary = await api.inject({
    method: 'GET',
    url: media.pathname + media.search,
  });
  expect(binary.statusCode).toBe(200);
  expect(binary.headers['content-type']).toContain('image/webp');

  await request('updateItem', {
    path: `${at(a)}/menu/items/${created.id}`,
    token: manager,
    body: { ...item, available: false },
  });
  await request('publicMenu', {
    body: { qrToken: qr.token, revision: publicMenu.menu.revision },
    error: [409, 'STALE_REVISION'],
  });
  const current = await request('publicMenu', { body: { qrToken: qr.token } });
  expect(current.menu.items.some((entry) => entry.id === created.id)).toBe(
    false,
  );
  await request('deleteItem', {
    path: `${at(a)}/menu/items/${created.id}`,
    token: manager,
  });
  await request('deleteCategory', {
    path: `${at(a)}/menu/categories/${category.id}`,
    token: manager,
  });

  const connected = await onboard(
    'connected-restaurant',
    'connected@example.test',
    'onboarding-connected-123',
    'smartdukaan',
  );
  await request('acceptInvite', {
    body: {
      invitationToken: connected.ownerInvitation.invitationToken,
      password: passphrase,
    },
  });
  const connectedOwner = await signIn('connected@example.test');
  const branch = at({
    id: connected.restaurant.id,
    branch: connected.branch.id,
  });
  await request('createItem', {
    path: `${branch}/menu/items`,
    token: connectedOwner,
    body: item,
    error: [409, 'CAPABILITY_UNAVAILABLE'],
  });
  await request('createTable', {
    path: `${branch}/tables`,
    token: connectedOwner,
    body: tableBody,
    error: [409, 'CAPABILITY_UNAVAILABLE'],
  });
});

it('preserves the table QR across sessions, rejects concurrent opens, and invalidates expired or closed guests', async () => {
  const table = await request('createTable', {
    path: `${at(a)}/tables`,
    token: owner,
    body: { ...tableBody, label: 'Table 09' },
  });
  await request('createTable', {
    path: `${at(a)}/tables`,
    token: owner,
    body: { ...tableBody, label: 'table 09' },
    error: [409, 'CONFLICT'],
  });
  const url = `${at(a)}/tables/${table.id}`;
  const before = await request('getQr', { path: `${url}/qr`, token: owner });
  expect(new URL(before.url).hash).toBe(`#qr=${before.token}`);
  const concurrent = await Promise.all(
    [0, 1].map(() =>
      api.inject({
        method: 'POST',
        url: `${url}/sessions`,
        headers: { authorization: `Bearer ${owner}` },
        payload: { durationMinutes: 60, requirePin: true },
      }),
    ),
  );
  expect(concurrent.map((result) => result.statusCode).sort()).toEqual([
    201, 409,
  ]);
  const opened = phase1Endpoints.openDining.response.parse(
    concurrent.find((value) => value.statusCode === 201)?.json(),
  );
  await request('joinDining', {
    body: { qrToken: before.token },
    error: [401, 'INVALID_JOIN'],
  });
  const guest = await request('joinDining', {
    body: { qrToken: before.token, pin: opened.joinPin },
  });
  const expired = await request('joinDining', {
    body: { qrToken: before.token, pin: opened.joinPin },
  });
  expect(
    (await request('guestSession', { token: guest.guestToken })).tableLabel,
  ).toBe('Table 09');
  await admin.query(
    "UPDATE dineflow.dining_guests SET created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' WHERE credential_digest=$1",
    [digest(expired.guestToken)],
  );
  await request('guestSession', {
    token: expired.guestToken,
    error: [409, 'SESSION_CLOSED'],
  });
  await request('closeDining', {
    path: `${at(a)}/sessions/${opened.id}/close`,
    token: owner,
  });
  await request('guestSession', {
    token: guest.guestToken,
    error: [409, 'SESSION_CLOSED'],
  });
  const reopened = await request('openDining', {
    path: `${url}/sessions`,
    token: owner,
    body: { durationMinutes: 60 },
  });
  expect(reopened.joinPin).toBeNull();
  expect(reopened.pinRequired).toBe(false);
  expect(
    (await request('getQr', { path: `${url}/qr`, token: owner })).token,
  ).toBe(before.token);
  const last = await request('joinDining', { body: { qrToken: before.token } });
  await request('updateTable', {
    path: url,
    token: owner,
    body: { ...tableBody, label: 'Table 09', available: false },
  });
  const paused = await request('publicMenu', {
    body: { qrToken: before.token },
  });
  expect(paused.guest.canJoin).toBe(false);
  await request('joinDining', {
    body: { qrToken: before.token },
    error: [409, 'CONFLICT'],
  });
  await request('updateTable', {
    path: url,
    token: owner,
    body: { ...tableBody, label: 'Table 09' },
  });
  expect(
    (await request('getQr', { path: `${url}/qr`, token: owner })).url,
  ).toBe(before.url);
  await admin.query(
    "UPDATE dineflow.dining_sessions SET created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' WHERE session_id=$1",
    [reopened.id],
  );
  await request('guestSession', {
    token: last.guestToken,
    error: [409, 'SESSION_CLOSED'],
  });
  expect(
    (await request('publicMenu', { body: { qrToken: before.token } })).guest
      .canJoin,
  ).toBe(false);
  await request('rotateQr', {
    path: `${url}/qr`,
    token: manager,
    error: [403, 'FORBIDDEN'],
  });
  const replacement = await request('rotateQr', {
    path: `${url}/qr`,
    token: owner,
  });
  expect(replacement.token).not.toBe(before.token);
  await request('publicMenu', {
    body: { qrToken: before.token },
    error: [404, 'NOT_FOUND'],
  });
  await request('revokeQr', { path: `${url}/qr`, token: owner });
  await request('publicMenu', {
    body: { qrToken: replacement.token },
    error: [404, 'NOT_FOUND'],
  });
});

it('enforces published theme eligibility, version pins, branch overrides and audited rollback', async () => {
  const theme = { themeId: 'modern-minimal', version: '1' };
  const config = {
    tokens: { surface: '#FFFFFF', foreground: '#161616', accent: '#214D3A' },
    density: 'compact',
  };
  await request('themeDraft', {
    token: founder,
    body: {
      ...theme,
      visibility: 'exclusive',
      exclusiveRestaurantId: a.id,
      config,
    },
  });
  const target = (id: string) => `/v1/restaurants/${id}/theme-assignments`;
  await request('assignTheme', {
    path: target(a.id),
    token: founder,
    body: { branchId: a.branch, theme, expectedRevision: 0 },
    error: [409, 'CAPABILITY_UNAVAILABLE'],
  });
  await request('publishTheme', { token: founder, body: theme });
  await request('themeDraft', {
    token: founder,
    body: {
      ...theme,
      visibility: 'exclusive',
      exclusiveRestaurantId: a.id,
      config,
    },
    error: [409, 'CONFLICT'],
  });
  await request('assignTheme', {
    path: target(b.id),
    token: founder,
    body: { branchId: b.branch, theme, expectedRevision: 0 },
    error: [403, 'FORBIDDEN'],
  });
  await request('assignTheme', {
    path: target(a.id),
    token: owner,
    body: { branchId: a.branch, theme, expectedRevision: 0 },
    error: [403, 'FORBIDDEN'],
  });
  const assigned = await request('assignTheme', {
    path: target(a.id),
    token: founder,
    body: { branchId: a.branch, theme, expectedRevision: 0 },
  });
  expect(assigned.revision).toBe(1);
  const table = await request('createTable', {
    path: `${at(a)}/tables`,
    token: owner,
    body: { ...tableBody, label: 'Theme sample' },
  });
  const qr = await request('getQr', {
    path: `${at(a)}/tables/${table.id}/qr`,
    token: owner,
  });
  expect(
    (await request('publicMenu', { body: { qrToken: qr.token } })).theme,
  ).toEqual({ ...theme, source: 'branch', config });
  await admin.query(
    'UPDATE dineflow.branch_theme_assignments SET configuration=$2::jsonb WHERE branch_id=$1',
    [a.branch, JSON.stringify({ density: 'invalid' })],
  );
  expect(
    (await request('publicMenu', { body: { qrToken: qr.token } })).theme.source,
  ).toBe('restaurant');
  await request('assignTheme', {
    path: target(a.id),
    token: founder,
    body: {
      branchId: a.branch,
      theme: { themeId: 'standard', version: '1' },
      expectedRevision: 0,
    },
    error: [409, 'STALE_REVISION'],
  });
  await request('assignTheme', {
    path: target(a.id),
    token: founder,
    body: {
      branchId: a.branch,
      theme: { themeId: 'standard', version: '1' },
      expectedRevision: 1,
    },
  });
  expect(
    (await request('publicMenu', { body: { qrToken: qr.token } })).theme
      .themeId,
  ).toBe('standard');
});

it('limits lookup role projections and leaves no tenant scope on reused connections', async () => {
  const run: Transaction = pool
    ? transaction(pool)
    : (operation) => {
        if (!embedded) throw new Error('Missing embedded database');
        return embedded.transaction((client) => operation(client));
      };
  await run(async (db) => {
    await db.query('SET LOCAL ROLE dineflow_lookup');
    await db.query(
      "SELECT set_config('dineflow.restaurant_id',$1,true), set_config('dineflow.branch_id',$2,true)",
      [a.id, a.branch],
    );
    expect(
      (await db.query('SELECT restaurant_id FROM dineflow.qr_tokens')).rows,
    ).toEqual([]);
    expect(
      (await db.query('SELECT restaurant_id FROM dineflow.dining_guests')).rows,
    ).toEqual([]);
    await expect(
      db.query('SELECT encrypted_token FROM dineflow.qr_tokens'),
    ).rejects.toMatchObject({ code: '42501' });
  }).catch((error: unknown) => {
    if (!(
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '25P02'
    ))
      throw error;
  });
  await run(async (db) => {
    await db.query('SET LOCAL ROLE dineflow_runtime');
    expect(
      (await db.query('SELECT restaurant_id FROM dineflow.restaurants')).rows,
    ).toEqual([]);
    await db.query("SELECT set_config('dineflow.restaurant_id',$1,true)", [
      a.id,
    ]);
    expect(
      (await db.query('SELECT restaurant_id FROM dineflow.restaurants')).rows,
    ).toEqual([{ restaurant_id: a.id }]);
  });
  await run(async (db) => {
    await db.query('SET LOCAL ROLE dineflow_runtime');
    expect(
      (await db.query('SELECT restaurant_id FROM dineflow.restaurants')).rows,
    ).toEqual([]);
  });
  if (pool)
    await expect(startupRoleCheck(pool, 'runtime')).rejects.toThrow(
      'restricted PostgreSQL',
    );
});

it('recovers once, preserves MFA policy and revokes existing staff credentials', async () => {
  const receipt = await request('issueRecovery', {
    token: second,
    body: { password: passphrase },
  });
  const updated = 'Another synthetic password 23!';
  await request('recover', {
    body: {
      email: secondEmail,
      recoveryCode: receipt.recoveryCode,
      password: updated,
    },
  });
  await request('authSession', {
    token: second,
    error: [401, 'AUTHENTICATION_REQUIRED'],
  });
  await request('recover', {
    body: {
      email: secondEmail,
      recoveryCode: receipt.recoveryCode,
      password: updated,
    },
    error: [401, 'INVALID_CREDENTIALS'],
  });
  expect(await signIn(secondEmail, updated)).toHaveLength(43);
});
