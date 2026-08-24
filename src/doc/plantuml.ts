import { ModuleDoc } from './extractor';

export function renderPlantUmlDoc(doc: ModuleDoc): string {
  const lines: string[] = ['@startuml', `title Module: ${doc.module}`, ''];
  lines.push('package "domain" {');
  for (const e of doc.entities) lines.push(`  class ${e}`);
  for (const v of doc.valueObjects) lines.push(`  class ${v}`);
  for (const ev of doc.events) lines.push(`  class ${ev}`);
  for (const p of doc.repositoryPorts) lines.push(`  interface ${p}`);
  lines.push('}');
  lines.push('package "application" {');
  for (const u of doc.useCases) lines.push(`  class ${u}`);
  lines.push('}');
  lines.push('', '@enduml', '');
  return lines.join('\n');
}
