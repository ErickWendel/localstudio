import type { DesignElement, Page } from '../documents/model';
import { slotPath } from './slotPath';
import type { IntentBinding, SlideIntentRecord } from './slideIntentModel';

function readSlotText(binding: IntentBinding, text: string): string | string[] {
  if (binding.bullets) return text.split('\n').map((line) => line.replace(/^•\s?/, ''));
  if (binding.prefix && text.startsWith(binding.prefix)) return text.slice(binding.prefix.length);
  return text;
}

function asSlotText(value: unknown) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return undefined;
}

function sameValue(left: unknown, right: string | string[]) {
  if (Array.isArray(right)) {
    if (typeof left === 'string') return left === right.join('\n');
    return (
      Array.isArray(left) &&
      left.length === right.length &&
      left.every((item, index) => asSlotText(item) === right[index])
    );
  }
  return asSlotText(left) === right;
}

// Folds edits people made on the canvas back into the stored intent so slot reads and agent edits
// start from what is actually on the slide. Deleted layers stay deleted on later relayouts.
function sync(page: Page, elements: Record<string, DesignElement>): SlideIntentRecord | undefined {
  const intent = page.intent;
  if (!intent) return undefined;
  const onSlide = new Set(page.elementIds);
  let slots = intent.slots;
  let bindings = intent.bindings;
  let changed = false;
  for (const [path, binding] of Object.entries(intent.bindings)) {
    if (binding.removed) continue;
    const element = onSlide.has(binding.elementId) ? elements[binding.elementId] : undefined;
    if (!element) {
      bindings = { ...bindings, [path]: { ...binding, removed: true } };
      changed = true;
      continue;
    }
    if (path.startsWith('@') || element.type !== 'text') continue;
    const value = readSlotText(binding, element.text);
    if (sameValue(slotPath.get(slots, path), value)) continue;
    slots = slotPath.set(slots, path, value);
    changed = true;
  }
  return changed ? { ...intent, slots, bindings } : intent;
}

export const slideIntentSync = { sync };
