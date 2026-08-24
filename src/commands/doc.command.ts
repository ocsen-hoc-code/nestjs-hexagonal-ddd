import { Command } from 'commander';
import fs from 'fs-extra';
import path from 'path';
import { extractModuleDoc } from '../doc/extractor';
import { renderMarkdownDoc } from '../doc/markdown';
import { renderPlantUmlDoc } from '../doc/plantuml';

export function registerDocCommand(program: Command): void {
  program
    .command('doc')
    .description('generate Markdown or PlantUML documentation for a module')
    .requiredOption('--module <name>', 'module to document, e.g. order')
    .option('--format <type>', 'markdown or plantuml', 'markdown')
    .option('--output <path>', 'output directory', './docs')
    .action(async (opts: { module: string; format: string; output: string }) => {
      const doc = extractModuleDoc(process.cwd(), opts.module);
      fs.ensureDirSync(opts.output);
      if (opts.format === 'plantuml') {
        const out = path.join(opts.output, `${doc.module.toLowerCase()}.puml`);
        fs.writeFileSync(out, renderPlantUmlDoc(doc));
        console.log(`Written ${out}`);
      } else if (opts.format === 'markdown') {
        const out = path.join(opts.output, `${doc.module.toLowerCase()}.md`);
        fs.writeFileSync(out, renderMarkdownDoc(doc));
        console.log(`Written ${out}`);
      } else {
        throw new Error(`--format must be "markdown" or "plantuml", got "${opts.format}"`);
      }
    });
}
