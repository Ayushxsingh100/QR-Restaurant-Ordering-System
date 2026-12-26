import { z } from 'zod';

const id = z.uuid();
const stamp = z.iso.datetime();
const ref = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9._:@/-]+$/);
const ok = z.strictObject({ ok: z.literal(true) });
export const automationSettings = z.strictObject({
  kitchenMinutes: z.int().min(0).max(180),
  serviceMinutes: z.int().min(0).max(180),
  retentionDays: z.int().min(1).max(30),
  whatsapp: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/)
    .nullable(),
  message: z.string().trim().max(240),
  displayEnabled: z.boolean(),
  featured: z.array(id).max(12),
  recommendations: z.array(z.strictObject({ item: id, addOn: id })).max(24),
});
export const automationDefaults: z.input<typeof automationSettings> = {
  kitchenMinutes: 20,
  serviceMinutes: 10,
  retentionDays: 7,
  whatsapp: null,
  message: '',
  displayEnabled: false,
  featured: [],
  recommendations: [],
};
const contact = automationSettings.pick({ whatsapp: true, message: true });
const suggestions = automationSettings.pick({
  featured: true,
  recommendations: true,
});
export const notificationKind = z.enum([
  'new_order',
  'kitchen_ready',
  'order_update',
  'service_request',
  'kitchen_overdue',
  'service_overdue',
]);
const noticeId = z
  .string()
  .regex(/^(order|service|kitchen):[a-z0-9:-]{10,85}$/);
const notice = z.strictObject({
  id: noticeId,
  kind: notificationKind,
  reference: id,
  status: z.string().max(25),
  createdAt: stamp,
  read: z.boolean(),
});
const feed = z.strictObject({
  items: z.array(notice).max(40),
  muted: z.array(notificationKind).max(6),
});
const receipt = z.strictObject({ id: noticeId });
export const pushSubscription = z.strictObject({
  endpoint: z.url().max(2048),
  keys: z.strictObject({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
export const providerSetup = z.strictObject({
  organizationRef: ref,
  branchRef: ref,
  secretAlias: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/),
  enabled: z.boolean(),
});
const capability = z.enum([
  'authentication',
  'discovery',
  'catalogue',
  'pricing',
  'variants',
  'modifiers',
  'tables',
  'quotes',
  'submission',
  'native_kot',
  'request_status',
  'cancellation',
  'invoice',
  'settlement',
  'event_polling',
  'webhooks',
  'founder_control',
]);
const message = z.strictObject({
  id,
  operation: z.string().max(80),
  delivery: z.string().max(40),
  providerState: z
    .enum([
      'pending',
      'accepted',
      'rejected',
      'unavailable',
      'reconciliation_required',
    ])
    .nullable(),
  attempts: z.int().nonnegative(),
  updatedAt: stamp,
});
export const technicalAlertKind = z.enum([
  'application_errors',
  'database_health',
  'database_capacity',
  'integration_failure',
  'sync_failure',
]);
const provider = z.strictObject({
  mode: z.enum(['standalone', 'smartdukaan']),
  configuration: providerSetup
    .omit({ secretAlias: true })
    .extend({ credentialReferenceConfigured: z.boolean() })
    .nullable(),
  checkedAt: stamp.nullable(),
  health: z.enum(['not_configured', 'disabled', 'unverified']),
  capabilities: z.array(
    z.strictObject({ capability, status: z.literal('unverified') }),
  ),
  lastSync: stamp.nullable(),
  operations: z.array(message).max(25),
});
export const providerCapabilities = capability.options;
const branch = '/v1/restaurants/{restaurantId}/branches/{branchId}/automation';
const founder =
  '/v1/founder/restaurants/{restaurantId}/branches/{branchId}/integration';
export const automationEndpoints = {
  branchAutomation: {
    method: 'GET',
    path: branch,
    access: 'owner',
    response: z.strictObject({
      settings: automationSettings,
      displayUrl: z.url().nullable(),
    }),
  },
  saveAutomation: {
    method: 'PUT',
    path: branch,
    access: 'owner',
    body: automationSettings,
    response: ok,
  },
  publicAutomation: {
    method: 'POST',
    path: '/v1/public/automation',
    access: 'public',
    body: z.strictObject({ qrToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
    response: contact.extend({
      suggestions,
      displayUrl: z.url().nullable(),
      popular: z.array(id).max(8),
    }),
  },
  digitalMenu: {
    method: 'GET',
    path: '/v1/public/displays/{displayId}',
    access: 'public',
    response: z.strictObject({
      restaurant: z.string(),
      branch: z.string(),
      currency: z.string(),
      language: z.string(),
      items: z
        .array(
          z.strictObject({
            id,
            category: z.string(),
            name: z.string(),
            priceMinor: z.int().nonnegative(),
            imageUrl: z.string().nullable(),
          }),
        )
        .max(50),
      contact,
      open: z.boolean(),
      featured: z.array(id).max(12),
    }),
  },
  staffNotifications: {
    method: 'GET',
    path: branch + '/notifications',
    access: 'service',
    response: feed,
  },
  staffReadNotification: {
    method: 'PUT',
    path: branch + '/notifications/read',
    access: 'service',
    body: receipt,
    response: ok,
  },
  staffNotificationPreferences: {
    method: 'PUT',
    path: branch + '/notifications/preferences',
    access: 'service',
    body: z.strictObject({ muted: z.array(notificationKind).max(6) }),
    response: ok,
  },
  staffPushConfig: {
    method: 'GET',
    path: branch + '/push',
    access: 'service',
    response: z.strictObject({
      publicKey: z.string().nullable(),
      subscribed: z.boolean(),
    }),
  },
  saveStaffPush: {
    method: 'PUT',
    path: branch + '/push',
    access: 'service',
    body: pushSubscription,
    response: ok,
  },
  removeStaffPush: {
    method: 'DELETE',
    path: branch + '/push',
    access: 'service',
    response: ok,
  },
  guestNotifications: {
    method: 'GET',
    path: '/v1/guest/notifications',
    access: 'guest',
    response: feed,
  },
  guestReadNotification: {
    method: 'PUT',
    path: '/v1/guest/notifications/read',
    access: 'guest',
    body: receipt,
    response: ok,
  },
  guestNotificationPreferences: {
    method: 'PUT',
    path: '/v1/guest/notifications/preferences',
    access: 'guest',
    body: z.strictObject({ muted: z.array(notificationKind).max(6) }),
    response: ok,
  },
  ownerIntegration: {
    method: 'GET',
    path: branch + '/integration',
    access: 'owner',
    response: provider,
  },
  saveOwnerIntegration: {
    method: 'PUT',
    path: branch + '/integration',
    access: 'owner',
    body: providerSetup,
    response: provider,
  },
  checkOwnerIntegration: {
    method: 'POST',
    path: branch + '/integration/check',
    access: 'owner',
    response: provider,
  },
  founderIntegration: {
    method: 'GET',
    path: founder,
    access: 'founder',
    response: provider,
  },
  saveFounderIntegration: {
    method: 'PUT',
    path: founder,
    access: 'founder',
    body: providerSetup,
    response: provider,
  },
  checkFounderIntegration: {
    method: 'POST',
    path: founder + '/check',
    access: 'founder',
    response: provider,
  },
  changeOperatingMode: {
    method: 'PUT',
    path: founder + '/mode',
    access: 'founder',
    body: z.strictObject({ mode: z.enum(['standalone', 'smartdukaan']) }),
    response: ok,
  },
  founderDemo: {
    method: 'GET',
    path: '/v1/founder/automation/demo',
    access: 'founder',
    response: z.strictObject({ enabled: z.boolean() }),
  },
  saveFounderDemo: {
    method: 'PUT',
    path: '/v1/founder/automation/demo',
    access: 'founder',
    body: z.strictObject({ enabled: z.boolean() }),
    response: ok,
  },
  publicDemo: {
    method: 'GET',
    path: '/v1/public/demo',
    access: 'public',
    response: z.strictObject({ enabled: z.boolean() }),
  },
  technicalAlerts: {
    method: 'GET',
    path: '/v1/founder/automation/alerts',
    access: 'founder',
    response: z.strictObject({
      items: z
        .array(
          z.strictObject({
            kind: technicalAlertKind,
            count: z.int().positive(),
            seenAt: stamp,
            sentAt: stamp.nullable(),
          }),
        )
        .max(5),
    }),
  },
} as const;
export type AutomationOperation = keyof typeof automationEndpoints;
