const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLI = path.resolve(__dirname, '../dist/index.js');

function time(label, fn) {
  const start = process.hrtime.bigint();
  fn();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  console.log(`${label.padEnd(34)} ${ms.toFixed(0)} ms`);
}

function main() {
  time('CLI startup (--help)', () => {
    execFileSync('node', [CLI, '--help'], { stdio: 'pipe' });
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-perf-'));
  const app = path.join(dir, 'app');
  execFileSync('node', [CLI, 'init', 'app'], { cwd: dir, stdio: 'pipe' });
  const config = path.join(dir, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ fields: [{ name: 'name', type: 'string' }], crud: true }));
  time('generate domain (10 files)', () => {
    execFileSync('node', [CLI, 'generate', 'domain', 'product', '--config', config], { cwd: app, stdio: 'pipe' });
  });
  time('verify (small project)', () => {
    execFileSync('node', [CLI, 'verify'], { cwd: app, stdio: 'pipe' });
  });
  console.log('\nTargets: startup < 500 ms, generation < 2 s, verify < 5 s (100+ modules).');
}

main();
