import type { TextElement, TextParagraph } from './model';

function getDominantRun(paragraph: TextParagraph) {
  const runs = paragraph.runs ?? [];
  return runs.find((run) => run.text.trim()) ?? runs[0];
}

function retextParagraph(paragraph: TextParagraph, text: string): TextParagraph {
  const dominantRun = getDominantRun(paragraph);
  return {
    ...paragraph,
    text,
    ...(dominantRun ? { runs: [{ ...dominantRun, text }] } : {}),
  };
}

/**
 * Replaces a text element's content wholesale (e.g. a translation) while keeping
 * imported paragraph formatting where it still lines up. Run boundaries cannot
 * survive a rewrite, so each paragraph collapses to its dominant run style. When
 * the paragraph count changes, rich formatting is dropped and the element-level
 * style applies, matching a manual text edit.
 */
function replaceTextContent<T extends TextElement>(element: T, text: string): T {
  const { colorRanges, paragraphs, ...rest } = element;
  void colorRanges;
  if (!paragraphs?.length) return { ...rest, text } as T;

  const lines = text.split('\n');
  if (lines.length !== paragraphs.length) return { ...rest, text } as T;

  return {
    ...rest,
    text,
    paragraphs: paragraphs.map((paragraph, index) => retextParagraph(paragraph, lines[index]!)),
  } as T;
}

export const textParagraphRetext = {
  replaceTextContent,
};
