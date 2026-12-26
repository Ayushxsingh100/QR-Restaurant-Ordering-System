import { themeAppearance } from '@dineflow/contracts';
import type { assignment, themeView } from '@dineflow/contracts';
import {
  customerThemeCatalogue,
  emergencyManifest,
} from '@dineflow/themes/catalogue';
import type { z } from 'zod';
import { authorized, parameter } from './request.ts';
import type { Handlers } from './request.ts';
import { fail, identityAudit, one, required, setScope } from './runtime.ts';
import type { Sql } from './runtime.ts';
import { pickRelease, presentationFor } from './visual-themes.ts';

type ThemeView = z.output<typeof themeView>;
type Assignment = z.output<typeof assignment>;
const keys = customerThemeCatalogue.map((entry) => ({
  themeId: entry.id,
  version: entry.version,
}));

function compiled(themeId: string, version: string) {
  return keys.some((key) => key.themeId === themeId && key.version === version);
}

const projection = `v.theme_id AS "themeId",v.version::text,v.sdk_version AS "sdkVersion",d.visibility,
    d.exclusive_restaurant_id AS "exclusiveRestaurantId",v.configuration AS config,v.status`;
interface Release {
  themeId: string;
  version: string;
  sdkVersion: 1;
  visibility: 'shared' | 'exclusive';
  exclusiveRestaurantId: string | null;
  config: ThemeView['config'];
  status: 'draft' | 'published' | 'withdrawn';
}

function versionIn(db: Sql, themeId: string, version: string) {
  return one<Release>(
    db,
    `SELECT ${projection} FROM dineflow.theme_versions v
    JOIN dineflow.theme_definitions d USING (theme_id) WHERE v.theme_id=$1 AND v.version=$2`,
    [themeId, version],
  );
}

const defaultTheme: ThemeView = {
  themeId: emergencyManifest.id,
  version: emergencyManifest.version,
  config: {
    tokens: { surface: '#FFFFFF', foreground: '#161616', accent: '#214D3A' },
    density: 'comfortable',
  },
  source: 'emergency',
};

async function scopeRestaurant(
  db: Sql,
  restaurantId: string,
  branchId: string | null,
) {
  if (branchId) {
    await setScope(db, { restaurantId, branchId });
    required(
      await one(
        db,
        'SELECT 1 FROM dineflow.branches WHERE branch_id=dineflow.current_branch()',
      ),
    );
  } else {
    await db.query("SELECT set_config('dineflow.restaurant_id',$1,true)", [
      restaurantId,
    ]);
  }
  required(
    await one(
      db,
      'SELECT 1 FROM dineflow.restaurants WHERE restaurant_id=dineflow.current_restaurant()',
    ),
  );
}

async function currentAssignments(
  db: Sql,
  branchId: string | null,
): Promise<{ restaurant: Assignment | null; branch: Assignment | null }> {
  const [restaurant, branch] = [
    await one<Assignment>(
      db,
      `
    SELECT NULL::uuid AS "branchId",jsonb_build_object('themeId',theme_id,'version',version::text) AS theme,
      assignment_revision AS revision FROM dineflow.restaurant_theme_assignments`,
    ),
    branchId
      ? await one<Assignment>(
          db,
          `
    SELECT branch_id AS "branchId",jsonb_build_object('themeId',theme_id,'version',version::text) AS theme,
      assignment_revision AS revision FROM dineflow.branch_theme_assignments WHERE branch_id=$1`,
          [branchId],
        )
      : undefined,
  ];
  return { restaurant: restaurant ?? null, branch: branch ?? null };
}

export async function publicTheme(
  db: Sql,
  business?: boolean,
): Promise<ThemeView> {
  if (business) {
    const candidate = await presentationFor(db);
    if (!candidate) return defaultTheme;
    const [themeId, version] = candidate.artifact.split('@');
    const config = themeAppearance.safeParse(candidate.config);
    return themeId && version && config.success
      ? { themeId, version, config: config.data, source: candidate.source }
      : defaultTheme;
  }
  const { rows } = await db.query<ThemeView>(`
    WITH assignments AS (
      SELECT theme_id,version,configuration,'branch'::text AS source,1 AS priority
      FROM dineflow.branch_theme_assignments WHERE branch_id=dineflow.current_branch()
      UNION ALL
      SELECT theme_id,version,configuration,'restaurant'::text AS source,2 AS priority
      FROM dineflow.restaurant_theme_assignments WHERE restaurant_id=dineflow.current_restaurant()
    )
    SELECT a.theme_id AS "themeId",a.version::text,a.configuration AS config,a.source
    FROM assignments a JOIN dineflow.theme_versions v USING (theme_id,version)
    JOIN dineflow.theme_definitions d USING (theme_id)
    WHERE v.status='published' AND v.sdk_version=1 AND
      (d.visibility='shared' OR d.exclusive_restaurant_id=dineflow.current_restaurant())
    ORDER BY a.priority`);
  for (const item of rows) {
    const valid = themeAppearance.safeParse(item.config);
    if (valid.success && compiled(item.themeId, item.version))
      return { ...item, config: valid.data };
  }
  return defaultTheme;
}

export const themeHandlers: Handlers<
  | 'themeRegistry'
  | 'themeDraft'
  | 'publishTheme'
  | 'themeAssignments'
  | 'assignTheme'
> = {
  themeRegistry(ctx) {
    return authorized(ctx, async ({ db }) => {
      const { rows } =
        await db.query<Release>(`SELECT ${projection} FROM dineflow.theme_versions v
          JOIN dineflow.theme_definitions d USING (theme_id) ORDER BY v.theme_id,v.version DESC LIMIT 200`);
      return { compiled: keys, releases: rows };
    });
  },
  themeDraft(ctx) {
    return authorized(ctx, async ({ actor, db }) => {
      const { themeId, version, visibility, exclusiveRestaurantId, config } =
        ctx.body;
      if (!compiled(themeId, version))
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'Register a compatible compiled customer theme first',
        );
      await db.query(
        `INSERT INTO dineflow.theme_definitions (theme_id,visibility,exclusive_restaurant_id)
        VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [themeId, visibility, exclusiveRestaurantId],
      );
      const definition = required(
        await one<{
          visibility: string;
          exclusive_restaurant_id: string | null;
        }>(
          db,
          'SELECT visibility,exclusive_restaurant_id FROM dineflow.theme_definitions WHERE theme_id=$1 FOR UPDATE',
          [themeId],
        ),
      );
      if (
        definition.visibility !== visibility ||
        definition.exclusive_restaurant_id !== exclusiveRestaurantId
      ) {
        if (
          await one(
            db,
            "SELECT 1 FROM dineflow.theme_versions WHERE theme_id=$1 AND status<>'draft' LIMIT 1",
            [themeId],
          )
        ) {
          fail(
            409,
            'CONFLICT',
            'A released theme identity cannot change its sharing scope',
          );
        }
        await db.query(
          'UPDATE dineflow.theme_definitions SET visibility=$2,exclusive_restaurant_id=$3 WHERE theme_id=$1',
          [themeId, visibility, exclusiveRestaurantId],
        );
      }
      const result = await one(
        db,
        `INSERT INTO dineflow.theme_versions (theme_id,version,sdk_version,compiled_artifact,status,manifest,configuration)
        VALUES ($1,$2,1,$3,'draft',$4::jsonb,$5::jsonb)
        ON CONFLICT (theme_id,version) DO UPDATE SET manifest=EXCLUDED.manifest,configuration=EXCLUDED.configuration
        WHERE theme_versions.status='draft' RETURNING theme_id`,
        [
          themeId,
          version,
          `${themeId}@${version}`,
          JSON.stringify({ id: themeId, version, sdkVersion: 1, visibility }),
          JSON.stringify(config),
        ],
      );
      if (!result)
        fail(409, 'CONFLICT', 'Published theme versions are immutable');
      await identityAudit(
        db,
        actor.id,
        'theme.draft_updated',
        `${themeId}@${version}`,
      );
      return required(await versionIn(db, themeId, version));
    });
  },
  publishTheme(ctx) {
    return authorized(ctx, async ({ actor, db }) => {
      const { themeId, version } = ctx.body;
      if (!compiled(themeId, version))
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'The compiled customer theme is unavailable',
        );
      required(
        await one(
          db,
          'SELECT 1 FROM dineflow.theme_definitions WHERE theme_id=$1 FOR UPDATE',
          [themeId],
        ),
      );
      const draft = required(await versionIn(db, themeId, version));
      if (draft.status === 'published') return draft;
      if (
        draft.status !== 'draft' ||
        !themeAppearance.safeParse(draft.config).success
      )
        fail(409, 'CONFLICT', 'An eligible validated draft is required');
      await db.query(
        "UPDATE dineflow.theme_versions SET status='published' WHERE theme_id=$1 AND version=$2 AND status='draft'",
        [themeId, version],
      );
      await identityAudit(
        db,
        actor.id,
        'theme.published',
        `${themeId}@${version}`,
      );
      return { ...draft, status: 'published' as const };
    });
  },
  themeAssignments(ctx) {
    return authorized(ctx, async ({ db }) => {
      const branchId = ctx.query.branchId ?? null;
      await scopeRestaurant(db, parameter(ctx, 'restaurantId'), branchId);
      return currentAssignments(db, branchId);
    });
  },
  assignTheme(ctx) {
    return authorized(ctx, async ({ actor, db }) => {
      const restaurantId = parameter(ctx, 'restaurantId');
      const { branchId, theme, expectedRevision } = ctx.body;
      await scopeRestaurant(db, restaurantId, branchId);
      await db.query(
        'SELECT 1 FROM dineflow.restaurants WHERE restaurant_id=dineflow.current_restaurant() FOR UPDATE',
      );
      const { restaurant, branch } = await currentAssignments(db, branchId);
      const current = branchId ? branch : restaurant;
      if ((current?.revision ?? 0) !== expectedRevision)
        fail(409, 'STALE_REVISION', 'The theme assignment changed');
      const release = ctx.runtime.business
        ? await pickRelease(db, theme, restaurantId)
        : required(await versionIn(db, theme.themeId, theme.version));
      if (
        !ctx.runtime.business &&
        'status' in release &&
        (release.status !== 'published' ||
          !compiled(theme.themeId, theme.version) ||
          !themeAppearance.safeParse(release.config).success)
      ) {
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'The theme version is not available for assignment',
        );
      }
      if (
        release.exclusiveRestaurantId &&
        release.exclusiveRestaurantId !== restaurantId
      )
        fail(403, 'FORBIDDEN', 'This theme is exclusive to another restaurant');

      const values = [
        theme.themeId,
        theme.version,
        JSON.stringify(release.config),
        expectedRevision + 1,
      ];
      if (branchId) {
        await db.query(
          `INSERT INTO dineflow.branch_theme_assignments (restaurant_id,branch_id,theme_id,version,configuration,assignment_revision)
          VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3::jsonb,$4)
          ON CONFLICT (restaurant_id,branch_id) DO UPDATE SET theme_id=EXCLUDED.theme_id,version=EXCLUDED.version,
            configuration=EXCLUDED.configuration,assignment_revision=EXCLUDED.assignment_revision,updated_at=now()`,
          values,
        );
      } else {
        await db.query(
          `INSERT INTO dineflow.restaurant_theme_assignments (restaurant_id,theme_id,version,configuration,assignment_revision)
          VALUES (dineflow.current_restaurant(),$1,$2,$3::jsonb,$4)
          ON CONFLICT (restaurant_id) DO UPDATE SET theme_id=EXCLUDED.theme_id,version=EXCLUDED.version,
            configuration=EXCLUDED.configuration,assignment_revision=EXCLUDED.assignment_revision,updated_at=now()`,
          values,
        );
      }
      await identityAudit(
        db,
        actor.id,
        'theme.assignment_changed',
        `${restaurantId}/${branchId ?? 'default'}/${theme.themeId}@${theme.version}`,
      );
      return { branchId, theme, revision: expectedRevision + 1 };
    });
  },
};
