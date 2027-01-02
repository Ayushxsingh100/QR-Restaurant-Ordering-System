/*
 * Synthetic venue for local review. Everything is created through the public
 * API; only the founder identity and backdated timestamps touch SQL directly.
 */
import { URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const password = 'Synthetic preview passphrase 1!';
const accounts = {
  founder: 'founder@example.test',
  owner: 'owner@example.test',
  kitchen: 'kitchen@example.test',
  manager: 'manager@example.test',
  waiter: 'waiter@example.test',
};

const groups = [
  [
    'Starters',
    'Tandoor',
    [
      [
        'Punjabi Samosas',
        150,
        'Crisp pastry with spiced potato, peas and mint chutney.',
        'vegetarian',
      ],
      [
        'Achari Paneer Tikka',
        285,
        'Charred paneer, peppers and onions in a pickle-spice marinade.',
        'vegetarian',
      ],
      [
        'Aloo Tikki Chaat',
        195,
        'Potato patties, yogurt, tamarind, coriander and sev.',
        'vegetarian',
      ],
      [
        'Masala Papad',
        115,
        'Roasted papad with chopped tomato, onion and masala.',
        'vegan',
      ],
      [
        'Chicken Malai Tikka',
        335,
        'Boneless chicken in a mild cream and cardamom marinade.',
        'non-vegetarian',
      ],
    ],
  ],
  [
    'Curries',
    'Curry',
    [
      [
        'Butter Chicken',
        405,
        'Tandoor chicken in a slow-cooked tomato and butter gravy.',
        'non-vegetarian',
      ],
      [
        'Paneer Makhani',
        345,
        'Soft paneer in a silky tomato and cashew gravy.',
        'vegetarian',
      ],
      [
        'Dal Makhani',
        290,
        'Slow-simmered black lentils with butter and cream.',
        'vegetarian',
      ],
      [
        'Amritsari Chole',
        265,
        'Chickpeas with black tea, pomegranate and warming spices.',
        'vegan',
      ],
      [
        'Palak Paneer',
        320,
        'Paneer in a bright spinach gravy finished with ginger.',
        'vegetarian',
      ],
    ],
  ],
  [
    'Biryani & Breads',
    'Rice & Breads',
    [
      [
        'Vegetable Biryani',
        315,
        'Basmati layered with vegetables, mint and fried onions.',
        'vegetarian',
      ],
      [
        'Chicken Dum Biryani',
        375,
        'Saffron basmati and marinated chicken, cooked under dum.',
        'non-vegetarian',
      ],
      [
        'Jeera Rice',
        155,
        'Steamed basmati tossed with toasted cumin.',
        'vegan',
      ],
      [
        'Garlic Butter Naan',
        85,
        'Tandoor-baked naan brushed with garlic butter.',
        'vegetarian',
      ],
      [
        'Tandoori Roti',
        65,
        'Whole-wheat roti baked in the clay oven.',
        'vegan',
      ],
    ],
  ],
  [
    'South Indian',
    'South Indian',
    [
      [
        'Mysore Masala Dosa',
        245,
        'Crisp dosa, red chutney and potato masala with sambar.',
        'vegetarian',
      ],
      [
        'Idli Sambar',
        155,
        'Steamed idlis with lentil sambar and coconut chutney.',
        'vegan',
      ],
      [
        'Medu Vada',
        175,
        'Golden urad dal fritters with sambar and chutney.',
        'vegan',
      ],
      [
        'Onion Tomato Uttapam',
        205,
        'Thick rice pancake with tomato, onion and green chilli.',
        'vegan',
      ],
      [
        'Kerala Parotta',
        95,
        'Flaky, hand-layered flatbread from the griddle.',
        'vegetarian',
      ],
    ],
  ],
  [
    'Drinks & Desserts',
    'Beverages',
    [
      ['Mango Lassi', 165, 'Chilled mango yogurt with cardamom.', 'vegetarian'],
      [
        'Masala Chai',
        80,
        'Assam tea simmered with ginger, spices and milk.',
        'vegetarian',
      ],
      [
        'Fresh Lime Soda',
        125,
        'Fresh lime, sparkling water and black salt.',
        'vegan',
      ],
      [
        'Gulab Jamun',
        150,
        'Two warm milk dumplings in rose and cardamom syrup.',
        'vegetarian',
      ],
      [
        'Kesar Pista Kulfi',
        170,
        'Slow-reduced milk ice cream with saffron and pistachio.',
        'vegetarian',
      ],
    ],
  ],
];

export async function seed({ app, db, root, origin }) {
  const require = createRequire(join(root, 'apps/cloud-api/package.json'));
  const sharp = require('sharp');
  const { URI } = require('otpauth');
  const {
    phase1Endpoints,
    policyDefaults,
    workspaceDefaults,
    whiteLabelDefaults,
  } = await import('../../packages/contracts/src/index.ts');
  const { hashPassword, newSecret, digest } =
    await import('../../apps/cloud-api/src/phase1/secrets.ts');

  let address = 0;
  async function call(
    key,
    { params = {}, query = {}, body, token, idempotency, branchId } = {},
  ) {
    const endpoint = phase1Endpoints[key];
    const url = new URL(
      endpoint.path.replace(/\{(\w+)\}/g, (_, name) => params[name]),
      origin,
    );
    for (const [name, value] of Object.entries(query))
      url.searchParams.set(name, String(value));
    address += 1;
    const result = await app.inject({
      method: endpoint.method,
      url: url.pathname + url.search,
      remoteAddress: `10.1.${Math.floor(address / 250)}.${address % 250}`,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(branchId ? { 'x-dineflow-branch': branchId } : {}),
        ...(idempotency ? { 'idempotency-key': idempotency } : {}),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
    if (result.statusCode >= 300)
      throw new Error(
        `${key} returned ${result.statusCode}: ${result.payload}`,
      );
    return endpoint.response.parse(result.json());
  }

  const setupCode = newSecret();
  await db.query(
    "INSERT INTO dineflow.identities (email,kind,password_hash,mfa_setup_digest) VALUES ($1,'founder',$2,$3)",
    [accounts.founder, await hashPassword(password), digest(setupCode)],
  );
  const login = await call('login', {
    body: { email: accounts.founder, password },
  });
  const enrolment = await call('enrollMfa', {
    body: { challenge: login.challenge, setupCode },
  });
  const otp = URI.parse(enrolment.uri);
  const founder = (
    await call('verifyMfa', {
      body: { challenge: login.challenge, code: otp.generate() },
    })
  ).accessToken;

  const profile = {
    name: 'Kesar & Clay',
    slug: 'kesar-and-clay-preview',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    language: 'en-IN',
    contactEmail: 'hello@example.test',
    contactPhone: null,
    hours: [],
    branding: {
      displayName: 'Kesar & Clay',
      tagline: 'Tandoor grills and South Indian comforts',
      logoMediaId: null,
    },
  };
  const org = await call('onboard', {
    body: {
      profile,
      branch: { name: 'Rajpur Road', timezone: 'Asia/Kolkata', active: true },
      owner: { email: accounts.owner, name: 'Meera Sharma' },
      mode: 'standalone',
    },
    token: founder,
    idempotency: 'preview-tenant-0000000001',
  });
  const scope = { restaurantId: org.restaurant.id, branchId: org.branch.id };
  await call('acceptInvite', {
    body: { invitationToken: org.ownerInvitation.invitationToken, password },
  });
  const signIn = async (email) =>
    (await call('login', { body: { email, password } })).accessToken;
  const owner = await signIn(accounts.owner);
  await call('createBranch', {
    params: scope,
    token: owner,
    branchId: scope.branchId,
    body: { name: 'Amritsar', timezone: 'Asia/Kolkata', active: true },
  });
  await call('restaurantPolicy', {
    params: scope,
    body: { status: 'active', customization: 'branding' },
    token: founder,
  });
  await call('putBusinessPolicy', {
    params: scope,
    body: {
      ...policyDefaults,
      maxBranches: 3,
      maxTables: 30,
      maxStaff: 20,
      maxUploadMiB: 40,
      delegateThemes: true,
    },
    token: founder,
  });
  for (const [kind, name] of [
    ['manager', 'Anika Rao'],
    ['kitchen', 'Neha Verma'],
    ['waiter', 'Ravi Kumar'],
  ]) {
    const invitation = await call('inviteStaff', {
      params: scope,
      body: { email: accounts[kind], name, role: kind },
      token: owner,
    });
    await call('acceptInvite', {
      body: { invitationToken: invitation.invitationToken, password },
    });
  }

  const sheet = join(root, 'scripts/preview/dish-sheet.webp');
  const { width, height } = await sharp(sheet).metadata();
  async function photo(index) {
    const column = index % 5;
    const row = Math.floor(index / 5);
    const left = Math.floor((width * column) / 5) + 3;
    const top = Math.floor((height * row) / 5) + 3;
    const bytes = await sharp(sheet)
      .extract({
        left,
        top,
        width: Math.floor((width * (column + 1)) / 5) - left - 3,
        height: Math.floor((height * (row + 1)) / 5) - top - 3,
      })
      .resize(480, 480)
      .jpeg({ quality: 86 })
      .toBuffer();
    const media = await call('uploadMedia', {
      params: scope,
      body: {
        filename: `dish-${index + 1}.jpg`,
        data: bytes.toString('base64'),
      },
      token: owner,
    });
    return media.id;
  }

  await call('setKitchenStations', {
    params: scope,
    token: owner,
    body: { names: groups.map(([, station]) => station) },
  });
  const items = new Map();
  let index = 0;
  for (const [position, [name, station, dishes]] of groups.entries()) {
    const category = await call('createCategory', {
      params: scope,
      token: owner,
      body: { name, sortOrder: position, visible: true },
    });
    const list = [...dishes];
    // One dish deliberately has no photograph so fallbacks stay reviewable.
    if (station === 'Beverages')
      list.push([
        'Seasonal Sherbet',
        110,
        'Ask your server about today’s fruit.',
        'vegan',
        false,
      ]);
    for (const [dish, price, description, diet, pictured = true] of list) {
      const created = await call('createItem', {
        params: scope,
        token: owner,
        body: {
          categoryId: category.id,
          name: dish,
          description,
          priceMinor: price * 100,
          sortOrder: index,
          visible: true,
          available: dish !== 'Medu Vada',
          unavailableUntil: null,
          diet,
          allergens: dish.includes('Pista')
            ? ['Milk', 'Tree nuts']
            : dish.includes('Naan')
              ? ['Milk', 'Wheat']
              : [],
          imageId: pictured ? await photo(index) : null,
          variants: dish.includes('Biryani')
            ? [{ name: 'Family pot', priceDeltaMinor: 24000 }]
            : [],
          modifierGroups: dish.includes('Biryani')
            ? [
                {
                  name: 'Add on the side',
                  minimum: 0,
                  maximum: 2,
                  options: [
                    { name: 'Raita', priceDeltaMinor: 4000 },
                    { name: 'Mirchi salan', priceDeltaMinor: 6000 },
                  ],
                },
              ]
            : [],
          weeklyAvailability: [],
        },
      });
      await call('setItemStation', {
        params: { ...scope, itemId: created.id },
        token: owner,
        body: { station },
      });
      items.set(dish, created);
      index += 1;
    }
  }

  const tables = [];
  for (let number = 1; number <= 10; number += 1) {
    const table = await call('createTable', {
      params: scope,
      token: owner,
      body: {
        label: 'Table ' + String(number).padStart(2, '0'),
        seats: number < 6 ? 2 : number < 10 ? 4 : 6,
        active: true,
        available: number !== 9,
        sortOrder: number,
        floor: { x: 10 + ((number - 1) % 5) * 20, y: number < 6 ? 25 : 70 },
      },
    });
    const qr = await call('getQr', {
      params: { ...scope, tableId: table.id },
      token: owner,
    });
    tables.push({ ...table, qr });
  }

  const guests = new Map();
  async function guest(number) {
    let current = guests.get(number);
    if (current) return current;
    const table = tables[number - 1];
    const menu = await call('publicMenu', {
      body: { qrToken: table.qr.token },
    });
    if (!menu.guest.canJoin)
      await call('openDining', {
        params: { ...scope, tableId: table.id },
        token: owner,
        body: { durationMinutes: 480, requirePin: false },
      });
    current = (await call('joinDining', { body: { qrToken: table.qr.token } }))
      .guestToken;
    guests.set(number, current);
    return current;
  }
  async function order(
    number,
    wanted,
    { to = 'submitted', age = 0, days = 0, priority = false } = {},
  ) {
    const token = await guest(number);
    const lines = wanted.map(([name, quantity = 1, instructions = '']) => {
      const item = items.get(name);
      return {
        itemId: item.id,
        variantId: item.variants[0]?.id ?? null,
        optionIds: [],
        quantity,
        instructions,
      };
    });
    const quote = await call('orderQuote', { token, body: { lines } });
    let current = await call('orderSubmission', {
      token,
      idempotency: 'preview-' + randomUUID(),
      body: {
        lines,
        revision: quote.revision,
        expectedTotalMinor: quote.totalMinor,
      },
    });
    const staff = { ...scope, orderId: current.id };
    const act = async (action) => {
      current = await call('orderAction', {
        params: staff,
        token: owner,
        body: { action, version: current.version },
      });
    };
    const lineTo = async (action, position) => {
      current = await call('kitchenTicketProcessing', {
        params: { ...staff, orderItemId: current.lines[position].id },
        token: owner,
        idempotency: 'preview-' + randomUUID(),
        body: { action, version: current.version },
      });
    };
    if (priority) await act('priority');
    if (to !== 'submitted') await act('accept');
    if (to === 'cooking')
      for (let position = 0; position < current.lines.length; position += 1) {
        await lineTo('prepare', position);
        if (position === 0 && current.lines.length > 2)
          await lineTo('ready', position);
      }
    if (to === 'ready' || to === 'completed')
      for (let position = 0; position < current.lines.length; position += 1) {
        await lineTo('prepare', position);
        await lineTo('ready', position);
      }
    if (to === 'completed') await act('serve');
    if (age || days) {
      const shift = `${days * 24 * 60 + age} minutes`;
      for (const statement of [
        'UPDATE dineflow.operational_orders SET created_at=created_at-$2::interval,updated_at=updated_at-$2::interval WHERE order_id=$1',
        'UPDATE dineflow.kitchen_tickets SET created_at=created_at-$2::interval WHERE order_id=$1',
        'UPDATE dineflow.order_status_history SET created_at=created_at-$2::interval WHERE order_id=$1',
      ])
        // History tables may refuse edits; the sample is still usable then.
        await db.query(statement, [current.id, shift]).catch(() => {});
    }
    return { token, order: current };
  }

  const history = [
    ['Butter Chicken', 'Garlic Butter Naan', 'Mango Lassi'],
    ['Chicken Dum Biryani', 'Fresh Lime Soda'],
    ['Paneer Makhani', 'Tandoori Roti', 'Masala Chai'],
    ['Mysore Masala Dosa', 'Masala Chai'],
    ['Achari Paneer Tikka', 'Butter Chicken', 'Jeera Rice'],
    ['Dal Makhani', 'Garlic Butter Naan', 'Gulab Jamun'],
  ];
  for (let number = 0; number < 14; number += 1) {
    const sample = await order(
      5 + (number % 3),
      history[number % history.length].map((name, position) => [
        name,
        position === 0 && number % 3 === 0 ? 2 : 1,
      ]),
      { to: 'completed', days: number % 6, age: (number % 4) * 47 },
    );
    if (number === 0)
      await call('submitFeedback', {
        token: sample.token,
        body: {
          rating: 5,
          comment: 'The butter chicken was superb and service was quick.',
        },
      });
    if (number === 1)
      await call('submitFeedback', {
        token: sample.token,
        body: {
          rating: 3,
          comment: 'Biryani was good but took a while to arrive.',
        },
      });
  }

  await order(
    1,
    [
      ['Achari Paneer Tikka', 1, 'Less spicy, please'],
      ['Mango Lassi', 2],
    ],
    { age: 2, priority: true },
  );
  await order(
    2,
    [['Chicken Dum Biryani'], ['Garlic Butter Naan', 3], ['Seasonal Sherbet']],
    { age: 19 },
  );
  await order(
    3,
    [
      ['Butter Chicken'],
      ['Paneer Makhani'],
      ['Tandoori Roti', 4, 'No butter on the roti'],
    ],
    { to: 'cooking', age: 9 },
  );
  await order(
    4,
    [
      ['Mysore Masala Dosa', 2],
      ['Masala Chai', 2],
    ],
    { to: 'ready', age: 14 },
  );

  for (const [number, kind] of [
    [1, 'water'],
    [4, 'waiter'],
    [3, 'bill'],
  ])
    await call('requestService', {
      token: await guest(number),
      body: { kind },
    });
  await guest(8);

  const branding = {
    ...whiteLabelDefaults,
    welcome: {
      en: 'Order from your table whenever you are ready.',
      hi: 'अपनी मेज़ से ऑर्डर करें।',
    },
  };
  await call('updateRestaurantBrand', {
    params: scope,
    token: owner,
    body: { appearance: { ...workspaceDefaults }, branding },
  });

  const theme = { themeId: 'modern-minimal', version: '1' };
  await call('themeDraft', {
    token: founder,
    body: {
      ...theme,
      visibility: 'shared',
      exclusiveRestaurantId: null,
      config: {
        tokens: {
          surface: '#ffffff',
          foreground: '#1c1c1e',
          accent: '#0d6b4b',
        },
        density: 'comfortable',
      },
    },
  });
  await call('publishTheme', { token: founder, body: theme });
  await call('assignTheme', {
    params: scope,
    token: founder,
    body: { branchId: null, theme, expectedRevision: 0 },
  });

  const query = `?restaurant=${scope.restaurantId}&location=${scope.branchId}`;
  return {
    details: () => ({
      customerUrl: tables[0].qr.url,
      restaurantUrl: origin + '/restaurant/' + query,
      kitchenUrl: origin + '/kitchen/' + query,
      founderUrl: origin + '/founder/',
      tables: tables.map((table) => ({
        label: table.label,
        url: table.qr.url,
      })),
      accounts,
      password,
      founderCode: otp.generate(),
      restaurantId: scope.restaurantId,
      branchId: scope.branchId,
    }),
  };
}
