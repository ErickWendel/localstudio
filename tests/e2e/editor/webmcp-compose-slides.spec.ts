import { type Page } from '@playwright/test';

import { EditorAppPage } from '../pages/editor-app.page';
import { expect, test, withIsolatedDevServer } from '../support/journey-test';

interface WebMcpResult<T> {
  data?: T;
  errorCode?: string;
  message?: string;
  ok: boolean;
}

interface SlideOutcome {
  error?: string;
  problems?: Array<{ problem: string; slot: string }>;
  slideId?: string;
  slideNumber?: number;
}

interface IntentState {
  slides: Array<{
    layout?: string;
    name: string;
    slots?: Record<string, unknown>;
    slideNumber: number;
  }>;
  themeId: string;
}

interface ElementState {
  slides: Array<{
    elements: Array<{ fill?: string; fontFamily?: string; text?: string; type: string }>;
  }>;
}

const getServer = withIsolatedDevServer(test);

async function runTool<T>(page: Page, name: string, input: Record<string, unknown>): Promise<T> {
  const result = (await page.evaluate(
    ({ input: browserInput, name: browserName }) => {
      const tools = (
        window as typeof window & {
          localStudioWebMcpTools?: Array<{
            execute(input: Record<string, unknown>): unknown;
            name: string;
          }>;
        }
      ).localStudioWebMcpTools;
      const tool = tools?.find((candidate) => candidate.name === browserName);
      if (!tool) throw new Error(`Missing production WebMCP tool: ${browserName}`);
      return tool.execute(browserInput);
    },
    { input, name },
  )) as WebMcpResult<T>;
  expect(result.ok, result.message ?? result.errorCode).toBe(true);
  return result.data as T;
}

async function titleOfSlide(page: Page, slideNumber: number, text: string) {
  const state = await runTool<ElementState>(page, 'get_presentation_state', {
    detail: 'elements',
    slideNumbers: [slideNumber],
  });
  return state.slides[0]?.elements.find((element) => element.text === text);
}

test.describe('WebMCP intent composition', () => {
  test('composes, reads, edits, and restyles a deck through layout slots', async ({
    page,
  }, testInfo) => {
    const editor = new EditorAppPage(page, getServer().baseURL);
    await editor.goto('/editor/?newProject=1&webmcp=1');
    await expect(page.getByRole('region', { name: 'Canvas workspace' })).toBeVisible();
    await runTool(page, 'create_presentation', { name: 'Intent Deck' });

    const layouts = await runTool<{ layouts: string[] }>(page, 'list_authoring_catalog', {
      kind: 'layouts',
    });
    expect(
      layouts.layouts.some((layout) => layout.startsWith('title-bullets(title, bullets[])')),
    ).toBe(true);

    const composed = await runTool<{ slides: SlideOutcome[] }>(page, 'compose_slides', {
      requestId: 'intent-deck',
      slides: [
        { layout: 'title', slots: { title: 'INTENT-DECK', subtitle: 'Composed from slots' } },
        {
          layout: 'title-bullets',
          slots: { title: 'Why slots', bullets: ['Few tokens', 'Editable', 'Themed'] },
        },
        {
          layout: 'three-column',
          slots: {
            title: 'Pillars',
            columns: [{ heading: 'A' }, { heading: 'B' }, { heading: 'C', bodyy: 'typo' }],
          },
        },
        { layout: 'title-bullets', slots: { bullets: ['missing title'] } },
      ],
    });
    expect(composed.slides.map((slide) => slide.slideNumber)).toEqual([1, 2, 3, undefined]);
    expect(composed.slides[2]?.problems).toEqual([
      expect.objectContaining({ slot: 'columns[2].bodyy', problem: 'unknown-slot' }),
    ]);
    expect(composed.slides[3]?.error).toMatch(/title is required/);
    await expect(page.getByText('3 / 3')).toBeVisible();

    const intent = await runTool<IntentState>(page, 'get_presentation_state', { detail: 'intent' });
    expect(intent.slides.map((slide) => slide.layout)).toEqual([
      'title',
      'title-bullets',
      'three-column',
    ]);
    expect(intent.slides[1]?.slots).toEqual({
      title: 'Why slots',
      bullets: ['Few tokens', 'Editable', 'Themed'],
    });
    expect(await titleOfSlide(page, 1, 'INTENT-DECK')).toMatchObject({
      fill: '#37FD76',
      fontFamily: 'Orbitron',
    });

    await runTool(page, 'edit_slides', {
      edits: [{ slide: 2, set: { 'bullets[1]': 'Stays editable' } }],
    });
    expect(await titleOfSlide(page, 2, '• Few tokens\n• Stays editable\n• Themed')).toBeDefined();

    const theme = await runTool<{ slidesRelaidOut: number; themeId: string }>(page, 'set_theme', {
      name: 'Ocean',
      palette: { accent: '#36D7FF' },
    });
    expect(theme).toMatchObject({ themeId: 'theme-ocean', slidesRelaidOut: 3 });
    expect(await titleOfSlide(page, 1, 'INTENT-DECK')).toMatchObject({ fill: '#36D7FF' });
    await runTool(page, 'get_slide_preview', { slideNumber: 1 });
    await page.getByLabel('Slide canvas', { exact: true }).screenshot({
      path: testInfo.outputPath('intent-deck-ocean.png'),
    });

    // The whole theme change is one undo step.
    await editor.openMenu('Edit');
    await page.getByRole('menuitem', { name: 'Undo' }).click();
    expect(await titleOfSlide(page, 1, 'INTENT-DECK')).toMatchObject({ fill: '#37FD76' });
  });
});
