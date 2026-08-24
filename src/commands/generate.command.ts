import { Command } from 'commander';
import fs from 'fs-extra';
import path from 'path';
import { loadDddrc, writeDddrc } from '../config/dddrc';
import { buildDomainModuleFromConfig, DomainConfigInput } from '../generators/model/from-config';
import { generateDomainModule } from '../generators/domain.generator';
import { ensureCqrsModuleImported } from '../generators/module-registrar';
import { DomainModuleModel, UseCaseModel } from '../generators/model/module-model';
import { parseFieldsSpec } from '../generators/model/use-case-parse';
import { generateUseCase } from '../generators/use-case.generator';
import { listOverriddenTemplates, listTemplateNames } from '../generators/render';
import { pascalCase } from '../utils/string.utils';
import { runDomainWizard } from '../wizard/domain-wizard';
import { runUseCaseWizard } from '../wizard/use-case-wizard';

export function enableCqrs(projectRoot: string): void {
  const dddrc = loadDddrc(projectRoot);
  if (dddrc.cqrs) return;
  const pkgPath = path.join(projectRoot, 'package.json');
  const pkg = fs.readJSONSync(pkgPath);
  pkg.dependencies = { ...(pkg.dependencies ?? {}), '@nestjs/cqrs': '^10.2.7' };
  fs.writeJSONSync(pkgPath, pkg, { spaces: 2 });
  writeDddrc(projectRoot, { ...dddrc, cqrs: true });
  ensureCqrsModuleImported(path.join(projectRoot, 'src/app.module.ts'));
  console.log('Enabled @nestjs/cqrs for this project (updated package.json, .dddrc, app.module.ts). Run npm install.');
}

export function registerGenerateCommand(program: Command): void {
  const generate = program.command('generate').description('generate code for a NestJS DDD project');
  generate
    .option('--list-templates', 'list templates available for override')
    .hook('preAction', (thisCommand) => {
      const opts = thisCommand.opts<{ listTemplates?: boolean }>();
      if (opts.listTemplates) {
        const names = listTemplateNames();
        const overridden = listOverriddenTemplates(process.cwd());
        console.log('Available templates (override in .ddd/templates/):');
        for (const n of names) {
          console.log(`  ${n}${overridden.includes(n) ? ' (overridden in this project)' : ''}`);
        }
        process.exit(0);
      }
    })
    // bare `generate` (no subcommand) shows help and exits 1, matching commander's
    // default for a command with subcommands and no action handler
    .action((_opts, command) => {
      command.help({ error: true });
    });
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
      const requestedCqrs = opts.cqrs || dddrc.cqrs;
      let model: DomainModuleModel;
      if (opts.config) {
        const config = fs.readJSONSync(opts.config) as DomainConfigInput;
        model = buildDomainModuleFromConfig(config, name, { orm: dddrc.orm, cqrs: requestedCqrs, crud: opts.crud });
      } else {
        model = await runDomainWizard(
          { name },
          { orm: dddrc.orm, cqrs: requestedCqrs, crud: opts.crud },
        );
      }
      // sync the project only after the model is built, so the model never
      // carries a stale cqrs flag (the wizard answer or --cqrs wins); the sync is
      // skipped entirely for --dry-run so previews never mutate the project on disk
      // (the preview still renders the requestedCqrs model)
      const files = generateDomainModule(process.cwd(), model, { force: opts.force, dryRun: opts.dryRun });
      if (opts.dryRun) {
        for (const f of files) {
          console.log(`📄 ${f.path}\n---\n${f.content}\n---`);
        }
      } else {
        if (model.cqrs && !dddrc.cqrs) enableCqrs(process.cwd());
        console.log(`Generated ${files.length} files for domain ${name}.`);
      }
    });
  generate
    .command('use-case')
    .argument('<name>', 'use case name, e.g. CancelOrder')
    .requiredOption('--module <name>', 'target module, e.g. order')
    .option('--event [name]', 'generate an associated domain event (event name)')
    .option('--fields <spec>', 'command fields: "orderId:string,reason:string"')
    .option('--return', 'generate a Query instead of a Command (reads data)')
    .option('--dry-run', 'preview output')
    .action(async (name: string, opts: { module: string; event?: string | boolean; fields?: string; return?: boolean; dryRun: boolean }) => {
      const dddrc = loadDddrc(process.cwd());
      let model: UseCaseModel;
      if (opts.fields !== undefined) {
        if (opts.event === true) {
          throw new Error('--event requires the event name, e.g. --event OrderCancelled');
        }
        model = {
          name: pascalCase(name),
          module: pascalCase(opts.module),
          fields: parseFieldsSpec(opts.fields),
          returnsData: !!opts.return,
          eventName: typeof opts.event === 'string' ? pascalCase(opts.event) : undefined,
          cqrs: dddrc.cqrs,
        };
      } else {
        model = await runUseCaseWizard({ name }, { cqrs: dddrc.cqrs, module: opts.module });
      }
      const files = generateUseCase(process.cwd(), model, { dryRun: opts.dryRun });
      if (opts.dryRun) {
        for (const f of files) console.log(`📄 ${f.path}\n---\n${f.content}\n---`);
      } else {
        console.log(`Generated ${files.length} files for use case ${model.name}.`);
      }
    });
}
