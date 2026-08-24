import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Project } from 'ts-morph';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';
import { enableCqrs } from '../../src/commands/generate.command';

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
      path.join('src/application/post/command/delete-post.command.ts'),
      path.join('src/application/post/command/update-post.command.ts'),
      path.join('src/application/post/handler/create-post.handler.ts'),
      path.join('src/application/post/handler/delete-post.handler.ts'),
      path.join('src/application/post/handler/get-post.handler.ts'),
      path.join('src/application/post/handler/list-post.handler.ts'),
      path.join('src/application/post/handler/update-post.handler.ts'),
      path.join('src/application/post/query/get-post.query.ts'),
      path.join('src/application/post/query/index.ts'),
      path.join('src/application/post/query/list-post.query.ts'),
      path.join('src/domain/post/entity/post.entity.ts'),
      path.join('src/domain/post/repository/post.repository.port.ts'),
      path.join('src/entrypoints/http/post/create-post.dto.ts'),
      path.join('src/entrypoints/http/post/post-response.dto.ts'),
      path.join('src/entrypoints/http/post/post.controller.ts'),
      path.join('src/entrypoints/http/post/update-post.dto.ts'),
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
    expect(dto).toContain('publishedAt!: string;');
    expect(dto).toContain('@IsDateString()');
    expect(dto).toContain('@Matches(/^[A-Z]{3}$/)');
    const controller = fs.readFileSync(path.join(root, 'src/entrypoints/http/post/post.controller.ts'), 'utf-8');
    expect(controller).toContain('new Date(dto.publishedAt)');
    assertParses(files);
  });

  it('generates full CRUD with enum, value objects and events', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
          { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
        ],
        valueObjects: [{ name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] }],
        events: ['ProductCreated', 'ProductUpdated'],
        crud: true,
      },
      'product',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    // f.path is already relative to the project root (see the tests above)
    const relative = new Set(files.map((f) => f.path));
    for (const expected of [
      'src/domain/product/enum/category.enum.ts',
      'src/domain/product/value-object/address.vo.ts',
      'src/domain/product/event/product-created.event.ts',
      'src/domain/product/event/product-updated.event.ts',
      'src/application/product/command/update-product.command.ts',
      'src/application/product/command/delete-product.command.ts',
      'src/application/product/query/get-product.query.ts',
      'src/application/product/query/list-product.query.ts',
      'src/application/product/handler/update-product.handler.ts',
      'src/application/product/handler/delete-product.handler.ts',
      'src/application/product/handler/get-product.handler.ts',
      'src/application/product/handler/list-product.handler.ts',
      'src/entrypoints/http/product/update-product.dto.ts',
    ]) {
      expect(relative.has(path.join(expected))).toBe(true);
    }

    const enumFile = fs.readFileSync(path.join(root, 'src/domain/product/enum/category.enum.ts'), 'utf-8');
    expect(enumFile).toContain('as const');
    expect(enumFile).toContain('export type Category');
    expect(enumFile).toContain("Electronics: 'electronics'");

    const entity = fs.readFileSync(path.join(root, 'src/domain/product/entity/product.entity.ts'), 'utf-8');
    expect(entity).toContain('import { Money }');
    expect(entity).toContain('import { Category }');
    expect(entity).toContain("import { AggregateRoot } from '../../shared/aggregate-root';");
    // fields are private _x with public getters — no TS2300 duplicate identifiers
    expect(entity).toContain('this._name = name;');
    expect(entity).not.toContain('private name: string,');

    const createHandler = fs.readFileSync(
      path.join(root, 'src/application/product/handler/create-product.handler.ts'),
      'utf-8',
    );
    expect(createHandler).toContain('Money.of(command.price_amount, command.price_currency)');
    expect(createHandler).toContain('command.category as Category');
    expect(createHandler).toContain('new ProductCreated');
    // handler imports must point at the files that were actually generated
    expect(createHandler).toContain("from '../command/create-product.command'");

    const eventFile = fs.readFileSync(path.join(root, 'src/domain/product/event/product-created.event.ts'), 'utf-8');
    expect(eventFile).toContain("category: 'electronics' | 'clothing';");

    const controller = fs.readFileSync(path.join(root, 'src/entrypoints/http/product/product.controller.ts'), 'utf-8');
    expect(controller).toContain("@Patch(':id')");
    expect(controller).toContain("@Delete(':id')");
    expect(controller).toContain("from '../../../application/product/query'");
    expect(controller).toContain("from './create-product.dto'");
    expect(controller).toContain("from './update-product.dto'");

    const dto = fs.readFileSync(path.join(root, 'src/entrypoints/http/product/create-product.dto.ts'), 'utf-8');
    expect(dto).toContain("@IsIn(['electronics', 'clothing'])");
    expect(dto).not.toContain('@IsEnum');
    // strictPropertyInitialization: definite-assignment assertion on every property
    expect(dto).toContain('name!: string;');

    const updateDto = fs.readFileSync(path.join(root, 'src/entrypoints/http/product/update-product.dto.ts'), 'utf-8');
    expect(updateDto).toContain('@IsOptional()');

    // PATCH bodies are partial: the update handler assembles VOs conditionally so a
    // missing VO does not crash Money.of(undefined, ...) and entity.update() skips it
    const updateHandler = fs.readFileSync(
      path.join(root, 'src/application/product/handler/update-product.handler.ts'),
      'utf-8',
    );
    expect(updateHandler).toContain(
      'price: command.price_amount !== undefined ? Money.of(command.price_amount, command.price_currency) : undefined,',
    );
    expect(updateHandler).toContain('category: command.category as Category,');

    const repo = fs.readFileSync(
      path.join(root, 'src/infrastructure/product/repository/product.repository.ts'),
      'utf-8',
    );
    // cross-layer imports from src/infrastructure/<mod>/repository/ need exactly ../../../domain
    expect(repo).toContain("from '../../../domain/product/entity/product.entity'");

    assertParses(files);
  });

  it('does not wire ProductCreated when it is not declared', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ fields: [{ name: 'name', type: 'string' }], crud: true }, 'product', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    const files = generateDomainModule(root, model);
    const createHandler = files.find((f) => f.path.includes('create-product.handler'));
    expect(createHandler?.content).not.toContain('new ProductCreated');
  });

  it('generates child entities and relation fields with a missing-target warning', async () => {
    const root = await scaffold();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const model = buildDomainModuleFromConfig(
      {
        fields: [{ name: 'total', type: 'number', required: true }],
        relations: [
          { name: 'customer', type: 'one-to-one', target: 'Customer' },
          {
            name: 'items',
            type: 'one-to-many',
            target: 'OrderItem',
            fields: [
              { name: 'productId', type: 'string', required: true },
              { name: 'quantity', type: 'number', required: true },
            ],
          },
          { name: 'tags', type: 'many-to-many', target: 'Tag' },
        ],
        crud: true,
      },
      'order',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    // generateDomainModule returns paths relative to the project root (see the tests above)
    const relative = new Set(files.map((f) => f.path));
    expect(relative.has(path.join('src/domain/order/entity/order-item.entity.ts'))).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Customer'));
    warn.mockRestore();

    const entity = fs.readFileSync(path.join(root, 'src/domain/order/entity/order.entity.ts'), 'utf-8');
    expect(entity).toContain('customerId');
    expect(entity).toContain('items: OrderItem[]');
    expect(entity).toContain('tagIds: string[]');

    const repo = fs.readFileSync(path.join(root, 'src/infrastructure/order/repository/order.repository.ts'), 'utf-8');
    expect(repo).toContain('customerId');
    expect(repo).toContain('OrderItemPersistence');
    expect(repo).toContain('tagIds');

    const mapper = fs.readFileSync(path.join(root, 'src/infrastructure/order/repository/order.mapper.ts'), 'utf-8');
    expect(mapper).toContain('JSON.parse(p.tagIds');
    expect(mapper).toContain('JSON.stringify(entity.tagIds');

    // the module must register child persistence classes in TypeOrmModule.forFeature,
    // otherwise their tables are never created at runtime
    const moduleFile = fs.readFileSync(path.join(root, 'src/infrastructure/order/config/order.module.ts'), 'utf-8');
    expect(moduleFile).toContain('TypeOrmModule.forFeature([OrderPersistence, OrderItemPersistence])');
    expect(moduleFile).toContain('import { OrderPersistence, OrderRepository, OrderItemPersistence } from');
    assertParses(files);
  });

  it('does not warn when the relation target module exists', async () => {
    const root = await scaffold();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const model = buildDomainModuleFromConfig(
      { relations: [{ name: 'customer', type: 'one-to-one', target: 'Customer' }], crud: false },
      'order',
      { orm: 'typeorm', cqrs: false, crud: false },
    );
    generateDomainModule(root, model);
    const customer = buildDomainModuleFromConfig({ crud: false }, 'customer', { orm: 'typeorm', cqrs: false, crud: false });
    generateDomainModule(root, customer);
    warn.mockClear();
    generateDomainModule(root, model, { force: true });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('renders a valid entity when one-to-many precedes one-to-one in config order', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig(
      {
        fields: [{ name: 'total', type: 'number', required: true }],
        relations: [
          {
            name: 'items',
            type: 'one-to-many',
            target: 'OrderItem',
            fields: [{ name: 'productId', type: 'string', required: true }],
          },
          { name: 'customer', type: 'one-to-one', target: 'Customer' },
        ],
        crud: false,
      },
      'order',
      { orm: 'typeorm', cqrs: false, crud: false },
    );
    const files = generateDomainModule(root, model);
    const entity = fs.readFileSync(path.join(root, 'src/domain/order/entity/order.entity.ts'), 'utf-8');
    // constructor params stay plain (no inline defaults) so no ordering hazard arises
    expect(entity).toContain('items: OrderItem[],');
    expect(entity).toContain('customerId: string,');
    assertParses(files);
  });

  it('guards required one-to-one params in create with a runtime check', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig(
      {
        fields: [{ name: 'total', type: 'number', required: true }],
        relations: [{ name: 'customer', type: 'one-to-one', target: 'Customer' }],
        crud: true,
      },
      'order',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    const entity = fs.readFileSync(path.join(root, 'src/domain/order/entity/order.entity.ts'), 'utf-8');
    expect(entity).toContain('customerId?: string;');
    expect(entity).toContain("throw new DomainException('customerId is required')");
    assertParses(files);
  });

  it('generates CQRS wiring when model.cqrs is true', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ fields: [{ name: 'name', type: 'string' }], crud: true }, 'order', {
      orm: 'typeorm', cqrs: true, crud: true,
    });
    const files = generateDomainModule(root, model);
    const handler = files.find((f) => f.path.includes('create-order.handler'));
    expect(handler?.content).toContain('@CommandHandler(CreateOrderCommand)');
    expect(handler?.content).toContain('@nestjs/cqrs');
    const moduleFile = files.find((f) => f.path.endsWith('order.module.ts'));
    expect(moduleFile?.content).toContain('CqrsModule');
    const controller = files.find((f) => f.path.endsWith('order.controller.ts'));
    expect(controller?.content).toContain('CommandBus');
    expect(controller?.content).toContain('QueryBus');
    assertParses(files);
  });

  it('enables cqrs on a project generated without it (sync)', async () => {
    const root = await scaffold();
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const pkgPath = path.join(root, 'package.json');
    const dddrcPath = path.join(root, '.dddrc');
    const before = fs.readJSONSync(pkgPath);
    expect(before.dependencies['@nestjs/cqrs']).toBeUndefined();
    enableCqrs(root);
    const after = fs.readJSONSync(pkgPath);
    expect(after.dependencies['@nestjs/cqrs']).toBe('^10.2.7');
    expect(fs.readJSONSync(dddrcPath).cqrs).toBe(true);
    // a second call is a no-op: the project is already cqrs-enabled
    enableCqrs(root);
    expect(fs.readJSONSync(pkgPath).dependencies['@nestjs/cqrs']).toBe('^10.2.7');
    const appModule = fs.readFileSync(path.join(root, 'src/app.module.ts'), 'utf-8');
    expect(appModule).toContain('CqrsModule');
    expect(appModule.match(/import { CqrsModule }/g)).toHaveLength(1);
    log.mockRestore();
  });

  it('uses a project-level template override for entity generation', async () => {
    const root = await scaffold();
    fs.outputFileSync(
      path.join(root, '.ddd/templates/entity.hbs'),
      '// CUSTOM ENTITY {{name}} {{#each fields}}field {{name}};{{/each}}',
    );
    const model = buildDomainModuleFromConfig({ fields: [{ name: 'title', type: 'string' }], crud: false }, 'post', {
      orm: 'typeorm', cqrs: false, crud: false,
    });
    const files = generateDomainModule(root, model);
    const entity = files.find((f) => f.path.endsWith('post.entity.ts'));
    expect(entity?.content).toBe('// CUSTOM ENTITY Post field title;');
  });
});

async function scaffoldPrisma(): Promise<string> {
  const dir = tmpRoot();
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'prisma', cqrs: false, git: false, install: false, force: false,
  });
  return path.join(dir, 'app');
}

describe('generateDomainModule (prisma)', () => {
  it('generates a prisma repository and merges the schema', async () => {
    const root = await scaffoldPrisma();
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
          { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
        ],
        crud: true,
      },
      'product',
      { orm: 'prisma', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    const repo = files.find((f) => f.path.endsWith('product.repository.ts'));
    expect(repo?.content).toContain('PrismaService');
    expect(repo?.content).toContain('this.prisma.product');
    const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf-8');
    expect(schema).toContain('model Product');
    expect(schema).toContain('price_amount Float');
    expect(schema).toContain('enum Category');
    assertParses(files);
  });

  it('does not merge the schema in dry-run mode', async () => {
    const root = await scaffoldPrisma();
    const model = buildDomainModuleFromConfig({ fields: [{ name: 'name', type: 'string' }], crud: true }, 'thing', {
      orm: 'prisma', cqrs: false, crud: true,
    });
    generateDomainModule(root, model, { dryRun: true });
    const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf-8');
    expect(schema).not.toContain('model Thing');
  });
});
