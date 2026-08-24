import { Command } from 'commander';
import { verifyProject } from '../verifier/verifier';
import { registerVerifyCommand } from './verify.command';
import { Violation } from '../verifier/verifier';

jest.mock('../verifier/verifier');

const mockedVerifyProject = verifyProject as jest.MockedFunction<typeof verifyProject>;

function program(): Command {
  const program = new Command();
  registerVerifyCommand(program);
  return program;
}

const violation: Violation = {
  file: 'src/domain/order/entity/order.entity.ts',
  line: 1,
  imported: '../../../infrastructure/order/repository/order.repository',
  rule: 'Domain layer cannot import infrastructure layer',
  severity: 'error',
};

describe('verify command', () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    mockedVerifyProject.mockReset();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    delete process.exitCode;
  });
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.exitCode;
  });

  it('registers a verify subcommand', () => {
    expect(program().commands.map((c) => c.name())).toContain('verify');
  });

  it('prints the text format and sets exit code 1 on errors', async () => {
    mockedVerifyProject.mockReturnValue([violation]);
    await program().parseAsync(['node', 'cli', 'verify'], { from: 'node' });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('❌ src/domain/order/entity/order.entity.ts:1'));
    expect(process.exitCode).toBe(1);
  });

  it('prints the json format', async () => {
    mockedVerifyProject.mockReturnValue([violation]);
    await program().parseAsync(['node', 'cli', 'verify', '--format', 'json'], { from: 'node' });
    const parsed = JSON.parse(logSpy.mock.calls[0][0]);
    expect(parsed.violations).toHaveLength(1);
    expect(parsed.violations[0].severity).toBe('error');
    expect(process.exitCode).toBe(1);
  });

  it('prints the junit format', async () => {
    mockedVerifyProject.mockReturnValue([violation]);
    await program().parseAsync(['node', 'cli', 'verify', '--format', 'junit'], { from: 'node' });
    expect(logSpy.mock.calls[0][0]).toContain('<testsuite');
    expect(process.exitCode).toBe(1);
  });

  it('keeps exit code 0 for warnings only and forwards --module', async () => {
    mockedVerifyProject.mockReturnValue([{ ...violation, severity: 'warning' }]);
    await program().parseAsync(['node', 'cli', 'verify', '--module', 'user'], { from: 'node' });
    expect(mockedVerifyProject).toHaveBeenCalledWith(process.cwd(), { module: 'user' });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('⚠️'));
    expect(process.exitCode).toBeUndefined();
  });
});
