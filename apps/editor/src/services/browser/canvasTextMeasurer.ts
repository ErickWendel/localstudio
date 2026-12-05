import type { TextMeasurer } from '../../domain/generative-ui/slideIntentModel';
import { textWrapMeasurer } from '../../domain/generative-ui/textWrapMeasurer';

type MeasuringContext = Pick<CanvasRenderingContext2D, 'font' | 'measureText'>;

function createContext(): MeasuringContext | undefined {
  if (typeof OffscreenCanvas === 'undefined') return undefined;
  try {
    return new OffscreenCanvas(1, 1).getContext('2d') ?? undefined;
  } catch {
    return undefined;
  }
}

// Konva draws text weight as plain "bold" or "normal", so measure with the same font shorthand.
function create(): TextMeasurer {
  const context = createContext();
  if (!context) return textWrapMeasurer.heuristic;
  return textWrapMeasurer.create((text, input) => {
    context.font = `${input.fontWeight >= 700 ? 'bold' : 'normal'} ${input.fontSize}px "${input.fontFamily.replaceAll('"', '')}"`;
    return context.measureText(text).width;
  });
}

export const canvasTextMeasurer = { create };
