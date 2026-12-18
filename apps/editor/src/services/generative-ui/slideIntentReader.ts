import type { DesignElement, ProjectDocument } from '../../domain/documents/model';
import { generativeTheme } from '../../domain/generative-ui/generativeTheme';
import { slideIntentSync } from '../../domain/generative-ui/slideIntentSync';

const MAX_SUMMARY_ELEMENTS = 30;
const MAX_SUMMARY_TEXT = 300;

function summarizeElement(element: DesignElement, project: ProjectDocument) {
  const theme = generativeTheme.activeTheme(project);
  const role = element.placeholderRole ?? element.importSource?.placeholderRole;
  const color =
    element.type === 'text' ? element.fill : element.type === 'shape' ? element.fill : undefined;
  return {
    id: element.id,
    type: element.type,
    ...(role ? { role } : {}),
    ...(element.type === 'text'
      ? {
          text:
            element.text.length > MAX_SUMMARY_TEXT
              ? `${element.text.slice(0, MAX_SUMMARY_TEXT)}…`
              : element.text,
        }
      : {}),
    ...(element.type === 'shape' ? { shape: element.shape } : {}),
    ...(color ? { color: generativeTheme.tokenForColor(color, theme) } : {}),
    box: [
      Math.round(element.x),
      Math.round(element.y),
      Math.round(element.width),
      Math.round(element.height),
    ],
  };
}

// Reads a slide in the intent vocabulary: intent-backed slides return their layout and slots;
// other slides return a compact element summary instead of full geometry and styles.
function read(project: ProjectDocument, pageIndex: number) {
  const page = project.pages[pageIndex];
  if (!page) return undefined;
  const base = { slideNumber: pageIndex + 1, slideId: page.id, name: page.name };
  const intent = slideIntentSync.sync(page, project.elements);
  if (intent) {
    return {
      ...base,
      ...(intent.layout ? { layout: intent.layout } : { tree: intent.tree }),
      slots: intent.slots,
      ...(intent.background ? { background: intent.background } : {}),
    };
  }
  const elements = page.elementIds
    .map((elementId) => project.elements[elementId])
    .filter((element): element is DesignElement => Boolean(element) && element?.visible !== false);
  return {
    ...base,
    elements: elements
      .slice(0, MAX_SUMMARY_ELEMENTS)
      .map((element) => summarizeElement(element, project)),
    ...(elements.length > MAX_SUMMARY_ELEMENTS
      ? { moreElements: elements.length - MAX_SUMMARY_ELEMENTS }
      : {}),
  };
}

export const slideIntentReader = { read };
