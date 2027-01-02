import { photoSigner } from './photos.ts';
import type {
  menuCategory,
  menuItem,
  menuItemWrite,
} from '@dineflow/contracts';
import type { z } from 'zod';
import { authorized, parameter } from './request.ts';
import type { Handlers } from './request.ts';
import { audit, fail, missing, one, paginate, required } from './runtime.ts';
import type { Sql } from './runtime.ts';
import { readRestaurant } from './organization.ts';
import { requireFeature } from './business-policy.ts';

type Category = z.output<typeof menuCategory>;
type Item = z.output<typeof menuItem>;
type ItemWrite = z.output<typeof menuItemWrite>;
const categoryColumns =
  'category_id AS id,label AS name,sort_order AS "sortOrder",visible';

export function requireStandalone(mode: 'standalone' | 'smartdukaan') {
  if (mode !== 'standalone') {
    fail(
      409,
      'CAPABILITY_UNAVAILABLE',
      'This operation requires a qualified provider capability',
    );
  }
}

export async function menuClock(db: Sql, write: boolean) {
  const row = required(
    await one<{ menu_revision: number; timezone: string }>(
      db,
      write
        ? 'UPDATE dineflow.branches SET menu_revision=menu_revision+1 WHERE branch_id=dineflow.current_branch() AND active RETURNING menu_revision,timezone'
        : 'SELECT menu_revision,timezone FROM dineflow.branches WHERE branch_id=dineflow.current_branch() AND active FOR SHARE',
    ),
  );
  return { revision: row.menu_revision, timezone: row.timezone };
}

type Clock = { day: number; time: string };
const categorySchedule = (
  column: string,
  day: string,
  time: string,
) => `(jsonb_array_length(${column})=0 OR EXISTS (
  SELECT 1 FROM jsonb_to_recordset(${column}) AS w(day integer, opens text, closes text)
  WHERE w.day=${day} AND w.opens<=${time}::text AND w.closes>${time}::text))`;
export async function categoriesIn(
  db: Sql,
  publicOnly: boolean,
  schedule?: Clock,
) {
  const { rows } = await db.query<Category>(
    `SELECT ${categoryColumns} FROM dineflow.menu_categories
    WHERE archived_at IS NULL AND (NOT $1 OR visible)
    ${schedule ? 'AND ' + categorySchedule('weekly_hours', '$2', '$3') : ''} ORDER BY sort_order,category_id LIMIT 200`,
    schedule ? [publicOnly, schedule.day, schedule.time] : [publicOnly],
  );
  return rows;
}

// Scoped metadata plus aggregation in one query. RLS and composite joins
// constrain the items and every referenced option to the selected branch.
const itemRows = `SELECT m.menu_item_id AS id,m.category_id AS "categoryId",m.display_name AS name,
    s.description,s.price_minor::int AS "priceMinor",m.sort_order AS "sortOrder",s.diet,s.allergens,
    s.image_id AS "imageId",m.visible,s.available,s.unavailable_until AS "unavailableUntil",
    s.weekly_availability AS "weeklyAvailability",
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.variant_id,'name',v.label,'priceDeltaMinor',v.price_delta_minor) ORDER BY v.label,v.variant_id)
      FROM dineflow.standalone_variants v WHERE v.standalone_item_id=s.standalone_item_id),'[]') AS variants,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.group_id,'name',g.label,'minimum',g.minimum,'maximum',g.maximum,'options',
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',o.modifier_id,'name',o.label,'priceDeltaMinor',o.price_delta_minor) ORDER BY o.label,o.modifier_id)
        FROM dineflow.standalone_modifiers o WHERE o.standalone_item_id=s.standalone_item_id AND o.group_id=g.group_id),'[]')) ORDER BY g.label,g.group_id)
      FROM dineflow.standalone_modifier_groups g WHERE g.standalone_item_id=s.standalone_item_id),'[]') AS "modifierGroups"
  FROM dineflow.menu_items m JOIN dineflow.standalone_items s USING (restaurant_id,branch_id,standalone_item_id)
  JOIN dineflow.menu_categories c USING (restaurant_id,branch_id,category_id)
  WHERE m.archived_at IS NULL AND s.active AND c.archived_at IS NULL`;

type ReceivedItem = Omit<Item, 'unavailableUntil'> & {
  unavailableUntil: Date | string | null;
};

function itemFrom(row: ReceivedItem): Item {
  return {
    ...row,
    unavailableUntil: row.unavailableUntil
      ? new Date(row.unavailableUntil).toISOString()
      : null,
  };
}

const publicAvailability = `m.visible AND c.visible AND s.available
  AND (s.unavailable_until IS NULL OR s.unavailable_until<=now())
  AND (jsonb_array_length(s.weekly_availability)=0 OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(s.weekly_availability) AS w(day integer, opens text, closes text)
    WHERE w.day=$3 AND w.opens<=$4::text AND w.closes>$4::text))`;

export async function orderableItems(
  db: Sql,
  ids: string[],
  local: { day: number; time: string },
  scheduled?: boolean,
) {
  const result = await db.query<ReceivedItem>(
    `${itemRows} AND m.menu_item_id=ANY($1::uuid[]) AND cardinality($1::uuid[]) <= $2 AND ${publicAvailability}
    ${scheduled ? 'AND ' + categorySchedule('c.weekly_hours', '$3', '$4') : ''}`,
    [ids, 30, local.day, local.time],
  );
  return result.rows.map(itemFrom);
}

export async function itemsIn(
  db: Sql,
  cursor: string | undefined,
  limit: number,
  local?: { day: number; time: string },
  scheduled?: boolean,
) {
  const result = await db.query<ReceivedItem>(
    `${itemRows}
    AND ($1::uuid IS NULL OR (m.sort_order,m.menu_item_id) >
      (SELECT sort_order,menu_item_id FROM dineflow.menu_items WHERE menu_item_id=$1))
    AND ($3::integer IS NULL OR (${publicAvailability}))
    ${scheduled && local ? 'AND ' + categorySchedule('c.weekly_hours', '$3', '$4') : ''}
    ORDER BY m.sort_order,m.menu_item_id LIMIT $2`,
    [cursor ?? null, limit + 1, local?.day ?? null, local?.time ?? null],
  );
  return paginate(result.rows.map(itemFrom), limit);
}

function checkOptions(item: ItemWrite) {
  const names = (options: readonly { name: string }[]) =>
    new Set(options.map(({ name }) => name.toLowerCase())).size ===
    options.length;
  if (
    !names(item.variants) ||
    !names(item.modifierGroups) ||
    item.modifierGroups.some((group) => !names(group.options))
  ) {
    fail(
      400,
      'INVALID_INPUT',
      'Variant, modifier group and option names must be unique within their collection',
    );
  }
  if (item.weeklyAvailability.some(({ opens, closes }) => opens >= closes)) {
    fail(
      400,
      'INVALID_INPUT',
      'Weekly availability windows must end after their start on the same day',
    );
  }
}

async function writeItems(db: Sql, input: ItemWrite, menuId?: string) {
  checkOptions(input);
  const restaurant = await readRestaurant(db);
  requireStandalone(restaurant.mode);
  await menuClock(db, true);
  required(
    await one(
      db,
      'SELECT 1 FROM dineflow.menu_categories WHERE category_id=$1 AND archived_at IS NULL',
      [input.categoryId],
    ),
    'Menu category unavailable',
  );
  if (input.imageId)
    required(
      await one(
        db,
        'SELECT 1 FROM dineflow.media_assets WHERE media_id=$1 AND branch_id=dineflow.current_branch()',
        [input.imageId],
      ),
      'Menu image unavailable',
    );

  const values = [
    input.name,
    input.priceMinor,
    restaurant.currency,
    input.description,
    input.diet,
    [...input.allergens],
    input.imageId,
    input.available,
    input.unavailableUntil,
    JSON.stringify(input.weeklyAvailability),
  ];
  let sourceId: string;
  let itemId: string;
  if (menuId) {
    const existing = required(
      await one<{ standalone_item_id: string }>(
        db,
        "SELECT standalone_item_id FROM dineflow.menu_items WHERE menu_item_id=$1 AND mode='standalone' AND archived_at IS NULL FOR UPDATE",
        [menuId],
      ),
    );
    sourceId = existing.standalone_item_id;
    itemId = menuId;
    await db.query(
      `UPDATE dineflow.standalone_items SET name=$1,price_minor=$2,currency=$3,description=$4,diet=$5,
        allergens=$6,image_id=$7,available=$8,unavailable_until=$9,weekly_availability=$10::jsonb WHERE standalone_item_id=$11`,
      [...values, sourceId],
    );
    await db.query(
      'UPDATE dineflow.menu_items SET category_id=$2,display_name=$3,visible=$4,sort_order=$5 WHERE menu_item_id=$1',
      [itemId, input.categoryId, input.name, input.visible, input.sortOrder],
    );
    await db.query(
      'DELETE FROM dineflow.standalone_variants WHERE standalone_item_id=$1',
      [sourceId],
    );
    await db.query(
      'DELETE FROM dineflow.standalone_modifiers WHERE standalone_item_id=$1',
      [sourceId],
    );
    await db.query(
      'DELETE FROM dineflow.standalone_modifier_groups WHERE standalone_item_id=$1',
      [sourceId],
    );
  } else {
    const source = required(
      await one<{ standalone_item_id: string }>(
        db,
        `INSERT INTO dineflow.standalone_items (
      restaurant_id,branch_id,name,price_minor,currency,description,diet,allergens,image_id,available,unavailable_until,weekly_availability)
      VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
      RETURNING standalone_item_id`,
        values,
      ),
    );
    sourceId = source.standalone_item_id;
    const item = required(
      await one<{ menu_item_id: string }>(
        db,
        `INSERT INTO dineflow.menu_items
      (restaurant_id,branch_id,category_id,display_name,visible,sort_order,mode,standalone_item_id)
      VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,'standalone',$5)
      RETURNING menu_item_id`,
        [
          input.categoryId,
          input.name,
          input.visible,
          input.sortOrder,
          sourceId,
        ],
      ),
    );
    itemId = item.menu_item_id;
  }
  if (input.variants.length) {
    await db.query(
      `INSERT INTO dineflow.standalone_variants (restaurant_id,branch_id,standalone_item_id,label,price_delta_minor)
      SELECT dineflow.current_restaurant(),dineflow.current_branch(),$1,v.name,v."priceDeltaMinor"
      FROM jsonb_to_recordset($2::jsonb) AS v(name text, "priceDeltaMinor" bigint)`,
      [sourceId, JSON.stringify(input.variants)],
    );
  }
  for (const group of input.modifierGroups) {
    const stored = required(
      await one<{ group_id: string }>(
        db,
        `INSERT INTO dineflow.standalone_modifier_groups
      (restaurant_id,branch_id,standalone_item_id,label,minimum,maximum)
      VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4) RETURNING group_id`,
        [sourceId, group.name, group.minimum, group.maximum],
      ),
    );
    await db.query(
      `INSERT INTO dineflow.standalone_modifiers (restaurant_id,branch_id,standalone_item_id,group_id,label,price_delta_minor)
      SELECT dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,g.name,g."priceDeltaMinor"
      FROM jsonb_to_recordset($3::jsonb) AS g(name text,"priceDeltaMinor" bigint)`,
      [sourceId, stored.group_id, JSON.stringify(group.options)],
    );
  }
  return itemFrom(
    required(
      await one<ReceivedItem>(db, `${itemRows} AND m.menu_item_id=$1`, [
        itemId,
      ]),
    ),
  );
}

export const menuHandlers: Handlers<
  | 'createCategory'
  | 'updateCategory'
  | 'deleteCategory'
  | 'listMenu'
  | 'createItem'
  | 'updateItem'
  | 'deleteItem'
> = {
  createCategory(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', ctx.runtime.business);
      requireStandalone((await readRestaurant(db)).mode);
      await menuClock(db, true);
      const count = await one<{ count: number }>(
        db,
        'SELECT count(*)::int AS count FROM dineflow.menu_categories WHERE archived_at IS NULL',
      );
      if ((count?.count ?? 0) >= 200)
        fail(409, 'CONFLICT', 'The branch category limit has been reached');
      const category = required(
        await one<Category>(
          db,
          `INSERT INTO dineflow.menu_categories
        (restaurant_id,branch_id,label,sort_order,visible) VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3)
        RETURNING ${categoryColumns}`,
          [ctx.body.name, ctx.body.sortOrder, ctx.body.visible],
        ),
      );
      await audit(db, actor, 'menu.category_created', category.id);
      return category;
    });
  },
  updateCategory(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', ctx.runtime.business);
      requireStandalone((await readRestaurant(db)).mode);
      await menuClock(db, true);
      const category = required(
        await one<Category>(
          db,
          `UPDATE dineflow.menu_categories SET label=$2,sort_order=$3,visible=$4
        WHERE category_id=$1 AND archived_at IS NULL RETURNING ${categoryColumns}`,
          [
            parameter(ctx, 'categoryId'),
            ctx.body.name,
            ctx.body.sortOrder,
            ctx.body.visible,
          ],
        ),
      );
      await audit(db, actor, 'menu.category_updated', category.id);
      return category;
    });
  },
  deleteCategory(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', ctx.runtime.business);
      requireStandalone((await readRestaurant(db)).mode);
      await menuClock(db, true);
      const category = parameter(ctx, 'categoryId');
      if (
        await one(
          db,
          'SELECT 1 FROM dineflow.menu_items WHERE category_id=$1 AND archived_at IS NULL LIMIT 1',
          [category],
        )
      ) {
        fail(
          409,
          'CONFLICT',
          'Move or archive the active menu items before archiving this category',
        );
      }
      required(
        await one(
          db,
          'UPDATE dineflow.menu_categories SET visible=false,archived_at=now() WHERE category_id=$1 AND archived_at IS NULL RETURNING category_id',
          [category],
        ),
      );
      await audit(db, actor, 'menu.category_archived', category);
      return { ok: true };
    });
  },
  listMenu(ctx) {
    return authorized(ctx, async ({ db }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const { revision } = await menuClock(db, false);
      const listed = await itemsIn(db, ctx.query.cursor, ctx.query.limit);
      const sign = await photoSigner(db);
      return {
        ...listed,
        ...(sign && {
          items: listed.items.map((item) => ({
            ...item,
            imageUrl: sign(item.imageId),
          })),
        }),
        revision,
        categories: await categoriesIn(db, false),
      };
    });
  },
  createItem(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', ctx.runtime.business);
      const item = await writeItems(db, ctx.body);
      await audit(db, actor, 'menu.item_created', item.id);
      return item;
    });
  },
  updateItem(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', ctx.runtime.business);
      const item = await writeItems(db, ctx.body, parameter(ctx, 'itemId'));
      await audit(db, actor, 'menu.item_updated', item.id);
      return item;
    });
  },
  deleteItem(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', ctx.runtime.business);
      requireStandalone((await readRestaurant(db)).mode);
      await menuClock(db, true);
      const itemId = parameter(ctx, 'itemId');
      const item = await one<{ standalone_item_id: string }>(
        db,
        `UPDATE dineflow.menu_items SET visible=false,archived_at=now()
        WHERE menu_item_id=$1 AND mode='standalone' AND archived_at IS NULL RETURNING standalone_item_id`,
        [itemId],
      );
      if (!item) return missing('Menu item unavailable');
      await db.query(
        'UPDATE dineflow.standalone_items SET active=false WHERE standalone_item_id=$1',
        [item.standalone_item_id],
      );
      await audit(db, actor, 'menu.item_archived', itemId);
      return { ok: true };
    });
  },
};
