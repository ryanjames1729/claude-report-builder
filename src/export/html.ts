import pageCss from '../report/page.css?inline';
import tokensCss from '../styles/tokens.css?inline';
import printCss from './print.css?inline';

/**
 * Builds a report as one self-contained web page: the page as shown, its styles and its
 * typefaces, in a single file. No scripts, and nothing that fetches from anywhere, so it
 * opens the same on a computer with no network. It contains only what is on the page.
 */

const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
body{margin:0;padding:32px 16px;background:#eef0f4;color:#0e1620;font-family:var(--font-sans)}
.report-page{margin:0 auto}
.visually-hidden{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (max-width:720px){body{padding:0}}
`;

// The exported page is forbidden from loading anything at all; everything it needs is inside it.
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:";

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The page's markup, without anything that only makes sense inside the app. */
export function cleanPageMarkup(page: HTMLElement): string {
  const copy = page.cloneNode(true) as HTMLElement;
  // Hover readouts and their hit areas need scripts; edit marks are for the editor.
  copy.querySelectorAll('.screen-only, .chart-tip, .chart-hit').forEach((node) => node.remove());
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    for (const name of ['data-testid', 'data-edit', 'data-edited', 'data-block', 'data-metric', 'contenteditable', 'aria-description', 'spellcheck', 'data-placeholder']) {
      node.removeAttribute(name);
    }
  }
  return copy.outerHTML;
}

export function buildHtmlDocument(options: { title: string; pageMarkup: string; fontCss: string }): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>${escapeHtml(options.title)}</title>`,
    `<style>${options.fontCss}\n${tokensCss}\n${BASE_CSS}\n${pageCss}\n${printCss}</style>`,
    '</head>',
    '<body>',
    options.pageMarkup,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** A file name from the report's title: "IT Tickets: November 2026" becomes "it-tickets-november-2026". */
export function fileNameFor(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'report';
}

/** Hands a file to the browser as a download. */
export function download(fileName: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Exports the page on screen as a single HTML file. */
export async function exportHtml(page: HTMLElement, title: string): Promise<void> {
  const { embeddedFonts } = await import('./fonts');
  const html = buildHtmlDocument({ title, pageMarkup: cleanPageMarkup(page), fontCss: embeddedFonts });
  download(`${fileNameFor(title)}.html`, html, 'text/html');
}
