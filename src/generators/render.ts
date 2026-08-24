import fs from 'fs-extra';
import Handlebars from 'handlebars';
import path from 'path';
import { registerHelpers, registerPartials } from '../utils/template.utils';

const BUILTIN_DIR = path.resolve(__dirname, '../templates');
const PARTIALS_DIR = path.join(BUILTIN_DIR, 'partials');

export class TemplateNotFoundError extends Error {
  constructor(templateName: string) {
    super(`Unknown template "${templateName}". Run "nestjs-hexagonal-ddd generate --list-templates" to see available names.`);
  }
}

let initialized = false;
function init(): void {
  if (initialized) return;
  registerHelpers();
  registerPartials(PARTIALS_DIR);
  initialized = true;
}

export function findTemplate(templateName: string, projectRoot?: string): string {
  init();
  if (projectRoot) {
    const override = path.join(projectRoot, '.ddd', 'templates', `${templateName}.hbs`);
    if (fs.existsSync(override)) return override;
  }
  const builtin = path.join(BUILTIN_DIR, `${templateName}.hbs`);
  if (!fs.existsSync(builtin)) throw new TemplateNotFoundError(templateName);
  return builtin;
}

export function renderTemplate(
  templateName: string,
  data: Record<string, unknown>,
  opts: { projectRoot?: string; templateDir?: string } = {},
): string {
  init();
  let templatePath: string;
  if (opts.projectRoot) {
    templatePath = findTemplate(templateName, opts.projectRoot);
  } else {
    templatePath = path.join(opts.templateDir ?? BUILTIN_DIR, `${templateName}.hbs`);
    if (!fs.existsSync(templatePath)) throw new TemplateNotFoundError(templateName);
  }
  // noEscape: generated code carries quotes/angle brackets in data (import statements,
  // enum union types), so HTML-escaping must be off.
  const compiled = Handlebars.compile(fs.readFileSync(templatePath, 'utf-8'), { noEscape: true });
  return compiled(data);
}
