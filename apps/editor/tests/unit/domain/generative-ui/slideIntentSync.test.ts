import type { Page, ProjectDocument } from '../../../../src/domain/documents/model';
import { slideIntentSync } from '../../../../src/domain/generative-ui/slideIntentSync';

const frame = { x: 0, y: 0, width: 100, height: 50 };
const text = (id: string, value: string) => ({
  id,
  type: 'text' as const,
  ...frame,
  rotation: 0,
  locked: false,
  visible: true,
  opacity: 1,
  text: value,
  fontFamily: 'Open Sans',
  fontSize: 30,
  fontWeight: 400,
  fill: '#fff',
  align: 'left' as const,
});

function page(elementIds: string[]): Page {
  return {
    id: 'p1',
    name: 'Slide',
    width: 1920,
    height: 1080,
    background: { type: 'color', color: '#000' },
    elementIds,
    intent: {
      version: 1,
      layout: 'title-bullets',
      slots: { title: 'Old', bullets: ['a', 'b'], quote: 'q' },
      bindings: {
        title: { elementId: 't', frame },
        bullets: { elementId: 'b', frame, bullets: true },
        quote: { elementId: 'q', frame, prefix: '“' },
        '@#fill': { elementId: 'f', frame },
      },
    },
  };
}

describe('slideIntentSync', () => {
  it('reads canvas text edits back into slots', () => {
    const elements: ProjectDocument['elements'] = {
      t: text('t', 'New title'),
      b: text('b', '• a\n• edited\n• added'),
      q: text('q', '“Quoted'),
    };
    const synced = slideIntentSync.sync(page(['t', 'b', 'q']), elements);
    expect(synced?.slots).toEqual({
      title: 'New title',
      bullets: ['a', 'edited', 'added'],
      quote: 'Quoted',
    });
    expect(synced?.bindings['@#fill']?.removed).toBe(true);
  });

  it('marks deleted layers as removed and returns the same record when nothing changed', () => {
    const elements: ProjectDocument['elements'] = {
      t: text('t', 'Old'),
      b: text('b', '• a\n• b'),
      q: text('q', '“q'),
      f: { ...text('f', ''), type: 'shape', shape: 'rect' } as never,
    };
    const unchanged = page(['t', 'b', 'q', 'f']);
    expect(slideIntentSync.sync(unchanged, elements)).toBe(unchanged.intent);
    const synced = slideIntentSync.sync(page(['b', 'q', 'f']), elements);
    expect(synced?.bindings.title?.removed).toBe(true);
    const { intent, ...withoutIntent } = unchanged;
    expect(intent).toBeDefined();
    expect(slideIntentSync.sync(withoutIntent, elements)).toBeUndefined();
  });
});
