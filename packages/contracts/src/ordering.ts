import { z } from 'zod';

const uuid = z.uuid();
const stamp = z.iso.datetime();
const amount = z.int().min(0);
const currency = z.string().regex(/^[A-Z]{3}$/);
const page = z.strictObject({
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
const resultPage = <T extends z.ZodType>(item: T) =>
  z.strictObject({ items: z.array(item).max(50), nextCursor: uuid.nullable() });
export const orderStatus = z.enum([
  'submitted',
  'accepted',
  'in_progress',
  'ready',
  'completed',
  'rejected',
  'cancelled',
]);
export const itemStatus = z.enum([
  'queued',
  'preparing',
  'ready',
  'served',
  'voided',
]);
export const serviceKind = z.enum(['water', 'waiter', 'bill']);
export const requestStatus = z.enum([
  'requested',
  'acknowledged',
  'fulfilled',
  'cancelled',
]);
const reason = z.string().trim().min(1).max(240);
const instructions = z.string().trim().max(240);
const version = z.int().min(1);
const line = z.strictObject({
  itemId: uuid,
  variantId: uuid.nullable(),
  optionIds: z.array(uuid).max(96),
  quantity: z.int().min(1).max(20),
  instructions,
});
const cart = z.array(line).min(1).max(30);
const linePrice = z.strictObject({
  name: z.string(),
  quantity: z.int().positive(),
  unitMinor: amount,
  lineMinor: amount,
  choices: z.array(z.string()),
  instructions,
});
const quote = z.strictObject({
  currency,
  totalMinor: amount,
  revision: z.int().nonnegative(),
  lines: z.array(linePrice),
});
export const orderView = z.strictObject({
  id: uuid,
  reference: z.string(),
  status: orderStatus,
  version,
  createdAt: stamp,
  updatedAt: stamp,
  priority: z.boolean(),
  currency,
  totalMinor: amount,
  tableId: uuid,
  tableLabel: z.string(),
  lines: z.array(
    linePrice.extend({
      id: uuid,
      station: z.string(),
      status: itemStatus,
      updatedAt: stamp,
      // Present only when the client sends `X-DineFlow-Media: 1`.
      imageUrl: z.url().nullable().optional(),
    }),
  ),
});
export const serviceView = z.strictObject({
  id: uuid,
  tableId: uuid,
  tableLabel: z.string(),
  kind: serviceKind,
  status: requestStatus,
  createdAt: stamp,
  updatedAt: stamp,
});
const tableState = z.strictObject({
  id: uuid,
  label: z.string(),
  active: z.boolean(),
  available: z.boolean(),
  seats: z.int().positive(),
  session: z
    .strictObject({
      id: uuid,
      expiresAt: stamp,
      orderCount: z.int().nonnegative(),
      unfinished: z.int().nonnegative(),
      orderedMinor: amount,
      currency,
    })
    .nullable(),
});
const branch = '/v1/restaurants/{restaurantId}/branches/{branchId}';
const guest = '/v1/public/guests';
export const orderingEndpoints = {
  orderQuote: {
    method: 'POST',
    path: guest + '/order-quote',
    access: 'guest',
    body: z.strictObject({ lines: cart }),
    response: quote,
  },
  orderSubmission: {
    method: 'POST',
    path: guest + '/orders',
    access: 'guest',
    body: z.strictObject({
      lines: cart,
      revision: z.int().nonnegative(),
      expectedTotalMinor: amount,
    }),
    response: orderView,
    code: 201,
  },
  guestOrders: {
    method: 'GET',
    path: guest + '/orders',
    access: 'guest',
    query: page,
    response: resultPage(orderView),
  },
  guestService: {
    method: 'GET',
    path: guest + '/service-requests',
    access: 'guest',
    response: z.strictObject({ items: z.array(serviceView).max(30) }),
  },
  requestService: {
    method: 'POST',
    path: guest + '/service-requests',
    access: 'guest',
    body: z.strictObject({ kind: serviceKind }),
    response: serviceView,
  },
  submitFeedback: {
    method: 'POST',
    path: guest + '/feedback',
    access: 'guest',
    body: z.strictObject({
      rating: z.int().min(1).max(5),
      comment: z.string().trim().max(1000),
    }),
    response: z.strictObject({ ok: z.literal(true) }),
  },
  staffOrders: {
    method: 'GET',
    path: branch + '/orders',
    access: 'service',
    query: page.extend({
      status: orderStatus.optional(),
      tableId: uuid.optional(),
      from: stamp.optional(),
      until: stamp.optional(),
      view: z.enum(['active', 'history']).default('active'),
      station: z.string().trim().min(1).max(100).optional(),
    }),
    response: resultPage(orderView),
  },
  orderAction: {
    method: 'POST',
    path: branch + '/orders/{orderId}/action',
    access: 'service',
    body: z.strictObject({
      action: z.enum(['accept', 'reject', 'cancel', 'serve', 'priority']),
      version,
      reason: reason.optional(),
    }),
    response: orderView,
  },
  kitchenTicketProcessing: {
    method: 'POST',
    path: branch + '/orders/{orderId}/items/{orderItemId}/action',
    access: 'service',
    body: z.strictObject({
      action: z.enum(['prepare', 'ready', 'serve']),
      version,
    }),
    response: orderView,
  },
  kitchenUndo: {
    method: 'POST',
    path: branch + '/orders/{orderId}/kitchen-undo',
    access: 'service',
    body: z.strictObject({
      version,
      operations: z.array(z.uuid()).min(1).max(60),
    }),
    response: orderView,
  },
  roomTables: {
    method: 'GET',
    path: branch + '/operations/tables',
    access: 'service',
    query: page,
    response: resultPage(tableState),
  },
  roomSummary: {
    method: 'GET',
    path: branch + '/operations/summary',
    access: 'service',
    response: z.strictObject({
      role: z.enum(['owner', 'manager', 'kitchen', 'waiter']),
      activeTables: z.int().nonnegative(),
      incomingOrders: z.int().nonnegative(),
      readyOrders: z.int().nonnegative(),
      ordersToday: z.int().nonnegative(),
      averagePreparationSeconds: z.int().nonnegative().nullable(),
    }),
  },
  staffService: {
    method: 'GET',
    path: branch + '/service-requests',
    access: 'service',
    query: page,
    response: resultPage(serviceView),
  },
  serviceAction: {
    method: 'POST',
    path: branch + '/service-requests/{requestId}/action',
    access: 'service',
    body: z.strictObject({ action: z.enum(['acknowledge', 'complete']) }),
    response: serviceView,
  },
  closeDiningException: {
    method: 'POST',
    path: branch + '/sessions/{sessionId}/close-exception',
    access: 'management',
    body: z.strictObject({ reason }),
    response: z.strictObject({
      id: uuid,
      status: z.literal('closed'),
      expiresAt: stamp,
      pinRequired: z.boolean(),
    }),
  },
  setItemStation: {
    method: 'PUT',
    path: branch + '/menu/items/{itemId}/station',
    access: 'management',
    body: z.strictObject({
      station: z.string().trim().min(1).max(60).nullable(),
    }),
    response: z.strictObject({ station: z.string().nullable() }),
  },
} as const;
export type OrderingOperation = keyof typeof orderingEndpoints;
