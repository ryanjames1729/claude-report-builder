import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Figures counted from the real exports are not written in this repository. The tests that
 * check the app against them read each expected figure from a file named real-expected.json,
 * looked for in `.local/` (which git ignores) and then beside the exports themselves, in the
 * folder REPORT_BUILDER_REAL_DATA points at. Keep that file with the exports.
 *
 * `fig(n)` is the nth figure recorded for a test file, in the order the file asks for them.
 */
const NAME = 'real-expected.json';
const places = [fileURLToPath(new URL(`../../.local/${NAME}`, import.meta.url))];
if (process.env.REPORT_BUILDER_REAL_DATA) places.push(join(process.env.REPORT_BUILDER_REAL_DATA, NAME));
const found = places.find((place) => existsSync(place));
const recorded: Record<string, unknown[]> = found ? JSON.parse(readFileSync(found, 'utf8')) : {};

export function expectedFigures(group: string): <T = never>(n: number) => T {
  const list = recorded[group];
  return <T>(n: number): T => {
    if (!list || n >= list.length) {
      throw new Error(`No expected figure ${n} for "${group}". Figures from the real exports are kept out of the repository: put ${NAME} in .local/ or beside the exports.`);
    }
    return list[n] as T;
  };
}
