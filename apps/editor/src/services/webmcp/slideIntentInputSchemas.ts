import { layoutMacros } from '../../domain/generative-ui/layoutMacros';

const shortText = { type: 'string', maxLength: 500 };
const color = { type: 'string', minLength: 1, maxLength: 20 };
const layout = { type: 'string', enum: layoutMacros.names };

const slideSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    layout,
    tree: { type: 'object' },
    slots: { type: 'object' },
    name: shortText,
    notes: { type: 'string', maxLength: 100000 },
    background: color,
  },
};

const compose = {
  type: 'object',
  additionalProperties: false,
  required: ['requestId', 'slides'],
  properties: {
    requestId: { type: 'string', minLength: 1, maxLength: 500 },
    mode: { type: 'string', enum: ['append', 'replace', 'insert'] },
    at: { type: 'integer', minimum: 1 },
    slides: { type: 'array', maxItems: 10, items: slideSchema },
  },
};

const edit = {
  type: 'object',
  additionalProperties: false,
  required: ['edits'],
  properties: {
    edits: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['slide'],
        properties: {
          slide: { type: 'integer', minimum: 1 },
          set: { type: 'object' },
          unset: {
            type: 'array',
            maxItems: 50,
            items: { type: 'string', minLength: 1, maxLength: 200 },
          },
          layout,
          background: color,
          name: shortText,
          notes: { type: 'string', maxLength: 100000 },
        },
      },
    },
  },
};

const roleStyle = {
  type: 'object',
  additionalProperties: false,
  properties: {
    font: { type: 'string', minLength: 1, maxLength: 200 },
    size: { type: 'number', minimum: 1, maximum: 1000 },
    weight: { type: 'number', minimum: 100, maximum: 1000 },
    lineHeight: { type: 'number', minimum: 0.5, maximum: 4 },
    minSize: { type: 'number', minimum: 1, maximum: 1000 },
    color,
  },
};

const setTheme = {
  type: 'object',
  additionalProperties: false,
  properties: {
    themeId: { type: 'string', minLength: 1, maxLength: 200 },
    name: { type: 'string', minLength: 1, maxLength: 200 },
    palette: {
      type: 'object',
      additionalProperties: false,
      properties: { accent: color, background: color, surface: color, text: color, muted: color },
    },
    fonts: {
      type: 'object',
      additionalProperties: false,
      properties: {
        heading: { type: 'string', minLength: 1, maxLength: 200 },
        body: { type: 'string', minLength: 1, maxLength: 200 },
      },
    },
    roles: {
      type: 'object',
      additionalProperties: false,
      properties: {
        display: roleStyle,
        heading: roleStyle,
        subheading: roleStyle,
        body: roleStyle,
        caption: roleStyle,
        label: roleStyle,
      },
    },
  },
};

export const slideIntentInputSchemas = { compose, edit, setTheme };
