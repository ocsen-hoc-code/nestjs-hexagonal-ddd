import inquirer from 'inquirer';
import { buildUseCaseModel, runUseCaseWizard } from './use-case-wizard';

jest.mock('inquirer', () => ({
  __esModule: true,
  default: { prompt: jest.fn() },
}));

const mockedPrompt = inquirer.prompt as unknown as jest.Mock;

describe('buildUseCaseModel', () => {
  it('assembles a use-case model from wizard answers', () => {
    const model = buildUseCaseModel(
      'cancel-order',
      { module: 'order', fieldsSpec: 'orderId:string!,reason:string', returnsData: false, eventName: 'OrderCancelled' },
      true,
    );
    expect(model).toEqual({
      name: 'CancelOrder',
      module: 'Order',
      fields: [
        { name: 'orderId', type: 'string', required: true },
        { name: 'reason', type: 'string', required: false },
      ],
      returnsData: false,
      eventName: 'OrderCancelled',
      cqrs: true,
    });
  });

  it('omits the event when not provided and carries cqrs', () => {
    const model = buildUseCaseModel('GetOrder', { module: 'order', fieldsSpec: '', returnsData: true }, false);
    expect(model.eventName).toBeUndefined();
    expect(model.returnsData).toBe(true);
    expect(model.cqrs).toBe(false);
  });
});

describe('runUseCaseWizard', () => {
  beforeEach(() => {
    mockedPrompt.mockReset();
  });

  it('builds the model directly from injected answers', async () => {
    const model = await runUseCaseWizard(
      { name: 'CancelOrder' },
      { cqrs: true },
      { module: 'order', fieldsSpec: 'orderId:string!', returnsData: false },
    );
    expect(model).toEqual({
      name: 'CancelOrder',
      module: 'Order',
      fields: [{ name: 'orderId', type: 'string', required: true }],
      returnsData: false,
      eventName: undefined,
      cqrs: true,
    });
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('runs the interactive flow when no answers are injected', async () => {
    const provided: Record<string, unknown> = {
      module: 'order',
      fieldsSpec: 'id:string!',
      returnsData: true,
      eventName: 'OrderFetched',
    };
    mockedPrompt.mockImplementation(async (questions: Array<{ name: string }>) => {
      const out: Record<string, unknown> = {};
      for (const q of questions) out[q.name] = provided[q.name];
      return out;
    });

    const model = await runUseCaseWizard({ name: 'get-order' }, { cqrs: false });

    expect(mockedPrompt).toHaveBeenCalledTimes(1);
    expect(model).toEqual({
      name: 'GetOrder',
      module: 'Order',
      fields: [{ name: 'id', type: 'string', required: true }],
      returnsData: true,
      eventName: 'OrderFetched',
      cqrs: false,
    });
  });
});
