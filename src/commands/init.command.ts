import { Command } from 'commander';
import path from 'path';
import { generateProject } from '../generators/project.generator';

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .argument('<project-name>', 'name of the new project')
    .option('--orm <type>', 'ORM to use: typeorm or prisma', 'typeorm')
    .option('--git', 'initialize a git repository', false)
    .option('--install', 'run npm install after scaffolding', false)
    .option('--cqrs', 'use @nestjs/cqrs dispatch', false)
    .option('--force', 'overwrite an existing directory', false)
    .action(async (projectName: string, opts: { orm: string; git: boolean; install: boolean; cqrs: boolean; force: boolean }) => {
      if (opts.orm !== 'typeorm' && opts.orm !== 'prisma') {
        throw new Error(`--orm must be "typeorm" or "prisma", got "${opts.orm}"`);
      }
      await generateProject(path.resolve(projectName), {
        projectName,
        orm: opts.orm,
        cqrs: opts.cqrs,
        git: opts.git,
        install: opts.install,
        force: opts.force,
      });
      console.log(`Project ${projectName} created successfully.`);
    });
}
