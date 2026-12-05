import { generativeTheme } from './generativeTheme';
import { slotPath } from './slotPath';
import type {
  ColorValue,
  IntentAlign,
  IntentCompositeLeaf,
  IntentContainerNode,
  IntentJustify,
  IntentLeaf,
  IntentMediaSource,
  IntentNode,
  IntentProblem,
  IntentTextAlign,
  SlotValues,
  TypeRole,
} from './slideIntentModel';

interface ResolvedBase {
  path: string;
  weight?: number;
  width?: number;
  height?: number;
}

export interface ResolvedContainer extends ResolvedBase {
  kind: 'stack' | 'row' | 'grid' | 'layer';
  children: ResolvedNode[];
  gap: number;
  padding: [number, number];
  align?: IntentAlign;
  justify: IntentJustify;
  columns: number;
  fill?: ColorValue;
  radius?: boolean;
  shape?: 'rect' | 'ellipse';
  hug?: boolean;
}

export interface ResolvedText extends ResolvedBase {
  kind: 'text';
  text: string;
  prefix: string;
  bullets: boolean;
  role: TypeRole;
  color?: ColorValue;
  align?: IntentTextAlign;
  font?: string;
  size?: number;
  fontWeight?: number;
}

export interface ResolvedMedia extends ResolvedBase {
  kind: 'media';
  source?: IntentMediaSource;
}

export interface ResolvedShape extends ResolvedBase {
  kind: 'shape';
  shape: 'rect' | 'ellipse' | 'rounded-rect';
  fill: ColorValue;
}

export interface ResolvedSpacer extends ResolvedBase {
  kind: 'spacer';
}

export type ResolvedNode =
  ResolvedContainer | ResolvedText | ResolvedMedia | ResolvedShape | ResolvedSpacer;

export interface ExpandResult {
  root?: ResolvedNode;
  problems: IntentProblem[];
}

const containerKinds = new Set(['stack', 'row', 'grid', 'layer']);
const leafKinds = new Set(['heading', 'text', 'bullets', 'media', 'stat', 'cta', 'icon']);
const knownKinds = new Set([...containerKinds, ...leafKinds, 'repeat', 'shape', 'spacer']);
const errorProblems = new Set<IntentProblem['problem']>([
  'missing-required-slot',
  'invalid-slot',
  'unknown-layout',
  'invalid-tree',
  'too-many-items',
  'too-few-items',
]);
const MAX_TREE_DEPTH = 8;
const MAX_TREE_NODES = 80;
const MAX_REPEAT_ITEMS = 12;

function editDistance(left: string, right: string) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    let diagonal = previous[0] ?? 0;
    previous[0] = row;
    for (let column = 1; column <= right.length; column += 1) {
      const above = previous[column] ?? 0;
      previous[column] = Math.min(
        above + 1,
        (previous[column - 1] ?? 0) + 1,
        diagonal + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[right.length] ?? 0;
}

function closest(name: string, candidates: Iterable<string>) {
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = editDistance(name.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best && bestDistance <= Math.max(2, Math.floor(name.length / 3)) ? best : undefined;
}

function isError(problem: IntentProblem) {
  return errorProblems.has(problem.problem);
}

function padding(value: IntentContainerNode['padding']): [number, number] {
  if (Array.isArray(value)) return [value[0] ?? 0, value[1] ?? 0];
  return [value ?? 0, value ?? 0];
}

function sizing(node: IntentNode) {
  return {
    ...(node.weight !== undefined ? { weight: node.weight } : {}),
    ...(node.width !== undefined ? { width: node.width } : {}),
    ...(node.height !== undefined ? { height: node.height } : {}),
  };
}

function asText(value: unknown) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function asItems(value: unknown) {
  if (Array.isArray(value)) {
    const items = value.map(asText);
    return items.every((item) => item !== undefined) ? items : undefined;
  }
  const text = asText(value);
  return text === undefined ? undefined : text.split('\n');
}

function asMediaSource(value: unknown): IntentMediaSource | undefined | false {
  if (value === undefined || value === null || value === '' || value === 'placeholder')
    return undefined;
  if (typeof value === 'string') return /^https?:\/\//i.test(value) ? { url: value } : false;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = (['assetId', 'url', 'mediaRef'] as const).filter(
    (key) => typeof record[key] === 'string' && record[key],
  );
  if (keys.length !== 1 || Object.keys(record).length !== 1) return false;
  const key = keys[0] as 'assetId' | 'url' | 'mediaRef';
  return { [key]: record[key] as string };
}

// Walks a template tree with slot values, producing a concrete tree ready for the solver.
class Expander {
  readonly problems: IntentProblem[] = [];

  constructor(private readonly slots: SlotValues) {}

  expand(node: IntentNode, scopePath: string, structuralPath: string): ResolvedNode[] {
    switch (node.kind) {
      case 'stack':
      case 'row':
      case 'grid':
      case 'layer':
        return [this.container(node, scopePath, structuralPath)];
      case 'repeat':
        return this.repeat(node, scopePath, structuralPath);
      case 'shape':
        return [
          {
            kind: 'shape',
            path: structuralPath,
            shape: node.shape ?? 'rect',
            fill: node.fill ?? 'accent',
            ...sizing(node),
          },
        ];
      case 'spacer':
        return [{ kind: 'spacer', path: structuralPath, ...sizing(node) }];
      default:
        return this.leaf(node, scopePath, structuralPath);
    }
  }

  private container(
    node: IntentContainerNode,
    scopePath: string,
    structuralPath: string,
  ): ResolvedContainer {
    return {
      kind: node.kind,
      path: structuralPath,
      children: node.children.flatMap((child, index) =>
        this.expand(child, scopePath, `${structuralPath}.${index}`),
      ),
      gap: node.gap ?? 0,
      padding: padding(node.padding),
      ...(node.align ? { align: node.align } : {}),
      justify: node.justify ?? 'start',
      columns: Math.max(1, Math.floor(node.columns ?? 2)),
      ...(node.fill ? { fill: node.fill } : {}),
      ...(node.radius ? { radius: true } : {}),
      ...(node.shape ? { shape: node.shape } : {}),
      ...(node.hug ? { hug: true } : {}),
      ...sizing(node),
    };
  }

  private repeat(
    node: Extract<IntentNode, { kind: 'repeat' }>,
    scopePath: string,
    structuralPath: string,
  ) {
    const path = slotPath.join(scopePath, node.slot);
    const value = slotPath.get(this.slots, path);
    if (value === undefined) {
      this.problems.push({
        slot: path,
        problem: 'missing-required-slot',
        message: `${path} needs a list.`,
      });
      return [];
    }
    if (!Array.isArray(value)) {
      this.problems.push({
        slot: path,
        problem: 'invalid-slot',
        message: `${path} must be a list.`,
      });
      return [];
    }
    const min = node.min ?? 1;
    const max = Math.min(node.max ?? MAX_REPEAT_ITEMS, MAX_REPEAT_ITEMS);
    if (value.length < min) {
      this.problems.push({
        slot: path,
        problem: 'too-few-items',
        message: `${path} needs at least ${min} items.`,
      });
    }
    if (value.length > max) {
      this.problems.push({
        slot: path,
        problem: 'too-many-items',
        message: `${path} accepts at most ${max} items.`,
      });
    }
    const itemSlots = templateSlotNames(node.template);
    return value.slice(0, max).flatMap((item, index) => {
      const itemPath = slotPath.join(path, index);
      if (itemSlots.size > 0 && item && typeof item === 'object' && !Array.isArray(item)) {
        this.reportUnknown(item as Record<string, unknown>, itemSlots, itemPath);
      }
      return this.expand(node.template, itemPath, `${structuralPath}[${index}]`);
    });
  }

  reportUnknown(values: Record<string, unknown>, known: Set<string>, scopePath: string) {
    for (const key of Object.keys(values)) {
      if (known.has(key)) continue;
      const suggestion = closest(key, known);
      this.problems.push({
        slot: slotPath.join(scopePath, key),
        problem: 'unknown-slot',
        ...(suggestion ? { suggestion } : {}),
        message: `Unknown slot "${key}"${suggestion ? ` — did you mean ${suggestion}?` : ''}. Known: ${[...known].join(', ')}.`,
      });
    }
  }

  private leaf(node: IntentLeaf, scopePath: string, structuralPath: string): ResolvedNode[] {
    const slot = node.slot ?? '';
    const path = slot === '.' ? scopePath : slot ? slotPath.join(scopePath, slot) : structuralPath;
    const value = slot ? slotPath.get(this.slots, path) : undefined;
    const missing =
      value === undefined ||
      value === null ||
      value === '' ||
      (Array.isArray(value) && value.length === 0);

    if (node.kind === 'media') {
      if (missing && node.optional) return [];
      const source = asMediaSource(value);
      if (source === false) {
        this.problems.push({
          slot: path,
          problem: 'invalid-slot',
          message: `${path} must be {assetId}, {url}, {mediaRef}, or an https URL.`,
        });
        return [];
      }
      return [{ kind: 'media', path, ...(source ? { source } : {}), ...sizing(node) }];
    }

    if (missing) {
      if (node.optional) return [];
      this.problems.push({
        slot: path,
        problem: 'missing-required-slot',
        message: `${path} is required.`,
      });
      return [];
    }

    switch (node.kind) {
      case 'stat':
        return this.stat(node, value, path, structuralPath);
      case 'cta':
        return this.cta(node, value, path, structuralPath);
      case 'icon':
        return this.icon(node, value, path, structuralPath);
      default: {
        const bullets = node.kind === 'bullets';
        const content = bullets ? asItems(value) : asText(value);
        if (content === undefined) {
          this.problems.push({
            slot: path,
            problem: 'invalid-slot',
            message: `${path} must be ${bullets ? 'a list of strings' : 'a string'}.`,
          });
          return [];
        }
        return [
          {
            kind: 'text',
            path,
            text: Array.isArray(content) ? content.join('\n') : content,
            prefix: node.prefix ?? '',
            bullets,
            role: node.role ?? (node.kind === 'heading' ? 'heading' : 'body'),
            ...(node.color ? { color: node.color } : {}),
            ...(node.align ? { align: node.align } : {}),
            ...(node.font ? { font: node.font } : {}),
            ...(node.size !== undefined ? { size: node.size } : {}),
            ...(node.fontWeight !== undefined ? { fontWeight: node.fontWeight } : {}),
            ...sizing(node),
          },
        ];
      }
    }
  }

  private stat(
    node: IntentCompositeLeaf,
    value: unknown,
    path: string,
    structuralPath: string,
  ): ResolvedNode[] {
    const record =
      typeof value === 'object' && value && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : { value };
    const statValue = asText(record.value);
    const label = asText(record.label);
    if (statValue === undefined) {
      this.problems.push({
        slot: path,
        problem: 'invalid-slot',
        message: `${path} must be {value, label?}.`,
      });
      return [];
    }
    this.reportUnknown(record, new Set(['value', 'label']), path);
    const align = node.align ?? 'center';
    return [
      {
        kind: 'stack',
        path: structuralPath,
        gap: 8,
        padding: [0, 0],
        justify: 'start',
        columns: 1,
        children: [
          {
            kind: 'text',
            path: slotPath.join(path, 'value'),
            text: statValue,
            prefix: '',
            bullets: false,
            role: 'display',
            size: 120,
            align,
            ...(node.color ? { color: node.color } : {}),
          },
          ...(label !== undefined
            ? [
                {
                  kind: 'text',
                  path: slotPath.join(path, 'label'),
                  text: label,
                  prefix: '',
                  bullets: false,
                  role: 'body',
                  color: 'muted',
                  align,
                } as ResolvedText,
              ]
            : []),
        ],
        ...sizing(node),
      },
    ];
  }

  private cta(
    node: IntentCompositeLeaf,
    value: unknown,
    path: string,
    structuralPath: string,
  ): ResolvedNode[] {
    const text = asText(value);
    if (text === undefined) {
      this.problems.push({
        slot: path,
        problem: 'invalid-slot',
        message: `${path} must be a string.`,
      });
      return [];
    }
    return [
      {
        kind: 'stack',
        path: structuralPath,
        hug: true,
        fill: node.color ?? 'accent',
        radius: true,
        gap: 0,
        padding: [22, 52],
        justify: 'center',
        columns: 1,
        children: [
          {
            kind: 'text',
            path,
            text,
            prefix: '',
            bullets: false,
            role: 'label',
            size: 30,
            color: 'background',
            align: 'center',
          },
        ],
        ...sizing(node),
      },
    ];
  }

  private icon(
    node: IntentCompositeLeaf,
    value: unknown,
    path: string,
    structuralPath: string,
  ): ResolvedNode[] {
    const glyph = value === true ? '' : asText(value);
    if (glyph === undefined) {
      this.problems.push({
        slot: path,
        problem: 'invalid-slot',
        message: `${path} must be a short glyph string or true.`,
      });
      return [];
    }
    return [
      {
        kind: 'stack',
        path: structuralPath,
        shape: 'ellipse',
        fill: node.color ?? 'accent',
        width: node.width ?? 88,
        height: node.height ?? 88,
        gap: 0,
        padding: [0, 0],
        justify: 'center',
        columns: 1,
        children: glyph
          ? [
              {
                kind: 'text',
                path,
                text: glyph,
                prefix: '',
                bullets: false,
                role: 'label',
                size: 36,
                color: 'background',
                align: 'center',
              },
            ]
          : [],
      },
    ];
  }
}

function templateSlotNames(node: IntentNode, names = new Set<string>()): Set<string> {
  if ('children' in node) node.children.forEach((child) => templateSlotNames(child, names));
  else if (node.kind === 'repeat') names.add(node.slot);
  else if ('slot' in node && node.slot && node.slot !== '.') names.add(node.slot);
  return names;
}

function describeSlots(node: IntentNode): string[] {
  if ('children' in node) return node.children.flatMap(describeSlots);
  if (node.kind === 'repeat') {
    const inner = describeSlots(node.template);
    const count = node.min === node.max ? `${node.min ?? ''}` : '';
    const item =
      node.template.kind === 'stat'
        ? '{value, label?}'
        : inner.length
          ? `{${inner.join(', ')}}`
          : '';
    return [`${node.slot}[${count}]${item}`];
  }
  if (!('slot' in node) || !node.slot || node.slot === '.') return [];
  const suffix = node.kind === 'bullets' ? '[]' : node.kind === 'stat' ? '{value, label?}' : '';
  return [`${node.slot}${suffix}${node.optional ? '?' : ''}`];
}

function signature(name: string, tree: IntentNode) {
  return `${name}(${describeSlots(tree).join(', ')})`;
}

function expand(tree: IntentNode, slots: SlotValues): ExpandResult {
  const expander = new Expander(slots);
  const known = templateSlotNames(tree);
  expander.reportUnknown(slots, known, '');
  const [root] = expander.expand(tree, '', '@');
  const problems = expander.problems;
  return { ...(root && !problems.some(isError) ? { root } : {}), problems };
}

const inlineKeys: Record<string, string[]> = {
  heading: ['text'],
  text: ['text'],
  bullets: ['items'],
  media: ['source'],
  stat: ['value', 'label'],
  cta: ['text'],
  icon: ['glyph'],
};

function validateTreeNode(
  node: unknown,
  path: string,
  depth: number,
  counter: { nodes: number },
): string | undefined {
  counter.nodes += 1;
  if (counter.nodes > MAX_TREE_NODES) return `tree has more than ${MAX_TREE_NODES} nodes.`;
  if (depth > MAX_TREE_DEPTH) return `${path} is nested deeper than ${MAX_TREE_DEPTH} levels.`;
  if (!node || typeof node !== 'object' || Array.isArray(node)) return `${path} must be an object.`;
  const record = node as Record<string, unknown>;
  const kind = record.kind;
  if (typeof kind !== 'string' || !knownKinds.has(kind)) {
    const suggestion = typeof kind === 'string' ? closest(kind, knownKinds) : undefined;
    return `${path}.kind must be one of ${[...knownKinds].join(', ')}${suggestion ? ` (did you mean ${suggestion}?)` : ''}.`;
  }
  for (const key of [
    'weight',
    'width',
    'height',
    'gap',
    'columns',
    'size',
    'fontWeight',
    'min',
    'max',
  ]) {
    const value = record[key];
    if (
      value !== undefined &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10000)
    ) {
      return `${path}.${key} must be a non-negative number.`;
    }
  }
  for (const key of ['color', 'fill']) {
    if (record[key] !== undefined && !generativeTheme.isColorValue(record[key])) {
      return `${path}.${key} must be a theme token (${generativeTheme.colorTokens.join(', ')}) or #RRGGBB.`;
    }
  }
  if (record.role !== undefined && !generativeTheme.typeRoles.includes(record.role as TypeRole)) {
    return `${path}.role must be one of ${generativeTheme.typeRoles.join(', ')}.`;
  }
  if (
    record.slot !== undefined &&
    (typeof record.slot !== 'string' ||
      !(record.slot === '.' || /^[A-Za-z_][\w-]*$/.test(record.slot)))
  ) {
    return `${path}.slot must be a simple name.`;
  }
  if (containerKinds.has(kind)) {
    if (!Array.isArray(record.children)) return `${path}.children must be a list.`;
    for (let index = 0; index < record.children.length; index += 1) {
      const error = validateTreeNode(
        record.children[index],
        `${path}.children[${index}]`,
        depth + 1,
        counter,
      );
      if (error) return error;
    }
  }
  if (kind === 'repeat') {
    if (typeof record.slot !== 'string' || record.slot === '.')
      return `${path}.slot must name the list slot.`;
    return validateTreeNode(record.template, `${path}.template`, depth + 1, counter);
  }
  return undefined;
}

// Custom trees may carry content inline. Hoisting it into slots keeps a single editable shape:
// the stored tree is a template and every leaf is addressable by slot name.
function hoistInline(node: IntentNode, slots: SlotValues, used: Map<string, number>): IntentNode {
  if ('children' in node) {
    return { ...node, children: node.children.map((child) => hoistInline(child, slots, used)) };
  }
  if (node.kind === 'repeat' || node.kind === 'shape' || node.kind === 'spacer') return node;
  const keys = inlineKeys[node.kind] ?? [];
  const record = node as unknown as Record<string, unknown>;
  const inline = keys.filter((key) => record[key] !== undefined);
  let slot = node.slot;
  if (!slot) {
    const count = (used.get(node.kind) ?? 0) + 1;
    used.set(node.kind, count);
    slot = count === 1 ? node.kind : `${node.kind}${count}`;
  }
  const stripped = Object.fromEntries(
    Object.entries(record).filter(([key]) => !keys.includes(key)),
  );
  if (inline.length > 0 && slots[slot] === undefined) {
    if (node.kind === 'stat')
      slots[slot] = {
        value: record.value,
        ...(record.label !== undefined ? { label: record.label } : {}),
      };
    else slots[slot] = record[inline[0] as string];
  }
  return { ...(stripped as unknown as IntentNode), slot } as IntentNode;
}

function normalizeTree(
  tree: unknown,
  slots: SlotValues,
): { tree?: IntentNode; slots: SlotValues; problems: IntentProblem[] } {
  const error = validateTreeNode(tree, 'tree', 0, { nodes: 0 });
  if (error)
    return { slots, problems: [{ slot: 'tree', problem: 'invalid-tree', message: error }] };
  const nextSlots = { ...slots };
  const normalized = hoistInline(tree as IntentNode, nextSlots, new Map());
  const explicit = new Set<string>();
  const collect = (node: IntentNode) => {
    if ('children' in node) node.children.forEach(collect);
    else if ('slot' in node && node.slot && node.slot !== '.' && node.kind !== 'repeat') {
      if (explicit.has(node.slot)) throw new Error(node.slot);
      explicit.add(node.slot);
    }
  };
  try {
    collect(normalized);
  } catch (duplicate) {
    return {
      slots,
      problems: [
        {
          slot: 'tree',
          problem: 'invalid-tree',
          message: `Slot "${(duplicate as Error).message}" is used twice in the tree.`,
        },
      ],
    };
  }
  return { tree: normalized, slots: nextSlots, problems: [] };
}

export const intentTemplate = { closest, expand, normalizeTree, signature };
