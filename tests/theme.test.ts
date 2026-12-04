import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveTheme, savedTheme, THEME_KEY } from '../src/ui/theme';

const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

/** The custom properties set inside the first block that follows this opening text. */
function block(opening: string): Record<string, string> {
  const start = tokens.indexOf(opening);
  expect(start, `tokens.css has "${opening}"`).toBeGreaterThan(-1);
  const body = tokens.slice(start + opening.length, tokens.indexOf('}', start + opening.length));
  const found: Record<string, string> = {};
  for (const [, name, value] of body.matchAll(/(--[\w-]+|color-scheme):\s*([^;]+);/g)) found[name] = value.trim();
  return found;
}

const light = block(':root {');
const darkBySystem = block(":root:not([data-theme='light']) {");
const darkByChoice = block(":root[data-theme='dark'] {");

/** WCAG contrast ratio between two hex colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('light and dark colours', () => {
  it('dark is the same whether the system asks for it or the user picks it', () => {
    expect(darkByChoice).toEqual(darkBySystem);
    expect(darkByChoice['color-scheme']).toBe('dark');
    expect(light['color-scheme']).toBe('light');
  });

  const themes = { light, dark: { ...light, ...darkByChoice } };
  for (const [name, t] of Object.entries(themes)) {
    describe(name, () => {
      // Text on every surface it sits on, at 4.5:1 or better.
      const text: [string, string][] = [
        ['--ink', '--bg'],
        ['--ink', '--band'],
        ['--ink', '--card'],
        ['--ink', '--field'],
        ['--ink-2', '--bg'],
        ['--ink-2', '--band'],
        ['--ink-2', '--card'],
        ['--on-accent', '--accent'],
        ['--accent-ink', '--accent-soft'],
        ['--accent-ink', '--card'],
        ['--accent-ink', '--bg'],
        ['--good', '--card'],
        ['--good', '--bg'],
        ['--bad', '--card'],
        ['--bad', '--bg'],
      ];
      for (const [front, back] of text) {
        it(`${front} reads on ${back}`, () => {
          expect(contrast(t[front], t[back])).toBeGreaterThanOrEqual(4.5);
        });
      }

      // The selected outline, focus ring and filled controls only need to stand out from the surface.
      for (const back of ['--bg', '--card']) {
        it(`--accent stands out from ${back}`, () => {
          expect(contrast(t['--accent'], t[back])).toBeGreaterThanOrEqual(3);
        });
      }
    });
  }
});

describe('remembering the choice', () => {
  const holding = (value: string | null) => ({ getItem: (key: string) => (key === THEME_KEY ? value : null) });

  it('reads back light or dark and ignores anything else', () => {
    expect(savedTheme(holding('dark'))).toBe('dark');
    expect(savedTheme(holding('light'))).toBe('light');
    expect(savedTheme(holding('purple'))).toBeUndefined();
    expect(savedTheme(holding(null))).toBeUndefined();
    expect(savedTheme(undefined)).toBeUndefined();
  });

  it('carries on without storage when the browser blocks it', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(savedTheme(blocked)).toBeUndefined();
  });

  it('follows the system until the user chooses', () => {
    expect(resolveTheme(undefined, true)).toBe('dark');
    expect(resolveTheme(undefined, false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('the script that runs before the page is drawn reads the same key', () => {
    const early = readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8');
    expect(early).toContain(`getItem('${THEME_KEY}')`);
    const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(page).toContain('<script src="./theme.js"></script>');
  });
});
