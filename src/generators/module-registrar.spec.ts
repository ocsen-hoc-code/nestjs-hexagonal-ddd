import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { addProviderToModule, ensureCqrsModuleImported, registerNestModule } from './module-registrar';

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

const ORDER_MODULE = `import { Module } from '@nestjs/common';

@Module({
  providers: [OrderMapper, OrderRepository],
})
export class OrderModule {}
`;

const ORDER_MODULE_WITH_HANDLER_IMPORT = `import { Module } from '@nestjs/common';
import { GetOrderDetailsHandler } from '../../../application/order/handler/get-order-details.handler';

@Module({
  providers: [GetOrderDetailsHandler],
})
export class OrderModule {}
`;

describe('addProviderToModule', () => {
  it('adds the import and appends to the providers array', () => {
    const file = writeAppModule(ORDER_MODULE);
    addProviderToModule(file, 'CancelOrderHandler', '../../../application/order/handler/cancel-order.handler');
    const out = fs.readFileSync(file, 'utf-8');
    expect(out).toContain('import { CancelOrderHandler } from "../../../application/order/handler/cancel-order.handler";');
    expect(out).toContain('providers: [OrderMapper, OrderRepository, CancelOrderHandler],');
  });

  it('creates the providers property when missing', () => {
    const file = writeAppModule(APP_MODULE);
    addProviderToModule(file, 'GetOrderDetailsHandler', './handler');
    expect(fs.readFileSync(file, 'utf-8')).toContain('providers: [GetOrderDetailsHandler]');
  });

  it('reuses an existing import declaration for the same module specifier', () => {
    const file = writeAppModule(ORDER_MODULE_WITH_HANDLER_IMPORT);
    addProviderToModule(file, 'CancelOrderHandler', '../../../application/order/handler/get-order-details.handler');
    const out = fs.readFileSync(file, 'utf-8');
    // one import declaration for that module specifier, with both names merged into it
    // (the pre-existing declaration keeps its original single-quote style)
    expect(out).toContain("import { GetOrderDetailsHandler, CancelOrderHandler } from '../../../application/order/handler/get-order-details.handler';");
    expect(out.match(/from '\.\.\/\.\.\/\.\.\/application\/order\/handler\/get-order-details\.handler'/g)).toHaveLength(1);
  });

  it('throws when the @Module decorator is missing', () => {
    const file = writeAppModule(`export class OrderModule {}\n`);
    expect(() => addProviderToModule(file, 'CancelOrderHandler', './handler')).toThrow(/@Module decorator not found/);
  });

  it('is idempotent: a second call does not duplicate the import or the provider entry', () => {
    const file = writeAppModule(ORDER_MODULE);
    addProviderToModule(file, 'CancelOrderHandler', '../../../application/order/handler/cancel-order.handler');
    addProviderToModule(file, 'CancelOrderHandler', '../../../application/order/handler/cancel-order.handler');
    const out = fs.readFileSync(file, 'utf-8');
    expect(out.match(/import { CancelOrderHandler }/g)).toHaveLength(1);
    expect(out.match(/CancelOrderHandler/g)).toHaveLength(2); // one import + one provider entry
    expect(out).toContain('providers: [OrderMapper, OrderRepository, CancelOrderHandler],');
    expect(out).not.toContain('CancelOrderHandler, CancelOrderHandler');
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
