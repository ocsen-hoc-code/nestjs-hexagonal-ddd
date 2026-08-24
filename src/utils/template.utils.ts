import Handlebars from 'handlebars';
import fs from 'fs-extra';
import path from 'path';
import { camelCase, pascalCase, snakeCase, kebabCase, capitalize, pluralize } from './string.utils';

let registered = false;

export function registerHelpers(): void {
  if (registered) return;
  Handlebars.registerHelper('camelCase', camelCase);
  Handlebars.registerHelper('pascalCase', pascalCase);
  Handlebars.registerHelper('snakeCase', snakeCase);
  Handlebars.registerHelper('kebabCase', kebabCase);
  Handlebars.registerHelper('capitalize', capitalize);
  Handlebars.registerHelper('pluralize', pluralize);
  Handlebars.registerHelper('eq', (a: unknown, b: unknown) => a === b);
  registered = true;
}

export function registerPartials(dir: string): void {
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.hbs'))) {
    const name = path.basename(file, '.hbs');
    Handlebars.registerPartial(name, fs.readFileSync(path.join(dir, file), 'utf-8'));
  }
}
