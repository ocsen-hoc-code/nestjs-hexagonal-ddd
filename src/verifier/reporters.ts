import type { Violation } from './verifier';

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function formatText(violations: Violation[]): string {
  if (violations.length === 0) return '✔ No architecture violations found.';
  return violations
    .map((v) => `${v.severity === 'error' ? '❌' : '⚠️'} ${v.file}:${v.line}\n   Import: ${v.imported}\n   ${v.rule}`)
    .join('\n\n');
}

export function formatJson(violations: Violation[]): string {
  return JSON.stringify({ violations }, null, 2);
}

export function formatJunit(violations: Violation[]): string {
  const failures = violations
    .map((v) => `    <failure file="${escapeXml(v.file)}" line="${v.line}" type="${v.severity}">${escapeXml(v.rule)}</failure>`)
    .join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<testsuite name="ddd-verify" tests="${violations.length}" failures="${violations.length}">\n${failures}\n</testsuite>\n`
  );
}
