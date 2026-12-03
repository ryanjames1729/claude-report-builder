import { autoMatch, missingRequired } from '../data/mapping';
import { VIEW_KEYS, type Template, type ViewKey } from './schema';

/**
 * One card on step 1. Usually a single report type. Report types that read different
 * exports of the same thing share a family and are offered as one choice: the user adds
 * a file, and the app works out which of them reads it.
 */
export interface Choice {
  key: string;
  name: string;
  description: string;
  /** In the order they are tried. The first is what a new report starts as. */
  members: Template[];
}

function inOrder(members: Template[]): Template[] {
  return [...members].sort(
    (a, b) => (a.family?.order ?? 0) - (b.family?.order ?? 0) || a.name.localeCompare(b.name),
  );
}

/** The report types that share a family with this one, itself included, in the order they are tried. */
export function familyOf(templates: Template[], template: Template): Template[] {
  const name = template.family?.name;
  if (!name) return [template];
  return inOrder(templates.filter((t) => t.family?.name === name));
}

/** The cards for step 1: one per family, and one for each report type that has no family. */
export function choicesOf(templates: Template[]): Choice[] {
  const seen = new Set<string>();
  const choices: Choice[] = [];
  for (const template of templates) {
    const family = template.family?.name;
    if (!family) {
      choices.push({ key: template.id, name: template.name, description: template.description, members: [template] });
      continue;
    }
    if (seen.has(family)) continue;
    seen.add(family);
    const members = familyOf(templates, template);
    const described = members.find((m) => m.family?.description);
    choices.push({
      key: `family:${family}`,
      // A family of one is just that report type.
      name: members.length > 1 ? family : template.name,
      description: members.length > 1 ? (described?.family?.description ?? members[0].description) : template.description,
      members,
    });
  }
  return choices.sort((a, b) => a.name.localeCompare(b.name));
}

/** Every period choice any member offers, in the usual order. */
export function viewsAcross(members: Template[]): ViewKey[] {
  return VIEW_KEYS.filter((v) => members.some((m) => m.views[v]));
}

/**
 * Which report type reads a file with these columns. One whose required columns are all
 * found by name wins; between several, the one that finds the most columns, then the
 * earlier candidate, so the answer never depends on what was chosen before. If none is
 * complete, a member that is one required column short is offered, so the user has only
 * that column to match by hand. Anything further off is not guessed at: the current
 * choice stays. Returns undefined only when there is nothing to choose from.
 */
export function recognise(candidates: Template[], columns: string[], current?: Template): Template | undefined {
  const scored = candidates.map((template) => {
    const mapping = autoMatch(template.fields, columns);
    const missing = missingRequired(template.fields, mapping).length;
    return {
      template,
      missing,
      complete: missing === 0,
      found: Object.values(mapping).filter((index) => index !== null).length,
    };
  });

  const complete = scored.filter((s) => s.complete);
  if (complete.length > 0) return complete.reduce((best, s) => (s.found > best.found ? s : best)).template;

  const start = scored.find((s) => s.template.id === current?.id) ?? scored[0];
  if (!start) return undefined;
  if (start.missing === 1) return start.template;
  const close = scored.filter((s) => s.missing === 1);
  return (close.length > 0 ? close.reduce((best, s) => (s.found > best.found ? s : best)) : start).template;
}

/** Whether every required column of this report type is found by name in these columns. */
export function reads(template: Template, columns: string[]): boolean {
  return missingRequired(template.fields, autoMatch(template.fields, columns)).length === 0;
}
