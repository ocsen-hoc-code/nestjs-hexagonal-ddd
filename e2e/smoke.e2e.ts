import { execFileSync } from 'child_process';

describe('CLI smoke test', () => {
  it('prints help and exits 0', () => {
    const out = execFileSync('node', ['dist/index.js', '--help'], { encoding: 'utf-8' });
    expect(out).toContain('nestjs-hexagonal-ddd');
  });
  it('prints version and exits 0', () => {
    const out = execFileSync('node', ['dist/index.js', '--version'], { encoding: 'utf-8' });
    expect(out).toContain('1.0.0');
  });
});
