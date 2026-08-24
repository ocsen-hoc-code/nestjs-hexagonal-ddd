import { Command } from 'commander';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { loadDddrc, DddrcConfig } from '../config/dddrc';
import { generateDomainModule } from '../generators/domain.generator';
import { generateUseCase } from '../generators/use-case.generator';
import { runDomainWizard } from '../wizard/domain-wizard';
import { runUseCaseWizard } from '../wizard/use-case-wizard';
import { registerGenerateCommand } from './generate.command';

jest.mock('../config/dddrc');
jest.mock('../generators/domain.generator');
jest.mock('../generators/use-case.generator');
jest.mock('../wizard/domain-wizard');
jest.mock('../wizard/use-case-wizard');

const mockedLoadDddrc = loadDddrc as jest.MockedFunction<typeof loadDddrc>;
const mockedGenerate = generateDomainModule as jest.MockedFunction<typeof generateDomainModule>;
const mockedGenerateUseCase = generateUseCase as jest.MockedFunction<typeof generateUseCase>;
const mockedRunDomainWizard = runDomainWizard as jest.MockedFunction<typeof runDomainWizard>;
const mockedRunUseCaseWizard = runUseCaseWizard as jest.MockedFunction<typeof runUseCaseWizard>;

function program(): Command {
  const p = new Command();
  registerGenerateCommand(p);
  return p;
}

describe('generate command', () => {
  let configPath: string;
  const dddrc = {
    layers: {
      domain: 'src/domain',
      application: 'src/application',
      infrastructure: 'src/infrastructure',
      entrypoints: 'src/entrypoints',
    },
    importRules: {},
    orm: 'typeorm',
    cqrs: false,
  } as DddrcConfig;

  beforeEach(() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-gencmd-'));
    configPath = path.join(dir, 'post.config.json');
    fs.writeJSONSync(configPath, { fields: [{ name: 'title', type: 'string', required: true }] });
    mockedLoadDddrc.mockReset();
    mockedLoadDddrc.mockReturnValue(dddrc);
    mockedGenerate.mockReset();
    mockedGenerate.mockReturnValue([{ path: 'src/domain/post/entity/post.entity.ts', content: 'content' }]);
    mockedGenerateUseCase.mockReset();
    mockedGenerateUseCase.mockReturnValue([{ path: 'src/application/post/command/cancel-order.command.ts', content: 'content' }]);
    mockedRunDomainWizard.mockReset();
    mockedRunDomainWizard.mockResolvedValue({
      name: 'Post',
      fields: [],
      relations: [],
      events: [],
      valueObjects: [],
      sharedValueObjects: [],
      crud: true,
      cqrs: false,
      orm: 'typeorm',
    });
    mockedRunUseCaseWizard.mockReset();
    mockedRunUseCaseWizard.mockResolvedValue({
      name: 'CancelOrder',
      module: 'Order',
      fields: [],
      returnsData: false,
      cqrs: false,
    });
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('registers a generate domain subcommand', () => {
    const generate = program().commands.find((c) => c.name() === 'generate');
    expect(generate).toBeDefined();
    expect(generate?.commands.map((c) => c.name())).toContain('domain');
  });

  it('invokes the interactive wizard without --config', async () => {
    await program().parseAsync(['node', 'cli', 'generate', 'domain', 'post'], { from: 'node' });
    expect(mockedRunDomainWizard).toHaveBeenCalledWith({ name: 'post' }, expect.objectContaining({ orm: 'typeorm' }));
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
  });

  it('invokes the use-case wizard when --fields is absent', async () => {
    await program().parseAsync(['node', 'cli', 'generate', 'use-case', 'CancelOrder', '--module', 'order'], { from: 'node' });
    expect(mockedRunUseCaseWizard).toHaveBeenCalledWith({ name: 'CancelOrder' }, { cqrs: false, module: 'order' });
    expect(mockedGenerateUseCase).toHaveBeenCalledTimes(1);
  });

  it('builds the use-case model from --fields without the wizard', async () => {
    await program().parseAsync(
      ['node', 'cli', 'generate', 'use-case', 'CancelOrder', '--module', 'order', '--fields', 'orderId:string!', '--event', 'OrderCancelled', '--return'],
      { from: 'node' },
    );
    expect(mockedRunUseCaseWizard).not.toHaveBeenCalled();
    expect(mockedGenerateUseCase).toHaveBeenCalledWith(
      process.cwd(),
      expect.objectContaining({ name: 'CancelOrder', module: 'Order', fields: [{ name: 'orderId', type: 'string', required: true }], returnsData: true, eventName: 'OrderCancelled' }),
      { dryRun: undefined },
    );
  });

  it('generates from a config file with parsed options', async () => {
    // cqrs already enabled in the project, so the real enableCqrs sync no-ops
    // (the sync behavior itself is exercised by the integration spec on a temp scaffold)
    mockedLoadDddrc.mockReturnValue({ ...dddrc, cqrs: true });
    await program().parseAsync(['node', 'cli', 'generate', 'domain', 'post', '--config', configPath, '--no-crud', '--cqrs'], {
      from: 'node',
    });
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
    expect(mockedGenerate).toHaveBeenCalledWith(
      process.cwd(),
      expect.objectContaining({ name: 'Post', crud: false, cqrs: true, orm: 'typeorm' }),
      { force: undefined, dryRun: undefined },
    );
    expect(console.log).toHaveBeenCalledWith('Generated 1 files for domain post.');
  });

  it('prints file contents in dry-run mode', async () => {
    await program().parseAsync(['node', 'cli', 'generate', 'domain', 'post', '--config', configPath, '--dry-run'], {
      from: 'node',
    });
    expect(mockedGenerate).toHaveBeenCalledWith(process.cwd(), expect.any(Object), { force: undefined, dryRun: true });
    expect(console.log).toHaveBeenCalledWith('📄 src/domain/post/entity/post.entity.ts\n---\ncontent\n---');
  });

  it('does not enable cqrs on disk for --dry-run --cqrs', async () => {
    // project .dddrc has cqrs:false, so --cqrs would normally sync package.json,
    // .dddrc, and app.module.ts — but --dry-run must skip the sync entirely;
    // the preview still renders the requestedCqrs (cqrs:true) model
    await program().parseAsync(
      ['node', 'cli', 'generate', 'domain', 'post', '--config', configPath, '--dry-run', '--cqrs'],
      { from: 'node' },
    );
    expect(mockedGenerate).toHaveBeenCalledWith(process.cwd(), expect.objectContaining({ cqrs: true }), {
      force: undefined,
      dryRun: true,
    });
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('Enabled @nestjs/cqrs'));
    expect(console.log).toHaveBeenCalledWith('📄 src/domain/post/entity/post.entity.ts\n---\ncontent\n---');
  });
});
