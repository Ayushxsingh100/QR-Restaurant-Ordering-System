import { email, newPassword } from '@dineflow/contracts';
import { phase1Connection } from './connection.ts';
import { digest, hashPassword, newSecret } from './secrets.ts';
import { identityAudit, one, required } from './runtime.ts';

async function bootstrap() {
  const founderEmail = email.parse(process.env.DINEFLOW_FOUNDER_EMAIL);
  const password = newPassword.parse(process.env.DINEFLOW_FOUNDER_PASSWORD);
  const recovery = process.argv.includes('--recover');
  if (
    recovery &&
    process.env.DINEFLOW_CONFIRM_FOUNDER_RECOVERY !== 'offline-owner-verified'
  )
    throw new Error('Verify founder identity offline before recovery');
  const configured = await phase1Connection();
  if (!configured)
    throw new Error('Configure Phase 1 PostgreSQL and media first');
  const setupCode = newSecret();
  try {
    const passwordHash = await hashPassword(password);
    await configured.runtime.run(async (db) => {
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('dineflow-founder-bootstrap', 710))",
      );
      const existing = await one<{ identity_id: string; email: string }>(
        db,
        "SELECT identity_id,email FROM dineflow.identities WHERE kind='founder' LIMIT 1 FOR UPDATE",
      );
      if (recovery) {
        if (!existing || existing.email !== founderEmail)
          throw new Error(
            'The existing founder email must match recovery credentials',
          );
        await db.query(
          `UPDATE dineflow.identities SET password_hash=$2,mfa_secret=NULL,mfa_setup_digest=$3,mfa_last_step=-1
          WHERE identity_id=$1 AND kind='founder'`,
          [existing.identity_id, passwordHash, digest(setupCode)],
        );
        await db.query(
          'UPDATE dineflow.staff_sessions SET revoked_at=now() WHERE identity_id=$1 AND revoked_at IS NULL',
          [existing.identity_id],
        );
        await db.query(
          'UPDATE dineflow.mfa_challenges SET consumed_at=now(),pending_secret=NULL WHERE identity_id=$1 AND consumed_at IS NULL',
          [existing.identity_id],
        );
        await db.query(
          'UPDATE dineflow.account_recovery SET consumed_at=now() WHERE identity_id=$1 AND consumed_at IS NULL',
          [existing.identity_id],
        );
        await identityAudit(
          db,
          existing.identity_id,
          'auth.founder_reenrollment_requested',
        );
        return;
      }
      if (existing) throw new Error('A founder has already been provisioned');
      const founder = required(
        await one<{ identity_id: string }>(
          db,
          `INSERT INTO dineflow.identities (email,kind,password_hash,mfa_setup_digest)
        VALUES ($1,'founder',$2,$3) RETURNING identity_id`,
          [founderEmail, passwordHash, digest(setupCode)],
        ),
      );
      await identityAudit(db, founder.identity_id, 'auth.founder_bootstrapped');
    });
    process.stdout.write(
      `Founder MFA setup code. Store it privately and use it once:\n${setupCode}\n`,
    );
  } finally {
    await configured.close();
  }
}

void bootstrap().catch(() => {
  process.stderr.write(
    'Founder provisioning failed. Check credentials, database configuration and whether a founder already exists.\n',
  );
  process.exitCode = 1;
});
