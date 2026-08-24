import { buildDomainModuleFromConfig } from './from-config';

describe('buildDomainModuleFromConfig', () => {
  it('builds a full model from the spec example config', () => {
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'number', min: 0 },
          { name: 'category', type: 'enum', values: ['electronics', 'clothing', 'food'] },
        ],
        relations: [],
        events: ['ProductCreated', 'ProductUpdated'],
        valueObjects: ['Money'],
        crud: true,
      },
      'product',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    expect(model.name).toBe('Product');
    expect(model.fields).toHaveLength(3);
    expect(model.fields[2].enumValues).toEqual(['electronics', 'clothing', 'food']);
    expect(model.events).toEqual(['ProductCreated', 'ProductUpdated']);
    expect(model.sharedValueObjects).toEqual(['Money']);
    expect(model.crud).toBe(true);
  });

  it('defaults type to string and required to false', () => {
    const model = buildDomainModuleFromConfig({ fields: [{ name: 'name' }] }, 'thing', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    expect(model.fields[0]).toMatchObject({ type: 'string', required: false });
  });

  it('treats object entries in valueObjects as module VOs', () => {
    const model = buildDomainModuleFromConfig(
      { valueObjects: [{ name: 'Address', fields: [{ name: 'street', type: 'string', required: true }] }] },
      'user',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    expect(model.valueObjects).toHaveLength(1);
    expect(model.valueObjects[0]).toMatchObject({ name: 'Address', fields: [{ name: 'street', type: 'string' }] });
  });

  it('throws on enum field without values', () => {
    expect(() =>
      buildDomainModuleFromConfig({ fields: [{ name: 'category', type: 'enum' }] }, 'product', {
        orm: 'typeorm', cqrs: false, crud: true,
      }),
    ).toThrow(/category.*values/);
  });

  it('throws when a value-object field references an unknown VO', () => {
    expect(() =>
      buildDomainModuleFromConfig({ fields: [{ name: 'price', type: 'value-object', valueObject: 'Bitcoin' }] }, 'product', {
        orm: 'typeorm', cqrs: false, crud: true,
      }),
    ).toThrow(/Bitcoin.*unknown value object/);
  });

  it('throws on unknown relation type', () => {
    expect(() =>
      buildDomainModuleFromConfig(
        { relations: [{ name: 'owner', type: 'one-to-zero', target: 'User' }] } as never,
        'product',
        { orm: 'typeorm', cqrs: false, crud: true },
      ),
    ).toThrow(/relation type/);
  });

  it('throws when a one-to-many child field is a value object', () => {
    expect(() =>
      buildDomainModuleFromConfig(
        {
          relations: [
            {
              name: 'items',
              type: 'one-to-many',
              target: 'OrderItem',
              fields: [{ name: 'price', type: 'value-object', valueObject: 'Money' }],
            },
          ],
          crud: false,
        },
        'order',
        { orm: 'typeorm', cqrs: false, crud: false },
      ),
    ).toThrow(/value-object fields are not supported in one-to-many children/);
  });
});
