import { Command } from 'commander';
import fs from 'fs-extra';
import { loadDddrc } from '../config/dddrc';
import { buildDomainModuleFromConfig, DomainConfigInput } from '../generators/model/from-config';
import { generateDomainModule } from '../generators/domain.generator';

export function registerGenerateCommand(program: Command): void {
  const generate = program.command('generate').description('generate code for a NestJS DDD project');
  generate
    .command('domain')
    .argument('<name>', 'domain name, e.g. order')
    .option('--no-crud', 'skip generating CRUD use cases')
    .option('--config <path>', 'use a JSON config file (non-interactive mode)')
    .option('--dry-run', 'preview files without writing to disk')
    .option('--force', 'overwrite existing files')
    .option('--cqrs', 'use @nestjs/cqrs dispatch')
    .action(async (name: string, opts: { crud: boolean; config?: string; dryRun: boolean; force: boolean; cqrs: boolean }) => {
      const dddrc = loadDddrc(process.cwd());
      if (!opts.config) {
        throw new Error('Interactive wizard arrives in Task 15. For now use --config <path> to generate non-interactively.');
      }
      const config = fs.readJSONSync(opts.config) as DomainConfigInput;
      const model = buildDomainModuleFromConfig(config, name, {
        orm: dddrc.orm,
        cqrs: opts.cqrs || dddrc.cqrs,
        crud: opts.crud,
      });
      const files = generateDomainModule(process.cwd(), model, { force: opts.force, dryRun: opts.dryRun });
      if (opts.dryRun) {
        for (const f of files) {
          console.log(`📄 ${f.path}\n---\n${f.content}\n---`);
        }
      } else {
        console.log(`Generated ${files.length} files for domain ${name}.`);
      }
    });
}
