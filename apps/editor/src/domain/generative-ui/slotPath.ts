import type { SlotValues } from './slideIntentModel';

type Segment = string | number;

const SEGMENT = /([^.[\]]+)|\[(\d+)\]/g;
const VALID_PATH = /^[A-Za-z_][\w-]*(?:\[\d+\]|\.[A-Za-z_][\w-]*)*$/;
const MAX_INDEX = 99;

function isValid(path: string) {
  return VALID_PATH.test(path);
}

function parse(path: string): Segment[] {
  if (!isValid(path))
    throw new Error(
      `Invalid slot path "${path}". Use forms like title, bullets[1], columns[0].heading.`,
    );
  const segments: Segment[] = [];
  for (const match of path.matchAll(SEGMENT)) {
    if (match[2] !== undefined) {
      const index = Number(match[2]);
      if (index > MAX_INDEX) throw new Error(`Slot index ${index} in "${path}" is too large.`);
      segments.push(index);
    } else if (match[1]) {
      segments.push(match[1]);
    }
  }
  return segments;
}

function join(base: string, segment: Segment) {
  if (typeof segment === 'number') return `${base}[${segment}]`;
  return base ? `${base}.${segment}` : segment;
}

function get(values: unknown, path: string): unknown {
  let current = values;
  for (const segment of parse(path)) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
}

function setIn(container: unknown, segments: Segment[], value: unknown, remove: boolean): unknown {
  const [head, ...rest] = segments;
  if (head === undefined) return value;
  if (typeof head === 'number') {
    const list = Array.isArray(container) ? [...(container as unknown[])] : [];
    if (rest.length === 0 && remove) {
      list.splice(head, 1);
      return list;
    }
    while (list.length < head) list.push('');
    list[head] = setIn(list[head], rest, value, remove);
    return list;
  }
  const record =
    container && typeof container === 'object' && !Array.isArray(container)
      ? { ...(container as Record<string, unknown>) }
      : {};
  if (rest.length === 0 && remove) {
    delete record[head];
    return record;
  }
  record[head] = setIn(record[head], rest, value, remove);
  return record;
}

function set(values: SlotValues, path: string, value: unknown): SlotValues {
  return setIn(values, parse(path), value, false) as SlotValues;
}

function unset(values: SlotValues, path: string): SlotValues {
  return setIn(values, parse(path), undefined, true) as SlotValues;
}

export const slotPath = { get, isValid, join, parse, set, unset };
