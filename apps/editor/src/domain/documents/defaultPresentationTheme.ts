import type { PresentationTheme } from './model';

// EW Academy look used whenever a deck has no active theme of its own.
export const defaultPresentationTheme: PresentationTheme = {
  id: 'theme-default',
  name: 'Default theme',
  palette: {
    accent: '#37FD76',
    background: '#050D10',
    mutedText: '#91999D',
    surface: '#0C1417',
    text: '#FFFFFF',
  },
  typography: {
    bodyFontFamily: 'Open Sans',
    headingFontFamily: 'Orbitron',
  },
};
