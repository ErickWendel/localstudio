import { defaultPresentationTheme } from '../documents/defaultPresentationTheme';
import type { PresentationTheme, ProjectDocument } from '../documents/model';
import type { ColorToken, ColorValue, TypeRole, TypeRoleStyle } from './slideIntentModel';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const REFERENCE_HEIGHT = 1080;

const colorTokens: readonly ColorToken[] = ['accent', 'background', 'surface', 'text', 'muted'];
const typeRoles: readonly TypeRole[] = [
  'display',
  'heading',
  'subheading',
  'body',
  'caption',
  'label',
];

// Sizes are 1080p pixels; `minSize` is the floor the solver may shrink a role to.
const defaultRoles: Record<TypeRole, TypeRoleStyle> = {
  display: {
    font: 'heading',
    size: 104,
    weight: 800,
    lineHeight: 1.08,
    minSize: 60,
    color: 'accent',
  },
  heading: { font: 'heading', size: 64, weight: 700, lineHeight: 1.12, minSize: 40, color: 'text' },
  subheading: { font: 'body', size: 40, weight: 600, lineHeight: 1.22, minSize: 28, color: 'text' },
  body: { font: 'body', size: 34, weight: 400, lineHeight: 1.35, minSize: 24, color: 'text' },
  caption: { font: 'body', size: 26, weight: 400, lineHeight: 1.3, minSize: 20, color: 'muted' },
  label: { font: 'heading', size: 24, weight: 700, lineHeight: 1.2, minSize: 18, color: 'accent' },
};

export interface ResolvedTypeStyle {
  fontFamily: string;
  fontSize: number;
  minFontSize: number;
  fontWeight: number;
  lineHeight: number;
  color: string;
}

function activeTheme(project: Pick<ProjectDocument, 'themeId' | 'themes'>): PresentationTheme {
  const theme = project.themeId ? project.themes?.[project.themeId] : undefined;
  return theme?.palette && theme.typography ? theme : defaultPresentationTheme;
}

function isColorToken(value: string): value is ColorToken {
  return (colorTokens as readonly string[]).includes(value);
}

function isColorValue(value: unknown): value is ColorValue {
  return typeof value === 'string' && (isColorToken(value) || HEX_COLOR.test(value));
}

function resolveColor(value: ColorValue, theme: PresentationTheme) {
  if (!isColorToken(value)) return value;
  if (value === 'muted') return theme.palette.mutedText;
  return theme.palette[value];
}

// Names a resolved color by token so reads stay in the intent vocabulary.
function tokenForColor(color: string, theme: PresentationTheme): ColorValue {
  const match = colorTokens.find(
    (token) => resolveColor(token, theme).toLowerCase() === color.toLowerCase(),
  );
  return match ?? color;
}

function unitScale(pageHeight: number) {
  return pageHeight / REFERENCE_HEIGHT;
}

function roleStyle(role: TypeRole, theme: PresentationTheme): TypeRoleStyle {
  return { ...defaultRoles[role], ...(theme.typography.roles?.[role] ?? {}) };
}

function resolveFont(font: TypeRoleStyle['font'], theme: PresentationTheme) {
  if (font === 'heading') return theme.typography.headingFontFamily;
  if (font === 'body') return theme.typography.bodyFontFamily;
  return font;
}

function resolveRole(
  role: TypeRole,
  theme: PresentationTheme,
  pageHeight: number,
): ResolvedTypeStyle {
  const style = roleStyle(role, theme);
  const unit = unitScale(pageHeight);
  return {
    fontFamily: resolveFont(style.font, theme),
    fontSize: style.size * unit,
    minFontSize: Math.min(style.size, style.minSize) * unit,
    fontWeight: style.weight,
    lineHeight: style.lineHeight,
    color: resolveColor(style.color, theme),
  };
}

export const generativeTheme = {
  activeTheme,
  colorTokens,
  isColorValue,
  resolveColor,
  resolveRole,
  roleStyle,
  tokenForColor,
  typeRoles,
  unitScale,
};
