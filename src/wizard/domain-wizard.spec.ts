import inquirer from 'inquirer';
import { buildDomainModelFromAnswers, DomainWizardAnswers, runDomainWizard } from './domain-wizard';

jest.mock('inquirer', () => ({
  __esModule: true,
  default: { prompt: jest.fn() },
}));

const mockedPrompt = inquirer.prompt as unknown as jest.Mock;

const answers: DomainWizardAnswers = {
  fields: [
    { name: 'name', type: 'string', required: true, validation: { min: 2 } },
    { name: 'category', type: 'enum', required: false, enumValues: ['a', 'b'] },
  ],
  relations: [],
  valueObjects: [],
  events: ['OrderCreated'],
  crud: true,
  cqrs: false,
};

type QuestionLike = { name: string; when?: (a: Record<string, unknown>) => boolean };

describe('buildDomainModelFromAnswers', () => {
  it('assembles the generation model from wizard answers', () => {
    const model = buildDomainModelFromAnswers('order', answers, { orm: 'typeorm', cqrs: false, crud: true });
    expect(model.name).toBe('Order');
    expect(model.fields).toHaveLength(2);
    expect(model.events).toEqual(['OrderCreated']);
    expect(model.crud).toBe(true);
  });

  it('validates value-object references against shared and module VOs', () => {
    expect(() =>
      buildDomainModelFromAnswers(
        'order',
        { ...answers, fields: [{ name: 'price', type: 'value-object', required: true, valueObject: 'Bitcoin' }] },
        { orm: 'typeorm', cqrs: false, crud: true },
      ),
    ).toThrow(/Bitcoin/);
  });

  it('accepts value objects defined in the module itself', () => {
    const model = buildDomainModelFromAnswers(
      'order',
      {
        ...answers,
        valueObjects: [{ name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] }],
        fields: [{ name: 'address', type: 'value-object', required: true, valueObject: 'Address' }],
      },
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    expect(model.valueObjects).toEqual([
      { name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] },
    ]);
    expect(model.fields[0].valueObject).toBe('Address');
  });

  it('rejects enum fields without values', () => {
    expect(() =>
      buildDomainModelFromAnswers(
        'order',
        { ...answers, fields: [{ name: 'state', type: 'enum', required: false }] },
        { orm: 'typeorm', cqrs: false, crud: true },
      ),
    ).toThrow(/enum fields require at least one value/);
  });

  it('uses the wizard cqrs answer over the project default', () => {
    const model = buildDomainModelFromAnswers(
      'order',
      { ...answers, cqrs: true },
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    expect(model.cqrs).toBe(true);
  });
});

describe('runDomainWizard', () => {
  beforeEach(() => {
    mockedPrompt.mockReset();
  });

  it('builds the model directly from injected answers', async () => {
    const model = await runDomainWizard(
      { name: 'order' },
      { orm: 'typeorm', cqrs: false, crud: true },
      { ...answers, events: [] },
    );
    expect(model.name).toBe('Order');
    expect(model.cqrs).toBe(false);
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('drives the full interactive flow when no answers are injected', async () => {
    const callAnswers: Array<Record<string, unknown>> = [
      { fieldName: 'price', fieldType: 'value-object', required: true, values: '', voName: 'Money', min: '', max: '', pattern: '', more: true },
      { fieldName: 'category', fieldType: 'enum', required: false, values: 'a, b', voName: '', min: '', max: '', pattern: '', more: true },
      { fieldName: 'code', fieldType: 'string', required: true, values: '', voName: '', min: '2', max: '10', pattern: '^[a-z]', more: false },
      { relName: 'items', relType: 'one-to-many', relTarget: 'order-item', more: false },
      { voName: 'Address', voFields: 'street:string!,city:string', more: false },
      { events: 'OrderCreated', crud: true, cqrs: true },
    ];
    let callIndex = 0;
    mockedPrompt.mockImplementation(async (questions: QuestionLike[]) => {
      const provided = callAnswers[callIndex++] ?? {};
      const out: Record<string, unknown> = {};
      for (const q of questions) {
        // mirror inquirer's `when` semantics so every predicate is exercised
        if (q.when && !q.when(out)) continue;
        out[q.name] = provided[q.name];
      }
      return out;
    });

    const model = await runDomainWizard({ name: 'order' }, { orm: 'typeorm', cqrs: false, crud: true });

    expect(mockedPrompt).toHaveBeenCalledTimes(6);
    expect(model.name).toBe('Order');
    expect(model.fields).toHaveLength(3);
    expect(model.fields[0]).toEqual(
      expect.objectContaining({ name: 'price', type: 'value-object', valueObject: 'Money', required: true }),
    );
    expect(model.fields[1]).toEqual(
      expect.objectContaining({ name: 'category', type: 'enum', enumValues: ['a', 'b'] }),
    );
    expect(model.fields[2].validation).toEqual({ min: 2, max: 10, pattern: '^[a-z]' });
    expect(model.relations).toEqual([
      { name: 'items', type: 'one-to-many', target: 'OrderItem', fields: undefined },
    ]);
    expect(model.valueObjects).toEqual([
      {
        name: 'Address',
        fields: [
          { name: 'street', type: 'string', required: true },
          { name: 'city', type: 'string', required: false },
        ],
      },
    ]);
    expect(model.events).toEqual(['OrderCreated']);
    expect(model.crud).toBe(true);
    // the wizard's cqrs answer flows into the model (answers.cqrs wins)
    expect(model.cqrs).toBe(true);
  });
});
