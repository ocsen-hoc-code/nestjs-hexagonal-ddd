import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Project } from 'ts-morph';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-domain-'));
}

async function scaffold(): Promise<string> {
  const dir = tmpRoot();
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  return path.join(dir, 'app');
}

// ts-morph v22: getProgram().getSyntacticDiagnostics(sf) = syntax diagnostics only,
// so unresolved @nestjs imports do not fail this check.
function assertParses(files: Array<{ path: string; content: string }>): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true, useInMemoryFileSystem: true });
  for (const f of files) {
    const sf = project.createSourceFile(path.basename(f.path), f.content);
    const errors = project.getProgram().getSyntacticDiagnostics(sf);
    expect(errors.map((d) => d.getMessageText().toString())).toEqual([]);
  }
}

describe('generateDomainModule (typeorm, DI)', () => {
  it('generates the create slice with crud enabled and registers the module', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig(
      { fields: [{ name: 'title', type: 'string', required: true }], crud: true },
      'post',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    // generateDomainModule returns paths relative to the project root
    const relative = files.map((f) => f.path).sort();
    expect(relative).toEqual([
      path.join('src/application/post/command/create-post.command.ts'),
      path.join('src/application/post/handler/create-post.handler.ts'),
      path.join('src/domain/post/entity/post.entity.ts'),
      path.join('src/domain/post/repository/post.repository.port.ts'),
      path.join('src/entrypoints/http/post/create-post.dto.ts'),
      path.join('src/entrypoints/http/post/post-response.dto.ts'),
      path.join('src/entrypoints/http/post/post.controller.ts'),
      path.join('src/infrastructure/post/config/post.module.ts'),
      path.join('src/infrastructure/post/repository/post.mapper.ts'),
      path.join('src/infrastructure/post/repository/post.repository.ts'),
    ]);

    for (const f of files) expect(fs.existsSync(path.join(root, f.path))).toBe(true);
    assertParses(files);

    // Domain purity: no @nestjs imports in domain layer
    const entity = fs.readFileSync(path.join(root, 'src/domain/post/entity/post.entity.ts'), 'utf-8');
    expect(entity).not.toContain('@nestjs');

    // Port token + interface generated
    const port = fs.readFileSync(path.join(root, 'src/domain/post/repository/post.repository.port.ts'), 'utf-8');
    expect(port).toContain('POST_REPOSITORY_PORT');
    expect(port).toContain('save(entity: Post): Promise<void>');

    // Module registered in app.module.ts
    const appModule = fs.readFileSync(path.join(root, 'src/app.module.ts'), 'utf-8');
    expect(appModule).toContain('PostModule');
  });

  it('generates only domain + infrastructure with crud disabled', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ crud: false }, 'post', {
      orm: 'typeorm', cqrs: false, crud: false,
    });
    const files = generateDomainModule(root, model);
    // generateDomainModule returns paths relative to the project root
    const relative = files.map((f) => f.path).sort();
    expect(relative).toEqual([
      path.join('src/domain/post/entity/post.entity.ts'),
      path.join('src/domain/post/repository/post.repository.port.ts'),
      path.join('src/infrastructure/post/config/post.module.ts'),
      path.join('src/infrastructure/post/repository/post.mapper.ts'),
      path.join('src/infrastructure/post/repository/post.repository.ts'),
    ]);
  });

  it('aborts before writing when files conflict and force is false', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ crud: true }, 'post', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    generateDomainModule(root, model);
    expect(() => generateDomainModule(root, model)).toThrow(/already exist/);
    // Nothing was partially overwritten
    expect(fs.existsSync(path.join(root, 'src/domain/post/entity/post.entity.ts'))).toBe(true);
  });

  it('honors dry-run: returns files without writing', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ crud: true }, 'post', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    const files = generateDomainModule(root, model, { dryRun: true });
    expect(files.length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(root, 'src/domain/post/entity/post.entity.ts'))).toBe(false);
  });

  it('renders Date fields and @Matches patterns as compilable code', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'title', type: 'string', required: true },
          { name: 'publishedAt', type: 'Date', required: false },
          { name: 'code', type: 'string', pattern: '^[A-Z]{3}$' },
        ],
        crud: true,
      },
      'post',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    const dto = fs.readFileSync(path.join(root, 'src/entrypoints/http/post/create-post.dto.ts'), 'utf-8');
    expect(dto).toContain('publishedAt: string;');
    expect(dto).toContain('@IsDateString()');
    expect(dto).toContain('@Matches(/^[A-Z]{3}$/)');
    const controller = fs.readFileSync(path.join(root, 'src/entrypoints/http/post/post.controller.ts'), 'utf-8');
    expect(controller).toContain('new Date(dto.publishedAt)');
    assertParses(files);
  });
});
