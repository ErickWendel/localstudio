import type { Asset, ProjectDocument } from '../../../src/domain/documents/model';
import { textWrapMeasurer } from '../../../src/domain/generative-ui/textWrapMeasurer';
import { sampleProject } from '../../../src/domain/projects/sampleProject';
import { slideCompositionCapability } from '../../../src/services/automation/slideCompositionCapability';
import { slideUpsertService } from '../../../src/services/automation/slideUpsertService';
import { generativeCatalog } from '../../../src/services/generative-ui/generativeCatalog';
import { slideIntentReader } from '../../../src/services/generative-ui/slideIntentReader';

const anyOf = (value: unknown): unknown => expect.any(value);
const matching = (pattern: RegExp): unknown => expect.stringMatching(pattern);
const like = (value: object): unknown => expect.objectContaining(value);
const listLike = (value: unknown[]): unknown => expect.arrayContaining(value);

function setup(project: ProjectDocument = sampleProject.createBlankProject()) {
  let current = project;
  let counter = 0;
  const applied: string[] = [];
  const ensureFonts = vi.fn((next: ProjectDocument) => Promise.resolve(next));
  const waitForFonts = vi.fn(() => Promise.resolve());
  const capability = slideCompositionCapability.create({
    getProject: () => current,
    applyProject: (next, activePageId) => {
      current = next;
      applied.push(activePageId ?? '');
    },
    ensureFonts,
    waitForFonts,
    resolveMedia: (input, context): Promise<Asset> => {
      if (input.assetId) {
        const asset = current.assets[input.assetId];
        return asset
          ? Promise.resolve(asset)
          : Promise.reject(new Error(`Unknown assetId: ${input.assetId}.`));
      }
      return Promise.resolve({
        id: `asset-${context.elementId}`,
        type: context.type,
        name: 'remote',
        mimeType: 'image/jpeg',
        objectUrl: input.url ?? '',
        storage: 'remote',
      });
    },
    measurer: textWrapMeasurer.heuristic,
    createId: (prefix) => `${prefix}-${(counter += 1)}`,
  });
  return { capability, applied, ensureFonts, waitForFonts, project: () => current };
}

function elementsOf(project: ProjectDocument, slideNumber: number) {
  const page = project.pages[slideNumber - 1];
  return (page?.elementIds ?? []).map((elementId) => project.elements[elementId]);
}

function textOf(project: ProjectDocument, slideNumber: number, text: string) {
  return elementsOf(project, slideNumber).find(
    (element) => element?.type === 'text' && element.text === text,
  );
}

describe('slideCompositionCapability', () => {
  it('composes a deck into the empty starter slide and appends the rest', async () => {
    const { capability, project, applied, waitForFonts } = setup();
    const result = await capability.composeSlides({
      requestId: 'deck',
      slides: [
        {
          layout: 'title',
          slots: { title: 'LocalStudio', subtitle: 'Agent decks' },
          notes: 'Say hi',
        },
        { layout: 'title-bullets', slots: { title: 'Why', bullets: ['Fast', 'Local'] } },
        {
          layout: 'hero-split',
          slots: { title: 'Hero', media: { url: 'https://example.com/a.jpg' } },
        },
      ],
    });

    expect(result.slides).toEqual([
      { slideNumber: 1, slideId: 'page-1' },
      like({ slideNumber: 2 }),
      like({ slideNumber: 3 }),
    ]);
    expect(applied).toHaveLength(3);
    expect(waitForFonts).toHaveBeenCalled();
    const deck = project();
    expect(deck.pages).toHaveLength(3);
    expect(deck.pages[0]).toMatchObject({
      name: 'LocalStudio',
      speakerNotes: 'Say hi',
      background: { type: 'color', color: '#050D10' },
    });
    expect(deck.pages[0]?.intent).toMatchObject({
      layout: 'title',
      slots: { title: 'LocalStudio' },
    });
    expect(textOf(deck, 1, 'LocalStudio')).toMatchObject({
      fontFamily: 'Orbitron',
      fill: '#37FD76',
      align: 'center',
    });
    expect(textOf(deck, 2, '• Fast\n• Local')).toBeDefined();
    expect(elementsOf(deck, 3).find((element) => element?.type === 'image')).toMatchObject({
      assetId: matching(/^asset-/),
    });
  });

  it('applies slides independently and reports per-slide errors and warnings', async () => {
    const { capability, project } = setup();
    const result = await capability.composeSlides({
      requestId: 'mixed',
      slides: [
        { layout: 'title-bullets', slots: { bullets: ['no title'] } },
        { layout: 'title', slots: { title: 'Ok', subtitel: 'typo' } },
        { layout: 'title', tree: { kind: 'stack', children: [] } },
        {
          tree: {
            kind: 'stack',
            padding: 80,
            children: [
              { kind: 'heading', text: 'Custom' },
              { kind: 'bullets', items: ['x'] },
            ],
          },
        },
        { tree: { kind: 'stak', children: [] } },
      ],
    });
    expect(result.slides[0]).toMatchObject({ index: 0, error: matching(/title is required/) });
    expect(result.slides[1]).toMatchObject({
      slideNumber: 1,
      problems: [like({ problem: 'unknown-slot', suggestion: 'subtitle' })],
    });
    expect(result.slides[2]).toMatchObject({
      index: 2,
      error: matching(/exactly one of layout or tree/),
    });
    expect(result.slides[3]).toMatchObject({ slideNumber: 2 });
    expect(result.slides[4]).toMatchObject({ index: 4, error: matching(/did you mean stack/) });
    expect(project().pages[1]?.intent?.slots).toEqual({ heading: 'Custom', bullets: ['x'] });
    expect(project().pages[1]?.intent?.tree).toBeDefined();
  });

  it('inserts and replaces slides at a position', async () => {
    const { capability, project } = setup();
    await capability.composeSlides({
      requestId: 'a',
      slides: [
        { layout: 'title', slots: { title: 'One' } },
        { layout: 'title', slots: { title: 'Three' } },
      ],
    });
    await capability.composeSlides({
      requestId: 'b',
      mode: 'insert',
      at: 2,
      slides: [{ layout: 'title', slots: { title: 'Two' } }],
    });
    expect(project().pages.map((page) => page.name)).toEqual(['One', 'Two', 'Three']);
    await capability.composeSlides({
      requestId: 'c',
      mode: 'replace',
      at: 3,
      slides: [
        { layout: 'section', slots: { title: 'Three b' } },
        { layout: 'title', slots: { title: 'Four' } },
      ],
    });
    expect(project().pages.map((page) => page.name)).toEqual(['One', 'Two', 'Three b', 'Four']);
    expect(project().pages[2]?.intent?.layout).toBe('section');
    await expect(
      capability.composeSlides({
        requestId: 'd',
        mode: 'replace',
        at: 9,
        slides: [{ layout: 'title', slots: { title: 'x' } }],
      }),
    ).rejects.toThrow(/at must be/);
    await expect(capability.composeSlides({ requestId: 'e', slides: [] })).rejects.toThrow(
      /at least one/,
    );
  });

  it('edits by slot path and preserves people’s canvas changes', async () => {
    const { capability, project } = setup();
    await capability.composeSlides({
      requestId: 'deck',
      slides: [
        { layout: 'title-bullets', slots: { title: 'Why', bullets: ['Fast', 'Local', 'Free'] } },
      ],
    });
    const page = project().pages[0];
    const bindings = page?.intent?.bindings ?? {};
    const titleId = bindings.title?.elementId ?? '';
    const bulletsId = bindings.bullets?.elementId ?? '';
    // A person moves the title and adds their own sticky note.
    const moved = {
      ...project(),
      elements: {
        ...project().elements,
        [titleId]: { ...project().elements[titleId], x: 400, y: 600 } as never,
      },
    };
    const withNote = await slideUpsertService.apply(
      moved,
      {
        requestId: 'note',
        slideNumber: 1,
        mode: 'merge',
        elements: [
          {
            elementId: 'note',
            type: 'text',
            frame: { x: 10, y: 10, width: 200, height: 60 },
            zIndex: 99,
            content: { text: 'mine' },
            style: { fontFamily: 'Inter', fontSize: 20, fontWeight: 400, color: '#ff0000' },
          },
        ],
      },
      { createId: (prefix) => prefix, resolveMedia: () => Promise.reject(new Error('no')) },
    );
    const notePage = withNote.project.pages[0];
    expect(notePage?.intent).toBeDefined();
    const edited = setup(withNote.project);
    const result = await edited.capability.editSlides({
      edits: [{ slide: 1, set: { 'bullets[1]': 'Private', title: 'Why local' } }],
    });
    expect(result.slides).toEqual([like({ slideNumber: 1 })]);
    const after = edited.project();
    expect(after.elements[titleId]).toMatchObject({ text: 'Why local', x: 400, y: 600 });
    expect(after.elements[bulletsId]).toMatchObject({ text: '• Fast\n• Private\n• Free' });
    expect(after.elements.note).toMatchObject({ text: 'mine' });
    expect(after.pages[0]?.elementIds).toContain('note');
    expect(after.pages[0]?.intent?.slots).toMatchObject({
      title: 'Why local',
      bullets: ['Fast', 'Private', 'Free'],
    });
  });

  it('reads canvas text edits, honors deletions, and revives a slot the agent sets again', async () => {
    const { capability, project } = setup();
    await capability.composeSlides({
      requestId: 'deck',
      slides: [{ layout: 'title', slots: { title: 'Hello', subtitle: 'World' } }],
    });
    const bindings = project().pages[0]?.intent?.bindings ?? {};
    const titleId = bindings.title?.elementId ?? '';
    const subtitleId = bindings.subtitle?.elementId ?? '';
    const page = project().pages[0];
    if (!page) throw new Error('missing page');
    const touched: ProjectDocument = {
      ...project(),
      pages: [{ ...page, elementIds: page.elementIds.filter((id) => id !== subtitleId) }],
      elements: {
        ...project().elements,
        [titleId]: { ...project().elements[titleId], text: 'Hello there' } as never,
      },
    };
    const next = setup(touched);
    await next.capability.editSlides({ edits: [{ slide: 1, name: 'Renamed' }] });
    expect(next.project().pages[0]?.intent?.slots.title).toBe('Hello there');
    expect(next.project().pages[0]?.elementIds).not.toContain(subtitleId);
    expect(next.project().pages[0]?.name).toBe('Renamed');
    await next.capability.editSlides({ edits: [{ slide: 1, set: { subtitle: 'Back' } }] });
    expect(textOf(next.project(), 1, 'Back')).toBeDefined();
    await next.capability.editSlides({
      edits: [{ slide: 1, unset: ['subtitle'], layout: 'section' }],
    });
    expect(textOf(next.project(), 1, 'Back')).toBeUndefined();
    expect(next.project().pages[0]?.intent?.layout).toBe('section');
  });

  it('rejects edits on slides without intent or with bad paths', async () => {
    const { capability } = setup(sampleProject.createSampleProject());
    const result = await capability.editSlides({
      edits: [{ slide: 1, set: { title: 'x' } }, { slide: 7 }],
    });
    expect(result.slides[0]).toMatchObject({
      index: 0,
      error: matching(/not composed from intent/),
    });
    expect(result.slides[1]).toMatchObject({ index: 1, error: matching(/Unknown slide/) });
    const composed = setup();
    await composed.capability.composeSlides({
      requestId: 'x',
      slides: [{ layout: 'title', slots: { title: 'x' } }],
    });
    const bad = await composed.capability.editSlides({ edits: [{ slide: 1, set: { 'a..b': 1 } }] });
    expect(bad.slides[0]).toMatchObject({ error: matching(/Invalid slot path/) });
  });

  it('sets a theme and restyles every composed slide in one step', async () => {
    const { capability, project, applied, ensureFonts } = setup();
    await capability.composeSlides({
      requestId: 'deck',
      slides: [
        { layout: 'title', slots: { title: 'Brand' } },
        {
          layout: 'two-column',
          slots: { title: 'Cols', columns: [{ heading: 'A' }, { heading: 'B' }] },
        },
      ],
    });
    applied.length = 0;
    const result = await capability.setTheme({
      name: 'Ocean',
      palette: { accent: '#3366FF', surface: '#111827' },
      fonts: { heading: 'Inter' },
      roles: { display: { size: 140 } },
    });
    expect(result).toEqual({ themeId: 'theme-ocean', slidesRelaidOut: 2 });
    expect(applied).toHaveLength(1);
    expect(ensureFonts).toHaveBeenLastCalledWith(
      expect.anything(),
      listLike([{ family: 'Inter', fontWeight: 800 }]),
    );
    const deck = project();
    expect(deck.themeId).toBe('theme-ocean');
    expect(textOf(deck, 1, 'Brand')).toMatchObject({
      fill: '#3366FF',
      fontFamily: 'Inter',
      fontSize: 140,
    });
    expect(elementsOf(deck, 2).find((element) => element?.type === 'shape')).toMatchObject({
      fill: '#111827',
    });

    await capability.setTheme({ themeId: 'theme-default' });
    expect(project().themeId).toBe('theme-default');
    expect(textOf(project(), 1, 'Brand')).toMatchObject({
      fill: '#37FD76',
      fontFamily: 'Orbitron',
    });
    await expect(capability.setTheme({ themeId: 'nope' })).rejects.toThrow(/Unknown themeId/);
    await expect(capability.setTheme({ palette: { accent: 'blue' } })).rejects.toThrow(/#RRGGBB/);
  });

  it('reads slides in the intent vocabulary and lists the catalog', async () => {
    const { capability, project } = setup(sampleProject.createSampleProject());
    await capability.composeSlides({
      requestId: 'x',
      mode: 'insert',
      at: 1,
      slides: [{ layout: 'quote', slots: { quote: 'Local first', author: 'E' } }],
    });
    expect(slideIntentReader.read(project(), 0)).toEqual({
      slideNumber: 1,
      slideId: anyOf(String),
      name: 'Local first',
      layout: 'quote',
      slots: { quote: 'Local first', author: 'E' },
    });
    const summary = slideIntentReader.read(project(), 1);
    expect(summary).toMatchObject({
      slideNumber: 2,
      elements: listLike([like({ box: anyOf(Array) })]),
    });
    expect(slideIntentReader.read(project(), 99)).toBeUndefined();
    expect(generativeCatalog.listLayouts().layouts).toContain(
      'title(title, subtitle?) — Centered opening or closing title.',
    );
    expect(generativeCatalog.listTree().grammar.length).toBeGreaterThan(3);
  });
});
