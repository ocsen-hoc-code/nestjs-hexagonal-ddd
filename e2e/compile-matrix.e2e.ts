import { execFileSync } from 'child_process';
import fs from 'fs-extra';
import path from 'path';

const COMBOS = [
  { name: 'typeorm-di', orm: 'typeorm', cqrs: false },
  { name: 'typeorm-cqrs', orm: 'typeorm', cqrs: true },
  { name: 'prisma-di', orm: 'prisma', cqrs: false },
  { name: 'prisma-cqrs', orm: 'prisma', cqrs: true },
] as const;

const CLI = path.resolve(__dirname, '../dist/index.js');
const FIXTURES = path.resolve(__dirname, '.fixtures');

const RICH_CONFIG = {
  fields: [
    { name: 'name', type: 'string', required: true, min: 2 },
    { name: 'price', type: 'value-object', valueObject: 'Money', required: false },
    { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
    { name: 'publishedAt', type: 'Date', required: false },
  ],
  relations: [
    { name: 'items', type: 'one-to-many', target: 'OrderItem', fields: [{ name: 'quantity', type: 'number', required: true }] },
    // one-to-one (required ownerId column) + many-to-many (JSON tagIds) exercise the
    // relation fixes on both ORMs; the missing-target warnings are expected and harmless
    { name: 'owner', type: 'one-to-one', target: 'Customer' },
    { name: 'tags', type: 'many-to-many', target: 'Tag' },
  ],
  events: ['ProductCreated'],
  valueObjects: [{ name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] }],
  crud: true,
};

function runCli(args: string[], cwd: string): void {
  execFileSync('node', [CLI, ...args], { cwd, stdio: 'pipe', encoding: 'utf-8' });
}

describe('generated projects compile', () => {
  for (const combo of COMBOS) {
    it(`scaffolds, generates, and compiles: ${combo.name}`, () => {
      const root = path.join(FIXTURES, combo.name);
      fs.ensureDirSync(FIXTURES);
      if (!fs.existsSync(path.join(root, 'node_modules'))) {
        fs.removeSync(root);
        runCli(['init', combo.name, '--orm', combo.orm, combo.cqrs ? '--cqrs' : ''].filter(Boolean), FIXTURES);
        execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'pipe' });
      }
      const configPath = path.join(root, 'rich-config.json');
      fs.writeJSONSync(configPath, RICH_CONFIG);
      runCli(
        ['generate', 'domain', 'product', '--config', configPath, '--force', ...(combo.cqrs ? ['--cqrs'] : [])],
        root,
      );
      if (combo.orm === 'prisma') {
        // regenerate the Prisma client so the new models' types exist for tsc
        execFileSync(path.join(root, 'node_modules/.bin/prisma'), ['generate'], { cwd: root, stdio: 'pipe' });
      }
      // TypeScript compile check
      execFileSync(path.join(root, 'node_modules/.bin/tsc'), ['--noEmit', '-p', 'tsconfig.json'], {
        cwd: root,
        stdio: 'pipe',
      });
      // Generated app's own test suite (health spec)
      execFileSync(path.join(root, 'node_modules/.bin/jest'), ['--passWithNoTests'], { cwd: root, stdio: 'pipe' });
      // verify is clean
      const verify = execFileSync('node', [CLI, 'verify'], { cwd: root, encoding: 'utf-8' });
      expect(verify).toContain('No architecture violations');
    }, 300000);
  }
});
