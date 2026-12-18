// Shared vocabulary of the generative UI intent language. Agents and the prompt pipeline describe
// slides with these shapes; the solver compiles them into ordinary editable elements.

export type TypeRole = 'display' | 'heading' | 'subheading' | 'body' | 'caption' | 'label';
export type ColorToken = 'accent' | 'background' | 'surface' | 'text' | 'muted';
// A theme token or a raw `#RRGGBB` override.
export type ColorValue = string;
export type IntentAlign = 'start' | 'center' | 'end';
export type IntentJustify = 'start' | 'center' | 'end' | 'space-between';
export type IntentTextAlign = 'left' | 'center' | 'right';

export interface TypeRoleStyle {
  font: 'heading' | 'body' | (string & {});
  size: number;
  weight: number;
  lineHeight: number;
  minSize: number;
  color: ColorValue;
}

export interface IntentSpacing {
  // One number for every side, or [vertical, horizontal], in 1080p units.
  padding?: number | [number, number];
}

interface IntentNodeBase {
  weight?: number;
  width?: number;
  height?: number;
}

export interface IntentContainerNode extends IntentNodeBase, IntentSpacing {
  kind: 'stack' | 'row' | 'grid' | 'layer';
  children: IntentNode[];
  gap?: number;
  align?: IntentAlign;
  justify?: IntentJustify;
  columns?: number;
  fill?: ColorValue;
  radius?: boolean;
  shape?: 'rect' | 'ellipse';
  hug?: boolean;
}

export interface IntentRepeatNode extends IntentNodeBase {
  kind: 'repeat';
  slot: string;
  min?: number;
  max?: number;
  template: IntentNode;
}

interface IntentLeafBase extends IntentNodeBase {
  // Named slot that carries this leaf's content. `.` binds a repeat item itself.
  slot?: string;
  optional?: boolean;
}

export interface IntentTextLeaf extends IntentLeafBase {
  kind: 'heading' | 'text' | 'bullets';
  text?: string;
  items?: string[];
  role?: TypeRole;
  color?: ColorValue;
  align?: IntentTextAlign;
  font?: string;
  size?: number;
  fontWeight?: number;
  prefix?: string;
}

export interface IntentMediaLeaf extends IntentLeafBase {
  kind: 'media';
  source?: IntentMediaSource;
}

export interface IntentCompositeLeaf extends IntentLeafBase {
  kind: 'stat' | 'cta' | 'icon';
  text?: string;
  value?: string;
  label?: string;
  glyph?: string;
  color?: ColorValue;
  align?: IntentTextAlign;
}

export interface IntentShapeLeaf extends IntentNodeBase {
  kind: 'shape';
  shape?: 'rect' | 'ellipse' | 'rounded-rect';
  fill?: ColorValue;
}

export interface IntentSpacerLeaf extends IntentNodeBase {
  kind: 'spacer';
}

export type IntentLeaf = IntentTextLeaf | IntentMediaLeaf | IntentCompositeLeaf;
export type IntentNode =
  IntentContainerNode | IntentRepeatNode | IntentLeaf | IntentShapeLeaf | IntentSpacerLeaf;

export interface IntentMediaSource {
  assetId?: string;
  url?: string;
  mediaRef?: string;
}

export type SlotValues = Record<string, unknown>;

export interface IntentFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface IntentBinding {
  elementId: string;
  frame: IntentFrame;
  // How slot text is rendered, so edits made on the canvas can be read back into the slot.
  bullets?: boolean;
  prefix?: string;
  removed?: boolean;
}

// Stored on `page.intent`. Elements are bound by slot path so edits, reads, and relayouts can map
// between slot values and the compiled layers.
export interface SlideIntentRecord {
  version: 1;
  layout?: string;
  tree?: IntentNode;
  slots: SlotValues;
  background?: ColorValue;
  bindings: Record<string, IntentBinding>;
}

export interface IntentProblem {
  slot: string;
  problem:
    | 'overflow'
    | 'unknown-slot'
    | 'missing-required-slot'
    | 'invalid-slot'
    | 'unknown-layout'
    | 'invalid-tree'
    | 'too-many-items'
    | 'too-few-items';
  message?: string;
  fitsChars?: number;
  suggestion?: string;
}

export interface TextMeasureInput {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  width: number;
}

export interface TextMeasureResult {
  width: number;
  height: number;
  lineCount: number;
}

export interface TextMeasurer {
  measure(input: TextMeasureInput): TextMeasureResult;
}
