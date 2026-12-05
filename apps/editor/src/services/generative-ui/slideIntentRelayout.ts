import type { DesignElement, Page, ProjectDocument } from '../../domain/documents/model';
import { textParagraphRetext } from '../../domain/documents/textParagraphRetext';
import { generativeTheme } from '../../domain/generative-ui/generativeTheme';
import type { IntentProblem, TextMeasurer } from '../../domain/generative-ui/slideIntentModel';
import { slideIntentSync } from '../../domain/generative-ui/slideIntentSync';
import type { SlideElementInput } from '../automation/slideUpsertService';
import { slideIntentCompiler } from './slideIntentCompiler';

export interface RelayoutProblem extends IntentProblem {
  slideNumber: number;
}

function patchElement(element: DesignElement, input: SlideElementInput): DesignElement {
  const framed = { ...element, ...input.frame };
  if (framed.type === 'text' && input.type === 'text') {
    const retexted =
      framed.text === input.content.text
        ? framed
        : textParagraphRetext.replaceTextContent(framed, input.content.text);
    return {
      ...retexted,
      fontFamily: input.style.fontFamily,
      fontSize: input.style.fontSize,
      fontWeight: input.style.fontWeight,
      fill: input.style.color,
      align: input.style.align ?? retexted.align,
      ...(input.style.lineHeight !== undefined ? { lineHeight: input.style.lineHeight } : {}),
    };
  }
  if (framed.type === 'shape' && input.type === 'shape') {
    return {
      ...framed,
      shape: input.content.shape,
      ...(input.content.fill ? { fill: input.content.fill } : {}),
    };
  }
  return framed;
}

function relayoutPage(
  project: ProjectDocument,
  page: Page,
  measurer: TextMeasurer,
): { page: Page; elements: Record<string, DesignElement>; problems: IntentProblem[] } | undefined {
  const synced = slideIntentSync.sync(page, project.elements);
  if (!synced) return undefined;
  const compiled = slideIntentCompiler.compile({
    intent: synced,
    page,
    theme: generativeTheme.activeTheme(project),
    measurer,
    idPrefix: page.id,
    previous: { bindings: synced.bindings, elements: project.elements },
  });
  if (!compiled.ok)
    return { page: { ...page, intent: synced }, elements: {}, problems: compiled.problems };
  const elements: Record<string, DesignElement> = {};
  const onSlide = new Set(page.elementIds);
  for (const input of compiled.elements) {
    const existing = onSlide.has(input.elementId) ? project.elements[input.elementId] : undefined;
    if (existing) elements[input.elementId] = patchElement(existing, input);
  }
  // Layers the person deleted, or new slots that need media resolution, wait for the next compose
  // or edit; a relayout only restyles and repositions what is already on the slide.
  const bindings = Object.fromEntries(
    Object.entries(compiled.record.bindings).filter(
      ([, binding]) => binding.removed || elements[binding.elementId],
    ),
  );
  return {
    page: {
      ...page,
      intent: { ...compiled.record, bindings },
      ...(page.background.type === 'color'
        ? { background: { type: 'color' as const, color: compiled.background } }
        : {}),
    },
    elements,
    problems: compiled.problems,
  };
}

// Re-resolves tokens and type roles on every intent-backed slide, e.g. after the theme changes.
function relayoutProject(project: ProjectDocument, measurer: TextMeasurer) {
  const problems: RelayoutProblem[] = [];
  let elements = project.elements;
  let relaidOut = 0;
  const pages = project.pages.map((page, index) => {
    const result = relayoutPage(project, page, measurer);
    if (!result) return page;
    relaidOut += 1;
    elements = { ...elements, ...result.elements };
    problems.push(...result.problems.map((problem) => ({ ...problem, slideNumber: index + 1 })));
    return result.page;
  });
  if (relaidOut === 0) return { project, problems, relaidOut };
  return { project: { ...project, pages, elements }, problems, relaidOut };
}

export const slideIntentRelayout = { relayoutProject };
