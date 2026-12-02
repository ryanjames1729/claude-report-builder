// The report's typefaces as data, so an exported page carries them inside itself.
// Loaded only when the user exports, to keep them out of the app's first download.
import newsreaderItalic from '@fontsource/newsreader/files/newsreader-latin-400-italic.woff2?inline';
import newsreader400 from '@fontsource/newsreader/files/newsreader-latin-400-normal.woff2?inline';
import newsreader500 from '@fontsource/newsreader/files/newsreader-latin-500-normal.woff2?inline';
import jakarta400 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2?inline';
import jakarta500 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-500-normal.woff2?inline';
import jakarta700 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-700-normal.woff2?inline';

const face = (family: string, weight: number, style: string, data: string) =>
  `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:swap;src:url(${data}) format('woff2')}`;

export const embeddedFonts = [
  face('Plus Jakarta Sans', 400, 'normal', jakarta400),
  face('Plus Jakarta Sans', 500, 'normal', jakarta500),
  face('Plus Jakarta Sans', 700, 'normal', jakarta700),
  face('Newsreader', 400, 'normal', newsreader400),
  face('Newsreader', 500, 'normal', newsreader500),
  face('Newsreader', 400, 'italic', newsreaderItalic),
].join('\n');
