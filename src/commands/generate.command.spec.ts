import { Command } from 'commander';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { loadDddrc, DddrcConfig } from '../config/dddrc';
import { generateDomainModule } from '../generators/domain.generator';
import { registerGenerateCommand } from './generate.command';

jest.mock('../config/dddrc');
jest.mock('../generators/domain.generator');

const mockedLoadDddrc = loadDddrc as jest.MockedFunction<typeof loadDddrc>;
const mockedGenerate = generateDomainModule as jest.MockedFunction<typeof generateDomainModule>;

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
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('registers a generate domain subcommand', () => {
    const generate = program().commands.find((c) => c.name() === 'generate');
    expect(generate).toBeDefined();
    expect(generate?.commands.map((c) => c.name())).toContain('domain');
  });

  it('throws without --config', async () => {
    await expect(program().parseAsync(['node', 'cli', 'generate', 'domain', 'post'], { from: 'node' })).rejects.toThrow(
      /Interactive wizard arrives in Task 15/,
    );
    expect(mockedGenerate).not.toHaveBeenCalled();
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
});
