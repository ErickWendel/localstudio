import {
  intentTemplate,
  type ResolvedContainer,
} from '../../../../src/domain/generative-ui/intentTemplate';
import { layoutMacros } from '../../../../src/domain/generative-ui/layoutMacros';

const macro = (name: string) => {
  const definition = layoutMacros.definitions[name];
  if (!definition) throw new Error(`missing macro ${name}`);
  return definition.tree;
};

describe('intentTemplate', () => {
  it('expands a macro into a concrete tree with slot paths', () => {
    const result = intentTemplate.expand(macro('three-column'), {
      title: 'Why local',
      columns: [
        { heading: 'Fast', body: 'No round trips', icon: '⚡' },
        { heading: 'Private' },
        { heading: 'Offline', body: 'Works anywhere' },
      ],
    });
    expect(result.problems).toEqual([]);
    const paths: string[] = [];
    const visit = (node: NonNullable<typeof result.root>) => {
      paths.push(node.path);
      if ('children' in node) node.children.forEach(visit);
    };
    visit(result.root as NonNullable<typeof result.root>);
    expect(paths).toEqual(
      expect.arrayContaining(['title', 'columns[0].heading', 'columns[0].icon', 'columns[2].body']),
    );
    expect(paths).not.toContain('columns[1].body');
  });

  it('reports missing required slots, list counts, and invalid values as errors', () => {
    const missing = intentTemplate.expand(macro('title-bullets'), { bullets: ['a'] });
    expect(missing.root).toBeUndefined();
    expect(missing.problems).toEqual([
      expect.objectContaining({ slot: 'title', problem: 'missing-required-slot' }),
    ]);

    const counts = intentTemplate.expand(macro('two-column'), {
      title: 'T',
      columns: [{ heading: 'A' }],
    });
    expect(counts.problems).toEqual([
      expect.objectContaining({ slot: 'columns', problem: 'too-few-items' }),
    ]);

    const invalid = intentTemplate.expand(macro('hero-split'), { title: 'T', media: 'not a url' });
    expect(invalid.problems).toEqual([
      expect.objectContaining({ slot: 'media', problem: 'invalid-slot' }),
    ]);
  });

  it('warns about unknown slots with a suggestion and keeps rendering', () => {
    const result = intentTemplate.expand(macro('title'), { title: 'Hello', subtitel: 'World' });
    expect(result.root).toBeDefined();
    expect(result.problems).toEqual([
      expect.objectContaining({
        slot: 'subtitel',
        problem: 'unknown-slot',
        suggestion: 'subtitle',
      }),
    ]);
  });

  it('treats missing media as a placeholder and accepts https shorthand', () => {
    const placeholder = intentTemplate.expand(macro('hero-split'), { title: 'T' });
    expect(placeholder.problems).toEqual([]);
    const media = intentTemplate.expand(macro('hero-split'), {
      title: 'T',
      media: 'https://example.com/a.png',
    });
    const row = media.root as ResolvedContainer;
    expect(row.children[0]).toMatchObject({
      kind: 'media',
      source: { url: 'https://example.com/a.png' },
    });
  });

  it('expands stat, cta, and icon composites', () => {
    const stats = intentTemplate.expand(macro('stats'), {
      title: 'Numbers',
      stats: [{ value: '10x', label: 'fewer tokens' }, { value: 3 }],
    });
    expect(stats.problems).toEqual([]);
    const cta = intentTemplate.expand(macro('closing-cta'), { title: 'Thanks', cta: 'Try it' });
    expect(JSON.stringify(cta.root)).toContain('"hug":true');
    const badStat = intentTemplate.expand(macro('stats'), {
      title: 'N',
      stats: [{ label: 'x' }, { value: '1', extra: 2 }],
    });
    expect(badStat.problems.map((problem) => problem.problem)).toEqual([
      'invalid-slot',
      'unknown-slot',
    ]);
  });

  it('describes macro signatures for the catalog', () => {
    expect(intentTemplate.signature('hero-split', macro('hero-split'))).toBe(
      'hero-split(media, title, subtitle?)',
    );
    expect(intentTemplate.signature('three-column', macro('three-column'))).toBe(
      'three-column(title, columns[3]{icon?, heading, body?})',
    );
    expect(intentTemplate.signature('stats', macro('stats'))).toBe(
      'stats(title, stats[]{value, label?})',
    );
  });

  it('hoists inline tree content into named slots', () => {
    const normalized = intentTemplate.normalizeTree(
      {
        kind: 'stack',
        children: [
          { kind: 'heading', text: 'Custom' },
          { kind: 'text', text: 'One' },
          { kind: 'text', slot: 'note', text: 'Two' },
          { kind: 'stat', value: '42', label: 'answers' },
        ],
      },
      {},
    );
    expect(normalized.problems).toEqual([]);
    expect(normalized.slots).toEqual({
      heading: 'Custom',
      text: 'One',
      note: 'Two',
      stat: { value: '42', label: 'answers' },
    });
    expect(JSON.stringify(normalized.tree)).not.toContain('Custom');
  });

  it('rejects invalid trees with an actionable message', () => {
    const unknown = intentTemplate.normalizeTree({ kind: 'stak', children: [] }, {});
    expect(unknown.problems[0]?.message).toMatch(/did you mean stack/);
    const color = intentTemplate.normalizeTree({ kind: 'text', text: 'x', color: 'red' }, {});
    expect(color.problems[0]?.message).toMatch(/theme token/);
    const duplicate = intentTemplate.normalizeTree(
      {
        kind: 'stack',
        children: [
          { kind: 'text', slot: 'a', text: '1' },
          { kind: 'text', slot: 'a', text: '2' },
        ],
      },
      {},
    );
    expect(duplicate.problems[0]?.message).toMatch(/used twice/);
    const deep = intentTemplate.normalizeTree(
      Array.from({ length: 10 }).reduce<unknown>(
        (child) => ({ kind: 'stack', children: [child] }),
        { kind: 'spacer' },
      ),
      {},
    );
    expect(deep.problems[0]?.message).toMatch(/nested deeper/);
  });
});
