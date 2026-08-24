import { buildPrismaBlocks, mergePrismaSchema } from './schema-merger';
import { buildDomainModuleFromConfig } from '../../../generators/model/from-config';

const defaults = { orm: 'prisma' as const, cqrs: false, crud: true };

describe('buildPrismaBlocks', () => {
  it('builds enum, model, and flattened VO columns', () => {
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
      defaults,
    );
    const blocks = buildPrismaBlocks(model);
    expect(blocks.some((b) => b.includes('enum Category'))).toBe(true);
    const modelBlock = blocks.find((b) => b.startsWith('model Product'));
    expect(modelBlock).toContain('id String @id');
    expect(modelBlock).toContain('price_amount Float');
    expect(modelBlock).toContain('price_currency String');
    expect(modelBlock).toContain('category Category');
  });

  it('builds child models and relation columns', () => {
    const model = buildDomainModuleFromConfig(
      {
        relations: [
          {
            name: 'items',
            type: 'one-to-many',
            target: 'OrderItem',
            fields: [{ name: 'quantity', type: 'number', required: true }],
          },
          { name: 'tags', type: 'many-to-many', target: 'Tag' },
          { name: 'customer', type: 'one-to-one', target: 'Customer' },
        ],
        crud: false,
      },
      'order',
      defaults,
    );
    const blocks = buildPrismaBlocks(model);
    const child = blocks.find((b) => b.startsWith('model OrderItem'));
    expect(child).toContain('orderId String');
    expect(child).toContain('quantity Float');
    // trailing space disambiguates the parent from child blocks (e.g. "model OrderItem")
    const parent = blocks.find((b) => b.startsWith('model Order '));
    expect(parent).toContain('tagIds String');
    // one-to-one columns are non-null: the domain param is required (create() guards
    // at runtime) so the column must match the Prisma row type (no TS2322 in the mapper)
    expect(parent).toContain('customerId String');
    expect(parent).not.toContain('customerId String?');
  });

  it('maps Date and boolean fields to Prisma scalars', () => {
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'publishedAt', type: 'Date' },
          { name: 'active', type: 'boolean', required: true },
        ],
        crud: false,
      },
      'thing',
      defaults,
    );
    const modelBlock = buildPrismaBlocks(model).find((b) => b.startsWith('model Thing'));
    expect(modelBlock).toContain('publishedAt DateTime?');
    expect(modelBlock).toContain('active Boolean');
  });
});

describe('mergePrismaSchema', () => {
  it('throws when prisma/schema.prisma does not exist', () => {
    const model = buildDomainModuleFromConfig({ fields: [], crud: false }, 'thing', defaults);
    expect(() => mergePrismaSchema('/nonexistent-root', model)).toThrow(/schema\.prisma not found/);
  });
});
