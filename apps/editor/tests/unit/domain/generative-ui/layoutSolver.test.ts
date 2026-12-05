import { defaultPresentationTheme } from '../../../../src/domain/documents/defaultPresentationTheme';
import { intentTemplate } from '../../../../src/domain/generative-ui/intentTemplate';
import { layoutMacros } from '../../../../src/domain/generative-ui/layoutMacros';
import { layoutSolver, type PlacedText } from '../../../../src/domain/generative-ui/layoutSolver';
import type { SlotValues } from '../../../../src/domain/generative-ui/slideIntentModel';
import { textWrapMeasurer } from '../../../../src/domain/generative-ui/textWrapMeasurer';

const page = { width: 1920, height: 1080 };

function solveLayout(
  name: string,
  slots: SlotValues,
  theme = defaultPresentationTheme,
  size = page,
) {
  const tree = layoutMacros.definitions[name]?.tree;
  if (!tree) throw new Error(`missing ${name}`);
  const expanded = intentTemplate.expand(tree, slots);
  if (!expanded.root) throw new Error(JSON.stringify(expanded.problems));
  return layoutSolver.solve(expanded.root, size, { measurer: textWrapMeasurer.heuristic, theme });
}

function byPath(result: ReturnType<typeof solveLayout>, path: string) {
  const item = result.items.find((candidate) => candidate.path === path);
  if (!item) throw new Error(`no item ${path}`);
  return item;
}

describe('layoutSolver', () => {
  it('lays out every built-in macro inside the slide without problems', () => {
    const samples: Record<string, SlotValues> = {
      title: { title: 'LocalStudio', subtitle: 'Slides that stay yours' },
      section: { title: 'Part two', kicker: 'Chapter 2' },
      'title-bullets': { title: 'Why', bullets: ['Fast', 'Private', 'Offline'] },
      'hero-split': { title: 'Hero', subtitle: 'Sub' },
      'media-left-bullets': { title: 'Media', bullets: ['One', 'Two'] },
      'two-column': {
        title: 'Compare',
        columns: [
          { heading: 'A', body: 'a' },
          { heading: 'B', body: 'b' },
        ],
      },
      'three-column': {
        title: 'Three',
        columns: [{ heading: 'A' }, { heading: 'B' }, { heading: 'C' }],
      },
      'image-grid': { title: 'Grid', images: [{ caption: 'one' }, {}, { caption: 'three' }] },
      'big-stat': { value: '10x', label: 'fewer tokens' },
      stats: {
        title: 'Stats',
        stats: [
          { value: '1', label: 'a' },
          { value: '2', label: 'b' },
        ],
      },
      quote: { quote: 'Local first.', author: 'Erick' },
      'full-bleed-media': { title: 'Big picture' },
      'closing-cta': { title: 'Thanks', cta: 'Try LocalStudio' },
    };
    expect(Object.keys(samples).sort()).toEqual([...layoutMacros.names].sort());
    for (const [name, slots] of Object.entries(samples)) {
      const result = solveLayout(name, slots);
      expect(result.problems, name).toEqual([]);
      for (const item of result.items) {
        expect(item.frame.x, `${name} ${item.path}`).toBeGreaterThanOrEqual(0);
        expect(item.frame.y, `${name} ${item.path}`).toBeGreaterThanOrEqual(0);
        expect(item.frame.x + item.frame.width, `${name} ${item.path}`).toBeLessThanOrEqual(
          page.width,
        );
        expect(item.frame.y + item.frame.height, `${name} ${item.path}`).toBeLessThanOrEqual(
          page.height,
        );
      }
    }
  });

  it('splits hero media and text and resolves theme styles', () => {
    const result = solveLayout('hero-split', { title: 'Hero title' });
    const media = byPath(result, 'media');
    const title = byPath(result, 'title') as PlacedText;
    expect(media).toMatchObject({ type: 'media', frame: { x: 0, y: 0, height: 1080 } });
    expect(media.frame.width).toBeGreaterThan(960);
    expect(title.frame.x).toBeGreaterThan(media.frame.width);
    expect(title).toMatchObject({
      fontFamily: 'Orbitron',
      fontSize: 64,
      fontWeight: 700,
      color: '#FFFFFF',
    });
  });

  it('renders bullets and prefixes into the text layer', () => {
    const bullets = byPath(
      solveLayout('title-bullets', { title: 'T', bullets: ['One', 'Two'] }),
      'bullets',
    ) as PlacedText;
    expect(bullets.text).toBe('• One\n• Two');
    expect(bullets.format).toEqual({ bullets: true });
    const quote = byPath(solveLayout('quote', { quote: 'Hi' }), 'quote') as PlacedText;
    expect(quote.text).toBe('“Hi');
  });

  it('shrinks text toward the role floor before reporting overflow', () => {
    const many = Array.from(
      { length: 18 },
      (_, index) => `Point number ${index + 1} with a little more detail`,
    );
    const shrunk = solveLayout('title-bullets', { title: 'Dense', bullets: many });
    const bullets = byPath(shrunk, 'bullets') as PlacedText;
    expect(shrunk.problems).toEqual([]);
    expect(bullets.fontSize).toBeLessThan(34);
    expect(bullets.fontSize).toBeGreaterThanOrEqual(24);

    const overflowing = solveLayout('title-bullets', {
      title: 'Way too much',
      bullets: Array.from(
        { length: 40 },
        (_, index) => `Bullet ${index} that keeps going and going`,
      ),
    });
    const problem = overflowing.problems.find((candidate) => candidate.slot === 'bullets');
    expect(problem).toMatchObject({ problem: 'overflow' });
    expect(problem?.fitsChars).toBeGreaterThan(0);
    expect((byPath(overflowing, 'bullets') as PlacedText).fontSize).toBe(24);
  });

  it('honors theme role overrides and scales to the slide height', () => {
    const theme = {
      ...defaultPresentationTheme,
      typography: {
        ...defaultPresentationTheme.typography,
        roles: { heading: { size: 80, color: 'accent' } },
      },
    };
    const title = byPath(
      solveLayout('title-bullets', { title: 'T', bullets: ['a'] }, theme),
      'title',
    ) as PlacedText;
    expect(title).toMatchObject({ fontSize: 80, color: '#37FD76' });
    const small = byPath(
      solveLayout('title-bullets', { title: 'T', bullets: ['a'] }, defaultPresentationTheme, {
        width: 960,
        height: 540,
      }),
      'title',
    ) as PlacedText;
    expect(small.fontSize).toBe(32);
  });

  it('emits card fills behind their content', () => {
    const result = solveLayout('two-column', {
      title: 'C',
      columns: [{ heading: 'A' }, { heading: 'B' }],
    });
    const fillIndex = result.items.findIndex((item) => item.path.endsWith('#fill'));
    const headingIndex = result.items.findIndex((item) => item.path === 'columns[0].heading');
    expect(result.items[fillIndex]).toMatchObject({
      type: 'shape',
      shape: 'rounded-rect',
      fill: '#0C1417',
    });
    expect(fillIndex).toBeLessThan(headingIndex);
  });

  it('lays out custom grids, layers, and hugging containers', () => {
    const normalized = intentTemplate.normalizeTree(
      {
        kind: 'stack',
        padding: 60,
        gap: 20,
        children: [
          {
            kind: 'grid',
            columns: 2,
            gap: 10,
            weight: 1,
            children: [{ kind: 'media' }, { kind: 'media' }, { kind: 'media' }],
          },
          {
            kind: 'row',
            align: 'end',
            height: 120,
            children: [{ kind: 'spacer' }, { kind: 'cta', text: 'Go' }],
          },
          {
            kind: 'layer',
            height: 100,
            children: [
              { kind: 'shape', fill: '#112233' },
              { kind: 'text', text: 'Over' },
            ],
          },
        ],
      },
      {},
    );
    const expanded = intentTemplate.expand(normalized.tree as never, normalized.slots);
    const result = layoutSolver.solve(expanded.root as never, page, {
      measurer: textWrapMeasurer.heuristic,
      theme: defaultPresentationTheme,
    });
    const media = result.items.filter((item) => item.type === 'media');
    expect(media).toHaveLength(3);
    expect(media[2]?.frame.y).toBeGreaterThan(media[0]?.frame.y ?? 0);
    const button = result.items.find(
      (item) => item.path.endsWith('#fill') && item.type === 'shape',
    );
    expect(button?.frame.width).toBeLessThan(400);
    expect(result.items.find((item) => item.path === 'text')?.frame.height).toBe(100);
  });
});
