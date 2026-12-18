interface FontFaceRequest {
  family: string;
  fontWeight: number;
}

// Canvas text measurement falls back to default metrics until a face is loaded, so composition
// waits for the faces it is about to measure. Missing faces resolve without blocking.
async function waitForFonts(fonts: FontFaceRequest[]) {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  await Promise.allSettled(
    fonts.map((font) =>
      document.fonts.load(`${font.fontWeight} 32px "${font.family.replaceAll('"', '')}"`),
    ),
  );
}

export const documentFontLoader = { waitForFonts };
