import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { z } from 'zod';
import { authorized, throttle } from './request.ts';
import type { Handlers } from './request.ts';
import { fail, identityAudit, one, setFlag, timestamp } from './runtime.ts';
import type { Runtime } from './runtime.ts';
import { digest, newSecret, seal, unseal } from './secrets.ts';

const grantSchema = z.strictObject({
  challenge: z.string().min(32).max(128),
  continuation: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expires: z.int(),
  identity: z.uuid().optional(),
  sessionIssued: z.number().optional(),
});

function invalid(): never {
  return fail(
    401,
    'INVALID_CREDENTIALS',
    'Passkey verification failed or expired',
  );
}

function origin(runtime: Runtime) {
  if (!runtime.founderPasskeys || runtime.publicUrl.protocol !== 'https:')
    fail(404, 'NOT_FOUND', 'Founder passkeys are unavailable');
  return runtime.publicUrl;
}

function ceremony(
  runtime: Runtime,
  purpose: 'register' | 'authenticate',
  challenge: string,
  session?: { identity: string; sessionIssued: number },
) {
  return seal(
    runtime.key,
    'founder-passkey:' + purpose,
    JSON.stringify({
      challenge,
      continuation: newSecret(),
      expires: Date.now() + 180_000,
      ...session,
    }),
  );
}

function open(
  runtime: Runtime,
  purpose: 'register' | 'authenticate',
  token: string,
) {
  try {
    const grant = grantSchema.parse(
      JSON.parse(unseal(runtime.key, 'founder-passkey:' + purpose, token)),
    );
    if (grant.expires <= Date.now()) return invalid();
    return grant;
  } catch {
    return invalid();
  }
}

export const passkeyHandlers: Handlers<
  | 'founderPasskeyBegin'
  | 'founderPasskeyVerify'
  | 'founderPasskeyRegisterBegin'
  | 'founderPasskeyRegisterVerify'
  | 'founderPasskeyRevoke'
> = {
  async founderPasskeyBegin({ runtime }) {
    const host = origin(runtime);
    const options = await generateAuthenticationOptions({
      rpID: host.hostname,
      userVerification: 'required',
      timeout: 120_000,
    });
    return {
      ticket: ceremony(runtime, 'authenticate', options.challenge),
      options: { ...options },
    };
  },

  async founderPasskeyVerify({ runtime, body }) {
    const host = origin(runtime);
    const grant = open(runtime, 'authenticate', body.ticket);
    await throttle(
      runtime,
      'passkey-authentication',
      grant.continuation,
      5,
      180,
    );
    const response = body.response as unknown as AuthenticationResponseJSON;
    return runtime.run(async (db) => {
      await setFlag(db, 'passkey_credential', response.id);
      const selected = await one<{ identity_id: string }>(
        db,
        'SELECT identity_id FROM dineflow.founder_passkeys WHERE credential_id=$1',
        [response.id],
      );
      if (!selected) return invalid();
      const identity = await one<{ id: string }>(
        db,
        "SELECT identity_id AS id FROM dineflow.identities WHERE identity_id=$1 AND active AND kind='founder' AND mfa_secret IS NOT NULL FOR SHARE",
        [selected.identity_id],
      );
      if (!identity) return invalid();
      const passkey = await one<{
        public_key: Buffer;
        counter: string | number;
      }>(
        db,
        'SELECT public_key, counter FROM dineflow.founder_passkeys WHERE credential_id=$1 AND identity_id=$2 FOR UPDATE',
        [response.id, identity.id],
      );
      if (!passkey) return invalid();
      const proof = await verifyAuthenticationResponse({
        response,
        expectedOrigin: host.origin,
        expectedRPID: host.hostname,
        expectedChallenge: grant.challenge,
        expectedType: 'webauthn.get',
        requireUserVerification: true,
        credential: {
          id: response.id,
          publicKey: Uint8Array.from(passkey.public_key),
          counter: Number(passkey.counter),
        },
      }).catch(invalid);
      if (!proof.verified) return invalid();

      const current = await one<{ expires_at: Date }>(
        db,
        `INSERT INTO dineflow.mfa_challenges (token_digest,identity_id,purpose,expires_at)
           VALUES ($1,$2,'verify',now() + interval '5 minutes')
           ON CONFLICT (token_digest) DO NOTHING RETURNING expires_at`,
        [digest(grant.continuation), identity.id],
      );
      if (!current) return invalid();
      await db.query(
        'UPDATE dineflow.founder_passkeys SET counter=$2 WHERE credential_id=$1',
        [response.id, proof.authenticationInfo.newCounter],
      );
      await identityAudit(db, identity.id, 'auth.passkey_verified');
      return {
        status: 'mfa-verification',
        challenge: grant.continuation,
        expiresAt: timestamp(current.expires_at),
      };
    });
  },

  async founderPasskeyRegisterBegin(ctx) {
    const host = origin(ctx.runtime);
    return authorized(ctx, async ({ actor, db }) => {
      await setFlag(db, 'passkey_identity', actor.id);
      const account = await one<{ email: string }>(
        db,
        'SELECT email FROM dineflow.identities WHERE identity_id=$1 AND mfa_secret IS NOT NULL',
        [actor.id],
      );
      if (!account) return invalid();
      const existing = await db.query<{ credential_id: string }>(
        'SELECT credential_id FROM dineflow.founder_passkeys WHERE identity_id=$1',
        [actor.id],
      );
      if (existing.rows.length >= 5)
        fail(409, 'CONFLICT', 'This account already has five passkeys');
      const options = await generateRegistrationOptions({
        rpName: 'DineFlow QR',
        rpID: host.hostname,
        userName: account.email,
        userID: Buffer.from(actor.id),
        timeout: 120_000,
        attestationType: 'none',
        supportedAlgorithmIDs: [-7],
        authenticatorSelection: {
          residentKey: 'required',
          userVerification: 'required',
        },
        excludeCredentials: existing.rows.map(({ credential_id }) => ({
          id: credential_id,
        })),
      });
      const ticket = ceremony(ctx.runtime, 'register', options.challenge, {
        identity: actor.id,
        sessionIssued: new Date(actor.issuedAt).getTime(),
      });
      return { ticket, options: { ...options } };
    });
  },

  async founderPasskeyRegisterVerify(ctx) {
    const host = origin(ctx.runtime);
    const grant = open(ctx.runtime, 'register', ctx.body.ticket);
    await throttle(
      ctx.runtime,
      'passkey-registration',
      grant.continuation,
      5,
      180,
    );
    return authorized(ctx, async ({ actor, db }) => {
      if (
        grant.identity !== actor.id ||
        grant.sessionIssued !== new Date(actor.issuedAt).getTime()
      )
        return invalid();
      const proof = await verifyRegistrationResponse({
        response: ctx.body.response as unknown as RegistrationResponseJSON,
        expectedOrigin: host.origin,
        expectedRPID: host.hostname,
        expectedChallenge: grant.challenge,
        expectedType: 'webauthn.create',
        requireUserVerification: true,
        supportedAlgorithmIDs: [-7],
      }).catch(invalid);
      if (!proof.verified) return invalid();
      const { credential } = proof.registrationInfo;
      await setFlag(db, 'passkey_identity', actor.id);
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'founder-passkey:' + actor.id,
      ]);
      const stored = await one(
        db,
        `
        INSERT INTO dineflow.founder_passkeys (credential_id,identity_id,public_key,counter,registration_digest)
        SELECT $1,$2,$3,$4,$5
        WHERE (SELECT count(*) FROM dineflow.founder_passkeys WHERE identity_id=$2) < 5
        ON CONFLICT DO NOTHING RETURNING credential_id`,
        [
          credential.id,
          actor.id,
          Buffer.from(credential.publicKey),
          credential.counter,
          digest(grant.continuation),
        ],
      );
      if (!stored)
        fail(409, 'CONFLICT', 'Passkey or registration has already been used');
      await identityAudit(db, actor.id, 'auth.passkey_registered');
      return { ok: true };
    });
  },

  founderPasskeyRevoke(ctx) {
    origin(ctx.runtime);
    return authorized(ctx, async ({ actor, db }) => {
      await setFlag(db, 'passkey_identity', actor.id);
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'founder-passkey:' + actor.id,
      ]);
      await db.query(
        'DELETE FROM dineflow.founder_passkeys WHERE identity_id=$1',
        [actor.id],
      );
      await db.query(
        'UPDATE dineflow.mfa_challenges SET consumed_at=now(), pending_secret=NULL WHERE identity_id=$1 AND consumed_at IS NULL',
        [actor.id],
      );
      await db.query(
        'UPDATE dineflow.staff_sessions SET revoked_at=now() WHERE identity_id=$1 AND revoked_at IS NULL',
        [actor.id],
      );
      await identityAudit(db, actor.id, 'auth.passkeys_revoked');
      return { ok: true };
    });
  },
};
