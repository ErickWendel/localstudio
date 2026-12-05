import type { PresentationTheme } from '../documents/model';
import { generativeTheme } from './generativeTheme';
import type { ResolvedContainer, ResolvedNode, ResolvedText } from './intentTemplate';
import type {
  IntentFrame,
  IntentMediaSource,
  IntentProblem,
  IntentTextAlign,
  TextMeasurer,
} from './slideIntentModel';

export interface PlacedText {
  type: 'text';
  path: string;
  frame: IntentFrame;
  text: string;
  format: TextFormat;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  color: string;
  align: IntentTextAlign;
}

export interface TextFormat {
  bullets?: boolean;
  prefix?: string;
}

export interface PlacedMedia {
  type: 'media';
  path: string;
  frame: IntentFrame;
  source?: IntentMediaSource;
}

export interface PlacedShape {
  type: 'shape';
  path: string;
  frame: IntentFrame;
  shape: 'rect' | 'ellipse' | 'rounded-rect';
  fill: string;
}

export type PlacedItem = PlacedText | PlacedMedia | PlacedShape;

export interface SolveResult {
  items: PlacedItem[];
  problems: IntentProblem[];
}

interface SolveContext {
  measurer: TextMeasurer;
  theme: PresentationTheme;
  pageHeight: number;
  unit: number;
  scale: number;
}

interface Overflow {
  path: string;
  chars: number;
  needed: number;
  allotted: number;
}

const MEDIA_MIN_HEIGHT = 120;
const SHRINK_STEP = 0.92;
const MAX_SHRINK_STEPS = 14;
const UNBOUNDED_WIDTH = 100_000;

function textStyle(node: ResolvedText, context: SolveContext) {
  const role = generativeTheme.resolveRole(node.role, context.theme, context.pageHeight);
  const baseSize = node.size !== undefined ? node.size * context.unit : role.fontSize;
  const floorRatio = role.minFontSize / role.fontSize;
  return {
    fontFamily: node.font ?? role.fontFamily,
    fontSize: Math.max(baseSize * floorRatio, baseSize * context.scale),
    fontWeight: node.fontWeight ?? role.fontWeight,
    lineHeight: role.lineHeight,
    color: node.color ? generativeTheme.resolveColor(node.color, context.theme) : role.color,
  };
}

function displayText(node: ResolvedText) {
  if (node.bullets)
    return node.text
      .split('\n')
      .map((item) => `• ${item}`)
      .join('\n');
  return `${node.prefix}${node.text}`;
}

function measureText(node: ResolvedText, width: number, context: SolveContext) {
  const style = textStyle(node, context);
  return context.measurer.measure({ ...style, text: displayText(node), width });
}

function isFlexible(node: ResolvedNode) {
  if (node.weight !== undefined) return true;
  return (
    (node.kind === 'media' || node.kind === 'shape' || node.kind === 'spacer') &&
    node.height === undefined
  );
}

function flexWeight(node: ResolvedNode) {
  return node.weight ?? 1;
}

class Solver {
  readonly items: PlacedItem[] = [];
  readonly overflows: Overflow[] = [];

  constructor(private readonly context: SolveContext) {}

  private px(value: number) {
    return value * this.context.unit;
  }

  intrinsicWidth(node: ResolvedNode): number {
    if (node.width !== undefined) return this.px(node.width);
    if (node.kind === 'text') return measureText(node, UNBOUNDED_WIDTH, this.context).width;
    if (
      node.kind !== 'stack' &&
      node.kind !== 'row' &&
      node.kind !== 'grid' &&
      node.kind !== 'layer'
    )
      return 0;
    const pad = this.px(node.padding[1]) * 2;
    const widths = node.children.map((child) => this.intrinsicWidth(child));
    if (node.kind === 'row')
      return (
        pad +
        widths.reduce((sum, width) => sum + width, 0) +
        this.px(node.gap) * Math.max(0, widths.length - 1)
      );
    return pad + Math.max(0, ...widths);
  }

  // Minimum height a node needs at a given width.
  intrinsicHeight(node: ResolvedNode, width: number): number {
    if (node.height !== undefined) return this.px(node.height);
    switch (node.kind) {
      case 'text':
        return measureText(node, width, this.context).height;
      case 'media':
        return this.px(MEDIA_MIN_HEIGHT);
      case 'shape':
      case 'spacer':
        return 0;
      default:
        return this.containerHeight(node, width);
    }
  }

  private containerHeight(node: ResolvedContainer, width: number) {
    const [padY, padX] = [this.px(node.padding[0]), this.px(node.padding[1])];
    const inner = Math.max(1, width - padX * 2);
    const gap = this.px(node.gap);
    const children = node.children;
    if (children.length === 0) return padY * 2;
    if (node.kind === 'stack') {
      const heights = children.map((child) =>
        this.intrinsicHeight(child, this.childWidth(child, inner)),
      );
      return (
        padY * 2 + heights.reduce((sum, height) => sum + height, 0) + gap * (children.length - 1)
      );
    }
    if (node.kind === 'row') {
      const widths = this.columnWidths(node, inner);
      return (
        padY * 2 +
        Math.max(
          0,
          ...children.map((child, index) => this.intrinsicHeight(child, widths[index] ?? inner)),
        )
      );
    }
    if (node.kind === 'grid') {
      const columns = Math.min(node.columns, children.length);
      const cell = (inner - gap * (columns - 1)) / columns;
      const rows = Math.ceil(children.length / columns);
      const cellHeight = Math.max(0, ...children.map((child) => this.intrinsicHeight(child, cell)));
      return padY * 2 + rows * cellHeight + gap * (rows - 1);
    }
    return padY * 2 + Math.max(0, ...children.map((child) => this.intrinsicHeight(child, inner)));
  }

  private childWidth(child: ResolvedNode, inner: number) {
    if (child.width !== undefined) return Math.min(inner, this.px(child.width));
    if (child.kind !== 'text' && 'hug' in child && child.hug)
      return Math.min(inner, this.intrinsicWidth(child));
    return inner;
  }

  private columnWidths(node: ResolvedContainer, inner: number) {
    const gap = this.px(node.gap);
    const fixed = node.children.map((child) => {
      if (child.width !== undefined) return this.px(child.width);
      if (child.kind !== 'text' && 'hug' in child && child.hug) return this.intrinsicWidth(child);
      return undefined;
    });
    const free =
      inner -
      gap * Math.max(0, node.children.length - 1) -
      fixed.reduce<number>((sum, width) => sum + (width ?? 0), 0);
    const totalWeight = node.children.reduce(
      (sum, child, index) => sum + (fixed[index] === undefined ? flexWeight(child) : 0),
      0,
    );
    return node.children.map(
      (child, index) =>
        fixed[index] ?? (Math.max(0, free) * flexWeight(child)) / Math.max(totalWeight, 1e-6),
    );
  }

  place(node: ResolvedNode, frame: IntentFrame) {
    switch (node.kind) {
      case 'text':
        this.placeText(node, frame);
        return;
      case 'media':
        this.items.push({
          type: 'media',
          path: node.path,
          frame,
          ...(node.source ? { source: node.source } : {}),
        });
        return;
      case 'shape':
        this.items.push({
          type: 'shape',
          path: node.path,
          frame,
          shape: node.shape,
          fill: generativeTheme.resolveColor(node.fill, this.context.theme),
        });
        return;
      case 'spacer':
        return;
      default:
        this.placeContainer(node, frame);
    }
  }

  private placeText(node: ResolvedText, frame: IntentFrame) {
    const style = textStyle(node, this.context);
    const text = displayText(node);
    const needed = this.context.measurer.measure({ ...style, text, width: frame.width }).height;
    if (needed > frame.height + 0.5) {
      this.overflows.push({
        path: node.path,
        chars: Array.from(node.text).length,
        needed,
        allotted: frame.height,
      });
    }
    this.items.push({
      type: 'text',
      path: node.path,
      frame,
      text,
      format: node.bullets ? { bullets: true } : node.prefix ? { prefix: node.prefix } : {},
      ...style,
      align: node.align ?? 'left',
    });
  }

  private placeContainer(node: ResolvedContainer, frame: IntentFrame) {
    if (node.fill) {
      this.items.push({
        type: 'shape',
        path: `${node.path}#fill`,
        frame,
        shape: node.shape === 'ellipse' ? 'ellipse' : node.radius ? 'rounded-rect' : 'rect',
        fill: generativeTheme.resolveColor(node.fill, this.context.theme),
      });
    }
    const [padY, padX] = [this.px(node.padding[0]), this.px(node.padding[1])];
    const inner = {
      x: frame.x + padX,
      y: frame.y + padY,
      width: Math.max(1, frame.width - padX * 2),
      height: Math.max(1, frame.height - padY * 2),
    };
    if (node.kind === 'stack') this.placeStack(node, inner);
    else if (node.kind === 'row') this.placeRow(node, inner);
    else if (node.kind === 'grid') this.placeGrid(node, inner);
    else node.children.forEach((child) => this.place(child, inner));
  }

  private placeStack(node: ResolvedContainer, inner: IntentFrame) {
    const gap = this.px(node.gap);
    const children = node.children;
    if (children.length === 0) return;
    const widths = children.map((child) => this.childWidth(child, inner.width));
    const minimums = children.map((child, index) =>
      this.intrinsicHeight(child, widths[index] ?? inner.width),
    );
    const used = minimums.reduce((sum, height) => sum + height, 0) + gap * (children.length - 1);
    let extra = inner.height - used;
    const flexible = children.map(isFlexible);
    const totalWeight = children.reduce(
      (sum, child, index) => sum + (flexible[index] ? flexWeight(child) : 0),
      0,
    );
    const heights = minimums.map((height, index) =>
      extra > 0 && flexible[index] && totalWeight > 0
        ? height + (extra * flexWeight(children[index] as ResolvedNode)) / totalWeight
        : height,
    );
    if (extra < 0) this.attributeOverflow(node, -extra);
    let y = inner.y;
    let spacing = gap;
    if (extra > 0 && totalWeight === 0) {
      if (node.justify === 'center') y += extra / 2;
      else if (node.justify === 'end') y += extra;
      else if (node.justify === 'space-between' && children.length > 1)
        spacing += extra / (children.length - 1);
    }
    extra = Math.max(0, extra);
    children.forEach((child, index) => {
      const width = widths[index] ?? inner.width;
      const x =
        node.align === 'center'
          ? inner.x + (inner.width - width) / 2
          : node.align === 'end'
            ? inner.x + inner.width - width
            : inner.x;
      const height = heights[index] ?? 0;
      this.place(child, { x, y, width, height });
      y += height + spacing;
    });
  }

  private placeRow(node: ResolvedContainer, inner: IntentFrame) {
    const widths = this.columnWidths(node, inner.width);
    const gap = this.px(node.gap);
    let x = inner.x;
    node.children.forEach((child, index) => {
      const width = widths[index] ?? 0;
      const stretch =
        child.kind !== 'text' && child.height === undefined && node.align === undefined;
      const height = stretch
        ? inner.height
        : Math.min(inner.height, this.intrinsicHeight(child, width));
      const offset =
        node.align === 'end'
          ? inner.height - height
          : node.align === 'start' || stretch
            ? 0
            : (inner.height - height) / 2;
      this.place(child, { x, y: inner.y + offset, width, height });
      x += width + gap;
    });
  }

  private placeGrid(node: ResolvedContainer, inner: IntentFrame) {
    const gap = this.px(node.gap);
    const count = node.children.length;
    if (count === 0) return;
    const columns = Math.min(node.columns, count);
    const rows = Math.ceil(count / columns);
    const width = (inner.width - gap * (columns - 1)) / columns;
    const height = (inner.height - gap * (rows - 1)) / rows;
    node.children.forEach((child, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      this.place(child, {
        x: inner.x + column * (width + gap),
        y: inner.y + row * (height + gap),
        width,
        height,
      });
    });
  }

  // A stack that cannot fit is reported on its largest text so the agent knows what to shorten.
  private attributeOverflow(node: ResolvedContainer, amount: number) {
    const texts: Array<{ node: ResolvedText; height: number }> = [];
    const visit = (current: ResolvedNode, width: number) => {
      if (current.kind === 'text')
        texts.push({ node: current, height: this.intrinsicHeight(current, width) });
      else if ('children' in current) current.children.forEach((child) => visit(child, width));
    };
    visit(node, UNBOUNDED_WIDTH);
    const largest = texts.sort(
      (left, right) => Array.from(right.node.text).length - Array.from(left.node.text).length,
    )[0];
    if (!largest) return;
    const height = Math.max(1, largest.height);
    this.overflows.push({
      path: largest.node.path,
      chars: Array.from(largest.node.text).length,
      needed: height + amount,
      allotted: height,
    });
  }
}

function roundFrame(frame: IntentFrame): IntentFrame {
  return {
    x: Math.round(frame.x),
    y: Math.round(frame.y),
    width: Math.max(1, Math.round(frame.width)),
    height: Math.max(1, Math.round(frame.height)),
  };
}

function solve(
  root: ResolvedNode,
  page: { width: number; height: number },
  options: { measurer: TextMeasurer; theme: PresentationTheme },
): SolveResult {
  const unit = generativeTheme.unitScale(page.height);
  let scale = 1;
  let solver: Solver | undefined;
  for (let step = 0; step <= MAX_SHRINK_STEPS; step += 1) {
    solver = new Solver({ ...options, pageHeight: page.height, unit, scale });
    solver.place(root, { x: 0, y: 0, width: page.width, height: page.height });
    if (solver.overflows.length === 0) break;
    scale *= SHRINK_STEP;
  }
  const final = solver as Solver;
  const problems = new Map<string, IntentProblem>();
  for (const overflow of final.overflows) {
    if (overflow.path.startsWith('@') || problems.has(overflow.path)) continue;
    problems.set(overflow.path, {
      slot: overflow.path,
      problem: 'overflow',
      fitsChars: Math.max(1, Math.floor((overflow.chars * overflow.allotted) / overflow.needed)),
    });
  }
  return {
    items: final.items.map((item) => ({ ...item, frame: roundFrame(item.frame) })),
    problems: [...problems.values()],
  };
}

export const layoutSolver = { solve };
