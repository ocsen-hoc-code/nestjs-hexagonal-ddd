import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { ensureCqrsModuleImported, registerNestModule } from './module-registrar';

function writeAppModule(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-registrar-'));
  const file = path.join(dir, 'app.module.ts');
  fs.outputFileSync(file, content);
  return file;
}

const APP_MODULE = `import { Module } from '@nestjs/common';

@Module({
  imports: [HealthModule],
  controllers: [],
})
export class AppModule {}
`;

describe('registerNestModule', () => {
  it('adds the import and appends to the imports array', () => {
    const file = writeAppModule(APP_MODULE);
    registerNestModule(file, 'PostModule', './infrastructure/post/config/post.module');
    const out = fs.readFileSync(file, 'utf-8');
    expect(out).toContain('import { PostModule } from "./infrastructure/post/config/post.module";');
    expect(out).toContain('imports: [HealthModule, PostModule],');
  });

  it('creates the imports property when missing', () => {
    const file = writeAppModule(
      `import { Module } from '@nestjs/common';

@Module({
  controllers: [],
})
export class AppModule {}
`,
    );
    registerNestModule(file, 'PostModule', './post.module');
    expect(fs.readFileSync(file, 'utf-8')).toContain('imports: [PostModule]');
  });

  it('throws when AppModule is missing', () => {
    const file = writeAppModule(`export class OtherModule {}\n`);
    expect(() => registerNestModule(file, 'PostModule', './post.module')).toThrow(/AppModule not found/);
  });

  it('throws when the @Module decorator is missing', () => {
    const file = writeAppModule(`export class AppModule {}\n`);
    expect(() => registerNestModule(file, 'PostModule', './post.module')).toThrow(/@Module decorator not found/);
  });

  it('is idempotent: a second registration does not duplicate the import or the imports entry', () => {
    const file = writeAppModule(APP_MODULE);
    registerNestModule(file, 'PostModule', './infrastructure/post/config/post.module');
    registerNestModule(file, 'PostModule', './infrastructure/post/config/post.module');
    const out = fs.readFileSync(file, 'utf-8');
    expect(out.match(/import { PostModule }/g)).toHaveLength(1);
    expect(out).toContain('imports: [HealthModule, PostModule],');
    expect(out).not.toContain('PostModule, PostModule');
  });
});

describe('ensureCqrsModuleImported', () => {
  it('adds the CqrsModule import and appends it to the imports array', () => {
    const file = writeAppModule(APP_MODULE);
    ensureCqrsModuleImported(file);
    const out = fs.readFileSync(file, 'utf-8');
    expect(out).toContain('import { CqrsModule } from "@nestjs/cqrs";');
    expect(out).toContain('imports: [HealthModule, CqrsModule],');
  });

  it('creates the imports property when missing', () => {
    const file = writeAppModule(
      `import { Module } from '@nestjs/common';

@Module({
  controllers: [],
})
export class AppModule {}
`,
    );
    ensureCqrsModuleImported(file);
    expect(fs.readFileSync(file, 'utf-8')).toContain('imports: [CqrsModule]');
  });

  it('no-ops when @nestjs/cqrs is already imported', () => {
    const file = writeAppModule(
      `import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

@Module({
  imports: [CqrsModule],
  controllers: [],
})
export class AppModule {}
`,
    );
    ensureCqrsModuleImported(file);
    const out = fs.readFileSync(file, 'utf-8');
    expect(out.match(/import { CqrsModule }/g)).toHaveLength(1);
    expect(out.match(/CqrsModule/g)).toHaveLength(2);
  });
});
