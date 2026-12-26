import { randomUUID } from 'node:crypto';
import { platformDefaults, visualThemeConfig } from '@dineflow/contracts';
import type { businessEndpoints } from '@dineflow/contracts';
import { customerThemeCatalogue } from '@dineflow/themes/catalogue';
import type { z } from 'zod';
import { authorized } from './request.ts';
import type { Handlers } from './request.ts';
import { fail, identityAudit, one, required, timestamp } from './runtime.ts';
import type { Sql } from './runtime.ts';
import { businessSettings } from './business-policy.ts';

type Visual = z.output<typeof visualThemeConfig>;
type Library = z.output<typeof businessEndpoints.visualLibrary.response>;
type Release = Library['items'][number];
type Platform = z.output<typeof businessEndpoints.platformSettings.response>;
type Row = Omit<Release, 'createdAt' | 'base'> & {
  createdAt: Date;
  artifact: string;
};
export const compiledKeys = customerThemeCatalogue.map((manifest) => ({
  themeId: manifest.id,
  version: manifest.version,
}));
const baseKey = (text: string) => {
  const [themeId = '', version = ''] = text.split('@');
  return { themeId, version };
};
const part = `v.theme_id AS "themeId",v.version::text,v.compiled_artifact AS artifact,
  v.status,COALESCE(v.manifest->>'name',d.display_name) AS name,d.exclusive_restaurant_id AS "exclusiveRestaurantId",
  v.visual_config AS config,v.created_at AS "createdAt"`;
const joined =
  'FROM dineflow.theme_versions v JOIN dineflow.theme_definitions d USING (theme_id)';
const shape = ({ artifact, createdAt, ...row }: Row): Release => ({
  ...row,
  base: baseKey(artifact),
  createdAt: timestamp(createdAt),
});
export const hasCompiled = (artifact: string) =>
  compiledKeys.some((key) => artifact === key.themeId + '@' + key.version);

function readable(config: Visual) {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5]
      .map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return channels.reduce(
      (sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0),
      0,
    );
  };
  const a = luminance(config.tokens.surface),
    b = luminance(config.tokens.foreground);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5;
}
export function safeVisual(value: unknown) {
  const config = visualThemeConfig.safeParse(value);
  return config.success && readable(config.data) ? config.data : null;
}

export async function readPlatform(db: Sql): Promise<Platform> {
  const row = await one<{ configuration: Platform }>(
    db,
    'SELECT configuration FROM dineflow.platform_settings WHERE singleton',
  );
  return (
    row?.configuration ?? {
      ...platformDefaults,
      warningThresholds: [...platformDefaults.warningThresholds],
    }
  );
}

type Candidate = {
  themeId: string;
  version: string;
  artifact: string;
  visual: unknown;
  config: unknown;
  source: 'branch' | 'restaurant';
};
export async function presentationFor(db: Sql): Promise<Candidate | undefined> {
  const { policy } = await businessSettings(db);
  const platform = await readPlatform(db);
  const { rows } = await db.query<Candidate>(
    `
    WITH picks AS (
      SELECT theme_id,version,'branch' AS source,1 AS rank FROM dineflow.branch_theme_assignments
      WHERE branch_id=dineflow.current_branch()
      UNION ALL SELECT theme_id,version,'restaurant',2 FROM dineflow.restaurant_theme_assignments
      WHERE restaurant_id=dineflow.current_restaurant()
      UNION ALL SELECT $1::text,$2::int,'restaurant',3
    )
    SELECT p.theme_id AS "themeId",p.version::text,v.compiled_artifact AS artifact,v.visual_config AS visual,v.configuration AS config,p.source
    FROM picks p JOIN dineflow.theme_versions v USING(theme_id,version)
    JOIN dineflow.theme_definitions d USING(theme_id)
    WHERE v.status='published' AND v.sdk_version=1
      AND (d.visibility='shared' OR d.exclusive_restaurant_id=dineflow.current_restaurant())
    ORDER BY p.rank`,
    [
      platform.defaultTheme?.themeId ?? null,
      platform.defaultTheme?.version ?? null,
    ],
  );
  return rows.find(
    (row) =>
      hasCompiled(row.artifact) &&
      (!row.visual || safeVisual(row.visual)) &&
      (policy.permittedThemes === null ||
        policy.permittedThemes.includes(row.themeId)),
  );
}

export async function pickRelease(
  db: Sql,
  key: { themeId: string; version: string },
  restaurantId: string | undefined,
) {
  const row = required(
    await one<{
      config: unknown;
      visual: unknown;
      artifact: string;
      exclusiveRestaurantId: string | null;
    }>(
      db,
      `SELECT v.configuration AS config,v.visual_config AS visual,v.compiled_artifact AS artifact,d.exclusive_restaurant_id AS "exclusiveRestaurantId"
     ${joined} WHERE v.theme_id=$1 AND v.version=$2 AND v.status='published' AND v.sdk_version=1`,
      [key.themeId, key.version],
    ),
    'Published theme unavailable',
  );
  if (row.exclusiveRestaurantId && row.exclusiveRestaurantId !== restaurantId)
    fail(403, 'FORBIDDEN', 'Exclusive theme scope does not match');
  if (!hasCompiled(row.artifact) || (row.visual && !safeVisual(row.visual)))
    fail(
      409,
      'CAPABILITY_UNAVAILABLE',
      'The theme requires a valid compiled renderer',
    );
  if (restaurantId) {
    const allowed = (await businessSettings(db)).policy.permittedThemes;
    if (allowed !== null && !allowed.includes(key.themeId))
      fail(
        403,
        'FORBIDDEN',
        'The theme is outside this restaurant entitlement',
      );
  }
  return row;
}

export async function eligibleThemes(db: Sql, restaurantId: string) {
  const { policy } = await businessSettings(db);
  const { rows } = await db.query<{
    themeId: string;
    version: string;
    name: string;
    artifact: string;
    visual: unknown;
  }>(dbQuery(), [restaurantId]);
  return rows
    .filter(
      (row) =>
        hasCompiled(row.artifact) &&
        (!row.visual || safeVisual(row.visual)) &&
        (policy.permittedThemes === null ||
          policy.permittedThemes.includes(row.themeId)),
    )
    .map(({ themeId, version, name }) => ({ themeId, version, name }));
}
function dbQuery() {
  return `SELECT v.theme_id AS "themeId",v.version::text,COALESCE(d.display_name,v.theme_id) AS name,
    v.compiled_artifact AS artifact,v.visual_config AS visual ${joined}
    WHERE v.status='published' AND v.sdk_version=1 AND (d.visibility='shared' OR d.exclusive_restaurant_id=$1)
    ORDER BY v.theme_id,v.version DESC LIMIT 200`;
}

export const visualHandlers: Handlers<
  'visualLibrary' | 'visualHistory' | 'saveVisualDraft' | 'releaseVisual'
> = {
  visualLibrary(ctx) {
    return authorized(ctx, async ({ db }) => {
      const result = await db.query<Row>(
        `SELECT DISTINCT ON (v.theme_id) ${part} ${joined} WHERE v.visual_config IS NOT NULL
        AND ($1::text IS NULL OR v.theme_id>$1) ORDER BY v.theme_id,v.version DESC LIMIT $2`,
        [ctx.query.cursor ?? null, ctx.query.limit + 1],
      );
      const items = result.rows.slice(0, ctx.query.limit).map(shape);
      return {
        items,
        nextCursor:
          result.rows.length > ctx.query.limit
            ? (items.at(-1)?.themeId ?? null)
            : null,
        compiled: compiledKeys,
      };
    });
  },
  visualHistory(ctx) {
    return authorized(ctx, async ({ db }) => {
      const { rows } = await db.query<Row>(
        `SELECT ${part} ${joined} WHERE v.theme_id=$1 AND v.visual_config IS NOT NULL
        AND ($2::int IS NULL OR v.version<$2) ORDER BY v.version DESC LIMIT 26`,
        [ctx.query.themeId, ctx.query.cursor ?? null],
      );
      const items = rows.slice(0, 25).map(shape);
      return {
        items,
        nextCursor: rows.length > 25 ? (items.at(-1)?.version ?? null) : null,
      };
    });
  },
  saveVisualDraft(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const { name, exclusiveRestaurantId, base, config } = ctx.body;
      const themeId = ctx.body.themeId ?? 'design-' + randomUUID();
      const artifact = base.themeId + '@' + base.version;
      if (!hasCompiled(artifact))
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'Choose a registered compiled renderer',
        );
      const visibility = exclusiveRestaurantId ? 'exclusive' : 'shared';
      if (exclusiveRestaurantId) {
        await db.query("SELECT set_config('dineflow.restaurant_id',$1,true)", [
          exclusiveRestaurantId,
        ]);
        required(
          await one(
            db,
            'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=$1',
            [exclusiveRestaurantId],
          ),
          'Exclusive restaurant unavailable',
        );
      }
      if (!ctx.body.themeId)
        await db.query(
          'INSERT INTO dineflow.theme_definitions(theme_id,visibility,exclusive_restaurant_id,display_name) VALUES ($1,$2,$3,$4)',
          [themeId, visibility, exclusiveRestaurantId, name],
        );
      const definition = required(
        await one<{
          display_name: string | null;
          exclusive_restaurant_id: string | null;
        }>(
          db,
          'SELECT display_name,exclusive_restaurant_id FROM dineflow.theme_definitions WHERE theme_id=$1 FOR UPDATE',
          [themeId],
        ),
      );
      if (
        !definition.display_name ||
        definition.exclusive_restaurant_id !== exclusiveRestaurantId
      )
        fail(
          409,
          'CONFLICT',
          'Duplicate the visual design to change its sharing scope',
        );
      const last = await one<{ version: number; status: string }>(
        db,
        'SELECT version,status FROM dineflow.theme_versions WHERE theme_id=$1 ORDER BY version DESC LIMIT 1',
        [themeId],
      );
      const version =
        last?.status === 'draft' ? last.version : (last?.version ?? 0) + 1;
      const appearance = {
        tokens: config.tokens,
        density: config.spacing === 'compact' ? 'compact' : 'comfortable',
      };
      await db.query(
        `INSERT INTO dineflow.theme_versions(theme_id,version,sdk_version,compiled_artifact,status,manifest,configuration,visual_config)
        VALUES($1,$2,1,$3,'draft',$4::jsonb,$5::jsonb,$6::jsonb)
        ON CONFLICT (theme_id,version) DO UPDATE SET compiled_artifact=EXCLUDED.compiled_artifact,manifest=EXCLUDED.manifest,
          configuration=EXCLUDED.configuration,visual_config=EXCLUDED.visual_config WHERE theme_versions.status='draft'`,
        [
          themeId,
          version,
          artifact,
          JSON.stringify({
            id: themeId,
            version: String(version),
            name,
            sdkVersion: 1,
            visibility,
          }),
          JSON.stringify(appearance),
          JSON.stringify(config),
        ],
      );
      await db.query(
        'UPDATE dineflow.theme_definitions SET display_name=$2 WHERE theme_id=$1',
        [themeId, name],
      );
      await identityAudit(
        db,
        actor.id,
        'visual_theme.draft_saved',
        themeId + '@' + version,
      );
      return shape(
        required(
          await one<Row>(
            db,
            `SELECT ${part} ${joined} WHERE v.theme_id=$1 AND v.version=$2`,
            [themeId, version],
          ),
        ),
      );
    });
  },
  releaseVisual(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const { themeId, version, action } = ctx.body;
      required(
        await one(
          db,
          'SELECT theme_id FROM dineflow.theme_definitions WHERE theme_id=$1 AND display_name IS NOT NULL FOR UPDATE',
          [themeId],
        ),
      );
      const release = required(
        await one<Row>(
          db,
          `SELECT ${part} ${joined} WHERE v.theme_id=$1 AND v.version=$2 AND v.visual_config IS NOT NULL`,
          [themeId, version],
        ),
      );
      if (
        action === 'publish' &&
        (release.status !== 'draft' ||
          !safeVisual(release.config) ||
          !hasCompiled(release.artifact))
      )
        fail(
          409,
          'CONFLICT',
          'A valid draft with readable colors and a compiled renderer is required',
        );
      const status = action === 'publish' ? 'published' : 'withdrawn';
      await db.query(
        'UPDATE dineflow.theme_versions SET status=$3 WHERE theme_id=$1 AND version=$2',
        [themeId, version, status],
      );
      await identityAudit(
        db,
        actor.id,
        'visual_theme.' + status,
        themeId + '@' + version,
      );
      return shape({ ...release, status });
    });
  },
};
