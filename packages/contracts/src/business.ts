import { z } from 'zod';

const id = z.uuid();
const stamp = z.iso.datetime();
const day = z.iso.date();
const name = z.string().trim().min(1).max(100);
const short = z.string().trim().max(240);
const quantity = z.int().nonnegative();
const money = z.int().nonnegative();
const currency = z.string().regex(/^[A-Z]{3}$/);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const limit = z.int().min(1).max(10000).nullable();
const themeId = z.string().regex(/^[a-z][a-z0-9-]{1,63}$/);
const version = z.string().regex(/^[1-9]\d{0,8}$/);
const themeKey = z.strictObject({ themeId, version });
const page = z.strictObject({
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
const paged = <T extends z.ZodType>(record: T) =>
  z.strictObject({ items: z.array(record).max(50), nextCursor: id.nullable() });
const ok = z.strictObject({ ok: z.literal(true) });
export const businessFeature = z.enum([
  'orders',
  'analytics',
  'feedback',
  'menu',
  'qr',
  'guest',
]);
export const businessPolicy = z.strictObject({
  maxBranches: limit,
  maxTables: limit,
  maxStaff: limit,
  maxUploadMiB: limit,
  features: z.array(businessFeature).max(6),
  permittedThemes: z.array(themeId).max(100).nullable(),
  validUntil: stamp.nullable(),
  graceHours: z.int().min(0).max(720),
  delegateThemes: z.boolean(),
  hidePlatformAllowed: z.boolean(),
});
export const policyDefaults = z
  .strictObject({})
  .transform(() => ({
    maxBranches: null,
    maxTables: null,
    maxStaff: null,
    maxUploadMiB: null,
    features: businessFeature.options,
    permittedThemes: null,
    validUntil: null,
    graceHours: 0,
    delegateThemes: false,
    hidePlatformAllowed: false,
  }))
  .parse({});
// Optional so configurations saved by earlier releases remain valid.
export const workspaceTemplate = z.enum(['classic', 'street-market']);
export const workspaceAppearance = z.strictObject({
  template: workspaceTemplate.optional(),
  accent: color,
  font: z.enum(['system', 'manrope', 'newsreader']),
  scheme: z.enum(['light', 'dark', 'system']),
  density: z.enum(['comfortable', 'compact']),
  navigation: z.enum(['inline', 'sidebar']),
});
export const workspaceDefaults = {
  accent: '#24483b',
  font: 'manrope',
  scheme: 'light',
  density: 'comfortable',
  navigation: 'inline',
} as const;
const secureLink = z
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  })
  .nullable();
const localized = z.strictObject({ en: short, hi: short });
export const whiteLabel = z.strictObject({
  welcome: localized,
  banner: localized,
  bannerMediaId: id.nullable(),
  instagram: secureLink,
  facebook: secureLink,
  review: secureLink,
  hidePlatform: z.boolean(),
  menuAccent: color.nullable().default(null),
  menuFont: z
    .enum(['theme', 'manrope', 'newsreader', 'barlow', 'system'])
    .default('theme'),
});
export const whiteLabelDefaults = {
  welcome: { en: '', hi: '' },
  banner: { en: '', hi: '' },
  bannerMediaId: null,
  instagram: null,
  facebook: null,
  review: null,
  hidePlatform: false,
  menuAccent: null,
  menuFont: 'theme',
} as const;
export const customerSection = z.enum([
  'welcome',
  'banner',
  'categories',
  'filters',
  'menu',
  'cart',
]);
export const visualThemeConfig = z.strictObject({
  schemaVersion: z.literal(1),
  sections: z
    .array(customerSection)
    .min(2)
    .max(6)
    .refine(
      (items) =>
        new Set(items).size === items.length &&
        items.includes('menu') &&
        items.includes('cart'),
      'Menu and cart are required and each section can occur once',
    ),
  header: z.enum(['minimal', 'centered', 'split']),
  navigation: z.enum(['none', 'menu', 'full']),
  hero: z.enum(['split', 'cover', 'editorial']),
  categories: z.enum(['rail', 'chips', 'stack']),
  cards: z.enum(['grid', 'list', 'compact']),
  detail: z.enum(['expanded', 'disclosure']),
  cart: z.enum(['inline', 'docked', 'summary']),
  checkout: z.enum(['stacked', 'review']),
  font: z.enum(['manrope', 'newsreader', 'barlow', 'system']),
  spacing: z.enum(['compact', 'balanced', 'airy']),
  border: z.enum(['none', 'soft', 'round']),
  shadow: z.enum(['none', 'subtle', 'raised']),
  scheme: z.enum(['light', 'dark']),
  background: z.enum(['plain', 'brand-image']),
  tokens: z.strictObject({ surface: color, foreground: color, accent: color }),
});
export const defaultVisualTheme = {
  schemaVersion: 1,
  sections: ['welcome', 'banner', 'categories', 'filters', 'menu', 'cart'],
  header: 'split',
  navigation: 'full',
  hero: 'split',
  categories: 'chips',
  cards: 'grid',
  detail: 'disclosure',
  cart: 'inline',
  checkout: 'review',
  font: 'manrope',
  spacing: 'balanced',
  border: 'soft',
  shadow: 'subtle',
  scheme: 'light',
  background: 'plain',
  tokens: { surface: '#fffefa', foreground: '#222d26', accent: '#24483b' },
} satisfies z.input<typeof visualThemeConfig>;
const visualRelease = themeKey.extend({
  name,
  status: z.enum(['draft', 'published', 'withdrawn']),
  base: themeKey,
  exclusiveRestaurantId: id.nullable(),
  config: visualThemeConfig,
  createdAt: stamp,
});
const visualWrite = z.strictObject({
  themeId: themeId.optional(),
  name,
  base: themeKey,
  exclusiveRestaurantId: id.nullable(),
  config: visualThemeConfig,
});
const dateRange = z.strictObject({ from: day, to: day });
const categoryWindows = z
  .array(
    z
      .strictObject({
        day: z.int().min(0).max(6),
        opens: z.iso.time({ precision: -1 }),
        closes: z.iso.time({ precision: -1 }),
      })
      .refine(
        (window) => window.opens < window.closes,
        'Close time must follow open time',
      ),
  )
  .max(21);
const operationalReport = z.strictObject({
  currency,
  orders: quantity,
  orderedMinor: money,
  averageOrderMinor: money,
  completed: quantity,
  cancelled: quantity,
  rejected: quantity,
  pending: quantity,
  activeTables: quantity,
  averagePrepSeconds: quantity.nullable(),
  tables: z
    .array(
      z.strictObject({
        label: name,
        sessions: quantity,
        occupiedMinutes: quantity,
      }),
    )
    .max(30),
  days: z
    .array(z.strictObject({ date: day, orders: quantity, orderedMinor: money }))
    .max(366),
  hours: z.array(z.strictObject({ hour: quantity, orders: quantity })).max(24),
  items: z
    .array(
      z.strictObject({
        label: name,
        quantity,
        orderedMinor: money,
        // Present only when the client sends `X-DineFlow-Media: 1`.
        imageUrl: z.url().nullable().optional(),
      }),
    )
    .max(20),
  categories: z
    .array(z.strictObject({ label: name, quantity, orderedMinor: money }))
    .max(20),
  stations: z
    .array(
      z.strictObject({
        label: name,
        items: quantity,
        averageSeconds: quantity.nullable(),
      }),
    )
    .max(30),
  service: z.strictObject({
    requests: quantity,
    averageResponseSeconds: quantity.nullable(),
  }),
  feedback: z.strictObject({ count: quantity, average: z.number().nullable() }),
});
const feedback = z.strictObject({
  id,
  table: name,
  rating: z.int().min(1).max(5),
  comment: z.string().nullable(),
  createdAt: stamp,
  reviewed: z.boolean(),
  note: short,
});
const tenant = z.strictObject({
  id,
  name,
  slug: z.string(),
  mode: z.enum(['standalone', 'smartdukaan']),
  status: z.enum(['active', 'suspended']),
  customization: z.enum(['founder-only', 'branding']),
  archived: z.boolean(),
  branches: quantity,
});
const branchInfo = z.strictObject({ id, name, active: z.boolean() });
const usage = z.strictObject({
  branches: quantity,
  tables: quantity,
  staff: quantity,
  uploadBytes: quantity,
});
const settings = z.strictObject({
  name,
  defaultTheme: themeKey.nullable(),
  appearance: workspaceAppearance,
  warningThresholds: z
    .array(z.enum(['50', '70', '85', '95']))
    .min(1)
    .max(4),
});
export const platformDefaults = {
  name: 'DineFlow QR',
  defaultTheme: null,
  appearance: workspaceDefaults,
  warningThresholds: ['50', '70', '85', '95'],
} as const;
const auditEntry = z.strictObject({
  id,
  at: stamp,
  actor: z.string().nullable(),
  action: z.string(),
  target: z.string().nullable(),
});
const grant = z.strictObject({
  id,
  branchId: id,
  branch: name,
  reason: short,
  createdAt: stamp,
  expiresAt: stamp,
  revokedAt: stamp.nullable(),
});
const wall = '/v1/business';
const restaurant = '/v1/restaurants/{restaurantId}';
const branch = restaurant + '/branches/{branchId}';
const founder = wall + '/founder';
const studio = wall + '/studio';
const feedbackQuery = page.extend({
  review: z.enum(['all', 'pending', 'reviewed']).default('all'),
});
const kitchenStations = z.strictObject({
  names: z
    .array(z.string().trim().min(1).max(60))
    .max(40)
    .refine(
      (names) =>
        new Set(names.map((name) => name.toLowerCase())).size === names.length,
      'Kitchen station names must be unique',
    ),
});
export const businessEndpoints = {
  listKitchenStations: {
    method: 'GET',
    path: branch + '/business/kitchen-stations',
    access: 'management',
    response: kitchenStations,
  },
  setKitchenStations: {
    method: 'PUT',
    path: branch + '/business/kitchen-stations',
    access: 'management',
    body: kitchenStations,
    response: kitchenStations,
  },
  businessSummary: {
    method: 'GET',
    path: branch + '/business/summary',
    access: 'management',
    response: operationalReport,
  },
  businessAnalytics: {
    method: 'GET',
    path: branch + '/business/analytics',
    access: 'management',
    query: dateRange,
    response: operationalReport,
  },
  branchComparison: {
    method: 'GET',
    path: branch + '/business/comparison',
    access: 'owner',
    query: dateRange,
    response: z.strictObject({
      items: z
        .array(
          z.strictObject({
            id,
            name,
            orders: quantity,
            orderedMinor: money,
            currency,
          }),
        )
        .max(50),
    }),
  },
  operationalExport: {
    method: 'GET',
    path: branch + '/business/export',
    access: 'management',
    query: dateRange,
    response: z.strictObject({ csv: z.string(), truncated: z.boolean() }),
  },
  businessFeedback: {
    method: 'GET',
    path: branch + '/business/feedback',
    access: 'management',
    query: feedbackQuery,
    response: paged(feedback),
  },
  reviewFeedback: {
    method: 'PUT',
    path: branch + '/business/feedback/{feedbackId}',
    access: 'management',
    body: z.strictObject({ note: short, reviewed: z.boolean() }),
    response: ok,
  },
  floorLayout: {
    method: 'PATCH',
    path: branch + '/business/floor',
    access: 'management',
    body: z.strictObject({
      id,
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
    }),
    response: ok,
  },
  bulkQr: {
    method: 'POST',
    path: branch + '/business/qr',
    access: 'management',
    body: z.strictObject({ ids: z.array(id).min(1).max(25) }),
    response: z.strictObject({
      cards: z
        .array(z.strictObject({ id, label: name, url: z.url().nullable() }))
        .max(25),
    }),
  },
  menuBatch: {
    method: 'PATCH',
    path: branch + '/business/menu',
    access: 'management',
    body: z.strictObject({
      kind: z.enum(['category', 'item']),
      changes: z
        .array(
          z.strictObject({
            id,
            order: z.int().min(0).max(10000).optional(),
            available: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(200),
    }),
    response: ok,
  },
  categorySchedule: {
    method: 'GET',
    path: branch + '/business/categories/{categoryId}/schedule',
    access: 'management',
    response: z.strictObject({ windows: categoryWindows }),
  },
  updateCategorySchedule: {
    method: 'PUT',
    path: branch + '/business/categories/{categoryId}/schedule',
    access: 'management',
    body: z.strictObject({ windows: categoryWindows }),
    response: ok,
  },
  appearanceSettings: {
    method: 'GET',
    path: branch + '/business/appearance',
    access: 'service',
    response: z.strictObject({ appearance: workspaceAppearance }),
  },
  restaurantBrand: {
    method: 'GET',
    path: branch + '/business/brand',
    access: 'owner',
    response: z.strictObject({
      appearance: workspaceAppearance,
      branding: whiteLabel,
      editable: z.boolean(),
      hideAllowed: z.boolean(),
      themes: z.array(themeKey.extend({ name })).max(200),
      assignment: themeKey.nullable(),
      revision: quantity,
    }),
  },
  updateRestaurantBrand: {
    method: 'PUT',
    path: branch + '/business/brand',
    access: 'owner',
    body: z.strictObject({
      appearance: workspaceAppearance,
      branding: whiteLabel.optional(),
    }),
    response: ok,
  },
  selectRestaurantTheme: {
    method: 'PUT',
    path: branch + '/business/theme',
    access: 'owner',
    body: themeKey.extend({ revision: quantity }),
    response: ok,
  },
  supportGrants: {
    method: 'GET',
    path: branch + '/business/support',
    access: 'owner',
    response: z.strictObject({ items: z.array(grant).max(30) }),
  },
  grantSupport: {
    method: 'POST',
    path: branch + '/business/support',
    access: 'owner',
    body: z.strictObject({
      reason: z.string().trim().min(4).max(240),
      minutes: z.int().min(5).max(120),
    }),
    response: grant,
  },
  revokeSupport: {
    method: 'DELETE',
    path: branch + '/business/support/{grantId}',
    access: 'owner',
    response: ok,
  },
  founderDirectory: {
    method: 'GET',
    path: founder + '/restaurants',
    access: 'founder',
    query: page.extend({
      search: z.string().trim().max(100).optional(),
      status: z.enum(['active', 'suspended', 'archived']).optional(),
    }),
    response: paged(tenant),
  },
  founderDashboard: {
    method: 'GET',
    path: founder + '/dashboard',
    access: 'founder',
    response: z.strictObject({
      restaurants: quantity,
      active: quantity,
      archived: quantity,
      branches: quantity,
      release: z.string(),
      database: z.literal('reachable'),
      uptimeSeconds: quantity,
      databaseBytes: quantity.nullable(),
      databasePercent: quantity.nullable().optional(),
      storagePercent: quantity.nullable().optional(),
      capacityWarning: z.enum(['50', '70', '85', '95']).nullable().optional(),
      backup: z
        .strictObject({
          state: z.enum(['ok', 'failed', 'stale', 'unknown']),
          observedAt: stamp.nullable(),
        })
        .optional(),
      platform: settings,
    }),
  },
  founderTenant: {
    method: 'GET',
    path: founder + '/restaurants/{restaurantId}',
    access: 'founder',
    response: z.strictObject({
      tenant,
      policy: businessPolicy,
      usage,
      branches: z.array(branchInfo).max(50),
      grants: z.array(grant).max(30),
    }),
  },
  founderBranches: {
    method: 'GET',
    path: founder + '/restaurants/{restaurantId}/branches',
    access: 'founder',
    query: page,
    response: paged(branchInfo),
  },
  putBusinessPolicy: {
    method: 'PUT',
    path: founder + '/restaurants/{restaurantId}/entitlements',
    access: 'founder',
    body: businessPolicy,
    response: businessPolicy,
  },
  setTenantArchive: {
    method: 'POST',
    path: founder + '/restaurants/{restaurantId}/archive',
    access: 'founder',
    body: z.strictObject({
      slug: z.string().min(2).max(63),
      reason: z.string().trim().min(4).max(240),
      archived: z.boolean(),
    }),
    response: ok,
  },
  provisionOwner: {
    method: 'POST',
    path: founder + '/restaurants/{restaurantId}/branches/{branchId}/owners',
    access: 'founder',
    body: z.strictObject({
      name,
      email: z
        .email()
        .max(254)
        .transform((value) => value.toLowerCase()),
    }),
    response: z.strictObject({
      invitationToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      expiresAt: stamp,
    }),
  },
  branchOwners: {
    method: 'GET',
    path: founder + '/restaurants/{restaurantId}/branches/{branchId}/owners',
    access: 'founder',
    query: page,
    response: paged(
      z.strictObject({ id, name, email: z.string(), active: z.boolean() }),
    ),
  },
  branchOwnerAccess: {
    method: 'PUT',
    path:
      founder +
      '/restaurants/{restaurantId}/branches/{branchId}/owners/{staffId}',
    access: 'founder',
    body: z.strictObject({ active: z.boolean() }),
    response: ok,
  },
  founderAudit: {
    method: 'GET',
    path: founder + '/audit',
    access: 'founder',
    query: page.extend({
      search: z.string().trim().max(100).optional(),
      restaurantId: id.optional(),
    }),
    response: paged(auditEntry),
  },
  founderSupport: {
    method: 'POST',
    path:
      founder +
      '/restaurants/{restaurantId}/branches/{branchId}/support/{grantId}',
    access: 'founder',
    body: dateRange,
    response: operationalReport,
  },
  platformSettings: {
    method: 'PUT',
    path: founder + '/settings',
    access: 'founder',
    body: settings,
    response: settings,
  },
  visualLibrary: {
    method: 'GET',
    path: studio + '/library',
    access: 'founder',
    query: z.strictObject({
      cursor: themeId.optional(),
      limit: z.coerce.number().int().min(1).max(50).default(25),
    }),
    response: z.strictObject({
      items: z.array(visualRelease).max(50),
      nextCursor: themeId.nullable(),
      compiled: z.array(themeKey).max(200),
    }),
  },
  visualHistory: {
    method: 'GET',
    path: studio + '/history',
    access: 'founder',
    query: z.strictObject({ themeId, cursor: version.optional() }),
    response: z.strictObject({
      items: z.array(visualRelease).max(25),
      nextCursor: version.nullable(),
    }),
  },
  saveVisualDraft: {
    method: 'POST',
    path: studio + '/draft',
    access: 'founder',
    body: visualWrite,
    response: visualRelease,
  },
  releaseVisual: {
    method: 'POST',
    path: studio + '/release',
    access: 'founder',
    body: themeKey.extend({ action: z.enum(['publish', 'archive']) }),
    response: visualRelease,
  },
  clearThemeAssignment: {
    method: 'POST',
    path: founder + '/restaurants/{restaurantId}/clear-theme',
    access: 'founder',
    body: z.strictObject({ branchId: id.nullable(), revision: quantity }),
    response: ok,
  },
  publicPresentation: {
    method: 'POST',
    path: wall + '/public/presentation',
    access: 'public',
    body: z.strictObject({ qrToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
    response: z.strictObject({
      theme: visualThemeConfig.nullable(),
      branding: whiteLabel,
      bannerUrl: z.url().nullable(),
      contactEmail: z.string().nullable(),
      contactPhone: z.string().nullable(),
      platformName: name,
    }),
  },
} as const;
export type BusinessOperation = keyof typeof businessEndpoints;
