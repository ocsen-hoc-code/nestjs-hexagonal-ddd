import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { generateProject } from './project.generator';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-init-'));
}

describe('generateProject', () => {
  it('scaffolds a typeorm project with the spec structure', async () => {
    const dir = tmpRoot();
    await generateProject(path.join(dir, 'my-app'), {
      projectName: 'my-app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
    });
    expect(fs.existsSync(path.join(dir, 'my-app/.dddrc'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'my-app/tsconfig.build.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'my-app/src/domain/shared/aggregate-root.ts'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'my-app/src/entrypoints/http/health/health.controller.spec.ts'))).toBe(true);
    const pkg = fs.readJSONSync(path.join(dir, 'my-app/package.json'));
    expect(pkg.dependencies['@nestjs/typeorm']).toBeDefined();
    expect(pkg.dependencies['@nestjs/cqrs']).toBeUndefined();
    const dddrc = fs.readJSONSync(path.join(dir, 'my-app/.dddrc'));
    expect(dddrc.orm).toBe('typeorm');
    expect(dddrc.importRules.domain).toEqual(['domain', 'application']);
  });

  it('scaffolds prisma with cqrs dependencies', async () => {
    const dir = tmpRoot();
    await generateProject(path.join(dir, 'prisma-app'), {
      projectName: 'prisma-app', orm: 'prisma', cqrs: true, git: false, install: false, force: false,
    });
    const pkg = fs.readJSONSync(path.join(dir, 'prisma-app/package.json'));
    expect(pkg.dependencies['@prisma/client']).toBeDefined();
    expect(pkg.dependencies['@nestjs/cqrs']).toBeDefined();
    expect(fs.existsSync(path.join(dir, 'prisma-app/prisma/schema.prisma'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'prisma-app/src/infrastructure/prisma/prisma.service.ts'))).toBe(true);
  });

  it('rejects an invalid project name', async () => {
    await expect(
      generateProject(path.join(tmpRoot(), 'Bad Name'), {
        projectName: 'Bad Name', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
      }),
    ).rejects.toThrow(/invalid project name/i);
  });

  it('rejects an existing non-empty target without force', async () => {
    const dir = tmpRoot();
    const target = path.join(dir, 'app');
    fs.outputFileSync(path.join(target, 'existing.txt'), 'x');
    await expect(
      generateProject(target, { projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false }),
    ).rejects.toThrow(/already exists/);
  });

  it('runs install and git init via injected runner', async () => {
    const dir = tmpRoot();
    const runs: string[] = [];
    await generateProject(path.join(dir, 'app'), {
      projectName: 'app', orm: 'typeorm', cqrs: false, git: true, install: true, force: false,
      runner: { run: async (cmd, args) => { runs.push(`${cmd} ${args.join(' ')}`); } },
    });
    expect(runs).toContain('npm install');
    expect(runs).toContain('git init');
  });
});
