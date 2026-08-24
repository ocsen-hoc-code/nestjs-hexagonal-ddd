import { ModuleDoc } from './extractor';

export function renderMarkdownDoc(doc: ModuleDoc): string {
  const lines: string[] = [];
  lines.push(`# Module: ${doc.module}`, '');
  lines.push('## Entities');
  for (const e of doc.entities) lines.push(`- **${e}**`);
  lines.push('', '## Value Objects');
  for (const v of doc.valueObjects) lines.push(`- **${v}**`);
  lines.push('', '## Use Cases');
  for (const u of doc.useCases) lines.push(`- ${u}`);
  lines.push('', '## Repository');
  for (const p of doc.repositoryPorts) lines.push(`- ${p}`);
  lines.push('', '## Events');
  for (const ev of doc.events) lines.push(`- ${ev}`);
  lines.push('');
  return lines.join('\n');
}
