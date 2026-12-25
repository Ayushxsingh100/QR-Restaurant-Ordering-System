import type { ThemeConfig } from '@dineflow/theme-engine';

export interface CustomerConcept {
  readonly id: string;
  readonly name: string;
  readonly layout: string;
  readonly displayFont: string;
  readonly config: ThemeConfig;
}

export const customerConcepts = [
  {
    id: 'modern-minimal',
    name: 'Modern Minimal',
    layout: 'Split welcome and photo grid',
    displayFont: 'Newsreader',
    config: {
      tokens: { surface: '#F8F7F2', foreground: '#202820', accent: '#213A2E' },
      density: 'comfortable',
    },
  },
  {
    id: 'royal-luxury',
    name: 'Royal Luxury',
    layout: 'Centred masthead and course list',
    displayFont: 'Newsreader',
    config: {
      tokens: { surface: '#181411', foreground: '#F5E5CC', accent: '#D7AD6E' },
      density: 'comfortable',
    },
  },
  {
    id: 'traditional-indian',
    name: 'Traditional Indian',
    layout: 'Framed hero and grouped category rows',
    displayFont: 'Newsreader',
    config: {
      tokens: { surface: '#FFF1DC', foreground: '#412619', accent: '#933D24' },
      density: 'comfortable',
    },
  },
  {
    id: 'fast-food',
    name: 'Fast Food',
    layout: 'Quick category strip and compact tiles',
    displayFont: 'Barlow Condensed',
    config: {
      tokens: { surface: '#FFF9E9', foreground: '#25231E', accent: '#A52D21' },
      density: 'compact',
    },
  },
  {
    id: 'cafe-classic',
    name: 'Café Classic',
    layout: 'Editorial image and printed menu board',
    displayFont: 'Newsreader',
    config: {
      tokens: { surface: '#F7ECDD', foreground: '#37291E', accent: '#69472E' },
      density: 'comfortable',
    },
  },
  {
    id: 'urban-dark',
    name: 'Urban Dark',
    layout: 'Low-profile banner and inline catalogue',
    displayFont: 'Manrope',
    config: {
      tokens: { surface: '#151A1F', foreground: '#EAF1F4', accent: '#B7EB6C' },
      density: 'compact',
    },
  },
] as const satisfies readonly CustomerConcept[];

export const categories = [
  'Small plates',
  'Mains',
  'Drinks',
  'Desserts',
] as const;
type Category = (typeof categories)[number];

export interface FixtureDish {
  readonly name: string;
  readonly description: string;
  readonly category: Category;
  readonly price: number;
  readonly diet: 'Vegetarian' | 'Vegan';
  readonly photo: number;
}

export const fixtureDishes: readonly FixtureDish[] = [
  {
    name: 'Tandoori Paneer',
    description: 'Charred cottage cheese, coriander and cool mint chutney.',
    category: 'Small plates',
    price: 325,
    diet: 'Vegetarian',
    photo: 0,
  },
  {
    name: 'Black Dal Makhani',
    description: 'Slow-cooked black lentils with tomato and cultured cream.',
    category: 'Mains',
    price: 365,
    diet: 'Vegetarian',
    photo: 1,
  },
  {
    name: 'Saffron Vegetable Biryani',
    description: 'Fragrant basmati, garden vegetables and crisp onions.',
    category: 'Mains',
    price: 415,
    diet: 'Vegan',
    photo: 2,
  },
  {
    name: 'Cucumber Lime Cooler',
    description: 'Cucumber, lime, mint and sparkling water.',
    category: 'Drinks',
    price: 185,
    diet: 'Vegan',
    photo: 3,
  },
  {
    name: 'Cardamom Cheesecake',
    description: 'Burnt Basque cheesecake with cardamom and jaggery.',
    category: 'Desserts',
    price: 295,
    diet: 'Vegetarian',
    photo: 4,
  },
  {
    name: 'Crisp Aubergine Chaat',
    description: 'Aubergine, tamarind, yoghurt and pomegranate.',
    category: 'Small plates',
    price: 285,
    diet: 'Vegetarian',
    photo: 5,
  },
];

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
export const formatMenuPrice = (amount: number) => currency.format(amount);
