import { authoringAutomationController } from '../../../src/services/automation/authoringAutomationController';
import type { AuthoringAutomationDelegate } from '../../../src/services/automation/authoringAutomationController';
import { WebMcpToolAdapter, type WebMcpTool } from '../../../src/services/webmcp/webMcpToolAdapter';

const anyOf = (value: unknown): unknown => expect.any(value);

const expectedToolNames = [
  'create_presentation',
  'get_presentation_state',
  'import_powerpoint_from_url',
  'translate_deck_and_notes',
  'generate_deck_detailed_description',
  'list_authoring_catalog',
  'compose_slides',
  'edit_slides',
  'set_theme',
  'upsert_slide_content',
  'generate_image',
  'get_slide_preview',
  'get_ai_model_status',
  'prepare_ai_models',
  'search_media',
  'export_presentation',
  'get_operation_status',
];

function createDelegate(
  overrides: Partial<AuthoringAutomationDelegate> = {},
): AuthoringAutomationDelegate {
  return {
    createPresentation: vi.fn(() => ({ projectId: 'project-1', name: 'Untitled' })),
    getPresentationState: vi.fn(() => ({ projectId: 'project-1', pageCount: 1 })),
    importPowerPointFromUrl: vi.fn(() => Promise.resolve({ pageCount: 1 })),
    translateDeckAndNotes: vi.fn(() => Promise.resolve({ translatedPageIds: [] })),
    generateDeckDetailedDescription: vi.fn(() => Promise.resolve({ describedSlides: 1 })),
    listAuthoringCatalog: vi.fn(() => ({ fonts: [] })),
    upsertSlideContent: vi.fn(() => Promise.reject(new Error('not used'))),
    generateImage: vi.fn(() => Promise.resolve({ assetId: 'asset-1' })),
    getSlidePreview: vi.fn(() => ({ slideId: 'page-1' })),
    getAiModelStatus: vi.fn(() => Promise.resolve({ models: [] })),
    prepareAiModels: vi.fn(() => Promise.resolve([])),
    searchMedia: vi.fn(() => Promise.resolve({ results: [] })),
    exportPresentation: vi.fn(() => Promise.resolve({ fileName: 'deck.pptx' })),
    ...overrides,
  };
}

function createAdapter(delegate = createDelegate()) {
  return new WebMcpToolAdapter(
    new authoringAutomationController.AuthoringAutomationController(delegate),
  );
}

describe('WebMcpToolAdapter', () => {
  it('registers only the refined authoring catalog with safety metadata', () => {
    const registerTools = vi.fn<(tools: WebMcpTool[]) => void>();
    createAdapter().register({ registerTools });

    const tools = registerTools.mock.calls[0]?.[0] ?? [];
    expect(tools.map((tool) => tool.name)).toEqual(expectedToolNames);
    expect(tools).toHaveLength(17);
    expect(tools.every((tool) => Boolean(tool.title))).toBe(true);
    expect(tools.every((tool) => tool.annotations?.untrustedContentHint)).toBe(true);
    expect(tools.find((tool) => tool.name === 'generate_image')?.description).toContain(
      'upsert_slide_content',
    );
    expect(tools.find((tool) => tool.name === 'get_slide_preview')?.annotations?.readOnlyHint).toBe(
      false,
    );
  });

  it('runs cleanup callbacks returned by the browser runtime', () => {
    const cleanup = vi.fn();
    const unregister = createAdapter().register({ registerTools: vi.fn(() => cleanup) });

    unregister();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('ignores duplicate tool registration errors', () => {
    const registerTool = vi.fn(() => {
      throw new DOMException('Duplicate tool name', 'InvalidStateError');
    });

    expect(() => createAdapter().register({ registerTool })).not.toThrow();
    expect(registerTool).toHaveBeenCalledTimes(17);
  });

  it('unregisters spec runtimes through the registration abort signal', () => {
    const signals: AbortSignal[] = [];
    const registerTool = vi.fn((_tool: WebMcpTool, options?: { signal?: AbortSignal }) => {
      if (options?.signal) signals.push(options.signal);
      return Promise.resolve();
    });
    const unregister = createAdapter().register({ registerTool });

    expect(signals).toHaveLength(17);
    expect(signals.every((signal) => !signal.aborted)).toBe(true);
    unregister();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('handles asynchronous registration rejections from spec runtimes', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const duplicate = vi.fn(() =>
      Promise.reject(new DOMException('Duplicate tool name', 'InvalidStateError')),
    );
    createAdapter().register({ registerTool: duplicate });
    await Promise.resolve();
    await Promise.resolve();
    expect(consoleError).not.toHaveBeenCalled();

    const denied = vi.fn(() =>
      Promise.reject(new DOMException('Tools permission denied', 'NotAllowedError')),
    );
    createAdapter().register({ registerTool: denied });
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledTimes(17));
    consoleError.mockRestore();
  });

  it('flags tools that replace, rewrite, or download the deck as consequential', () => {
    const consequential = createAdapter()
      .createTools()
      .filter((tool) => tool.annotations?.consequentialHint)
      .map((tool) => tool.name);

    expect(consequential).toEqual([
      'create_presentation',
      'import_powerpoint_from_url',
      'translate_deck_and_notes',
      'export_presentation',
    ]);
  });

  it('normalizes create presentation input before forwarding it', async () => {
    const createPresentation = vi.fn(() => ({ projectId: 'project-1', name: 'WebMCP Deck' }));
    const adapter = createAdapter(createDelegate({ createPresentation }));
    const tool = adapter
      .createTools()
      .find((candidate) => candidate.name === 'create_presentation');

    await expect(tool?.execute({ name: 'WebMCP Deck', width: 1600, height: 900 })).resolves.toEqual(
      {
        ok: true,
        data: { projectId: 'project-1', name: 'WebMCP Deck' },
      },
    );
    expect(createPresentation).toHaveBeenCalledWith({
      name: 'WebMCP Deck',
      width: 1600,
      height: 900,
    });
  });

  it('publishes a strict discriminated schema for slide upserts', () => {
    const tool = createAdapter()
      .createTools()
      .find((candidate) => candidate.name === 'upsert_slide_content');
    const schema = tool?.inputSchema as {
      additionalProperties?: boolean;
      oneOf?: unknown[];
      properties?: { elements?: { items?: { oneOf?: unknown[] } } };
    };

    expect(schema.additionalProperties).toBe(false);
    expect(schema.oneOf).toHaveLength(2);
    expect(schema.properties?.elements?.items?.oneOf).toHaveLength(5);
  });

  it('rejects invalid local-bridge input before dispatch', async () => {
    const createPresentation = vi.fn(() => ({ projectId: 'project-1', name: 'WebMCP Deck' }));
    const tool = createAdapter(createDelegate({ createPresentation }))
      .createTools()
      .find((candidate) => candidate.name === 'create_presentation');

    expect(await tool?.execute({ width: 0, unexpected: true })).toEqual({
      ok: false,
      errorCode: 'invalid_input',
      message: 'input.unexpected is not allowed.',
    });
    expect(createPresentation).not.toHaveBeenCalled();
  });

  it('enforces nested slide-upsert bounds and discriminated shapes', async () => {
    const upsertSlideContent = vi.fn<AuthoringAutomationDelegate['upsertSlideContent']>(() =>
      Promise.reject(new Error('not used')),
    );
    const tool = createAdapter(createDelegate({ upsertSlideContent }))
      .createTools()
      .find((candidate) => candidate.name === 'upsert_slide_content');

    expect(
      await tool?.execute({
        requestId: 'invalid-upsert',
        mode: 'replace',
        slideId: 'slide-1',
        slideNumber: 1,
        elements: [],
      }),
    ).toMatchObject({
      ok: false,
      errorCode: 'invalid_input',
    });
    expect(upsertSlideContent).not.toHaveBeenCalled();
  });

  it('explains why the element shape selected by its type discriminator is invalid', async () => {
    const tool = createAdapter()
      .createTools()
      .find((candidate) => candidate.name === 'upsert_slide_content');
    const element = {
      elementId: 'title',
      type: 'text',
      frame: { x: 0, y: 0, width: 100, height: 40 },
      zIndex: 1,
      content: { text: 'Hello' },
    };

    expect(
      await tool?.execute({ requestId: 'r1', slideNumber: 1, mode: 'merge', elements: [element] }),
    ).toMatchObject({ ok: false, message: 'input.elements[0].style is required.' });
    expect(
      await tool?.execute({
        requestId: 'r2',
        slideNumber: 1,
        mode: 'merge',
        elements: [{ ...element, type: 'hologram' }],
      }),
    ).toMatchObject({
      ok: false,
      message: 'input.elements[0] must match exactly one supported input shape.',
    });
  });

  it('routes intent tools, replays compose idempotently, and serves layout catalogs', async () => {
    const composeSlides = vi.fn(() =>
      Promise.resolve({ slides: [{ slideNumber: 1, slideId: 'page-1' }] }),
    );
    const editSlides = vi.fn(() => Promise.resolve({ slides: [] }));
    const setTheme = vi.fn(() => Promise.resolve({ themeId: 'theme-x', slidesRelaidOut: 0 }));
    const getPresentationState = vi.fn(() => ({ slides: [] }));
    const tools = createAdapter(
      createDelegate({ composeSlides, editSlides, setTheme, getPresentationState }),
    ).createTools();
    const run = async (name: string, input: Record<string, unknown>) =>
      tools.find((tool) => tool.name === name)?.execute(input);
    const compose = { requestId: 'r1', slides: [{ layout: 'title', slots: { title: 'Hi' } }] };

    await expect(run('compose_slides', compose)).resolves.toEqual({
      ok: true,
      data: { slides: [{ slideNumber: 1, slideId: 'page-1' }], idempotentReplay: false },
    });
    await expect(run('compose_slides', compose)).resolves.toMatchObject({
      data: { idempotentReplay: true },
    });
    expect(composeSlides).toHaveBeenCalledTimes(1);
    await expect(
      run('compose_slides', {
        requestId: 'r1',
        slides: [{ layout: 'title', slots: { title: 'Other' } }],
      }),
    ).resolves.toMatchObject({ ok: false, errorCode: 'request_id_conflict' });
    await expect(
      run('compose_slides', { requestId: 'r2', slides: [{ layout: 'titel' }] }),
    ).resolves.toMatchObject({ ok: false, errorCode: 'invalid_input' });

    await run('edit_slides', { edits: [{ slide: 2, set: { title: 'New' }, unset: ['subtitle'] }] });
    expect(editSlides).toHaveBeenCalledWith({
      edits: [{ slide: 2, set: { title: 'New' }, unset: ['subtitle'] }],
    });
    await run('set_theme', { name: 'Ocean', palette: { accent: '#3366FF' } });
    expect(setTheme).toHaveBeenCalledWith({ name: 'Ocean', palette: { accent: '#3366FF' } });
    await expect(run('set_theme', { palette: { pink: '#fff' } })).resolves.toMatchObject({
      errorCode: 'invalid_input',
    });

    await run('get_presentation_state', { detail: 'intent' });
    expect(getPresentationState).toHaveBeenCalledWith({ detail: 'intent' });
    const layouts = (await run('list_authoring_catalog', { kind: 'layouts' })) as {
      data: { layouts: string[] };
    };
    expect(
      layouts.data.layouts.some((layout) =>
        layout.startsWith('hero-split(media, title, subtitle?)'),
      ),
    ).toBe(true);
    await expect(run('list_authoring_catalog', { kind: 'tree' })).resolves.toMatchObject({
      data: { grammar: anyOf(Array) },
    });
  });

  it('reports pending intent tools and surfaces composition failures', async () => {
    const pendingTools = createAdapter().createTools();
    const pending = pendingTools.find((tool) => tool.name === 'edit_slides');
    await expect(Promise.resolve(pending?.execute({ edits: [] }))).resolves.toMatchObject({
      errorCode: 'capability_pending',
    });
    await expect(
      Promise.resolve(pendingTools.find((tool) => tool.name === 'set_theme')?.execute({})),
    ).resolves.toMatchObject({ errorCode: 'capability_pending' });
    await expect(
      Promise.resolve(
        pendingTools
          .find((tool) => tool.name === 'compose_slides')
          ?.execute({ requestId: 'x', slides: [] }),
      ),
    ).resolves.toMatchObject({ errorCode: 'capability_pending' });

    const tools = createAdapter(
      createDelegate({
        composeSlides: vi.fn(() => Promise.reject(new Error('compose broke'))),
        editSlides: vi.fn(() => Promise.reject(new Error('edit broke'))),
        setTheme: vi.fn(() => Promise.reject(new Error('theme broke'))),
      }),
    ).createTools();
    const run = async (name: string, input: Record<string, unknown>) =>
      tools.find((tool) => tool.name === name)?.execute(input);
    await expect(run('compose_slides', { requestId: 'y', slides: [] })).resolves.toMatchObject({
      message: 'compose broke',
    });
    await expect(run('edit_slides', { edits: [] })).resolves.toMatchObject({
      message: 'edit broke',
    });
    await expect(run('set_theme', {})).resolves.toMatchObject({ message: 'theme broke' });
  });
});
