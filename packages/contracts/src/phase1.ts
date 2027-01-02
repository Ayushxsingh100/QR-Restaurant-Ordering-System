import { z } from 'zod';
import { orderingEndpoints } from './ordering.ts';
import { businessEndpoints } from './business.ts';
import { automationEndpoints } from './automation.ts';

export const id = z.uuid();
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const stamp = z.iso.datetime();
export const email = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const newPassword = z.string().min(15).max(128);
const name = z.string().trim().min(1).max(100);
const short = z.string().trim().max(240);
const clock = z.iso.time({ precision: -1 });
export const timezone = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone');
export const mode = z.enum(['standalone', 'smartdukaan']);
export const role = z.enum(['owner', 'manager', 'kitchen', 'waiter']);
export const assignableRole = z.enum(['manager', 'kitchen', 'waiter']);
const ok = z.strictObject({ ok: z.literal(true) });
const qrPin = z.string().regex(/^\d{6}$/);
const price = z.int().min(0).max(100000000);
const delta = z.int().min(-100000000).max(100000000);
const order = z.int().min(0).max(10000);
const revision = z.int().min(0);
const hex = z.string().regex(/^#[A-Fa-f0-9]{6}$/);
export const contractVersion = '1.0.0';

export const phaseErrorSchema = z.strictObject({
  code: z.enum([
    'INVALID_INPUT',
    'AUTHENTICATION_REQUIRED',
    'INVALID_CREDENTIALS',
    'MFA_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'CONFLICT',
    'STALE_REVISION',
    'CAPABILITY_UNAVAILABLE',
    'SESSION_CLOSED',
    'INVALID_JOIN',
    'RATE_LIMITED',
    'TOO_LARGE',
    'UNAVAILABLE',
    'INTERNAL_ERROR',
  ]),
  message: z.string(),
  requestId: z.string(),
});
export type ErrorCode = z.infer<typeof phaseErrorSchema>['code'];

export const pageQuery = z.strictObject({
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
const page = <T extends z.ZodType>(item: T) =>
  z.strictObject({
    items: z.array(item).max(50),
    nextCursor: id.nullable(),
  });

export const themeAppearance = z.strictObject({
  tokens: z.strictObject({ surface: hex, foreground: hex, accent: hex }),
  density: z.enum(['comfortable', 'compact']),
});
export const themeKeySchema = z.strictObject({
  themeId: z.string().regex(/^[a-z][a-z0-9-]{1,63}$/),
  version: z.string().regex(/^[1-9]\d{0,8}$/),
});
export const themeSelection = themeKeySchema.extend({
  config: themeAppearance,
});
export const themeView = themeSelection.extend({
  source: z.enum(['branch', 'restaurant', 'emergency']),
});
export const themeWrite = themeKeySchema
  .extend({
    visibility: z.enum(['shared', 'exclusive']),
    exclusiveRestaurantId: id.nullable(),
    config: themeAppearance,
  })
  .refine(
    (value) =>
      (value.visibility === 'exclusive') ===
      (value.exclusiveRestaurantId !== null),
    'Exclusive themes require one restaurant',
  );
export const themeRelease = themeKeySchema.extend({
  sdkVersion: z.literal(1),
  visibility: z.enum(['shared', 'exclusive']),
  exclusiveRestaurantId: id.nullable(),
  config: themeAppearance,
  status: z.enum(['draft', 'published', 'withdrawn']),
});
export const assignmentWrite = z.strictObject({
  branchId: id.nullable(),
  theme: themeKeySchema,
  expectedRevision: revision,
});
export const assignment = assignmentWrite
  .omit({ expectedRevision: true })
  .extend({ revision });
export const branding = z.strictObject({
  displayName: name,
  tagline: short,
  logoMediaId: id.nullable(),
});

export const organizationProfile = z.strictObject({
  name,
  slug: z
    .string()
    .min(2)
    .max(63)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  contactEmail: email.nullable(),
  contactPhone: z
    .string()
    .regex(/^\+?[0-9 ()-]{7,24}$/)
    .nullable(),
  timezone,
  currency: z.string().regex(/^[A-Z]{3}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/),
  hours: z
    .array(
      z.strictObject({
        day: z.int().min(0).max(6),
        opens: clock,
        closes: clock,
      }),
    )
    .max(21),
  branding,
});
export const restaurant = organizationProfile.extend({
  id,
  mode,
  status: z.enum(['active', 'suspended']),
  customization: z.enum(['founder-only', 'branding']),
});
export const branchWrite = z.strictObject({
  name,
  timezone,
  active: z.boolean(),
});
export const branch = branchWrite.extend({ id });
export const inviteReceipt = z.strictObject({
  invitationToken: token,
  expiresAt: stamp,
});
const credentials = z.strictObject({
  accessToken: token,
  expiresAt: stamp,
  kind: z.enum(['founder', 'staff']),
});
const loginResult = z.discriminatedUnion('status', [
  credentials.extend({ status: z.literal('authenticated') }),
  z.strictObject({
    status: z.enum(['mfa-enrollment', 'mfa-verification']),
    challenge: token,
    expiresAt: stamp,
  }),
]);
export const sessionView = z.strictObject({
  actorId: id,
  kind: z.enum(['founder', 'staff']),
  expiresAt: stamp,
});
export const membership = z.strictObject({
  staffId: id,
  name,
  branchId: id,
  role,
  active: z.boolean(),
});
export const inviteRequest = z.strictObject({
  email,
  name,
  role: assignableRole,
});
export const menuCategoryWrite = z.strictObject({
  name,
  sortOrder: order,
  visible: z.boolean(),
});
export const menuCategory = menuCategoryWrite.extend({ id });
export const hoursWindow = z.strictObject({
  day: z.int().min(0).max(6),
  opens: clock,
  closes: clock,
});
const variant = z.strictObject({ name, priceDeltaMinor: delta });
const modifierGroup = z
  .strictObject({
    name,
    minimum: z.int().min(0).max(12),
    maximum: z.int().min(1).max(12),
    options: z.array(variant).min(1).max(12),
  })
  .refine(
    (group) =>
      group.minimum <= group.maximum && group.maximum <= group.options.length,
    'Invalid modifier selection bounds',
  );
export const menuItemWrite = z
  .strictObject({
    categoryId: id,
    name,
    description: z.string().trim().max(1600),
    priceMinor: price,
    sortOrder: order,
    diet: z.enum(['vegetarian', 'vegan', 'non-vegetarian', 'unspecified']),
    allergens: z.array(z.string().trim().min(1).max(60)).max(20),
    imageId: id.nullable(),
    visible: z.boolean(),
    available: z.boolean(),
    unavailableUntil: stamp.nullable(),
    weeklyAvailability: z.array(hoursWindow).max(21),
    variants: z.array(variant).max(12),
    modifierGroups: z.array(modifierGroup).max(8),
  })
  .refine(
    (item) =>
      item.variants.every(
        (choice) => item.priceMinor + choice.priceDeltaMinor >= 0,
      ) &&
      item.modifierGroups.every((group) =>
        group.options.every((option) => option.priceDeltaMinor >= 0),
      ),
    'Variant totals and modifier charges cannot be negative',
  );
export const menuItem = z.strictObject({
  id,
  categoryId: id,
  name,
  description: z.string(),
  priceMinor: price,
  sortOrder: order,
  diet: z.enum(['vegetarian', 'vegan', 'non-vegetarian', 'unspecified']),
  allergens: z.array(z.string()).max(20),
  imageId: id.nullable(),
  // Present only in menu listings when the client sends `X-DineFlow-Media: 1`.
  imageUrl: z.url().nullable().optional(),
  visible: z.boolean(),
  available: z.boolean(),
  unavailableUntil: stamp.nullable(),
  weeklyAvailability: z.array(hoursWindow).max(21),
  variants: z.array(variant.extend({ id })).max(12),
  modifierGroups: z
    .array(
      z.strictObject({
        id,
        name,
        minimum: z.int().min(0),
        maximum: z.int().min(1),
        options: z.array(variant.extend({ id })).max(12),
      }),
    )
    .max(8),
});
export const mediaResponse = z.strictObject({
  id,
  filename: name,
  contentType: z.enum(['image/webp', 'image/jpeg']),
  byteLength: z.int().min(1),
  width: z.int().min(1),
  height: z.int().min(1),
});
export const tableWrite = z.strictObject({
  label: z.string().trim().min(1).max(60),
  seats: z.int().min(1).max(100),
  active: z.boolean(),
  available: z.boolean(),
  sortOrder: order,
  floor: z
    .strictObject({
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
    })
    .nullable(),
});
export const table = tableWrite.extend({ id });
export const qr = z.strictObject({ token, url: z.url() });
export const diningSession = z.strictObject({
  id,
  status: z.enum(['active', 'closed']),
  expiresAt: stamp,
  pinRequired: z.boolean(),
});
const guest = z.strictObject({ guestToken: token, expiresAt: stamp });
export const publicItem = menuItem
  .pick({
    id: true,
    categoryId: true,
    name: true,
    description: true,
    priceMinor: true,
    diet: true,
    allergens: true,
    variants: true,
    modifierGroups: true,
  })
  .extend({ imageUrl: z.url().nullable() });
export const publicMenu = z.strictObject({
  restaurant: z.strictObject({
    slug: organizationProfile.shape.slug,
    name,
    language: organizationProfile.shape.language,
    currency: organizationProfile.shape.currency,
    branding: branding
      .omit({ logoMediaId: true })
      .extend({ logoUrl: z.url().nullable() }),
  }),
  branch: z.strictObject({ name }),
  table: z.strictObject({ label: tableWrite.shape.label }),
  theme: themeView,
  guest: z.strictObject({ canJoin: z.boolean(), pinRequired: z.boolean() }),
  menu: page(publicItem).extend({
    revision,
    categories: z.array(menuCategory.omit({ visible: true })).max(200),
  }),
});
export const capabilities = z.strictObject({
  contractVersion: z.literal(contractVersion),
  release: z.enum(['checkpoint', 'ready']),
  capabilities: z.record(
    z.string(),
    z.enum(['implemented', 'planned', 'unsupported']),
  ),
});

export type Access =
  'public' | 'staff' | 'founder' | 'owner' | 'management' | 'service' | 'guest';
type Endpoint = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  access: Access;
  response: z.ZodType;
  body?: z.ZodType;
  query?: z.ZodType;
  code?: 201;
};

const restaurantPath = '/v1/restaurants/{restaurantId}';
const branchPath = `${restaurantPath}/branches/{branchId}`;

const passkeyTicket = z.string().min(32).max(2048);
const passkeyOptions = z.strictObject({
  ticket: passkeyTicket,
  options: z.record(z.string(), z.unknown()),
});
const passkeyProof = z.strictObject({
  ticket: passkeyTicket,
  response: z.looseObject({
    id: z.string().regex(/^[A-Za-z0-9_-]{16,1024}$/),
    rawId: z.string().regex(/^[A-Za-z0-9_-]{16,1024}$/),
    type: z.literal('public-key'),
    response: z.record(z.string(), z.unknown()),
  }),
});
export const founderPasskeyOperations = [
  'founderPasskeyBegin',
  'founderPasskeyVerify',
  'founderPasskeyRegisterBegin',
  'founderPasskeyRegisterVerify',
  'founderPasskeyRevoke',
] as const;

export const phase1Endpoints = {
  ...businessEndpoints,
  ...automationEndpoints,
  ...orderingEndpoints,
  capabilities: {
    method: 'GET',
    path: '/v1/capabilities',
    access: 'public',
    response: capabilities,
  },
  login: {
    method: 'POST',
    path: '/v1/auth/login',
    access: 'public',
    body: z.strictObject({ email, password: z.string().min(1).max(128) }),
    response: loginResult,
  },
  enrollMfa: {
    method: 'POST',
    path: '/v1/auth/mfa/enroll',
    access: 'public',
    body: z.strictObject({ challenge: token, setupCode: token }),
    response: z.strictObject({ uri: z.string().startsWith('otpauth://') }),
  },
  verifyMfa: {
    method: 'POST',
    path: '/v1/auth/mfa/verify',
    access: 'public',
    body: z.strictObject({ challenge: token, code: qrPin }),
    response: credentials,
  },
  acceptInvite: {
    method: 'POST',
    path: '/v1/auth/invitations/accept',
    access: 'public',
    body: z.strictObject({ invitationToken: token, password: newPassword }),
    response: ok,
  },
  issueRecovery: {
    method: 'POST',
    path: '/v1/auth/recovery-code',
    access: 'staff',
    body: z.strictObject({ password: newPassword }),
    response: z.strictObject({ recoveryCode: token }),
  },
  recover: {
    method: 'POST',
    path: '/v1/auth/recover',
    access: 'public',
    body: z.strictObject({ email, recoveryCode: token, password: newPassword }),
    response: ok,
  },
  authSession: {
    method: 'GET',
    path: '/v1/auth/session',
    access: 'staff',
    response: sessionView,
  },
  staffWorkspaces: {
    method: 'GET',
    path: '/v1/auth/workspaces',
    access: 'staff',
    response: z.strictObject({
      items: z.array(
        z.strictObject({
          restaurantId: id,
          branchId: id,
          restaurantName: name,
          branchName: name,
          timezone,
          roles: z.array(role).min(1),
        }),
      ),
    }),
  },
  logout: {
    method: 'POST',
    path: '/v1/auth/logout',
    access: 'staff',
    response: ok,
  },
  onboard: {
    method: 'POST',
    path: '/v1/restaurants',
    access: 'founder',
    body: z.strictObject({
      profile: organizationProfile,
      mode,
      branch: branchWrite,
      owner: z.strictObject({ email, name }),
    }),
    response: z.strictObject({
      restaurant,
      branch,
      ownerInvitation: inviteReceipt,
    }),
    code: 201,
  },
  getRestaurant: {
    method: 'GET',
    path: restaurantPath,
    access: 'owner',
    response: restaurant,
  },
  updateRestaurant: {
    method: 'PUT',
    path: restaurantPath,
    access: 'owner',
    body: organizationProfile,
    response: restaurant,
  },
  restaurantPolicy: {
    method: 'PUT',
    path: `${restaurantPath}/policy`,
    access: 'founder',
    body: z.strictObject({
      status: restaurant.shape.status,
      customization: restaurant.shape.customization,
      branding: branding.optional(),
    }),
    response: restaurant,
  },
  listBranches: {
    method: 'GET',
    path: `${restaurantPath}/branches`,
    access: 'owner',
    query: pageQuery,
    response: page(branch),
  },
  createBranch: {
    method: 'POST',
    path: `${restaurantPath}/branches`,
    access: 'owner',
    body: branchWrite,
    response: branch,
    code: 201,
  },
  updateBranch: {
    method: 'PUT',
    path: branchPath,
    access: 'owner',
    body: branchWrite,
    response: branch,
  },
  listStaff: {
    method: 'GET',
    path: `${branchPath}/staff`,
    access: 'owner',
    query: pageQuery,
    response: page(membership),
  },
  inviteStaff: {
    method: 'POST',
    path: `${branchPath}/staff/invitations`,
    access: 'owner',
    body: inviteRequest,
    response: inviteReceipt,
    code: 201,
  },
  updateStaff: {
    method: 'PUT',
    path: `${branchPath}/staff/{staffId}`,
    access: 'owner',
    body: z.strictObject({ role: assignableRole, active: z.boolean() }),
    response: membership,
  },
  createCategory: {
    method: 'POST',
    path: `${branchPath}/menu/categories`,
    access: 'management',
    body: menuCategoryWrite,
    response: menuCategory,
    code: 201,
  },
  updateCategory: {
    method: 'PUT',
    path: `${branchPath}/menu/categories/{categoryId}`,
    access: 'management',
    body: menuCategoryWrite,
    response: menuCategory,
  },
  deleteCategory: {
    method: 'DELETE',
    path: `${branchPath}/menu/categories/{categoryId}`,
    access: 'management',
    response: ok,
  },
  listMenu: {
    method: 'GET',
    path: `${branchPath}/menu`,
    access: 'management',
    query: pageQuery,
    response: page(menuItem).extend({
      revision,
      categories: z.array(menuCategory).max(200),
    }),
  },
  createItem: {
    method: 'POST',
    path: `${branchPath}/menu/items`,
    access: 'management',
    body: menuItemWrite,
    response: menuItem,
    code: 201,
  },
  updateItem: {
    method: 'PUT',
    path: `${branchPath}/menu/items/{itemId}`,
    access: 'management',
    body: menuItemWrite,
    response: menuItem,
  },
  deleteItem: {
    method: 'DELETE',
    path: `${branchPath}/menu/items/{itemId}`,
    access: 'management',
    response: ok,
  },
  uploadMedia: {
    method: 'POST',
    path: `${branchPath}/media`,
    access: 'management',
    body: z.strictObject({ filename: name, data: z.base64().max(2796204) }),
    response: mediaResponse,
    code: 201,
  },
  listTables: {
    method: 'GET',
    path: `${branchPath}/tables`,
    access: 'service',
    query: pageQuery,
    response: page(table),
  },
  createTable: {
    method: 'POST',
    path: `${branchPath}/tables`,
    access: 'management',
    body: tableWrite,
    response: table,
    code: 201,
  },
  updateTable: {
    method: 'PUT',
    path: `${branchPath}/tables/{tableId}`,
    access: 'management',
    body: tableWrite,
    response: table,
  },
  getQr: {
    method: 'GET',
    path: `${branchPath}/tables/{tableId}/qr`,
    access: 'management',
    response: qr,
  },
  rotateQr: {
    method: 'POST',
    path: `${branchPath}/tables/{tableId}/qr`,
    access: 'owner',
    response: qr,
    code: 201,
  },
  revokeQr: {
    method: 'DELETE',
    path: `${branchPath}/tables/{tableId}/qr`,
    access: 'owner',
    response: ok,
  },
  openDining: {
    method: 'POST',
    path: `${branchPath}/tables/{tableId}/sessions`,
    access: 'service',
    body: z.strictObject({
      durationMinutes: z.int().min(15).max(480),
      requirePin: z.boolean().default(false),
    }),
    response: diningSession.extend({ joinPin: qrPin.nullable() }),
    code: 201,
  },
  closeDining: {
    method: 'POST',
    path: `${branchPath}/sessions/{sessionId}/close`,
    access: 'service',
    response: diningSession,
  },
  themeRegistry: {
    method: 'GET',
    path: '/v1/themes',
    access: 'founder',
    response: z.strictObject({
      compiled: z.array(themeKeySchema),
      releases: z.array(themeRelease),
    }),
  },
  themeDraft: {
    method: 'PUT',
    path: '/v1/themes/draft',
    access: 'founder',
    body: themeWrite,
    response: themeRelease,
  },
  publishTheme: {
    method: 'POST',
    path: '/v1/themes/publish',
    access: 'founder',
    body: themeKeySchema,
    response: themeRelease,
  },
  themeAssignments: {
    method: 'GET',
    path: `${restaurantPath}/theme-assignments`,
    access: 'founder',
    query: z.strictObject({ branchId: id.optional() }),
    response: z.strictObject({
      restaurant: assignment.nullable(),
      branch: assignment.nullable(),
    }),
  },
  assignTheme: {
    method: 'PUT',
    path: `${restaurantPath}/theme-assignments`,
    access: 'founder',
    body: assignmentWrite,
    response: assignment,
  },
  publicMenu: {
    method: 'POST',
    path: '/v1/public/menu',
    access: 'public',
    body: z.strictObject({
      qrToken: token,
      cursor: id.optional(),
      limit: z.int().min(1).max(50).default(25),
      revision: revision.optional(),
    }),
    response: publicMenu,
  },
  joinDining: {
    method: 'POST',
    path: '/v1/public/guests/join',
    access: 'public',
    body: z.strictObject({ qrToken: token, pin: qrPin.optional() }),
    response: guest,
    code: 201,
  },
  guestSession: {
    method: 'GET',
    path: '/v1/public/guests/session',
    access: 'guest',
    response: z.strictObject({
      expiresAt: stamp,
      tableLabel: tableWrite.shape.label,
    }),
  },
  publicMedia: {
    method: 'GET',
    path: '/v1/public/media/{mediaId}',
    access: 'public',
    query: z.strictObject({ ticket: z.string().min(40).max(500) }),
    response: z.string(),
  },
  founderPasskeyBegin: {
    method: 'POST',
    path: '/v1/auth/passkeys/options',
    access: 'public',
    response: passkeyOptions,
  },
  founderPasskeyVerify: {
    method: 'POST',
    path: '/v1/auth/passkeys/verify',
    access: 'public',
    body: passkeyProof,
    response: z.strictObject({
      status: z.literal('mfa-verification'),
      challenge: token,
      expiresAt: z.iso.datetime(),
    }),
  },
  founderPasskeyRegisterBegin: {
    method: 'POST',
    path: '/v1/auth/passkeys/registration-options',
    access: 'founder',
    response: passkeyOptions,
  },
  founderPasskeyRegisterVerify: {
    method: 'POST',
    path: '/v1/auth/passkeys/register',
    access: 'founder',
    body: passkeyProof,
    response: ok,
  },
  founderPasskeyRevoke: {
    method: 'DELETE',
    path: '/v1/auth/passkeys',
    access: 'founder',
    response: ok,
  },
  operationsRealtime: {
    method: 'GET',
    path: `${branchPath}/operations-realtime`,
    access: 'service',
    response: z.strictObject({
      project: z.string().regex(/^[a-z0-9]{20}$/),
      publicKey: z.string().min(16).max(2048),
      topic: z
        .string()
        .regex(/^dineflow:operations:[0-9a-f-]{36}:[0-9a-f-]{36}$/),
      accessToken: z.string().min(32).max(4096),
      expiresAt: z.iso.datetime(),
    }),
  },
} as const satisfies Record<string, Endpoint>;

export type Phase1Operation = keyof typeof phase1Endpoints;
export const phase1Implemented: readonly Phase1Operation[] = [
  'capabilities',
  'login',
  'enrollMfa',
  'verifyMfa',
  'acceptInvite',
  'issueRecovery',
  'recover',
  'authSession',
  'logout',
  'onboard',
  'getRestaurant',
  'updateRestaurant',
  'restaurantPolicy',
  'listBranches',
  'createBranch',
  'updateBranch',
  'listStaff',
  'inviteStaff',
  'updateStaff',
  'createCategory',
  'updateCategory',
  'deleteCategory',
  'listMenu',
  'createItem',
  'updateItem',
  'deleteItem',
  'uploadMedia',
  'listTables',
  'createTable',
  'updateTable',
  'getQr',
  'rotateQr',
  'revokeQr',
  'openDining',
  'closeDining',
  'themeRegistry',
  'themeDraft',
  'publishTheme',
  'themeAssignments',
  'assignTheme',
  'publicMenu',
  'joinDining',
  'guestSession',
  'publicMedia',
];

export function phase1JsonSchema(value: z.ZodType) {
  const json = z.toJSONSchema(value, { io: 'input' });
  delete json.$schema;
  return json;
}
