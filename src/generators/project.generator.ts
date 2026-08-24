import fs from 'fs-extra';
import path from 'path';
import { spawn } from 'child_process';
import { defaultDddrc, writeDddrc } from '../config/dddrc';
import { renderTemplate } from './render';

const PROJECT_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

export interface ProjectOptions {
  projectName: string;
  orm: 'typeorm' | 'prisma';
  cqrs: boolean;
  git: boolean;
  install: boolean;
  force: boolean;
  runner?: CommandRunner;
}

export interface CommandRunner {
  run(cmd: string, args: string[], cwd: string): Promise<void>;
}

function defaultRunner(): CommandRunner {
  return {
    run(cmd, args, cwd) {
      return new Promise<void>((resolve, reject) => {
        const child = spawn(cmd, args, { cwd, stdio: 'inherit' });
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`"${cmd} ${args.join(' ')}" exited with code ${code}`))));
        child.on('error', reject);
      });
    },
  };
}

const INIT_FILES: Array<[string, string]> = [
  ['package.json.hbs', 'package.json'],
  // .dddrc is written by writeDddrc() below (identical content); no template file exists
  ['tsconfig.json.hbs', 'tsconfig.json'],
  ['tsconfig.build.json.hbs', 'tsconfig.build.json'],
  ['app.module.ts.hbs', 'src/app.module.ts'],
  ['main.ts.hbs', 'src/main.ts'],
  ['shared/aggregate-root.ts.hbs', 'src/domain/shared/aggregate-root.ts'],
  ['shared/entity.ts.hbs', 'src/domain/shared/entity.ts'],
  ['shared/domain-event.ts.hbs', 'src/domain/shared/domain-event.ts'],
  ['shared/domain-exception.ts.hbs', 'src/domain/shared/domain-exception.ts'],
  ['shared/value-object.ts.hbs', 'src/domain/shared/value-object.ts'],
  ['shared/value-object/money.vo.ts.hbs', 'src/domain/shared/value-object/money.vo.ts'],
  ['shared/value-object/email.vo.ts.hbs', 'src/domain/shared/value-object/email.vo.ts'],
  ['health/health.controller.ts.hbs', 'src/entrypoints/http/health/health.controller.ts'],
  ['health/health.controller.spec.ts.hbs', 'src/entrypoints/http/health/health.controller.spec.ts'],
  ['.gitignore.hbs', '.gitignore'],
  ['jest.config.js.hbs', 'jest.config.js'],
  ['prisma/schema.prisma.hbs', 'prisma/schema.prisma'],
  ['prisma/.env.example.hbs', '.env.example'],
  ['prisma/prisma.service.ts.hbs', 'src/infrastructure/prisma/prisma.service.ts'],
  ['prisma/prisma.module.ts.hbs', 'src/infrastructure/prisma/prisma.module.ts'],
];

export async function generateProject(targetDir: string, opts: ProjectOptions): Promise<void> {
  if (!PROJECT_NAME_PATTERN.test(opts.projectName)) {
    throw new Error(
      `Invalid project name "${opts.projectName}". Use lowercase letters, digits, dots, dashes, underscores (npm rules).`,
    );
  }
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0 && !opts.force) {
    throw new Error(`Target directory ${targetDir} already exists and is not empty. Use --force to overwrite.`);
  }
  const data = { projectName: opts.projectName, orm: opts.orm, cqrs: opts.cqrs };
  const initDir = path.resolve(__dirname, '../templates/init');
  for (const [tpl, dest] of INIT_FILES) {
    if (opts.orm === 'typeorm' && tpl.startsWith('prisma/')) continue;
    // renderTemplate appends ".hbs" to the template name, so strip the extension from the file name
    const content = renderTemplate(tpl.replace(/\.hbs$/, ''), data, { templateDir: initDir });
    fs.outputFileSync(path.join(targetDir, dest), content);
  }
  writeDddrc(targetDir, defaultDddrc(opts.orm, opts.cqrs));
  const runner = opts.runner ?? defaultRunner();
  if (opts.install) await runner.run('npm', ['install'], targetDir);
  if (opts.git) {
    await runner.run('git', ['init'], targetDir);
    try {
      await runner.run('git', ['add', '-A'], targetDir);
      await runner.run('git', ['commit', '-m', 'chore: initial scaffold'], targetDir);
    } catch {
      console.warn('Warning: could not create the initial git commit (git identity not configured?). Continuing.');
    }
  }
}
