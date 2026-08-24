import { Command } from 'commander';
import { generateProject } from '../generators/project.generator';
import { registerInitCommand } from './init.command';

jest.mock('../generators/project.generator');

const mockedGenerateProject = generateProject as jest.MockedFunction<typeof generateProject>;

function program(): Command {
  const program = new Command();
  registerInitCommand(program);
  return program;
}

describe('init command', () => {
  beforeEach(() => {
    mockedGenerateProject.mockReset();
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('registers an init subcommand', () => {
    expect(program().commands.map((c) => c.name())).toContain('init');
  });

  it('scaffolds with the parsed options', async () => {
    await program().parseAsync(['node', 'cli', 'init', 'my-app', '--orm', 'prisma', '--cqrs', '--force'], {
      from: 'node',
    });
    expect(mockedGenerateProject).toHaveBeenCalledTimes(1);
    expect(mockedGenerateProject).toHaveBeenCalledWith(
      expect.stringMatching(/my-app$/),
      expect.objectContaining({ projectName: 'my-app', orm: 'prisma', cqrs: true, git: false, install: false, force: true }),
    );
  });

  it('rejects an unsupported --orm value', async () => {
    await expect(program().parseAsync(['node', 'cli', 'init', 'my-app', '--orm', 'mongodb'], { from: 'node' })).rejects.toThrow(
      /--orm must be "typeorm" or "prisma"/,
    );
    expect(mockedGenerateProject).not.toHaveBeenCalled();
  });
});
