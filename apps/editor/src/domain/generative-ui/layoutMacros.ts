import type { IntentNode } from './slideIntentModel';

export interface LayoutMacro {
  description: string;
  tree: IntentNode;
}

const contentPadding: [number, number] = [88, 120];

const columnCard = (withIcon: boolean): IntentNode => ({
  kind: 'stack',
  gap: 20,
  padding: 44,
  fill: 'surface',
  radius: true,
  children: [
    ...(withIcon ? [{ kind: 'icon', slot: 'icon', optional: true } as const] : []),
    { kind: 'heading', slot: 'heading', role: 'subheading' },
    { kind: 'text', slot: 'body', role: 'body', optional: true, weight: 1 },
  ],
});

// Built-in layouts. Every macro is plain tree-language data with named slots, so the catalog,
// solver, and stored intent all speak the same format.
const definitions: Record<string, LayoutMacro> = {
  title: {
    description: 'Centered opening or closing title.',
    tree: {
      kind: 'stack',
      padding: [120, 160],
      gap: 36,
      justify: 'center',
      align: 'center',
      children: [
        { kind: 'heading', slot: 'title', role: 'display', align: 'center' },
        {
          kind: 'text',
          slot: 'subtitle',
          role: 'subheading',
          color: 'muted',
          align: 'center',
          optional: true,
        },
      ],
    },
  },
  section: {
    description: 'Section divider with an optional kicker label.',
    tree: {
      kind: 'stack',
      padding: [120, 160],
      gap: 28,
      justify: 'center',
      children: [
        { kind: 'text', slot: 'kicker', role: 'label', optional: true },
        { kind: 'heading', slot: 'title', role: 'display' },
        { kind: 'shape', shape: 'rect', fill: 'accent', width: 180, height: 10 },
      ],
    },
  },
  'title-bullets': {
    description: 'Title band with a bullet list.',
    tree: {
      kind: 'stack',
      padding: contentPadding,
      gap: 48,
      children: [
        { kind: 'heading', slot: 'title' },
        { kind: 'bullets', slot: 'bullets', weight: 1 },
      ],
    },
  },
  'hero-split': {
    description: 'Large media on the left, title and subtitle on the right.',
    tree: {
      kind: 'row',
      children: [
        { kind: 'media', slot: 'media', weight: 1.1 },
        {
          kind: 'stack',
          weight: 1,
          padding: [96, 112],
          gap: 32,
          justify: 'center',
          children: [
            { kind: 'heading', slot: 'title' },
            { kind: 'text', slot: 'subtitle', role: 'subheading', color: 'muted', optional: true },
          ],
        },
      ],
    },
  },
  'media-left-bullets': {
    description: 'Media on the left, title and bullets on the right.',
    tree: {
      kind: 'row',
      padding: 80,
      gap: 80,
      children: [
        { kind: 'media', slot: 'media', weight: 1 },
        {
          kind: 'stack',
          weight: 1,
          gap: 40,
          justify: 'center',
          children: [
            { kind: 'heading', slot: 'title' },
            { kind: 'bullets', slot: 'bullets' },
          ],
        },
      ],
    },
  },
  'two-column': {
    description: 'Title over two cards with a heading and body each.',
    tree: {
      kind: 'stack',
      padding: contentPadding,
      gap: 56,
      children: [
        { kind: 'heading', slot: 'title' },
        {
          kind: 'row',
          weight: 1,
          gap: 56,
          children: [
            { kind: 'repeat', slot: 'columns', min: 2, max: 2, template: columnCard(false) },
          ],
        },
      ],
    },
  },
  'three-column': {
    description: 'Title over three cards with optional icon, heading, and body.',
    tree: {
      kind: 'stack',
      padding: contentPadding,
      gap: 56,
      children: [
        { kind: 'heading', slot: 'title' },
        {
          kind: 'row',
          weight: 1,
          gap: 48,
          children: [
            { kind: 'repeat', slot: 'columns', min: 3, max: 3, template: columnCard(true) },
          ],
        },
      ],
    },
  },
  'image-grid': {
    description: 'Title over one to four images with optional captions.',
    tree: {
      kind: 'stack',
      padding: contentPadding,
      gap: 48,
      children: [
        { kind: 'heading', slot: 'title' },
        {
          kind: 'row',
          weight: 1,
          gap: 40,
          children: [
            {
              kind: 'repeat',
              slot: 'images',
              min: 1,
              max: 4,
              template: {
                kind: 'stack',
                gap: 16,
                children: [
                  { kind: 'media', slot: 'media', weight: 1 },
                  { kind: 'text', slot: 'caption', role: 'caption', optional: true },
                ],
              },
            },
          ],
        },
      ],
    },
  },
  'big-stat': {
    description: 'One dominant number with a label.',
    tree: {
      kind: 'stack',
      padding: [120, 160],
      gap: 24,
      justify: 'center',
      align: 'center',
      children: [
        {
          kind: 'heading',
          slot: 'title',
          role: 'subheading',
          color: 'muted',
          align: 'center',
          optional: true,
        },
        { kind: 'heading', slot: 'value', role: 'display', size: 220, align: 'center' },
        { kind: 'text', slot: 'label', role: 'subheading', align: 'center' },
      ],
    },
  },
  stats: {
    description: 'Title over two to four number and label pairs.',
    tree: {
      kind: 'stack',
      padding: contentPadding,
      gap: 72,
      children: [
        { kind: 'heading', slot: 'title' },
        {
          kind: 'row',
          weight: 1,
          gap: 48,
          align: 'center',
          children: [
            {
              kind: 'repeat',
              slot: 'stats',
              min: 2,
              max: 4,
              template: { kind: 'stat', slot: '.' },
            },
          ],
        },
      ],
    },
  },
  quote: {
    description: 'Large quotation with an optional attribution.',
    tree: {
      kind: 'stack',
      padding: [140, 220],
      gap: 40,
      justify: 'center',
      children: [
        { kind: 'text', slot: 'quote', role: 'heading', size: 58, fontWeight: 600, prefix: '“' },
        { kind: 'text', slot: 'author', role: 'label', prefix: '— ', optional: true },
      ],
    },
  },
  'full-bleed-media': {
    description: 'Media covering the slide with an optional title and caption.',
    tree: {
      kind: 'layer',
      children: [
        { kind: 'media', slot: 'media' },
        {
          kind: 'stack',
          padding: [88, 120],
          gap: 16,
          justify: 'end',
          children: [
            { kind: 'heading', slot: 'title', optional: true },
            { kind: 'text', slot: 'caption', role: 'body', optional: true },
          ],
        },
      ],
    },
  },
  'closing-cta': {
    description: 'Closing title with a call-to-action button.',
    tree: {
      kind: 'stack',
      padding: [120, 160],
      gap: 40,
      justify: 'center',
      align: 'center',
      children: [
        { kind: 'heading', slot: 'title', role: 'display', align: 'center' },
        {
          kind: 'text',
          slot: 'subtitle',
          role: 'subheading',
          color: 'muted',
          align: 'center',
          optional: true,
        },
        { kind: 'cta', slot: 'cta' },
      ],
    },
  },
};

export const layoutMacros = {
  definitions,
  names: Object.keys(definitions),
};
