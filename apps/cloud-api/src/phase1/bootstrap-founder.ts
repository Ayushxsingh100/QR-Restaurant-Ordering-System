import { email, newPassword } from '@dineflow/contracts';
import { phase1Connection } from './connection.ts';
import { digest, hashPassword, newSecret } from './secrets.ts';
import { identityAudit, one, required } from './runtime.ts';

async function bootstrap() {
  const founderEmail = email.parse(process.env.DINEFLOW_FOUNDER_EMAIL);
  const password = newPassword.parse(process.env.DINEFLOW_FOUNDER_PASSWORD);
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
      if (
        await one(
          db,
          "SELECT 1 FROM dineflow.identities WHERE kind='founder' LIMIT 1",
        )
      )
        throw new Error('A founder has already been provisioned');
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
