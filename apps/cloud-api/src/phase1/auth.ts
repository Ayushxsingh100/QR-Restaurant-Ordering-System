import { TOTP, Secret } from 'otpauth';
import { authorized, requireActor, throttle } from './request.ts';
import type { Handlers } from './request.ts';
import {
  bearer,
  fail,
  identityAudit,
  one,
  setFlag,
  setScope,
  timestamp,
} from './runtime.ts';
import type { Actor, Sql } from './runtime.ts';
import {
  checkPassword,
  digest,
  equals,
  hashPassword,
  newSecret,
  seal,
  unseal,
} from './secrets.ts';

type Identity = {
  id: string;
  email: string;
  kind: Actor['kind'];
  passwordHash: string | null;
  secret: string | null;
  setup: string | null;
  step: string | number;
  active: boolean;
};

const userColumns = `i.identity_id AS id, i.email, i.kind, i.password_hash AS "passwordHash",
  i.mfa_secret AS secret, i.mfa_setup_digest AS setup, i.mfa_last_step AS step, i.active`;

function authenticator(email: string, secret: Secret) {
  return new TOTP({
    issuer: 'DineFlow QR',
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
}

async function newSession(db: Sql, identity: Identity, mfa: boolean) {
  const accessToken = newSecret();
  const row = await one<{ expires_at: Date }>(
    db,
    `
    INSERT INTO dineflow.staff_sessions (token_digest, identity_id, mfa_verified, expires_at)
    VALUES ($1,$2,$3,now() + $4 * interval '1 hour') RETURNING expires_at`,
    [digest(accessToken), identity.id, mfa, mfa ? 4 : 8],
  );
  if (!row) throw new Error('Session creation returned no timestamp');
  await identityAudit(db, identity.id, 'auth.login');
  return {
    accessToken,
    expiresAt: timestamp(row.expires_at),
    kind: identity.kind,
  };
}

async function challenge(db: Sql, value: string) {
  const row = await one<
    Identity & { purpose: 'enroll' | 'verify'; pending: string | null }
  >(
    db,
    `
    SELECT ${userColumns}, c.purpose, c.pending_secret AS pending
    FROM dineflow.mfa_challenges c JOIN dineflow.identities i USING (identity_id)
    WHERE c.token_digest = $1 AND c.consumed_at IS NULL AND c.expires_at > now() AND i.active AND i.kind = 'founder'
    FOR UPDATE OF i, c`,
    [digest(value)],
  );
  if (!row)
    fail(
      401,
      'INVALID_CREDENTIALS',
      'Invalid or expired authentication challenge',
    );
  return row;
}

function invalidCredentials(): never {
  return fail(401, 'INVALID_CREDENTIALS', 'Invalid or expired credentials');
}

export const authHandlers: Handlers<
  | 'login'
  | 'enrollMfa'
  | 'verifyMfa'
  | 'acceptInvite'
  | 'issueRecovery'
  | 'recover'
  | 'staffWorkspaces'
  | 'authSession'
  | 'logout'
> = {
  async login({ runtime, body }) {
    await throttle(runtime, 'password', body.email, 8, 900);
    const candidate = await runtime.run((db) =>
      one<Identity>(
        db,
        `SELECT ${userColumns} FROM dineflow.identities i WHERE i.email = $1`,
        [body.email],
      ),
    );
    if (
      !(await checkPassword(body.password, candidate?.passwordHash)) ||
      !candidate?.active
    ) {
      await runtime.run((db) => identityAudit(db, null, 'auth.login_denied'));
      return invalidCredentials();
    }

    return runtime.run(async (db) => {
      const user = await one<Identity>(
        db,
        `SELECT ${userColumns} FROM dineflow.identities i WHERE i.identity_id = $1 FOR UPDATE`,
        [candidate.id],
      );
      if (!user?.active || user.passwordHash !== candidate.passwordHash)
        return invalidCredentials();
      if (user.kind === 'staff')
        return {
          status: 'authenticated',
          ...(await newSession(db, user, false)),
        };

      const value = newSecret();
      const purpose = user.secret ? 'verify' : 'enroll';
      const row = await one<{ expires_at: Date }>(
        db,
        `
        INSERT INTO dineflow.mfa_challenges (token_digest,identity_id,purpose,expires_at)
        VALUES ($1,$2,$3,now() + interval '5 minutes') RETURNING expires_at`,
        [digest(value), user.id, purpose],
      );
      if (!row) throw new Error('MFA challenge returned no timestamp');
      return {
        status: purpose === 'verify' ? 'mfa-verification' : 'mfa-enrollment',
        challenge: value,
        expiresAt: timestamp(row.expires_at),
      };
    });
  },

  async enrollMfa({ runtime, body }) {
    await throttle(runtime, 'mfa', body.challenge, 6, 300);
    return runtime.run(async (db) => {
      const user = await challenge(db, body.challenge);
      if (
        user.purpose !== 'enroll' ||
        user.secret ||
        !user.setup ||
        !equals(user.setup, digest(body.setupCode))
      )
        return invalidCredentials();
      const purpose = `mfa:${user.id}`;
      const secret = user.pending
        ? Secret.fromBase32(unseal(runtime.key, purpose, user.pending))
        : new Secret({ size: 20 });
      if (!user.pending) {
        await db.query(
          'UPDATE dineflow.mfa_challenges SET pending_secret = $2 WHERE token_digest = $1',
          [digest(body.challenge), seal(runtime.key, purpose, secret.base32)],
        );
      }
      return { uri: authenticator(user.email, secret).toString() };
    });
  },

  async verifyMfa({ runtime, body }) {
    await throttle(runtime, 'mfa', body.challenge, 6, 300);
    return runtime.run(async (db) => {
      const user = await challenge(db, body.challenge);
      const enrollment = user.purpose === 'enroll';
      const sealed = enrollment ? user.pending : user.secret;
      if (!sealed || (enrollment && (user.secret || !user.setup)))
        return invalidCredentials();
      const otp = authenticator(
        user.email,
        Secret.fromBase32(unseal(runtime.key, `mfa:${user.id}`, sealed)),
      );
      const now = Date.now();
      const delta = otp.validate({
        token: body.code,
        timestamp: now,
        window: 1,
      });
      if (delta === null) return invalidCredentials();
      const step = Math.floor(now / 30_000) + delta;
      if (step <= Number(user.step)) return invalidCredentials();

      await db.query(
        'UPDATE dineflow.identities SET mfa_secret = $2, mfa_setup_digest = NULL, mfa_last_step = $3 WHERE identity_id = $1',
        [user.id, sealed, step],
      );
      await db.query(
        'UPDATE dineflow.mfa_challenges SET consumed_at = now(), pending_secret = NULL WHERE token_digest = $1',
        [digest(body.challenge)],
      );
      await identityAudit(
        db,
        user.id,
        enrollment ? 'auth.mfa_enrolled' : 'auth.mfa_verified',
      );
      return newSession(db, user, true);
    });
  },

  async acceptInvite({ runtime, body }) {
    await throttle(runtime, 'invitation', body.invitationToken, 6, 900);
    const key = digest(body.invitationToken);
    type Invite = {
      identityId: string;
      restaurantId: string;
      branchId: string;
      staffId: string;
      role: 'owner' | 'manager' | 'kitchen' | 'waiter';
      passwordHash: string | null;
    };
    const find = async (db: Sql, lock: boolean) => {
      await setFlag(db, 'invitation_digest', key);
      return one<Invite>(
        db,
        `
        SELECT v.identity_id AS "identityId", v.restaurant_id AS "restaurantId",
          v.branch_id AS "branchId", v.staff_id AS "staffId", v.role, i.password_hash AS "passwordHash"
        FROM dineflow.staff_invitations v JOIN dineflow.identities i USING (identity_id)
        WHERE v.token_digest = $1 AND v.consumed_at IS NULL AND v.expires_at > now() AND i.active AND i.kind = 'staff'
        ${lock ? 'FOR UPDATE OF v,i' : ''}`,
        [key],
      );
    };
    const before = await runtime.run((db) => find(db, false));
    if (!before) return invalidCredentials();
    if (
      before.passwordHash &&
      !(await checkPassword(body.password, before.passwordHash))
    )
      return invalidCredentials();
    const newHash = before.passwordHash ?? (await hashPassword(body.password));
    return runtime.run(async (db) => {
      const current = await find(db, true);
      if (!current || current.passwordHash !== before.passwordHash)
        return invalidCredentials();
      await setScope(db, current);
      // Prevent a stale invite from overwriting a later permission change.
      const valid = await one(
        db,
        `SELECT 1 FROM dineflow.staff_memberships m JOIN dineflow.branches b USING (restaurant_id, branch_id)
        JOIN dineflow.restaurants r USING (restaurant_id)
        WHERE m.staff_id=$1 AND m.role=$2 AND m.disabled_at IS NOT NULL AND (b.active OR m.role='owner') AND r.status='active' FOR UPDATE OF m`,
        [current.staffId, current.role],
      );
      if (!valid) return invalidCredentials();
      await db.query(
        'UPDATE dineflow.identities SET password_hash = $2 WHERE identity_id = $1 AND password_hash IS NULL',
        [current.identityId, newHash],
      );
      await db.query(
        'UPDATE dineflow.staff_memberships SET disabled_at = NULL WHERE staff_id = $1 AND role = $2',
        [current.staffId, current.role],
      );
      await db.query(
        'UPDATE dineflow.staff_invitations SET consumed_at = now() WHERE token_digest = $1',
        [key],
      );
      await identityAudit(
        db,
        current.identityId,
        'auth.invitation_accepted',
        current.staffId,
      );
      return { ok: true };
    });
  },

  async issueRecovery(ctx) {
    const issuedFor = await ctx.runtime.run((db) =>
      requireActor(db, ctx.authorization),
    );
    await throttle(ctx.runtime, 'recovery-issue', issuedFor.id, 5, 900);
    const snapshot = await ctx.runtime.run((db) =>
      one<{ password_hash: string }>(
        db,
        'SELECT password_hash FROM dineflow.identities WHERE identity_id = $1',
        [issuedFor.id],
      ),
    );
    if (!(await checkPassword(ctx.body.password, snapshot?.password_hash)))
      return invalidCredentials();
    return authorized(ctx, async ({ db, actor }) => {
      // Serialize replacement per identity without upgrading the shared session/identity read lock.
      await db.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 431))',
        [actor.id],
      );
      const current = await one<{ password_hash: string }>(
        db,
        'SELECT password_hash FROM dineflow.identities WHERE identity_id = $1',
        [actor.id],
      );
      if (
        actor.id !== issuedFor.id ||
        current?.password_hash !== snapshot?.password_hash
      )
        return invalidCredentials();
      const recoveryCode = newSecret();
      await db.query(
        'UPDATE dineflow.account_recovery SET consumed_at = now() WHERE identity_id = $1 AND consumed_at IS NULL',
        [actor.id],
      );
      await db.query(
        "INSERT INTO dineflow.account_recovery (token_digest,identity_id,expires_at) VALUES ($1,$2,now() + interval '90 days')",
        [digest(recoveryCode), actor.id],
      );
      await identityAudit(db, actor.id, 'auth.recovery_code_issued');
      return { recoveryCode };
    });
  },

  async recover({ runtime, body }) {
    await throttle(runtime, 'recovery', body.email, 5, 900);
    const key = digest(body.recoveryCode);
    const initial = await runtime.run((db) =>
      one(
        db,
        `SELECT 1 FROM dineflow.account_recovery r JOIN dineflow.identities i USING (identity_id)
      WHERE r.token_digest=$1 AND i.email=$2 AND i.active AND r.consumed_at IS NULL AND r.expires_at>now()`,
        [key, body.email],
      ),
    );
    if (!initial) return invalidCredentials();
    const newHash = await hashPassword(body.password);
    return runtime.run(async (db) => {
      const user = await one<{ id: string }>(
        db,
        `SELECT i.identity_id AS id FROM dineflow.identities i
        WHERE i.email=$1 AND i.active FOR UPDATE`,
        [body.email],
      );
      if (!user) return invalidCredentials();
      const consumed = await one(
        db,
        `UPDATE dineflow.account_recovery SET consumed_at=now()
        WHERE token_digest=$1 AND identity_id=$2 AND consumed_at IS NULL AND expires_at>now() RETURNING identity_id`,
        [key, user.id],
      );
      if (!consumed) return invalidCredentials();
      if (runtime.passkeyStorage) {
        await setFlag(db, 'passkey_identity', user.id);
        await db.query(
          'DELETE FROM dineflow.founder_passkeys WHERE identity_id=$1',
          [user.id],
        );
      }
      await db.query(
        'UPDATE dineflow.identities SET password_hash=$2 WHERE identity_id=$1',
        [user.id, newHash],
      );
      await db.query(
        'UPDATE dineflow.staff_sessions SET revoked_at=now() WHERE identity_id=$1 AND revoked_at IS NULL',
        [user.id],
      );
      await db.query(
        'UPDATE dineflow.mfa_challenges SET consumed_at=now(), pending_secret=NULL WHERE identity_id=$1 AND consumed_at IS NULL',
        [user.id],
      );
      await identityAudit(db, user.id, 'auth.recovered');
      return { ok: true };
    });
  },

  authSession(ctx) {
    return authorized(ctx, async ({ actor }) => ({
      actorId: actor.id,
      kind: actor.kind,
      expiresAt: timestamp(actor.expiresAt),
    }));
  },

  staffWorkspaces(ctx) {
    if (!ctx.runtime.workspaceDiscovery)
      fail(409, 'CAPABILITY_UNAVAILABLE', 'Workspace discovery is not enabled');
    return authorized(ctx, async ({ db, actor }) => {
      if (actor.kind !== 'staff')
        fail(403, 'FORBIDDEN', 'A restaurant staff account is required');
      await setFlag(db, 'workspace_actor', actor.id);
      const { rows } = await db.query<
        Awaited<
          ReturnType<Handlers<'staffWorkspaces'>['staffWorkspaces']>
        >['items'][number]
      >(
        `SELECT m.restaurant_id AS "restaurantId", m.branch_id AS "branchId",
          r.name AS "restaurantName", b.name AS "branchName", b.timezone, array_agg(m.role ORDER BY m.role) AS roles
        FROM dineflow.staff_memberships m JOIN dineflow.staff_profiles p USING (restaurant_id, staff_id)
        JOIN dineflow.branches b USING (restaurant_id, branch_id) JOIN dineflow.restaurants r ON r.restaurant_id = m.restaurant_id
        WHERE p.identity_subject = $1 AND m.disabled_at IS NULL AND r.status = 'active' AND (b.active OR m.role = 'owner')
        GROUP BY m.restaurant_id, m.branch_id, r.name, b.name, b.timezone ORDER BY r.name, b.name, m.branch_id`,
        [actor.id],
      );
      return { items: rows };
    });
  },

  logout(ctx) {
    return ctx.runtime.run(async (db) => {
      const row = await one<{ identity_id: string }>(
        db,
        `UPDATE dineflow.staff_sessions SET revoked_at=now()
        WHERE token_digest=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING identity_id`,
        [digest(bearer(ctx.authorization))],
      );
      if (!row)
        fail(
          401,
          'AUTHENTICATION_REQUIRED',
          'An active bearer session is required',
        );
      await identityAudit(db, row.identity_id, 'auth.logout');
      return { ok: true };
    });
  },
};
