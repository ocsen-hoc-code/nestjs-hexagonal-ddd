import pluralizePkg from 'pluralize';

function splitWords(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-\s]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

export function camelCase(s: string): string {
  const words = splitWords(s);
  return words.map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : capitalize(w))).join('');
}

export function pascalCase(s: string): string {
  return splitWords(s).map(capitalize).join('');
}

export function snakeCase(s: string): string {
  return splitWords(s).map((w) => w.toLowerCase()).join('_');
}

export function kebabCase(s: string): string {
  return splitWords(s).map((w) => w.toLowerCase()).join('-');
}

export function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function pluralize(s: string): string {
  return pluralizePkg(s);
}

export function singularize(s: string): string {
  return pluralizePkg.singular(s);
}
