import { placeholderImage } from '../../domain/assets/placeholderImage';
import type { DesignElement, PresentationTheme } from '../../domain/documents/model';
import { generativeTheme } from '../../domain/generative-ui/generativeTheme';
import { intentTemplate } from '../../domain/generative-ui/intentTemplate';
import { layoutMacros } from '../../domain/generative-ui/layoutMacros';
import { layoutSolver, type PlacedItem } from '../../domain/generative-ui/layoutSolver';
import type {
  ColorValue,
  IntentBinding,
  IntentFrame,
  IntentNode,
  IntentProblem,
  SlideIntentRecord,
  SlotValues,
  TextMeasurer,
} from '../../domain/generative-ui/slideIntentModel';
import type { SlideElementInput } from '../automation/slideUpsertService';

export interface SlideIntentSource {
  layout?: string | undefined;
  tree?: IntentNode | undefined;
  slots: SlotValues;
  background?: ColorValue | undefined;
}

export interface CompileSlideIntentInput {
  intent: SlideIntentSource;
  page: { width: number; height: number };
  theme: PresentationTheme;
  measurer: TextMeasurer;
  idPrefix: string;
  previous?: {
    bindings: Record<string, IntentBinding>;
    elements: Record<string, DesignElement>;
  };
}

export interface CompiledSlideIntent {
  ok: boolean;
  elements: SlideElementInput[];
  record: SlideIntentRecord;
  background: string;
  problems: IntentProblem[];
}

const FRAME_TOLERANCE = 1;

function sanitize(path: string) {
  return path.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'root';
}

function sameFrame(left: IntentFrame, right: IntentFrame) {
  return (
    Math.abs(left.x - right.x) <= FRAME_TOLERANCE &&
    Math.abs(left.y - right.y) <= FRAME_TOLERANCE &&
    Math.abs(left.width - right.width) <= FRAME_TOLERANCE &&
    Math.abs(left.height - right.height) <= FRAME_TOLERANCE
  );
}

function elementFrame(element: DesignElement): IntentFrame {
  return { x: element.x, y: element.y, width: element.width, height: element.height };
}

// An element whose frame no longer matches the frame the solver gave it was moved by a person;
// its geometry is detached and relayouts keep it where the person put it.
function detachedFrame(
  binding: IntentBinding | undefined,
  element: DesignElement | undefined,
): IntentFrame | undefined {
  if (!binding || !element) return undefined;
  const current = elementFrame(element);
  return sameFrame(current, binding.frame) ? undefined : current;
}

function toElementInput(
  item: PlacedItem,
  elementId: string,
  frame: IntentFrame,
  zIndex: number,
): SlideElementInput {
  const common = { elementId, frame, zIndex };
  if (item.type === 'text') {
    return {
      ...common,
      type: 'text',
      content: { text: item.text },
      style: {
        fontFamily: item.fontFamily,
        fontSize: Math.round(item.fontSize * 10) / 10,
        fontWeight: item.fontWeight,
        color: item.color,
        align: item.align,
        verticalAlign: 'top',
        lineHeight: item.lineHeight,
      },
    };
  }
  if (item.type === 'shape') {
    return { ...common, type: 'shape', content: { shape: item.shape, fill: item.fill } };
  }
  return {
    ...common,
    type: 'image',
    content: item.source ?? { assetId: placeholderImage.PLACEHOLDER_IMAGE_ASSET_ID },
  };
}

function compile(input: CompileSlideIntentInput): CompiledSlideIntent {
  const { intent } = input;
  const background = intent.background ?? 'background';
  const record: SlideIntentRecord = {
    version: 1,
    ...(intent.layout ? { layout: intent.layout } : {}),
    ...(intent.tree && !intent.layout ? { tree: intent.tree } : {}),
    slots: intent.slots,
    ...(intent.background ? { background: intent.background } : {}),
    bindings: {},
  };
  const resolvedBackground = generativeTheme.resolveColor(background, input.theme);
  const failed = (problems: IntentProblem[]): CompiledSlideIntent => ({
    ok: false,
    elements: [],
    record,
    background: resolvedBackground,
    problems,
  });

  const tree = intent.layout ? layoutMacros.definitions[intent.layout]?.tree : intent.tree;
  if (!tree) {
    if (!intent.layout)
      return failed([
        { slot: 'layout', problem: 'invalid-tree', message: 'Provide layout or tree.' },
      ]);
    const suggestion = intentTemplate.closest(intent.layout, layoutMacros.names);
    return failed([
      {
        slot: 'layout',
        problem: 'unknown-layout',
        ...(suggestion ? { suggestion } : {}),
        message: `Unknown layout "${intent.layout}"${suggestion ? ` — did you mean ${suggestion}?` : ''}.`,
      },
    ]);
  }
  if (!generativeTheme.isColorValue(background)) {
    return failed([
      {
        slot: 'background',
        problem: 'invalid-slot',
        message: 'background must be a theme token or #RRGGBB.',
      },
    ]);
  }

  const expanded = intentTemplate.expand(tree, intent.slots);
  if (!expanded.root) return failed(expanded.problems);
  const solved = layoutSolver.solve(expanded.root, input.page, {
    measurer: input.measurer,
    theme: input.theme,
  });

  const previousBindings = input.previous?.bindings ?? {};
  const previousElements = input.previous?.elements ?? {};
  const usedIds = new Set<string>();
  const elements: SlideElementInput[] = [];
  for (const item of solved.items) {
    const previous = previousBindings[item.path];
    if (previous?.removed) {
      record.bindings[item.path] = previous;
      continue;
    }
    let elementId = previous?.elementId ?? `${input.idPrefix}-${sanitize(item.path)}`;
    while (usedIds.has(elementId)) elementId = `${elementId}-x`;
    usedIds.add(elementId);
    const frame = detachedFrame(previous, previousElements[elementId]) ?? item.frame;
    record.bindings[item.path] = {
      elementId,
      frame: item.frame,
      ...(item.type === 'text' ? item.format : {}),
    };
    elements.push(toElementInput(item, elementId, frame, elements.length));
  }

  return {
    ok: true,
    elements,
    record,
    background: resolvedBackground,
    problems: [...expanded.problems, ...solved.problems],
  };
}

export const slideIntentCompiler = { compile };
