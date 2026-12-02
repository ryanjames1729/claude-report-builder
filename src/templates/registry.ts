import { validateTemplate, type Template } from './schema';

export interface TemplateProblem {
  /** File name, such as "department-budget.json". */
  file: string;
  problems: string[];
}

export interface TemplateRegistry {
  templates: Template[];
  /** Files that were found but could not be used. */
  rejected: TemplateProblem[];
}

function fileNameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

/** Builds the list of usable templates from the raw contents of the template files. */
export function buildRegistry(files: Record<string, unknown>): TemplateRegistry {
  const templates: Template[] = [];
  const rejected: TemplateProblem[] = [];
  const ids = new Map<string, string>();

  for (const path of Object.keys(files).sort()) {
    const file = fileNameOf(path);
    const result = validateTemplate(files[path]);
    if (!result.ok) {
      rejected.push({ file, problems: result.problems });
      continue;
    }
    const earlier = ids.get(result.template.id);
    if (earlier) {
      rejected.push({ file, problems: [`id: "${result.template.id}" is already used by ${earlier}`] });
      continue;
    }
    ids.set(result.template.id, file);
    templates.push(result.template);
  }

  templates.sort((a, b) => a.name.localeCompare(b.name));
  return { templates, rejected };
}

/**
 * Every .json file in the templates folder, bundled into the app at build time.
 * Adding a template is adding a file there; nothing else changes.
 */
export function loadBundledTemplates(): TemplateRegistry {
  const files = import.meta.glob('../../templates/*.json', { eager: true, import: 'default' });
  return buildRegistry(files);
}
