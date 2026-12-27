import { randomUUID } from 'node:crypto';
import { idempotencyKeySchema } from '@dineflow/contracts';
import type {
  branch,
  inviteRequest,
  organizationProfile,
  restaurant,
} from '@dineflow/contracts';
import type { z } from 'zod';
import { authorized, parameter, scopeOf } from './request.ts';
import type { Handlers } from './request.ts';
import {
  audit,
  fail,
  identityAudit,
  one,
  paginate,
  required,
  setFlag,
  setScope,
  timestamp,
} from './runtime.ts';
import type { Runtime, Sql } from './runtime.ts';
import { digest, newSecret, seal, unseal } from './secrets.ts';
import { guardTenantStop, limitGrowth } from './business-policy.ts';

type Profile = z.output<typeof organizationProfile>;
type Restaurant = z.output<typeof restaurant>;
type Branch = z.output<typeof branch>;
type InviteInput = Omit<z.output<typeof inviteRequest>, 'role'> & {
  role: z.output<typeof inviteRequest>['role'] | 'owner';
};

const branchFields = 'branch_id AS id, name, timezone, active';

export async function readRestaurant(db: Sql): Promise<Restaurant> {
  const row = required(
    await one<{
      id: string;
      mode: Restaurant['mode'];
      status: Restaurant['status'];
      slug: string;
      name: string;
      currency: string;
      customization: Restaurant['customization'];
      profile: Partial<Profile> | null;
    }>(
      db,
      `SELECT r.restaurant_id AS id,r.mode,r.status,r.slug,r.name,r.currency,r.customization,
    s.settings -> 'profile' AS profile FROM dineflow.restaurants r
    LEFT JOIN dineflow.restaurant_settings s USING (restaurant_id)
    WHERE r.restaurant_id=dineflow.current_restaurant()`,
    ),
  );
  return {
    contactEmail: null,
    contactPhone: null,
    timezone: 'UTC',
    language: 'en-IN',
    hours: [],
    branding: { displayName: row.name, tagline: '', logoMediaId: null },
    ...row.profile,
    id: row.id,
    mode: row.mode,
    status: row.status,
    slug: row.slug,
    name: row.name,
    currency: row.currency,
    customization: row.customization,
  };
}

async function writeProfile(db: Sql, profile: Profile) {
  await db.query(
    `INSERT INTO dineflow.restaurant_settings (restaurant_id,settings)
    VALUES (dineflow.current_restaurant(), jsonb_build_object('profile',$1::jsonb))
    ON CONFLICT (restaurant_id) DO UPDATE SET settings = restaurant_settings.settings || EXCLUDED.settings, updated_at=now()`,
    [JSON.stringify(profile)],
  );
}

export async function allocateInvite(
  db: Sql,
  input: InviteInput,
  business?: boolean,
) {
  if (business) {
    const existing = await one(
      db,
      `SELECT 1 FROM dineflow.staff_profiles p JOIN dineflow.identities i ON i.identity_id::text=p.identity_subject WHERE i.email=$1`,
      [input.email],
    );
    if (!existing) await limitGrowth(db, 'maxStaff', business);
  }
  const identity = required(
    await one<{ identity_id: string; kind: string; active: boolean }>(
      db,
      `
    INSERT INTO dineflow.identities (email,kind) VALUES ($1,'staff')
    ON CONFLICT (email) DO UPDATE SET email=EXCLUDED.email RETURNING identity_id,kind,active`,
      [input.email],
    ),
  );
  if (identity.kind !== 'staff' || !identity.active)
    fail(409, 'CONFLICT', 'This identity cannot be invited');
  const staff = required(
    await one<{ staff_id: string }>(
      db,
      `
    INSERT INTO dineflow.staff_profiles (restaurant_id,identity_subject,display_name)
    VALUES (dineflow.current_restaurant(),$1,$2)
    ON CONFLICT (restaurant_id,identity_subject) DO UPDATE SET display_name=staff_profiles.display_name
    RETURNING staff_id`,
      [identity.identity_id, input.name],
    ),
  );

  const active = await one(
    db,
    `SELECT 1 FROM dineflow.staff_memberships WHERE staff_id=$1 AND disabled_at IS NULL`,
    [staff.staff_id],
  );
  if (active)
    fail(
      409,
      'CONFLICT',
      'This staff member already has an active membership for this branch',
    );

  await db.query(
    `UPDATE dineflow.staff_invitations SET consumed_at=now()
    WHERE identity_id=$1 AND restaurant_id=dineflow.current_restaurant() AND branch_id=dineflow.current_branch() AND consumed_at IS NULL`,
    [identity.identity_id],
  );
  await db.query(
    `INSERT INTO dineflow.staff_memberships (restaurant_id,branch_id,staff_id,role,disabled_at)
    VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,now())
    ON CONFLICT (restaurant_id,branch_id,staff_id,role) DO UPDATE SET disabled_at=now()`,
    [staff.staff_id, input.role],
  );

  const invitationToken = newSecret();
  const invite = required(
    await one<{ expires_at: Date }>(
      db,
      `
    INSERT INTO dineflow.staff_invitations (token_digest,identity_id,restaurant_id,branch_id,staff_id,role,expires_at)
    VALUES ($1,$2,dineflow.current_restaurant(),dineflow.current_branch(),$3,$4,now() + interval '24 hours')
    RETURNING expires_at`,
      [
        digest(invitationToken),
        identity.identity_id,
        staff.staff_id,
        input.role,
      ],
    ),
  );
  return {
    staffId: staff.staff_id,
    receipt: { invitationToken, expiresAt: timestamp(invite.expires_at) },
  };
}

async function checkLogo(db: Sql, imageId: string | null) {
  if (
    imageId &&
    !(await one(db, 'SELECT 1 FROM dineflow.media_assets WHERE media_id=$1', [
      imageId,
    ]))
  ) {
    fail(
      400,
      'INVALID_INPUT',
      'The branding image is unavailable in this restaurant',
    );
  }
}

function unwrapReceipt(
  runtime: Runtime,
  actorId: string,
  key: string,
  sealed: string,
) {
  return JSON.parse(
    unseal(runtime.key, `onboard:${actorId}:${key}`, sealed),
  ) as {
    restaurant: Restaurant;
    branch: Branch;
    ownerInvitation: { invitationToken: string; expiresAt: string };
  };
}

export const organizationHandlers: Handlers<
  | 'onboard'
  | 'getRestaurant'
  | 'updateRestaurant'
  | 'restaurantPolicy'
  | 'listBranches'
  | 'createBranch'
  | 'updateBranch'
  | 'listStaff'
  | 'inviteStaff'
  | 'updateStaff'
> = {
  onboard(ctx) {
    return authorized(ctx, async ({ actor, db }) => {
      if (ctx.runtime.standaloneOnly && ctx.body.mode !== 'standalone')
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'This deployment supports standalone restaurants',
        );
      const header = idempotencyKeySchema.safeParse(ctx.idempotencyKey);
      if (!header.success)
        fail(
          400,
          'INVALID_INPUT',
          'A valid Idempotency-Key header is required',
        );
      const key = header.data;
      const fingerprint = digest(JSON.stringify(ctx.body));
      await db.query(
        `INSERT INTO dineflow.onboarding_receipts (actor_id,request_key,request_digest) VALUES ($1,$2,$3)
                      ON CONFLICT DO NOTHING`,
        [actor.id, key, fingerprint],
      );
      const receipt = required(
        await one<{ request_digest: string; sealed_receipt: string | null }>(
          db,
          'SELECT request_digest,sealed_receipt FROM dineflow.onboarding_receipts WHERE actor_id=$1 AND request_key=$2 FOR UPDATE',
          [actor.id, key],
        ),
      );
      if (receipt.request_digest !== fingerprint)
        fail(
          409,
          'CONFLICT',
          'That idempotency key already has a different request',
        );
      if (receipt.sealed_receipt)
        return unwrapReceipt(
          ctx.runtime,
          actor.id,
          key,
          receipt.sealed_receipt,
        );

      const scope = { restaurantId: randomUUID(), branchId: randomUUID() };
      const { profile, mode, branch, owner } = ctx.body;
      await setScope(db, scope);
      if (profile.branding.logoMediaId !== null)
        fail(400, 'INVALID_INPUT', 'Upload branding media after onboarding');
      await db.query(
        'INSERT INTO dineflow.restaurants (restaurant_id,mode,name,slug,currency) VALUES ($1,$2,$3,$4,$5)',
        [
          scope.restaurantId,
          mode,
          profile.name,
          profile.slug,
          profile.currency,
        ],
      );
      const createdBranch = required(
        await one<Branch>(
          db,
          `INSERT INTO dineflow.branches (restaurant_id,branch_id,name,timezone,active)
        VALUES ($1,$2,$3,$4,$5) RETURNING ${branchFields}`,
          [
            scope.restaurantId,
            scope.branchId,
            branch.name,
            branch.timezone,
            branch.active,
          ],
        ),
      );
      await writeProfile(db, profile);
      await db.query(
        `INSERT INTO dineflow.operational_entitlements (restaurant_id,feature,enabled,source)
        SELECT dineflow.current_restaurant(), feature, $1, 'phase-1-onboarding'
        FROM unnest(ARRAY['standalone-menu','table-qr','guest-sessions']) feature`,
        [mode === 'standalone'],
      );
      if (!ctx.runtime.business)
        await db.query(`INSERT INTO dineflow.restaurant_theme_assignments (restaurant_id,theme_id,version,configuration,assignment_revision)
        SELECT dineflow.current_restaurant(),theme_id,version,configuration,1
        FROM dineflow.theme_versions WHERE theme_id='standard' AND version=1 AND status='published'`);
      const { receipt: ownerInvitation } = await allocateInvite(db, {
        ...owner,
        role: 'owner',
      });
      await audit(db, actor, 'restaurant.onboarded', scope.restaurantId);
      const result = {
        restaurant: await readRestaurant(db),
        branch: createdBranch,
        ownerInvitation,
      };
      await db.query(
        'UPDATE dineflow.onboarding_receipts SET sealed_receipt=$3 WHERE actor_id=$1 AND request_key=$2',
        [
          actor.id,
          key,
          seal(
            ctx.runtime.key,
            `onboard:${actor.id}:${key}`,
            JSON.stringify(result),
          ),
        ],
      );
      return result;
    });
  },

  getRestaurant(ctx) {
    return authorized(ctx, ({ db }) => readRestaurant(db));
  },

  updateRestaurant(ctx) {
    return authorized(ctx, async ({ db, actor, scope }) => {
      await db.query(
        'SELECT 1 FROM dineflow.restaurants WHERE restaurant_id=dineflow.current_restaurant() FOR UPDATE',
      );
      const previous = await readRestaurant(db);
      if (previous.currency !== ctx.body.currency)
        fail(
          409,
          'CONFLICT',
          'Currency changes require an explicit catalogue migration',
        );
      if (
        previous.customization === 'founder-only' &&
        (previous.branding.displayName !== ctx.body.branding.displayName ||
          previous.branding.tagline !== ctx.body.branding.tagline ||
          previous.branding.logoMediaId !== ctx.body.branding.logoMediaId)
      ) {
        fail(
          403,
          'FORBIDDEN',
          'Branding customization is disabled by the founder',
        );
      }
      await checkLogo(db, ctx.body.branding.logoMediaId);
      await db.query(
        'UPDATE dineflow.restaurants SET name=$1, slug=$2 WHERE restaurant_id=dineflow.current_restaurant()',
        [ctx.body.name, ctx.body.slug],
      );
      await writeProfile(db, ctx.body);
      await audit(
        db,
        actor,
        'restaurant.profile_updated',
        required(scope).restaurantId,
      );
      return readRestaurant(db);
    });
  },

  restaurantPolicy(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const restaurantId = parameter(ctx, 'restaurantId');
      // A restaurant-only operation. No branch writes are performed.
      await setFlag(db, 'directory', 'yes');
      await db.query("SELECT set_config('dineflow.restaurant_id',$1,true)", [
        restaurantId,
      ]);
      if (ctx.runtime.business) {
        const current = required(
          await one<{ archived_at: Date | null }>(
            db,
            'SELECT archived_at FROM dineflow.restaurants WHERE restaurant_id=dineflow.current_restaurant() FOR UPDATE',
          ),
        );
        if (current.archived_at && ctx.body.status === 'active')
          fail(
            409,
            'CONFLICT',
            'Restore the archived restaurant before activating it',
          );
        if (ctx.body.status === 'suspended') await guardTenantStop(db);
      }
      required(
        await one(
          db,
          `UPDATE dineflow.restaurants SET status=$1, customization=$2
        WHERE restaurant_id=dineflow.current_restaurant() RETURNING restaurant_id`,
          [ctx.body.status, ctx.body.customization],
        ),
      );
      if (ctx.body.branding) {
        await checkLogo(db, ctx.body.branding.logoMediaId);
        await db.query(
          `INSERT INTO dineflow.restaurant_settings (restaurant_id,settings)
          VALUES (dineflow.current_restaurant(),jsonb_build_object('profile',jsonb_build_object('branding',$1::jsonb)))
          ON CONFLICT (restaurant_id) DO UPDATE SET
            settings=jsonb_set(restaurant_settings.settings,'{profile}',
              COALESCE(restaurant_settings.settings->'profile','{}'::jsonb) || jsonb_build_object('branding',$1::jsonb),true),
            updated_at=now()`,
          [JSON.stringify(ctx.body.branding)],
        );
      }
      await identityAudit(
        db,
        actor.id,
        'restaurant.policy_updated',
        restaurantId,
      );
      return readRestaurant(db);
    });
  },

  listBranches(ctx) {
    return authorized(ctx, async ({ db }) => {
      await setFlag(db, 'directory', 'yes');
      const result = await db.query<Branch>(
        `SELECT ${branchFields} FROM dineflow.branches
        WHERE ($1::uuid IS NULL OR branch_id>$1) ORDER BY branch_id LIMIT $2`,
        [ctx.query.cursor ?? null, ctx.query.limit + 1],
      );
      return paginate(result.rows, ctx.query.limit);
    });
  },

  createBranch(ctx) {
    return authorized(ctx, async (auth) => {
      const { db, actor } = auth;
      await limitGrowth(db, 'maxBranches', ctx.runtime.business);
      const scope = { ...scopeOf(auth), branchId: randomUUID() };
      await setScope(db, scope);
      const branch = required(
        await one<Branch>(
          db,
          `INSERT INTO dineflow.branches (restaurant_id,branch_id,name,timezone,active)
        VALUES ($1,$2,$3,$4,$5) RETURNING ${branchFields}`,
          [
            scope.restaurantId,
            scope.branchId,
            ctx.body.name,
            ctx.body.timezone,
            ctx.body.active,
          ],
        ),
      );
      await db.query(
        `INSERT INTO dineflow.staff_memberships (restaurant_id,branch_id,staff_id,role)
        VALUES ($1,$2,$3,'owner')`,
        [scope.restaurantId, scope.branchId, required(auth.staffId)],
      );
      await audit(db, actor, 'branch.created', branch.id);
      return branch;
    });
  },

  updateBranch(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const branch = required(
        await one<Branch>(
          db,
          `UPDATE dineflow.branches SET name=$1,timezone=$2,active=$3
        WHERE branch_id=dineflow.current_branch() RETURNING ${branchFields}`,
          [ctx.body.name, ctx.body.timezone, ctx.body.active],
        ),
      );
      await audit(db, actor, 'branch.updated', branch.id);
      return branch;
    });
  },

  listStaff(ctx) {
    return authorized(ctx, async ({ db }) => {
      const { rows } = await db.query<{
        id: string;
        name: string;
        role: 'owner' | 'manager' | 'kitchen' | 'waiter';
        active: boolean;
        branchId: string;
      }>(
        `SELECT DISTINCT ON (m.staff_id) m.staff_id AS id,p.display_name AS name,m.role,
            m.disabled_at IS NULL AS active,m.branch_id AS "branchId"
          FROM dineflow.staff_memberships m JOIN dineflow.staff_profiles p USING (restaurant_id,staff_id)
          WHERE ($1::uuid IS NULL OR m.staff_id>$1)
          ORDER BY m.staff_id,m.disabled_at DESC NULLS FIRST,m.role LIMIT $2`,
        [ctx.query.cursor ?? null, ctx.query.limit + 1],
      );
      const page = paginate(rows, ctx.query.limit);
      return {
        nextCursor: page.nextCursor,
        items: page.items.map(({ id, ...member }) => ({
          staffId: id,
          ...member,
        })),
      };
    });
  },

  inviteStaff(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const invitation = await allocateInvite(
        db,
        ctx.body,
        ctx.runtime.business,
      );
      await audit(db, actor, 'staff.invited', invitation.staffId);
      return invitation.receipt;
    });
  },

  updateStaff(ctx) {
    return authorized(ctx, async (auth) => {
      const { db, actor } = auth;
      const staffId = parameter(ctx, 'staffId');
      if (staffId === auth.staffId)
        fail(
          403,
          'FORBIDDEN',
          'Owner membership cannot be changed through this operation',
        );
      const member = required(
        await one<{ name: string }>(
          db,
          `SELECT p.display_name AS name FROM dineflow.staff_profiles p
        JOIN dineflow.staff_memberships m USING (restaurant_id,staff_id)
        WHERE p.staff_id=$1 AND m.role<>'owner'
          AND NOT EXISTS (SELECT 1 FROM dineflow.staff_memberships owner WHERE owner.staff_id=p.staff_id AND owner.role='owner')
        LIMIT 1 FOR UPDATE OF p`,
          [staffId],
        ),
      );
      await db.query(
        'UPDATE dineflow.staff_invitations SET consumed_at=now() WHERE staff_id=$1 AND consumed_at IS NULL',
        [staffId],
      );
      await db.query(
        "UPDATE dineflow.staff_memberships SET disabled_at=now() WHERE staff_id=$1 AND role<>'owner' AND disabled_at IS NULL",
        [staffId],
      );
      if (ctx.body.active) {
        const established = await one(
          db,
          `SELECT 1 FROM dineflow.staff_profiles p JOIN dineflow.identities i ON i.identity_id::text=p.identity_subject
          WHERE p.staff_id=$1 AND i.password_hash IS NOT NULL AND i.active`,
          [staffId],
        );
        if (!established)
          fail(
            409,
            'CONFLICT',
            'Staff must accept an invitation before activation',
          );
      }
      await db.query(
        `INSERT INTO dineflow.staff_memberships (restaurant_id,branch_id,staff_id,role,disabled_at)
        VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,CASE WHEN $3 THEN NULL ELSE now() END)
        ON CONFLICT (restaurant_id,branch_id,staff_id,role) DO UPDATE SET disabled_at=EXCLUDED.disabled_at`,
        [staffId, ctx.body.role, ctx.body.active],
      );
      await audit(
        db,
        actor,
        ctx.body.active ? 'staff.permissions_updated' : 'staff.revoked',
        staffId,
      );
      return {
        staffId,
        branchId: scopeOf(auth).branchId,
        name: member.name,
        ...ctx.body,
      };
    });
  },
};
