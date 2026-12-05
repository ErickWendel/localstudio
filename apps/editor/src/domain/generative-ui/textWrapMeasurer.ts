import type { TextMeasureInput, TextMeasureResult, TextMeasurer } from './slideIntentModel';

// Matches the canvas text renderer: Konva text frames carry 6px padding on every side and wrap by word.
const TEXT_FRAME_PADDING = 6;

type MeasureWidth = (text: string, input: TextMeasureInput) => number;

function create(measureWidth: MeasureWidth): TextMeasurer {
  return {
    measure(input: TextMeasureInput): TextMeasureResult {
      const available = Math.max(1, input.width - TEXT_FRAME_PADDING * 2);
      let lineCount = 0;
      let widest = 0;
      for (const paragraph of input.text.split('\n')) {
        const tokens = paragraph.match(/\S+\s*/g) ?? [''];
        let line = '';
        for (const token of tokens) {
          const candidate = line + token;
          if (line && measureWidth(candidate.trimEnd(), input) > available) {
            widest = Math.max(widest, measureWidth(line.trimEnd(), input));
            lineCount += 1;
            line = token;
          } else {
            line = candidate;
          }
        }
        widest = Math.max(widest, measureWidth(line.trimEnd(), input));
        lineCount += 1;
      }
      return {
        width: widest + TEXT_FRAME_PADDING * 2,
        height: lineCount * input.fontSize * input.lineHeight + TEXT_FRAME_PADDING * 2,
        lineCount,
      };
    },
  };
}

// Average glyph advance per font size, used where no canvas is available (tests, workers without fonts).
const heuristic = create(
  (text, input) =>
    Array.from(text).length * input.fontSize * (input.fontWeight >= 700 ? 0.6 : 0.55),
);

export const textWrapMeasurer = { create, heuristic };
