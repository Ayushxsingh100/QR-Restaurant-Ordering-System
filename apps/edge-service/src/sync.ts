import {
  orderView,
  orderingEndpoints,
  phase1Endpoints,
  phaseErrorSchema,
} from '../../../packages/contracts/src/index.ts';
import type { EdgeStore } from './store.ts';

export function edgeUpstream(value: string) {
  const url = URL.parse(value);
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      ))
  )
    throw new Error('The edge upstream requires HTTPS or a loopback API');
  return url;
}

export class EdgeSync {
  private running = false;
  private staffToken: string | undefined;
  private readonly branch: string;
  private readonly store: EdgeStore;
  private readonly origin: URL;
  private readonly staff: {
    token?: string | undefined;
    email?: string | undefined;
    password?: string | undefined;
  };
  private readonly transport: typeof fetch;
  constructor(
    store: EdgeStore,
    origin: URL,
    staff: {
      token?: string | undefined;
      email?: string | undefined;
      password?: string | undefined;
    },
    transport: typeof fetch = fetch,
  ) {
    this.store = store;
    this.origin = origin;
    this.staff = staff;
    this.transport = transport;
    const { restaurantId, branchId } = store.scope;
    this.branch = '/v1/restaurants/' + restaurantId + '/branches/' + branchId;
  }
  private async request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.staffToken)
      headers.set('Authorization', 'Bearer ' + this.staffToken);
    if (init.body) headers.set('Content-Type', 'application/json');
    return this.transport(new URL(path, this.origin), {
      ...init,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  }
  private async authenticate() {
    if (this.staffToken) return;
    if (this.staff.token) {
      this.staffToken = this.staff.token;
      return;
    }
    if (!this.staff.email || !this.staff.password)
      throw new Error('Scoped staff sign-in is required');
    const response = await this.request('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: this.staff.email,
        password: this.staff.password,
      }),
    });
    if (!response.ok) throw new Error('Scoped staff sign-in has failed');
    const identity = phase1Endpoints.login.response.parse(
      await response.json(),
    );
    if (identity.status !== 'authenticated')
      throw new Error('Use a venue staff identity for the edge service');
    this.staffToken = identity.accessToken;
  }
  async tick() {
    if (this.running) return false;
    this.running = true;
    try {
      const caps = await this.request('/v1/capabilities');
      if (!caps.ok) throw new Error('Upstream capabilities unavailable');
      const capability = phase1Endpoints.capabilities.response.parse(
        await caps.json(),
      );
      if (capability.capabilities.kitchenOperationReplay !== 'implemented')
        throw new Error('Upstream does not support safe kitchen replay');
      await this.authenticate();
      for (let index = 0; index < 12; index++) {
        const job = this.store.due();
        if (!job) break;
        const response = await this.request(
          this.branch +
            '/orders/' +
            job.orderId +
            '/items/' +
            job.itemId +
            '/action',
          {
            method: 'POST',
            headers: { 'Idempotency-Key': job.id },
            body: JSON.stringify({ action: job.action, version: job.version }),
          },
        );
        if (response.ok) {
          this.store.confirm(job.id, orderView.parse(await response.json()));
          continue;
        }
        if (response.status === 409 || response.status === 404) {
          const error = phaseErrorSchema.safeParse(
            await response.json().catch(() => null),
          );
          this.store.conflict(
            job.id,
            error.success ? error.data.code : 'UPSTREAM_CONFLICT',
          );
          continue;
        }
        if (response.status === 401 || response.status === 403)
          this.staffToken = undefined;
        throw new Error(
          'Upstream did not acknowledge the queued kitchen operation',
        );
      }
      const [orders, tables, menu] = await Promise.all([
        this.request(this.branch + '/orders?limit=50'),
        this.request(this.branch + '/operations/tables?limit=50'),
        this.request(this.branch + '/menu?limit=50'),
      ]);
      if (orders.status === 401 || tables.status === 401)
        this.staffToken = undefined;
      if (!orders.ok || !tables.ok)
        throw new Error('Current staff branch access could not be verified');
      this.store.snapshot(
        orderingEndpoints.staffOrders.response.parse(await orders.json()).items,
        orderingEndpoints.roomTables.response.parse(await tables.json()),
        menu.ok
          ? phase1Endpoints.listMenu.response.parse(await menu.json())
          : undefined,
      );
      return true;
    } finally {
      this.running = false;
    }
  }
}
