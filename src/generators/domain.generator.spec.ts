import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { generateProject } from './project.generator';
import { buildDomainModuleFromConfig, DomainConfigInput } from './model/from-config';
import { DomainModuleModel } from './model/module-model';
import { enumUnionType, fieldTsType, generateDomainModule, voFieldsFor } from './domain.generator';

async function scaffold(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-domgen-'));
  const root = path.join(dir, 'app');
  await generateProject(root, {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  return root;
}

function contentOf(files: Array<{ path: string; content: string }>, rel: string): string {
  const f = files.find((x) => x.path === rel);
  if (!f) throw new Error(`missing generated file ${rel}; got: ${files.map((x) => x.path).join(', ')}`);
  return f.content;
}

function richConfig(): DomainConfigInput {
  return {
    fields: [
      { name: 'title', type: 'string', required: true, min: 3, max: 100, pattern: '^[a-z]+$' },
      { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
      { name: 'status', type: 'enum', values: ['draft', 'published'], required: true },
      { name: 'publishedAt', type: 'Date' },
      { name: 'active', type: 'boolean' },
      { name: 'views', type: 'number' },
    ],
    events: ['PostCreated'],
    crud: true,
  };
}

describe('generateDomainModule — rich model (enums, value objects, events)', () => {
  let root: string;
  let model: DomainModuleModel;

  beforeEach(async () => {
    root = await scaffold();
    model = buildDomainModuleFromConfig(richConfig(), 'post', { orm: 'typeorm', cqrs: false, crud: true });
  });

  it('renders entity with enum + shared VO imports and getters', () => {
    const files = generateDomainModule(root, model, { dryRun: true });
    const entity = contentOf(files, 'src/domain/post/entity/post.entity.ts');
    expect(entity).toContain("import { AggregateRoot } from '../../shared/aggregate-root';");
    expect(entity).toContain("import { DomainException } from '../../shared/domain-exception';");
    expect(entity).toContain("import { Money } from '../../shared/value-object/money.vo';");
    expect(entity).toContain("import { Status } from '../enum/status.enum';");
    expect(entity).toContain('public get price(): Money');
    expect(entity).toContain('this._title = title;');
    // no parameter-property/getter duplicates (TS2300): fields are private _x with public getters
    expect(entity).not.toContain('private title: string,');
    expect(entity).toContain("throw new DomainException('title is required');");
    expect(entity).not.toContain('@nestjs');
  });

  it('flattens VO fields into DTO, command, persistence and response', () => {
    const files = generateDomainModule(root, model, { dryRun: true });
    const dto = contentOf(files, 'src/entrypoints/http/post/create-post.dto.ts');
    expect(dto).toContain('price_amount!: number;');
    expect(dto).toContain('price_currency!: string;');
    expect(dto).toContain('@IsNotEmpty()\n  @IsNumber()');
    expect(dto).toContain('@IsIn([\'draft\', \'published\'])');
    expect(dto).toContain('publishedAt!: string;');
    expect(dto).toContain('@IsDateString()');
    expect(dto).toContain('@Matches(/^[a-z]+$/)');
    expect(dto).toContain('@Min(3)');
    expect(dto).toContain('@Max(100)');
    expect(dto).toContain('@IsOptional()');

    const command = contentOf(files, 'src/application/post/command/create-post.command.ts');
    expect(command).toContain('public readonly price_amount: number,');
    expect(command).toContain('public readonly status: string,');

    const response = contentOf(files, 'src/entrypoints/http/post/post-response.dto.ts');
    expect(response).toContain('public price!: { amount: number; currency: string };');
    expect(response).toContain('public status!: \'draft\' | \'published\';');
    expect(response).toContain('dto.price = { amount: entity.price.amount, currency: entity.price.currency };');

    const repoImpl = contentOf(files, 'src/infrastructure/post/repository/post.repository.ts');
    expect(repoImpl).toContain('@Column({ type: \'decimal\' })');
    expect(repoImpl).toContain('price_amount!: number;');
    expect(repoImpl).toContain('@Column({ type: \'text\' })');
    expect(repoImpl).toContain('price_currency!: string;');
    expect(repoImpl).toContain('@Column({ type: \'datetime\' })');
    expect(repoImpl).toContain('status!: \'draft\' | \'published\';');
  });

  it('assembles VOs and casts enums in the create handler, emits events', () => {
    const files = generateDomainModule(root, model, { dryRun: true });
    const handler = contentOf(files, 'src/application/post/handler/create-post.handler.ts');
    expect(handler).toContain('price: Money.of(command.price_amount, command.price_currency),');
    expect(handler).toContain('status: command.status as Status,');
    expect(handler).toContain(
      'entity.addEvent(new PostCreated({ id: entity.id, title: entity.title, status: entity.status, publishedAt: entity.publishedAt, active: entity.active, views: entity.views }));',
    );
    expect(handler).toContain('import { Status } from \'../../../domain/post/enum/status.enum\';');
    expect(handler).toContain('import { Money } from \'../../../domain/shared/value-object/money.vo\';');
  });

  it('maps flattened VO columns both directions', () => {
    const files = generateDomainModule(root, model, { dryRun: true });
    const mapper = contentOf(files, 'src/infrastructure/post/repository/post.mapper.ts');
    expect(mapper).toContain('price: Money.of(p.price_amount, p.price_currency),');
    expect(mapper).toContain('p.price_amount = entity.price.amount;');
    expect(mapper).toContain('p.price_currency = entity.price.currency;');
    expect(mapper).toContain("import { Money } from '../../../domain/shared/value-object/money.vo';");
  });

  it('renders module providers with handler and controller route with plural', () => {
    const files = generateDomainModule(root, model, { dryRun: true });
    const moduleFile = contentOf(files, 'src/infrastructure/post/config/post.module.ts');
    expect(moduleFile).toContain('CreatePostHandler,');
    expect(moduleFile).toContain('{ provide: POST_REPOSITORY_PORT, useClass: PostRepository },');
    const controller = contentOf(files, 'src/entrypoints/http/post/post.controller.ts');
    expect(controller).toContain("@Controller('posts')");
    expect(controller).toContain('dto.price_amount,');
    expect(controller).toContain('new Date(dto.publishedAt)');
  });

  it('supports module-level value objects with their own import paths', async () => {
    const custom = buildDomainModuleFromConfig(
      {
        fields: [{ name: 'address', type: 'value-object', valueObject: 'Address' }],
        valueObjects: [{ name: 'Address', fields: [{ name: 'street', type: 'string' }, { name: 'zip', type: 'number' }] }],
        crud: false,
      },
      'customer',
      { orm: 'typeorm', cqrs: false, crud: false },
    );
    const files = generateDomainModule(root, custom, { dryRun: true });
    const entity = contentOf(files, 'src/domain/customer/entity/customer.entity.ts');
    expect(entity).toContain("import { Address } from '../value-object/address.vo';");
    const mapper = contentOf(files, 'src/infrastructure/customer/repository/customer.mapper.ts');
    expect(mapper).toContain("import { Address } from '../../../domain/customer/value-object/address.vo';");
    expect(mapper).toContain('address: Address.of(p.address_street, p.address_zip),');
  });

  it('overwrites existing files with force', async () => {
    generateDomainModule(root, model, {});
    expect(() => generateDomainModule(root, model, { force: true })).not.toThrow();
  });
});

describe('voFieldsFor / fieldTsType / enumUnionType', () => {
  const model = buildDomainModuleFromConfig(
    { valueObjects: [{ name: 'Address', fields: [{ name: 'street', type: 'string' }, { name: 'zip', type: 'number' }] }] },
    'customer',
    { orm: 'typeorm', cqrs: false, crud: false },
  );

  it('returns shared VO fields', () => {
    expect(voFieldsFor(model, 'Money')).toEqual([
      { name: 'amount', type: 'number' },
      { name: 'currency', type: 'string' },
    ]);
  });

  it('returns module-level VO fields', () => {
    expect(voFieldsFor(model, 'Address')).toEqual([
      { name: 'street', type: 'string' },
      { name: 'zip', type: 'number' },
    ]);
  });

  it('throws for unknown VOs', () => {
    expect(() => voFieldsFor(model, 'Nope')).toThrow(/Unknown value object "Nope"/);
  });

  it('rejects non-string/number VO fields', () => {
    const bad = buildDomainModuleFromConfig(
      { valueObjects: [{ name: 'Bad', fields: [{ name: 'flag', type: 'boolean' }] }] },
      'thing',
      { orm: 'typeorm', cqrs: false, crud: false },
    );
    expect(() => voFieldsFor(bad, 'Bad')).toThrow(/must be string or number, got "boolean"/);
  });

  it('computes ts types and enum unions', () => {
    expect(fieldTsType({ name: 'status', type: 'enum', required: true, enumValues: ['draft'] })).toBe('Status');
    expect(fieldTsType({ name: 'price', type: 'value-object', required: false, valueObject: 'Money' })).toBe('Money');
    expect(fieldTsType({ name: 'views', type: 'number', required: false })).toBe('number');
    expect(enumUnionType({ name: 'status', type: 'enum', required: true, enumValues: ['draft', 'published'] })).toBe(
      "'draft' | 'published'",
    );
  });
});
