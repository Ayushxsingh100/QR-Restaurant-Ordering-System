import type { z } from 'zod';
import { phase1Endpoints } from './phase1.ts';

const categoryId = '10000000-0000-4000-8000-000000000010';
const itemId = '10000000-0000-4000-8000-000000000011';

// Synthetic UI fixtures. Tokens are placeholders and authenticate nowhere.
export const phase1Fixtures = {
  operationsRealtime: {
    project: 'abcdefghijklmnopqrst',
    publicKey: 'sb_publishable_synthetic_fixture_only',
    topic:
      'dineflow:operations:10000000-0000-4000-8000-000000000010:10000000-0000-4000-8000-000000000011',
    accessToken: 'synthetic-placeholder-never-authenticates',
    expiresAt: '2030-01-01T12:05:00Z',
  } satisfies z.output<typeof phase1Endpoints.operationsRealtime.response>,
  staffWorkspaces: {
    items: [
      {
        restaurantId: '10000000-0000-4000-8000-000000000001',
        branchId: '10000000-0000-4000-8000-000000000002',
        restaurantName: 'Eleven & Olive',
        branchName: 'Dehradun',
        timezone: 'Asia/Kolkata',
        roles: ['owner'],
      },
    ],
  } satisfies z.output<typeof phase1Endpoints.staffWorkspaces.response>,
  login: {
    status: 'mfa-verification',
    challenge: 'a'.repeat(43),
    expiresAt: '2030-01-01T12:05:00Z',
  } satisfies z.output<typeof phase1Endpoints.login.response>,
  joinDining: {
    guestToken: 'b'.repeat(43),
    expiresAt: '2030-01-01T12:30:00Z',
  } satisfies z.output<typeof phase1Endpoints.joinDining.response>,
  publicMenu: {
    restaurant: {
      slug: 'eleven-and-olive',
      name: 'Eleven & Olive',
      language: 'en-IN',
      currency: 'INR',
      branding: {
        displayName: 'Eleven & Olive',
        tagline: 'Contemporary Indian kitchen',
        logoUrl: null,
      },
    },
    branch: { name: 'Dehradun' },
    table: { label: 'Table 08' },
    theme: {
      themeId: 'modern-minimal',
      version: '1',
      config: {
        tokens: {
          surface: '#F8F7F2',
          foreground: '#202820',
          accent: '#213A2E',
        },
        density: 'comfortable',
      },
      source: 'restaurant',
    },
    guest: { canJoin: true, pinRequired: true },
    menu: {
      revision: 9,
      nextCursor: null,
      categories: [{ id: categoryId, name: 'Small plates', sortOrder: 1 }],
      items: [
        {
          id: itemId,
          categoryId,
          name: 'Tandoori Paneer',
          description: 'Charred cottage cheese and mint chutney.',
          priceMinor: 32500,
          diet: 'vegetarian',
          allergens: ['Milk'],
          variants: [],
          modifierGroups: [],
          imageUrl: null,
        },
      ],
    },
  } satisfies z.output<typeof phase1Endpoints.publicMenu.response>,
};
