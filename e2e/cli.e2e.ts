import { execFileSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';

const CLI = path.resolve(__dirname, '../dist/index.js');

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-e2e-'));
}

function runCli(args: string[], cwd: string): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('node', [CLI, ...args], { cwd, encoding: 'utf-8' });
    return { code: 0, stdout, stderr: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

describe('CLI e2e', () => {
  it('init + generate + verify round-trips cleanly', () => {
    const dir = tmpRoot();
    const app = path.join(dir, 'app');
    const init = runCli(['init', 'app'], dir);
    expect(init.code).toBe(0);
    const config = path.join(dir, 'product-config.json');
    fs.writeJSONSync(config, { fields: [{ name: 'name', type: 'string', required: true }], crud: true });
    const gen = runCli(['generate', 'domain', 'product', '--config', config], app);
    expect(gen.code).toBe(0);
    const verify = runCli(['verify'], app);
    expect(verify.code).toBe(0);
    expect(verify.stdout).toContain('No architecture violations');
  });

  it('reports verify violations with exit code 1', () => {
    const dir = tmpRoot();
    const app = path.join(dir, 'app');
    runCli(['init', 'app'], dir);
    fs.outputFileSync(
      path.join(app, 'src/domain/bad/bad.entity.ts'),
      "import { X } from '../../infrastructure/bad/bad.repository';\nexport class Bad {}\n",
    );
    fs.outputFileSync(path.join(app, 'src/infrastructure/bad/bad.repository.ts'), 'export class X {}\n');
    const verify = runCli(['verify'], app);
    expect(verify.code).toBe(1);
    expect(verify.stdout).toContain('cannot import infrastructure');
  });

  it('prints errors without stack traces, with stack in --verbose', () => {
    const dir = tmpRoot();
    const bad = runCli(['generate', 'domain', 'x', '--config', './missing.json'], dir);
    expect(bad.code).toBe(1);
    expect(bad.stderr).not.toContain('at ');
    const verbose = runCli(['--verbose', 'generate', 'domain', 'x', '--config', './missing.json'], dir);
    expect(verbose.stderr).toContain('at ');
  });

  it('dry-run prints previews without writing', () => {
    const dir = tmpRoot();
    const app = path.join(dir, 'app');
    runCli(['init', 'app'], dir);
    const config = path.join(dir, 'c.json');
    fs.writeJSONSync(config, { fields: [{ name: 'name', type: 'string' }], crud: true });
    const dry = runCli(['generate', 'domain', 'thing', '--config', config, '--dry-run'], app);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('📄');
    expect(fs.existsSync(path.join(app, 'src/domain/thing/entity/thing.entity.ts'))).toBe(false);
  });

  it('--list-templates lists overridable templates', () => {
    const dir = tmpRoot();
    const app = path.join(dir, 'app');
    runCli(['init', 'app'], dir);
    const out = runCli(['generate', '--list-templates'], app);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('entity');
  });
});
