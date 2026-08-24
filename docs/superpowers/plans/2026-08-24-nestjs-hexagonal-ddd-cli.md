# @nestjs-hexagonal-ddd/cli Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a CLI that scaffolds NestJS projects with Hexagonal + DDD architecture, generates domain modules and use cases across all layers, enforces layer-boundary rules, and generates module documentation.

**Architecture:** Template-driven generation — all inputs (interactive wizard or `--config` JSON) normalize into a typed "generation model", which Handlebars templates render into files. ORM drivers (TypeORM/Prisma) and CQRS modes (plain DI / `@nestjs/cqrs`) are template variants consuming the same model. ts-morph is used only for import analysis (`verify`), AST edits (`app.module.ts` registration), and `doc` scanning. Compiled to CommonJS; ESM-only deps (chalk, inquirer) load via dynamic import to keep startup < 500ms.

**Tech Stack:** TypeScript (strict, CommonJS, target ES2020+), commander ^12, inquirer ^9, handlebars ^4.7, fs-extra ^11, ts-morph ^22, chalk ^5, glob ^10, pluralize ^8, jest ^29 + ts-jest, ESLint.

**Spec:** `docs/superpowers/specs/2026-08-24-nestjs-hexagonal-ddd-cli-design.md` — the plan argues from the spec; read both.

**Spec amendments (agreed during planning, mirrored into the spec file):**
1. `importRules.infrastructure` = `['domain', 'application', 'infrastructure']` (deviation from requirements §3: infrastructure must import domain to implement ports — the literal rules would flag every generated project).
2. Entrypoints stay domain-free by code design: response DTOs use structural parameter types and union-literal enum types; DTO validation uses `@IsIn` for enums; command classes carry enums as `string`, handlers cast to the domain enum.
3. Relations persist as ID references: one-to-one → `<name>Id` column; one-to-many → child table with `<parent>Id` column (children NOT hydrated by the mapper in v1.0); many-to-many → JSON string column. Deviation from spec §4.3 decorators/join tables.
4. Custom use-case handlers generate a TODO skeleton (the business logic is the user's).
5. `--event [name]` takes an optional value — the event name cannot be derived from the use case name (CancelOrder → OrderCancelled).

## Global Constraints

- Node >= 18; package name `@nestjs-hexagonal-ddd/cli`; bin `nestjs-hexagonal-ddd` → `dist/index.js`
- Dependencies EXACTLY: commander ^12, inquirer ^9, handlebars ^4.7, fs-extra ^11, ts-morph ^22, chalk ^5, glob ^10, pluralize ^8; dev: @types/node ^20, @types/inquirer ^9, @types/pluralize, typescript ^5, jest ^29, ts-jest. No other runtime deps.
- TypeScript strict mode; ESLint; CommonJS module system
- All CLI messages, docs, and generated code comments in English
- Exit codes: 0 success, 1 any error or verify violation; stack traces only with global `--verbose`
- Lazy-load chalk, inquirer, handlebars, ts-morph via dynamic `import()` — only commander loads at startup
- Coverage threshold ≥ 80% (branches, functions, lines, statements) via jest; e2e tests excluded from coverage collection
- Generated-code conventions: kebab-case directories, PascalCase classes, string ids via `crypto.randomUUID()`, value objects flattened to `<field>_<voField>` columns in persistence, `.dddrc` layer paths (`src/domain`, `src/application`, `src/infrastructure`, `src/entrypoints`)
- Every generated file sits at depth `src/<layer>/<module>/<kind>/<file>` (4 segments under project root), so cross-layer imports always use the fixed prefix `../../../<layer>/...`
- Commits: Conventional Commits format, every commit message ends with `Co-Authored-By: Claude <noreply@anthropic.com>`
- File paths in generated projects are resolved from `.dddrc` (never hard-coded)

## File Structure

CLI source (repo root = the package):

```
package.json                     # scripts: build, test, test:e2e, coverage, lint, perf
tsconfig.json / tsconfig.build.json / .eslintrc.cjs / jest.config.js / jest.e2e.config.js
src/
├── index.ts                     # entry: calls run(process.argv), exits with its code
├── cli.ts                       # commander program, global --verbose, run(argv): Promise<number>, ExitCodeError
├── commands/                    # one register function per command (thin: parse → call → print)
│   ├── init.command.ts
│   ├── generate.command.ts      # subcommands domain | use-case, --list-templates
│   ├── verify.command.ts
│   └── doc.command.ts
├── config/dddrc.ts              # DddrcConfig type, defaultDddrc, loadDddrc (validates, names bad field), writeDddrc
├── generators/
│   ├── model/                   # pure types + builders (no I/O)
│   │   ├── field.ts             # FieldModel, RelationModel, ValueObjectModel, FieldType, RelationType
│   │   ├── module-model.ts      # DomainModuleModel, UseCaseModel
│   │   ├── from-config.ts       # buildDomainModuleFromConfig (JSON → model, with validation)
│   │   └── use-case-parse.ts    # parseFieldsSpec("id:string!,reason:string") → FieldModel[]
│   ├── project.generator.ts     # init scaffold (render init templates, git, install)
│   ├── domain.generator.ts      # render all layer files for a domain module
│   ├── use-case.generator.ts    # render command/query + handler + event, edit module providers
│   ├── module-registrar.ts      # ts-morph edits: registerNestModule, addProviderToModule, ensureCqrsModuleImported
│   └── render.ts                # findTemplate (override → built-in), renderTemplate, listTemplateNames, listOverriddenTemplates
├── templates/                   # built-in Handlebars templates (overridable via .ddd/templates/)
│   ├── entity.hbs, child-entity.hbs, value-object.hbs, event.hbs, enum.hbs
│   ├── repository-port.hbs, command.hbs, query.hbs
│   ├── handler.hbs, handler-cqrs.hbs, controller.hbs, controller-cqrs.hbs
│   ├── dto.hbs, response-dto.hbs
│   ├── partials/imports.hbs
│   └── init/                    # scaffold (NOT overridable): package.json.hbs, tsconfig.json.hbs, .dddrc.hbs,
│       │                        #   main.ts.hbs, app.module.ts.hbs, .gitignore.hbs, jest.config.js.hbs,
│       │                        #   shared/*, health/*, prisma/*
├── drivers/orm/
│   ├── orm-driver.ts            # OrmDriver interface + getOrmDriver
│   ├── typeorm/typeorm.driver.ts + templates/{repository-impl,mapper,module}.hbs
│   └── prisma/prisma.driver.ts + templates/{repository-impl,mapper,module}.hbs + schema-merger.ts
├── verifier/
│   ├── ast-parser.ts            # analyzeImports (ts-morph): file → import targets + layers
│   ├── rules.ts                 # checkImport: importRules + repository-impl warning
│   ├── reporters.ts             # formatText / formatJson / formatJunit
│   └── verifier.ts              # verifyProject: orchestrates the three above
├── doc/
│   ├── extractor.ts             # extractModuleDoc (ts-morph scan)
│   ├── markdown.ts              # renderMarkdownDoc
│   └── plantuml.ts              # renderPlantUmlDoc
├── wizard/
│   ├── domain-wizard.ts         # inquirer prompts; injectable answers for tests
│   └── use-case-wizard.ts
├── utils/
│   ├── file.utils.ts            # writeFile (force/dryRun), listConflicts, ensureDir
│   ├── template.utils.ts        # registerHelpers (6 case helpers + eq), partials loading
│   └── string.utils.ts          # camelCase, pascalCase, snakeCase, kebabCase, capitalize, pluralize
└── types/index.ts               # re-export public types
test/                            # integration tests (generators in temp dirs, in-process)
e2e/                             # spawned-CLI tests + fixtures (own jest config, no coverage)
perf/perf.js                     # plain JS: measures startup/generation/verify (manual, not CI)
```

Tests co-locate as `src/**/*.spec.ts` (unit) and `test/**/*.spec.ts` (integration, in-process). `e2e/**/*.e2e.ts` runs under `jest.e2e.config.js`.

## Shared interfaces (established in Tasks 1–4, used by all later tasks)

```ts
// utils/string.utils.ts
export function camelCase(s: string): string;
export function pascalCase(s: string): string;
export function snakeCase(s: string): string;
export function kebabCase(s: string): string;
export function capitalize(s: string): string;
export function pluralize(s: string): string;

// utils/file.utils.ts
export interface WriteOptions { force?: boolean; dryRun?: boolean }
export class FileExistsError extends Error { constructor(filePath: string) }
export function writeFile(filePath: string, content: string, opts?: WriteOptions): void;
export function listConflicts(filePaths: string[]): string[];

// generators/render.ts
export class TemplateNotFoundError extends Error { constructor(templateName: string) }
export function findTemplate(templateName: string, projectRoot?: string): string;
export function renderTemplate(templateName: string, data: Record<string, unknown>, opts?: { projectRoot?: string; templateDir?: string }): string;
export function listTemplateNames(): string[];                                  // Task 14
export function listOverriddenTemplates(projectRoot: string): string[];         // Task 14

// config/dddrc.ts
export const LAYER_NAMES = ['domain', 'application', 'infrastructure', 'entrypoints'] as const;
export type LayerName = typeof LAYER_NAMES[number];
export interface DddrcConfig {
  layers: Record<LayerName, string>;
  importRules: Record<LayerName, LayerName[]>;
  orm: 'typeorm' | 'prisma';
  cqrs: boolean;
}
export class DddrcError extends Error { constructor(message: string) }
export function defaultDddrc(orm?: 'typeorm' | 'prisma', cqrs?: boolean): DddrcConfig;
export function loadDddrc(projectRoot: string): DddrcConfig;
export function writeDddrc(projectRoot: string, config: DddrcConfig): void;

// generators/model/field.ts
export type FieldType = 'string' | 'number' | 'boolean' | 'Date' | 'enum' | 'value-object';
export type RelationType = 'one-to-one' | 'one-to-many' | 'many-to-many';
export interface FieldValidation { min?: number; max?: number; pattern?: string }
export interface FieldModel {
  name: string; type: FieldType; required: boolean;
  enumValues?: string[]; valueObject?: string; validation?: FieldValidation;
}
export interface RelationModel {
  name: string; type: RelationType; target: string;
  fields?: FieldModel[];   // one-to-many: fields of the child entity (target = child class name)
}
export interface ValueObjectModel { name: string; fields: FieldModel[] }

// generators/model/module-model.ts
export interface DomainModuleModel {
  name: string;                  // PascalCase, e.g. 'Order'
  fields: FieldModel[]; relations: RelationModel[]; events: string[];
  valueObjects: ValueObjectModel[];          // module-level VOs to generate
  sharedValueObjects: string[];              // referenced shared VOs, e.g. ['Money']
  crud: boolean; cqrs: boolean; orm: 'typeorm' | 'prisma';
}
export interface UseCaseModel {
  name: string; module: string;              // both PascalCase
  fields: FieldModel[]; returnsData: boolean; eventName?: string; cqrs: boolean;
}

// drivers/orm/orm-driver.ts
export interface OrmDriver {
  name: 'typeorm' | 'prisma';
  templates: { repositoryImpl: string; mapper: string; module: string };  // built-in template names
  mergeSchema?(projectRoot: string, model: DomainModuleModel): void;      // Prisma only
}
export function getOrmDriver(name: 'typeorm' | 'prisma'): OrmDriver;

// generators/domain.generator.ts
export interface GeneratedFile { path: string; content: string }
export function generateDomainModule(projectRoot: string, model: DomainModuleModel, opts?: WriteOptions): GeneratedFile[];
export function voFieldsFor(model: DomainModuleModel, voName: string): Array<{ name: string; type: 'string' | 'number' }>;

// generators/module-registrar.ts
export function registerNestModule(appModulePath: string, className: string, moduleSpecifier: string): void;
export function addProviderToModule(nestModulePath: string, providerName: string, moduleSpecifier: string): void;
export function ensureCqrsModuleImported(appModulePath: string): void;

// verifier/verifier.ts
export interface Violation { file: string; line: number; imported: string; rule: string; severity: 'error' | 'warning' }
export function verifyProject(projectRoot: string, opts?: { module?: string }): Violation[];

// wizard/domain-wizard.ts
export interface DomainWizardAnswers {
  fields: FieldModel[];
  relations: Array<{ name: string; type: RelationType; target: string; fields?: FieldModel[] }>;
  valueObjects: ValueObjectModel[];
  events: string[];
  crud: boolean;
  cqrs: boolean;
}
export function buildDomainModelFromAnswers(name: string, answers: DomainWizardAnswers, defaults: { orm: 'typeorm' | 'prisma'; cqrs: boolean; crud: boolean }): DomainModuleModel;
export async function runDomainWizard(initial: { name: string }, defaults: { orm: 'typeorm' | 'prisma'; cqrs: boolean; crud: boolean }, answers?: DomainWizardAnswers): Promise<DomainModuleModel>;
```

---

### Task 1: Repo bootstrap, CLI skeleton, string utils

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `.eslintrc.cjs`, `jest.config.js`, `jest.e2e.config.js`, `src/index.ts`, `src/cli.ts`, `src/utils/string.utils.ts`, `src/utils/string.utils.spec.ts`, `e2e/smoke.e2e.ts`
- Modify: `.gitignore` (add `dist/`, `coverage/`, `e2e/.fixtures/`)

**Interfaces:**
- Produces: `string.utils` functions (exact signatures in Shared interfaces); `run(argv: string[]): Promise<number>` from `src/cli.ts`; npm scripts `build`, `test`, `test:e2e`, `coverage`, `lint`, `perf`

- [ ] **Step 1: Write package.json and config files**

`package.json`:
```json
{
  "name": "@nestjs-hexagonal-ddd/cli",
  "version": "1.0.0",
  "description": "CLI to scaffold NestJS projects with Hexagonal Architecture + DDD",
  "bin": { "nestjs-hexagonal-ddd": "./dist/index.js" },
  "main": "dist/index.js",
  "engines": { "node": ">=18" },
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "test": "jest",
    "test:e2e": "jest --config jest.e2e.config.js",
    "coverage": "jest --coverage",
    "lint": "eslint src test e2e",
    "perf": "npm run build && node perf/perf.js"
  },
  "dependencies": {
    "commander": "^12.0.0",
    "inquirer": "^9.0.0",
    "handlebars": "^4.7.0",
    "fs-extra": "^11.0.0",
    "ts-morph": "^22.0.0",
    "chalk": "^5.0.0",
    "glob": "^10.0.0",
    "pluralize": "^8.0.0"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "@types/inquirer": "^9.0.0",
    "@types/pluralize": "^0.0.33",
    "@typescript-eslint/eslint-plugin": "^7.0.0",
    "@typescript-eslint/parser": "^7.0.0",
    "eslint": "^8.57.0",
    "typescript": "^5.4.0",
    "jest": "^29.7.0",
    "ts-jest": "^29.1.0",
    "@types/jest": "^29.5.0"
  }
}
```

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "module": "commonjs",
    "target": "ES2020",
    "moduleResolution": "node",
    "declaration": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "esModuleInterop": true,
    "sourceMap": true,
    "outDir": "./dist",
    "strict": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true
  },
  "include": ["src/**/*"]
}
```

`tsconfig.build.json`:
```json
{ "extends": "./tsconfig.json", "exclude": ["node_modules", "dist", "test", "e2e", "**/*.spec.ts"] }
```

`.eslintrc.cjs`:
```js
module.exports = {
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: { node: true, es2020: true },
  rules: { '@typescript-eslint/no-explicit-any': 'off' },
  ignorePatterns: ['dist/', 'coverage/', 'e2e/.fixtures/'],
};
```

`jest.config.js`:
```js
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/test/**/*.spec.ts'],
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/index.ts', '!src/cli.ts', '!src/types/**'],
  coverageThreshold: { global: { branches: 80, functions: 80, lines: 80, statements: 80 } },
  testEnvironment: 'node',
};
```

`jest.e2e.config.js`:
```js
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testMatch: ['<rootDir>/e2e/**/*.e2e.ts'],
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  testEnvironment: 'node',
  testTimeout: 180000,
};
```

- [ ] **Step 2: Write failing tests for string utils**

`src/utils/string.utils.spec.ts`:
```ts
import { camelCase, pascalCase, snakeCase, kebabCase, capitalize, pluralize } from './string.utils';

describe('string utils', () => {
  it('camelCase converts separators', () => {
    expect(camelCase('user_profile')).toBe('userProfile');
    expect(camelCase('UserProfile')).toBe('userProfile');
  });
  it('pascalCase capitalizes each word', () => {
    expect(pascalCase('user_profile')).toBe('UserProfile');
    expect(pascalCase('order')).toBe('Order');
  });
  it('snakeCase joins with underscores', () => {
    expect(snakeCase('userProfile')).toBe('user_profile');
  });
  it('kebabCase joins with dashes', () => {
    expect(kebabCase('userProfile')).toBe('user-profile');
  });
  it('capitalize uppercases the first letter only', () => {
    expect(capitalize('user')).toBe('User');
    expect(capitalize('USER')).toBe('USER');
  });
  it('pluralize handles regular and irregular nouns', () => {
    expect(pluralize('user')).toBe('users');
    expect(pluralize('category')).toBe('categories');
    expect(pluralize('status')).toBe('statuses');
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx jest src/utils/string.utils.spec.ts`
Expected: FAIL — "Cannot find module './string.utils'"

- [ ] **Step 4: Implement string.utils.ts**

```ts
import pluralizePkg from 'pluralize';

function splitWords(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-\s]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

export function camelCase(s: string): string {
  const words = splitWords(s);
  return words.map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : capitalize(w))).join('');
}

export function pascalCase(s: string): string {
  return splitWords(s).map(capitalize).join('');
}

export function snakeCase(s: string): string {
  return splitWords(s).map((w) => w.toLowerCase()).join('_');
}

export function kebabCase(s: string): string {
  return splitWords(s).map((w) => w.toLowerCase()).join('-');
}

export function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function pluralize(s: string): string {
  return pluralizePkg(s);
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest src/utils/string.utils.spec.ts`
Expected: PASS

- [ ] **Step 6: Implement CLI skeleton**

`src/index.ts`:
```ts
#!/usr/bin/env node
import { run } from './cli';

run(process.argv).then(
  (code) => {
    process.exit(code);
  },
  (err: Error) => {
    console.error(err.message);
    process.exit(1);
  },
);
```

`src/cli.ts`:
```ts
import { Command } from 'commander';

export function buildProgram(): Command {
  const program = new Command();
  program
    .name('nestjs-hexagonal-ddd')
    .description('CLI to scaffold NestJS projects with Hexagonal Architecture + DDD')
    .version('1.0.0')
    .option('-v, --verbose', 'show stack traces on errors', false);
  return program;
}

export async function run(argv: string[]): Promise<number> {
  const program = buildProgram();
  try {
    await program.parseAsync(argv);
    return 0;
  } catch (err) {
    const { verbose } = program.opts<{ verbose: boolean }>();
    const chalk = (await import('chalk')).default;
    if (err instanceof Error) {
      console.error(chalk.red(`Error: ${err.message}`));
      if (verbose && err.stack) console.error(err.stack);
    } else {
      console.error(chalk.red(String(err)));
    }
    return 1;
  }
}
```

- [ ] **Step 7: Install dependencies, build, and run the e2e smoke test**

`e2e/smoke.e2e.ts`:
```ts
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
```

Run: `npm install && npm run build && npm run test:e2e`
Expected: PASS (both e2e tests)

- [ ] **Step 8: Commit**

```bash
git add package.json tsconfig.json tsconfig.build.json .eslintrc.cjs jest.config.js jest.e2e.config.js .gitignore src e2e
git commit -m "feat: bootstrap CLI skeleton with commander and string utils

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 2: File operations + template engine core

**Files:**
- Create: `src/utils/file.utils.ts`, `src/utils/file.utils.spec.ts`, `src/utils/template.utils.ts`, `src/utils/template.utils.spec.ts`, `src/generators/render.ts`, `src/generators/render.spec.ts`, `src/templates/partials/imports.hbs`

**Interfaces:**
- Consumes: `string.utils` from Task 1
- Produces: `writeFile`, `listConflicts`, `FileExistsError`, `findTemplate`, `renderTemplate` (signatures in Shared interfaces). Handlebars helpers registered: `camelCase`, `pascalCase`, `snakeCase`, `kebabCase`, `capitalize`, `pluralize`, `eq`.

- [ ] **Step 1: Write failing tests**

`src/utils/file.utils.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { writeFile, listConflicts, FileExistsError } from './file.utils';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-file-utils-'));
}

describe('file.utils', () => {
  it('writes a file creating parent directories', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a/b/c.txt');
    writeFile(filePath, 'hello');
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('hello');
  });

  it('throws FileExistsError when target exists and force is false', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a.txt');
    fs.writeFileSync(filePath, 'old');
    expect(() => writeFile(filePath, 'new')).toThrow(FileExistsError);
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('old');
  });

  it('overwrites when force is true', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a.txt');
    fs.writeFileSync(filePath, 'old');
    writeFile(filePath, 'new', { force: true });
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('new');
  });

  it('writes nothing in dry-run mode', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a.txt');
    writeFile(filePath, 'content', { dryRun: true });
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('lists conflicting files', () => {
    const dir = tmpDir();
    const existing = path.join(dir, 'exists.txt');
    fs.writeFileSync(existing, 'x');
    const conflicts = listConflicts([existing, path.join(dir, 'missing.txt')]);
    expect(conflicts).toEqual([existing]);
  });
});
```

`src/utils/template.utils.spec.ts`:
```ts
import Handlebars from 'handlebars';
import { registerHelpers } from './template.utils';

describe('template.utils', () => {
  beforeAll(() => registerHelpers());

  it('registers all helpers', () => {
    for (const name of ['pascalCase', 'camelCase', 'snakeCase', 'kebabCase', 'capitalize', 'pluralize', 'eq']) {
      expect(Handlebars.helpers[name]).toBeDefined();
    }
  });

  it('helpers produce correct output', () => {
    const tpl = Handlebars.compile('{{pascalCase name}} {{camelCase name}} {{kebabCase name}}');
    expect(tpl({ name: 'order_item' })).toBe('OrderItem orderItem order-item');
  });
});
```

`src/generators/render.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { findTemplate, renderTemplate, TemplateNotFoundError } from './render';
import { registerHelpers } from '../utils/template.utils';

describe('render', () => {
  beforeAll(() => registerHelpers());

  it('findTemplate falls back to built-in when no override exists', () => {
    const p = findTemplate('entity', '/nonexistent-project');
    expect(p).toBe(path.resolve(__dirname, '../templates/entity.hbs'));
  });

  it('findTemplate prefers project override', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-render-'));
    fs.outputFileSync(path.join(dir, '.ddd/templates/entity.hbs'), 'override');
    const p = findTemplate('entity', dir);
    expect(p).toBe(path.join(dir, '.ddd/templates/entity.hbs'));
  });

  it('renderTemplate renders from override with helpers', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-render-'));
    fs.outputFileSync(path.join(dir, '.ddd/templates/entity.hbs'), 'class {{pascalCase name}} {}');
    expect(renderTemplate('entity', { name: 'order_item' }, { projectRoot: dir })).toBe('class OrderItem {}');
  });

  it('renderTemplate throws TemplateNotFoundError for unknown template', () => {
    expect(() => renderTemplate('nope', {})).toThrow(TemplateNotFoundError);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/utils/file.utils.spec.ts src/utils/template.utils.spec.ts src/generators/render.spec.ts`
Expected: FAIL — modules not found

- [ ] **Step 3: Implement file.utils.ts**

```ts
import fs from 'fs-extra';
import path from 'path';

export interface WriteOptions { force?: boolean; dryRun?: boolean }

export class FileExistsError extends Error {
  constructor(filePath: string) {
    super(`File ${filePath} already exists. Use --force to overwrite.`);
  }
}

export function listConflicts(filePaths: string[]): string[] {
  return filePaths.filter((p) => fs.existsSync(p));
}

export function writeFile(filePath: string, content: string, opts: WriteOptions = {}): void {
  if (opts.dryRun) return;
  if (!opts.force && fs.existsSync(filePath)) {
    throw new FileExistsError(filePath);
  }
  fs.ensureDirSync(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf-8');
}
```

- [ ] **Step 4: Implement template.utils.ts**

```ts
import Handlebars from 'handlebars';
import fs from 'fs-extra';
import path from 'path';
import { camelCase, pascalCase, snakeCase, kebabCase, capitalize, pluralize } from './string.utils';

let registered = false;

export function registerHelpers(): void {
  if (registered) return;
  Handlebars.registerHelper('camelCase', camelCase);
  Handlebars.registerHelper('pascalCase', pascalCase);
  Handlebars.registerHelper('snakeCase', snakeCase);
  Handlebars.registerHelper('kebabCase', kebabCase);
  Handlebars.registerHelper('capitalize', capitalize);
  Handlebars.registerHelper('pluralize', pluralize);
  Handlebars.registerHelper('eq', (a: unknown, b: unknown) => a === b);
  registered = true;
}

export function registerPartials(dir: string): void {
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.hbs'))) {
    const name = path.basename(file, '.hbs');
    Handlebars.registerPartial(name, fs.readFileSync(path.join(dir, file), 'utf-8'));
  }
}
```

- [ ] **Step 5: Implement render.ts + the imports partial**

`src/generators/render.ts`:
```ts
import fs from 'fs-extra';
import Handlebars from 'handlebars';
import path from 'path';
import { registerHelpers, registerPartials } from '../utils/template.utils';

const BUILTIN_DIR = path.resolve(__dirname, '../templates');
const PARTIALS_DIR = path.join(BUILTIN_DIR, 'partials');

export class TemplateNotFoundError extends Error {
  constructor(templateName: string) {
    super(`Unknown template "${templateName}". Run "nestjs-hexagonal-ddd generate --list-templates" to see available names.`);
  }
}

let initialized = false;
function init(): void {
  if (initialized) return;
  registerHelpers();
  registerPartials(PARTIALS_DIR);
  initialized = true;
}

export function findTemplate(templateName: string, projectRoot?: string): string {
  init();
  if (projectRoot) {
    const override = path.join(projectRoot, '.ddd', 'templates', `${templateName}.hbs`);
    if (fs.existsSync(override)) return override;
  }
  const builtin = path.join(BUILTIN_DIR, `${templateName}.hbs`);
  if (!fs.existsSync(builtin)) throw new TemplateNotFoundError(templateName);
  return builtin;
}

export function renderTemplate(
  templateName: string,
  data: Record<string, unknown>,
  opts: { projectRoot?: string; templateDir?: string } = {},
): string {
  init();
  let templatePath: string;
  if (opts.projectRoot) {
    templatePath = findTemplate(templateName, opts.projectRoot);
  } else {
    templatePath = path.join(opts.templateDir ?? BUILTIN_DIR, `${templateName}.hbs`);
    if (!fs.existsSync(templatePath)) throw new TemplateNotFoundError(templateName);
  }
  const compiled = Handlebars.compile(fs.readFileSync(templatePath, 'utf-8'));
  return compiled(data);
}
```

`src/templates/partials/imports.hbs`:
```hbs
{{#each imports}}import {{statement}};
{{/each}}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx jest src/utils/file.utils.spec.ts src/utils/template.utils.spec.ts src/generators/render.spec.ts`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/utils/file.utils.ts src/utils/file.utils.spec.ts src/utils/template.utils.ts src/utils/template.utils.spec.ts src/generators/render.ts src/generators/render.spec.ts src/templates/partials/imports.hbs
git commit -m "feat: add file operations and template engine with override resolution

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 3: .dddrc config loading and validation

**Files:**
- Create: `src/config/dddrc.ts`, `src/config/dddrc.spec.ts`

**Interfaces:**
- Produces: `DddrcConfig`, `LayerName`, `LAYER_NAMES`, `DddrcError`, `defaultDddrc`, `loadDddrc`, `writeDddrc` (signatures in Shared interfaces)

- [ ] **Step 1: Write failing tests**

`src/config/dddrc.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { defaultDddrc, loadDddrc, writeDddrc, DddrcError } from './dddrc';

function tmpProject(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-dddrc-'));
}

describe('dddrc', () => {
  it('provides spec defaults', () => {
    const config = defaultDddrc();
    expect(config.layers.domain).toBe('src/domain');
    expect(config.importRules.domain).toEqual(['domain', 'application']);
    expect(config.importRules.application).toEqual(['domain', 'application', 'infrastructure']);
    expect(config.importRules.infrastructure).toEqual(['domain', 'application', 'infrastructure']);
    expect(config.importRules.entrypoints).toEqual(['application', 'infrastructure']);
    expect(config.orm).toBe('typeorm');
    expect(config.cqrs).toBe(false);
  });

  it('round-trips a config through write/load', () => {
    const dir = tmpProject();
    const config = defaultDddrc('prisma', true);
    writeDddrc(dir, config);
    expect(loadDddrc(dir)).toEqual(config);
  });

  it('throws when .dddrc is missing', () => {
    expect(() => loadDddrc(tmpProject())).toThrow(DddrcError);
    expect(() => loadDddrc(tmpProject())).toThrow(/\.dddrc not found/);
  });

  it('names the offending field for a wrong shape', () => {
    const dir = tmpProject();
    fs.outputJSONSync(path.join(dir, '.dddrc'), { layers: { domain: 'src/domain' }, importRules: {}, orm: 'typeorm' });
    expect(() => loadDddrc(dir)).toThrow(/layers\.application/);
  });

  it('rejects an unknown ORM', () => {
    const dir = tmpProject();
    fs.outputJSONSync(path.join(dir, '.dddrc'), { ...defaultDddrc(), orm: 'mysql' });
    expect(() => loadDddrc(dir)).toThrow(/orm/);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/config/dddrc.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement dddrc.ts**

```ts
import fs from 'fs-extra';
import path from 'path';

export const LAYER_NAMES = ['domain', 'application', 'infrastructure', 'entrypoints'] as const;
export type LayerName = (typeof LAYER_NAMES)[number];

export interface DddrcConfig {
  layers: Record<LayerName, string>;
  importRules: Record<LayerName, LayerName[]>;
  orm: 'typeorm' | 'prisma';
  cqrs: boolean;
}

export class DddrcError extends Error {}

const IMPORT_RULES: Record<LayerName, LayerName[]> = {
  domain: ['domain', 'application'],
  application: ['domain', 'application', 'infrastructure'],
  infrastructure: ['domain', 'application', 'infrastructure'],
  entrypoints: ['application', 'infrastructure'],
};

export function defaultDddrc(orm: 'typeorm' | 'prisma' = 'typeorm', cqrs = false): DddrcConfig {
  return {
    layers: {
      domain: 'src/domain',
      application: 'src/application',
      infrastructure: 'src/infrastructure',
      entrypoints: 'src/entrypoints',
    },
    importRules: IMPORT_RULES,
    orm,
    cqrs,
  };
}

export function loadDddrc(projectRoot: string): DddrcConfig {
  const filePath = path.join(projectRoot, '.dddrc');
  if (!fs.existsSync(filePath)) {
    throw new DddrcError(
      `.dddrc not found in ${projectRoot}. Run "nestjs-hexagonal-ddd init" first or create the file.`,
    );
  }
  let raw: unknown;
  try {
    raw = fs.readJSONSync(filePath);
  } catch {
    throw new DddrcError(`.dddrc is not valid JSON: ${filePath}`);
  }
  const config = raw as Partial<DddrcConfig>;
  if (!config.layers || typeof config.layers !== 'object') throw new DddrcError('.dddrc: "layers" is missing or not an object');
  for (const layer of LAYER_NAMES) {
    if (typeof config.layers[layer] !== 'string') {
      throw new DddrcError(`.dddrc: "layers.${layer}" must be a string`);
    }
  }
  if (!config.importRules || typeof config.importRules !== 'object') {
    throw new DddrcError('.dddrc: "importRules" is missing or not an object');
  }
  for (const layer of LAYER_NAMES) {
    if (!Array.isArray(config.importRules[layer])) {
      throw new DddrcError(`.dddrc: "importRules.${layer}" must be an array`);
    }
  }
  if (config.orm !== 'typeorm' && config.orm !== 'prisma') {
    throw new DddrcError(`.dddrc: "orm" must be "typeorm" or "prisma", got "${String(config.orm)}"`);
  }
  return {
    layers: config.layers as Record<LayerName, string>,
    importRules: config.importRules as Record<LayerName, LayerName[]>,
    orm: config.orm,
    cqrs: config.cqrs ?? false,
  };
}

export function writeDddrc(projectRoot: string, config: DddrcConfig): void {
  fs.outputJSONSync(path.join(projectRoot, '.dddrc'), config, { spaces: 2 });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest src/config/dddrc.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/config/dddrc.ts src/config/dddrc.spec.ts
git commit -m "feat: add .dddrc loading, validation, and defaults

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 4: Generation model + config-file builder

**Files:**
- Create: `src/generators/model/field.ts`, `src/generators/model/module-model.ts`, `src/generators/model/from-config.ts`, `src/generators/model/from-config.spec.ts`

**Interfaces:**
- Consumes: none (pure)
- Produces: `FieldModel`, `FieldType`, `FieldValidation`, `RelationModel`, `RelationType`, `ValueObjectModel`, `DomainModuleModel`, `UseCaseModel` (types in Shared interfaces); `buildDomainModuleFromConfig(config: DomainConfigInput, name: string, defaults: { orm; cqrs; crud }): DomainModuleModel`

```ts
// from-config.ts — input shape (matches requirements 4.2 product-config.json)
export interface DomainConfigField {
  name: string; type?: FieldType; required?: boolean;
  values?: string[]; valueObject?: string;
  min?: number; max?: number; pattern?: string;
}
export interface DomainConfigInput {
  fields?: DomainConfigField[];
  relations?: Array<{ name: string; type: RelationType; target: string; fields?: DomainConfigField[] }>;
  events?: string[];
  // string → shared VO reference (Money, Email); object → module VO to generate
  valueObjects?: Array<string | { name: string; fields: DomainConfigField[] }>;
  crud?: boolean;
}
```

- [ ] **Step 1: Write failing tests**

`src/generators/model/from-config.spec.ts`:
```ts
import { buildDomainModuleFromConfig } from './from-config';

describe('buildDomainModuleFromConfig', () => {
  it('builds a full model from the spec example config', () => {
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'number', min: 0 },
          { name: 'category', type: 'enum', values: ['electronics', 'clothing', 'food'] },
        ],
        relations: [],
        events: ['ProductCreated', 'ProductUpdated'],
        valueObjects: ['Money'],
        crud: true,
      },
      'product',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    expect(model.name).toBe('Product');
    expect(model.fields).toHaveLength(3);
    expect(model.fields[2].enumValues).toEqual(['electronics', 'clothing', 'food']);
    expect(model.events).toEqual(['ProductCreated', 'ProductUpdated']);
    expect(model.sharedValueObjects).toEqual(['Money']);
    expect(model.crud).toBe(true);
  });

  it('defaults type to string and required to false', () => {
    const model = buildDomainModuleFromConfig({ fields: [{ name: 'name' }] }, 'thing', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    expect(model.fields[0]).toMatchObject({ type: 'string', required: false });
  });

  it('treats object entries in valueObjects as module VOs', () => {
    const model = buildDomainModuleFromConfig(
      { valueObjects: [{ name: 'Address', fields: [{ name: 'street', type: 'string', required: true }] }] },
      'user',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    expect(model.valueObjects).toHaveLength(1);
    expect(model.valueObjects[0]).toMatchObject({ name: 'Address', fields: [{ name: 'street', type: 'string' }] });
  });

  it('throws on enum field without values', () => {
    expect(() =>
      buildDomainModuleFromConfig({ fields: [{ name: 'category', type: 'enum' }] }, 'product', {
        orm: 'typeorm', cqrs: false, crud: true,
      }),
    ).toThrow(/category.*values/);
  });

  it('throws when a value-object field references an unknown VO', () => {
    expect(() =>
      buildDomainModuleFromConfig({ fields: [{ name: 'price', type: 'value-object', valueObject: 'Bitcoin' }] }, 'product', {
        orm: 'typeorm', cqrs: false, crud: true,
      }),
    ).toThrow(/Bitcoin.*unknown value object/);
  });

  it('throws on unknown relation type', () => {
    expect(() =>
      buildDomainModuleFromConfig(
        { relations: [{ name: 'owner', type: 'one-to-zero', target: 'User' }] } as never,
        'product',
        { orm: 'typeorm', cqrs: false, crud: true },
      ),
    ).toThrow(/relation type/);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/generators/model/from-config.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement model files**

`src/generators/model/field.ts`:
```ts
export type FieldType = 'string' | 'number' | 'boolean' | 'Date' | 'enum' | 'value-object';
export type RelationType = 'one-to-one' | 'one-to-many' | 'many-to-many';
export interface FieldValidation { min?: number; max?: number; pattern?: string }
export interface FieldModel {
  name: string;
  type: FieldType;
  required: boolean;
  enumValues?: string[];
  valueObject?: string;
  validation?: FieldValidation;
}
export interface RelationModel {
  name: string;
  type: RelationType;
  target: string;
  fields?: FieldModel[]; // one-to-many: fields of the child entity (target = child class name)
}
export interface ValueObjectModel { name: string; fields: FieldModel[] }
```

`src/generators/model/module-model.ts`:
```ts
import { FieldModel, RelationModel, ValueObjectModel } from './field';

export interface DomainModuleModel {
  name: string;
  fields: FieldModel[];
  relations: RelationModel[];
  events: string[];
  valueObjects: ValueObjectModel[];
  sharedValueObjects: string[];
  crud: boolean;
  cqrs: boolean;
  orm: 'typeorm' | 'prisma';
}

export interface UseCaseModel {
  name: string;
  module: string;
  fields: FieldModel[];
  returnsData: boolean;
  eventName?: string;
  cqrs: boolean;
}
```

`src/generators/model/from-config.ts`:
```ts
import { pascalCase } from '../../utils/string.utils';
import { FieldModel, FieldType, RelationModel, RelationType, ValueObjectModel } from './field';
import { DomainModuleModel } from './module-model';

export interface DomainConfigField {
  name: string;
  type?: FieldType;
  required?: boolean;
  values?: string[];
  valueObject?: string;
  min?: number;
  max?: number;
  pattern?: string;
}

export interface DomainConfigInput {
  fields?: DomainConfigField[];
  relations?: Array<{ name: string; type: RelationType; target: string; fields?: DomainConfigField[] }>;
  events?: string[];
  valueObjects?: Array<string | { name: string; fields: DomainConfigField[] }>;
  crud?: boolean;
}

const FIELD_TYPES: FieldType[] = ['string', 'number', 'boolean', 'Date', 'enum', 'value-object'];
const RELATION_TYPES: RelationType[] = ['one-to-one', 'one-to-many', 'many-to-many'];
const SHARED_VOS = ['Money', 'Email'];

function toFieldModel(f: DomainConfigField, knownVOs: string[]): FieldModel {
  const type: FieldType = f.type ?? 'string';
  if (!FIELD_TYPES.includes(type)) throw new Error(`Field "${f.name}": unknown type "${String(f.type)}"`);
  if (type === 'enum' && (!f.values || f.values.length === 0)) {
    throw new Error(`Field "${f.name}": enum fields require a non-empty "values" array`);
  }
  if (type === 'value-object') {
    if (!f.valueObject) throw new Error(`Field "${f.name}": value-object fields require "valueObject"`);
    if (!knownVOs.includes(f.valueObject)) {
      throw new Error(
        `Field "${f.name}": unknown value object "${f.valueObject}". Known: ${knownVOs.join(', ') || 'none'}`,
      );
    }
  }
  return {
    name: f.name,
    type,
    required: f.required ?? false,
    enumValues: f.values,
    valueObject: f.valueObject,
    validation: f.min !== undefined || f.max !== undefined || f.pattern !== undefined
      ? { min: f.min, max: f.max, pattern: f.pattern }
      : undefined,
  };
}

export function buildDomainModuleFromConfig(
  config: DomainConfigInput,
  name: string,
  defaults: { orm: 'typeorm' | 'prisma'; cqrs: boolean; crud: boolean },
): DomainModuleModel {
  const moduleVOs: ValueObjectModel[] = [];
  for (const entry of config.valueObjects ?? []) {
    if (typeof entry === 'string') continue;
    moduleVOs.push({
      name: pascalCase(entry.name),
      fields: (entry.fields ?? []).map((f) => toFieldModel(f, SHARED_VOS)),
    });
  }
  const knownVOs = [...SHARED_VOS, ...moduleVOs.map((v) => v.name)];
  const fields = (config.fields ?? []).map((f) => toFieldModel(f, knownVOs));
  const relations: RelationModel[] = [];
  for (const r of config.relations ?? []) {
    if (!RELATION_TYPES.includes(r.type)) {
      throw new Error(`Relation "${r.name}": unknown relation type "${String(r.type)}"`);
    }
    relations.push({
      name: r.name,
      type: r.type,
      target: pascalCase(r.target),
      fields: r.type === 'one-to-many' ? (r.fields ?? []).map((f) => toFieldModel(f, knownVOs)) : undefined,
    });
  }
  return {
    name: pascalCase(name),
    fields,
    relations,
    events: config.events ?? [],
    valueObjects: moduleVOs,
    sharedValueObjects: (config.valueObjects ?? []).filter((v): v is string => typeof v === 'string'),
    crud: config.crud ?? defaults.crud,
    cqrs: defaults.cqrs,
    orm: defaults.orm,
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest src/generators/model/from-config.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/generators/model/
git commit -m "feat: add generation model types and config-file builder

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 5: init command — project scaffolding

**Files:**
- Create: `src/generators/project.generator.ts`, `src/commands/init.command.ts`, `src/templates/init/*` (full list in Step 3), `src/generators/project.generator.spec.ts`
- Modify: `src/cli.ts` (register init command)

**Interfaces:**
- Consumes: `renderTemplate` (Task 2), `writeDddrc`/`defaultDddrc` (Task 3)
- Produces: `generateProject(targetDir: string, opts: ProjectOptions): Promise<void>` where `ProjectOptions = { projectName; orm: 'typeorm' | 'prisma'; cqrs: boolean; git: boolean; install: boolean; force: boolean; runner?: CommandRunner }` and `CommandRunner = { run(cmd: string, args: string[], cwd: string): Promise<void> }` (defaults to a `child_process.spawn` wrapper; tests inject a stub)

**Generated scaffold contract** (later tasks rely on these exact paths): `package.json`, `.dddrc`, `src/main.ts`, `src/app.module.ts` (class `AppModule` with `imports` and `controllers` array properties), `src/domain/shared/{aggregate-root,entity,domain-event,domain-exception,value-object}.ts`, `src/domain/shared/value-object/{money,email}.vo.ts`, `src/entrypoints/http/health/{health.controller.ts,health.controller.spec.ts}`; Prisma adds `prisma/schema.prisma`, `src/infrastructure/prisma/{prisma.service.ts,prisma.module.ts}`; TypeORM adds TypeORM deps + `TypeOrmModule.forRoot` in `app.module.ts`.

- [ ] **Step 1: Write failing tests**

`src/generators/project.generator.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { generateProject } from './project.generator';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-init-'));
}

describe('generateProject', () => {
  it('scaffolds a typeorm project with the spec structure', async () => {
    const dir = tmpRoot();
    await generateProject(path.join(dir, 'my-app'), {
      projectName: 'my-app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
    });
    expect(fs.existsSync(path.join(dir, 'my-app/.dddrc'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'my-app/src/domain/shared/aggregate-root.ts'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'my-app/src/entrypoints/http/health/health.controller.spec.ts'))).toBe(true);
    const pkg = fs.readJSONSync(path.join(dir, 'my-app/package.json'));
    expect(pkg.dependencies['@nestjs/typeorm']).toBeDefined();
    expect(pkg.dependencies['@nestjs/cqrs']).toBeUndefined();
    const dddrc = fs.readJSONSync(path.join(dir, 'my-app/.dddrc'));
    expect(dddrc.orm).toBe('typeorm');
    expect(dddrc.importRules.domain).toEqual(['domain', 'application']);
  });

  it('scaffolds prisma with cqrs dependencies', async () => {
    const dir = tmpRoot();
    await generateProject(path.join(dir, 'prisma-app'), {
      projectName: 'prisma-app', orm: 'prisma', cqrs: true, git: false, install: false, force: false,
    });
    const pkg = fs.readJSONSync(path.join(dir, 'prisma-app/package.json'));
    expect(pkg.dependencies['@prisma/client']).toBeDefined();
    expect(pkg.dependencies['@nestjs/cqrs']).toBeDefined();
    expect(fs.existsSync(path.join(dir, 'prisma-app/prisma/schema.prisma'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'prisma-app/src/infrastructure/prisma/prisma.service.ts'))).toBe(true);
  });

  it('rejects an invalid project name', async () => {
    await expect(
      generateProject(path.join(tmpRoot(), 'Bad Name'), {
        projectName: 'Bad Name', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
      }),
    ).rejects.toThrow(/invalid project name/i);
  });

  it('rejects an existing non-empty target without force', async () => {
    const dir = tmpRoot();
    const target = path.join(dir, 'app');
    fs.outputFileSync(path.join(target, 'existing.txt'), 'x');
    await expect(
      generateProject(target, { projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false }),
    ).rejects.toThrow(/already exists/);
  });

  it('runs install and git init via injected runner', async () => {
    const dir = tmpRoot();
    const runs: string[] = [];
    await generateProject(path.join(dir, 'app'), {
      projectName: 'app', orm: 'typeorm', cqrs: false, git: true, install: true, force: false,
      runner: { run: async (cmd, args) => { runs.push(`${cmd} ${args.join(' ')}`); } },
    });
    expect(runs).toContain('npm install');
    expect(runs).toContain('git init');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/generators/project.generator.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement scaffold templates + generator**

`src/templates/init/package.json.hbs`:
```hbs
{
  "name": "{{projectName}}",
  "version": "0.0.1",
  "description": "{{projectName}} generated by nestjs-hexagonal-ddd",
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "start": "node dist/main.js",
    "test": "jest"
  },
  "dependencies": {
    "@nestjs/common": "^10.3.0",
    "@nestjs/core": "^10.3.0",
    "@nestjs/platform-express": "^10.3.0",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.14.0",
    "reflect-metadata": "^0.2.1",
    "rxjs": "^7.8.0"
{{#if (eq orm 'typeorm')}},
    "@nestjs/typeorm": "^10.0.2",
    "typeorm": "^0.3.20"
{{else}},
    "@prisma/client": "^5.10.0"
{{/if}}{{#if cqrs}},
    "@nestjs/cqrs": "^10.2.7"
{{/if}}
  },
  "devDependencies": {
    "@nestjs/testing": "^10.3.0",
    "@types/express": "^4.17.21",
    "@types/jest": "^29.5.12",
    "@types/node": "^20.11.0",
    "jest": "^29.7.0",
    "ts-jest": "^29.1.2",
    "typescript": "^5.4.0"
{{#if (eq orm 'prisma')}},
    "prisma": "^5.10.0"
{{/if}}
  }
}
```

`src/templates/init/.dddrc.hbs`:
```hbs
{
  "layers": {
    "domain": "src/domain",
    "application": "src/application",
    "infrastructure": "src/infrastructure",
    "entrypoints": "src/entrypoints"
  },
  "importRules": {
    "domain": ["domain", "application"],
    "application": ["domain", "application", "infrastructure"],
    "infrastructure": ["domain", "application", "infrastructure"],
    "entrypoints": ["application", "infrastructure"]
  },
  "orm": "{{orm}}",
  "cqrs": {{cqrs}}
}
```

`src/templates/init/app.module.ts.hbs`:
```hbs
import { Module } from '@nestjs/common';
import { HealthController } from './entrypoints/http/health/health.controller';
{{#if (eq orm 'typeorm')}}import { TypeOrmModule } from '@nestjs/typeorm';
{{else}}import { PrismaModule } from './infrastructure/prisma/prisma.module';
{{/if}}
{{#if cqrs}}import { CqrsModule } from '@nestjs/cqrs';
{{/if}}

@Module({
  imports: [
{{#if (eq orm 'typeorm')}}    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: 'dev.sqlite',
      autoLoadEntities: true,
      synchronize: true,
    }),
{{else}}    PrismaModule,
{{/if}}
{{#if cqrs}}    CqrsModule,
{{/if}}
  ],
  controllers: [HealthController],
})
export class AppModule {}
```

`src/templates/init/main.ts.hbs`:
```hbs
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(3000);
}
void bootstrap();
```

`src/templates/init/tsconfig.json.hbs`:
```hbs
{
  "compilerOptions": {
    "module": "commonjs",
    "target": "ES2021",
    "moduleResolution": "node",
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "esModuleInterop": true,
    "sourceMap": true,
    "outDir": "./dist",
    "strict": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "baseUrl": "./"
  },
  "include": ["src/**/*", "test/**/*"]
}
```

`src/templates/init/shared/aggregate-root.ts.hbs`:
```hbs
import { randomUUID } from 'crypto';
import { DomainEvent } from './domain-event';

export abstract class AggregateRoot {
  public readonly id: string;
  private events: DomainEvent[] = [];

  protected constructor(id?: string) {
    this.id = id ?? randomUUID();
  }

  public addEvent(event: DomainEvent): void {
    this.events.push(event);
  }

  public pullEvents(): DomainEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }
}
```

`src/templates/init/shared/entity.ts.hbs`:
```hbs
import { randomUUID } from 'crypto';

export abstract class Entity {
  public readonly id: string;

  protected constructor(id?: string) {
    this.id = id ?? randomUUID();
  }

  public equals(other: Entity): boolean {
    return this.id === other.id;
  }
}
```

`src/templates/init/shared/domain-event.ts.hbs`:
```hbs
export abstract class DomainEvent {
  public abstract readonly name: string;
  public readonly occurredAt: Date = new Date();
}
```

`src/templates/init/shared/domain-exception.ts.hbs`:
```hbs
export class DomainException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainException';
  }
}
```

`src/templates/init/shared/value-object.ts.hbs`:
```hbs
export abstract class ValueObject {
  public equals(other: ValueObject): boolean {
    return JSON.stringify(this) === JSON.stringify(other);
  }

  public toString(): string {
    return JSON.stringify(this);
  }
}
```

`src/templates/init/shared/value-object/money.vo.ts.hbs`:
```hbs
import { ValueObject } from '../value-object';
import { DomainException } from '../domain-exception';

export class Money extends ValueObject {
  private constructor(
    public readonly amount: number,
    public readonly currency: string,
  ) {
    super();
  }

  public static of(amount: number, currency: string): Money {
    if (Number.isNaN(amount)) throw new DomainException('Money amount must be a number');
    if (!currency) throw new DomainException('Money currency is required');
    return new Money(amount, currency);
  }
}
```

`src/templates/init/shared/value-object/email.vo.ts.hbs`:
```hbs
import { ValueObject } from '../value-object';
import { DomainException } from '../domain-exception';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class Email extends ValueObject {
  private constructor(public readonly value: string) {
    super();
  }

  public static of(value: string): Email {
    if (!EMAIL_PATTERN.test(value)) throw new DomainException(`Invalid email address: ${value}`);
    return new Email(value);
  }
}
```

`src/templates/init/health/health.controller.ts.hbs`:
```hbs
import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  health(): { status: string } {
    return { status: 'ok' };
  }
}
```

`src/templates/init/health/health.controller.spec.ts.hbs`:
```hbs
import { Test } from '@nestjs/testing';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns ok', async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [HealthController] }).compile();
    const controller = moduleRef.get(HealthController);
    expect(controller.health()).toEqual({ status: 'ok' });
  });
});
```

`src/templates/init/prisma/prisma.service.ts.hbs`:
```hbs
import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }
}
```

`src/templates/init/prisma/prisma.module.ts.hbs`:
```hbs
import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

`src/templates/init/prisma/schema.prisma.hbs`:
```hbs
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite"
  url      = "file:./dev.db"
}
```

`src/templates/init/.gitignore.hbs`:
```hbs
node_modules/
dist/
coverage/
*.log
dev.sqlite
prisma/dev.db
```

`src/templates/init/jest.config.js.hbs`:
```hbs
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  collectCoverageFrom: ['src/**/*.(t|j)s'],
  testEnvironment: 'node',
};
```

`src/generators/project.generator.ts`:
```ts
import fs from 'fs-extra';
import path from 'path';
import { spawn } from 'child_process';
import { defaultDddrc, writeDddrc } from '../config/dddrc';
import { renderTemplate } from './render';

const PROJECT_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

export interface ProjectOptions {
  projectName: string;
  orm: 'typeorm' | 'prisma';
  cqrs: boolean;
  git: boolean;
  install: boolean;
  force: boolean;
  runner?: CommandRunner;
}

export interface CommandRunner {
  run(cmd: string, args: string[], cwd: string): Promise<void>;
}

function defaultRunner(): CommandRunner {
  return {
    run(cmd, args, cwd) {
      return new Promise<void>((resolve, reject) => {
        const child = spawn(cmd, args, { cwd, stdio: 'inherit' });
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`"${cmd} ${args.join(' ')}" exited with code ${code}`))));
        child.on('error', reject);
      });
    },
  };
}

const INIT_FILES: Array<[string, string]> = [
  ['package.json.hbs', 'package.json'],
  ['.dddrc.hbs', '.dddrc'],
  ['tsconfig.json.hbs', 'tsconfig.json'],
  ['app.module.ts.hbs', 'src/app.module.ts'],
  ['main.ts.hbs', 'src/main.ts'],
  ['shared/aggregate-root.ts.hbs', 'src/domain/shared/aggregate-root.ts'],
  ['shared/entity.ts.hbs', 'src/domain/shared/entity.ts'],
  ['shared/domain-event.ts.hbs', 'src/domain/shared/domain-event.ts'],
  ['shared/domain-exception.ts.hbs', 'src/domain/shared/domain-exception.ts'],
  ['shared/value-object.ts.hbs', 'src/domain/shared/value-object.ts'],
  ['shared/value-object/money.vo.ts.hbs', 'src/domain/shared/value-object/money.vo.ts'],
  ['shared/value-object/email.vo.ts.hbs', 'src/domain/shared/value-object/email.vo.ts'],
  ['health/health.controller.ts.hbs', 'src/entrypoints/http/health/health.controller.ts'],
  ['health/health.controller.spec.ts.hbs', 'src/entrypoints/http/health/health.controller.spec.ts'],
  ['.gitignore.hbs', '.gitignore'],
  ['jest.config.js.hbs', 'jest.config.js'],
  ['prisma/schema.prisma.hbs', 'prisma/schema.prisma'],
  ['prisma/prisma.service.ts.hbs', 'src/infrastructure/prisma/prisma.service.ts'],
  ['prisma/prisma.module.ts.hbs', 'src/infrastructure/prisma/prisma.module.ts'],
];

export async function generateProject(targetDir: string, opts: ProjectOptions): Promise<void> {
  if (!PROJECT_NAME_PATTERN.test(opts.projectName)) {
    throw new Error(
      `Invalid project name "${opts.projectName}". Use lowercase letters, digits, dots, dashes, underscores (npm rules).`,
    );
  }
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0 && !opts.force) {
    throw new Error(`Target directory ${targetDir} already exists and is not empty. Use --force to overwrite.`);
  }
  const data = { projectName: opts.projectName, orm: opts.orm, cqrs: opts.cqrs };
  const initDir = path.resolve(__dirname, '../templates/init');
  for (const [tpl, dest] of INIT_FILES) {
    if (opts.orm === 'typeorm' && tpl.startsWith('prisma/')) continue;
    const content = renderTemplate(`init/${tpl}`, data, { templateDir: initDir });
    fs.outputFileSync(path.join(targetDir, dest), content);
  }
  writeDddrc(targetDir, defaultDddrc(opts.orm, opts.cqrs));
  const runner = opts.runner ?? defaultRunner();
  if (opts.install) await runner.run('npm', ['install'], targetDir);
  if (opts.git) {
    await runner.run('git', ['init'], targetDir);
    try {
      await runner.run('git', ['add', '-A'], targetDir);
      await runner.run('git', ['commit', '-m', 'chore: initial scaffold'], targetDir);
    } catch {
      console.warn('Warning: could not create the initial git commit (git identity not configured?). Continuing.');
    }
  }
}
```

`src/commands/init.command.ts`:
```ts
import { Command } from 'commander';
import path from 'path';
import { generateProject } from '../generators/project.generator';

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .argument('<project-name>', 'name of the new project')
    .option('--orm <type>', 'ORM to use: typeorm or prisma', 'typeorm')
    .option('--git', 'initialize a git repository', false)
    .option('--install', 'run npm install after scaffolding', false)
    .option('--cqrs', 'use @nestjs/cqrs dispatch', false)
    .option('--force', 'overwrite an existing directory', false)
    .action(async (projectName: string, opts: { orm: string; git: boolean; install: boolean; cqrs: boolean; force: boolean }) => {
      if (opts.orm !== 'typeorm' && opts.orm !== 'prisma') {
        throw new Error(`--orm must be "typeorm" or "prisma", got "${opts.orm}"`);
      }
      await generateProject(path.resolve(projectName), {
        projectName,
        orm: opts.orm,
        cqrs: opts.cqrs,
        git: opts.git,
        install: opts.install,
        force: opts.force,
      });
      console.log(`Project ${projectName} created successfully.`);
    });
}
```

- [ ] **Step 4: Register the command in cli.ts**

Add to `src/cli.ts`:
```ts
import { registerInitCommand } from './commands/init.command';
// inside buildProgram(), after the .option() chain:
registerInitCommand(program);
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest src/generators/project.generator.spec.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/generators/project.generator.ts src/generators/project.generator.spec.ts src/commands/init.command.ts src/cli.ts src/templates/init/
git commit -m "feat: add init command scaffolding projects for both ORMs

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 6: generate domain — thin vertical slice (TypeORM, plain DI)

**Files:**
- Create: `src/drivers/orm/orm-driver.ts`, `src/drivers/orm/typeorm/typeorm.driver.ts`, `src/drivers/orm/typeorm/templates/{repository-impl,mapper,module}.hbs`, `src/templates/{entity,repository-port,command,handler,controller,dto}.hbs`, `src/generators/domain.generator.ts`, `src/generators/module-registrar.ts`, `src/commands/generate.command.ts`, `test/integration/domain-generator.spec.ts`
- Modify: `src/cli.ts` (register generate command)

**Interfaces:**
- Consumes: model types (Task 4), `renderTemplate` (Task 2), `writeFile`/`listConflicts` (Task 2), `loadDddrc` (Task 3)
- Produces: `OrmDriver`, `getOrmDriver`, `generateDomainModule`, `voFieldsFor`, `registerNestModule` (signatures in Shared interfaces)

**Conventions locked in this task** (later tasks extend these exact templates):
- Render data per file: `{ name, kebabName, kebabPlural, SCREAMING_NAME, fields, relations, events, valueObjects, crud, cqrs, orm }`.
- All cross-layer imports use the fixed prefix `../../../<layer>/...` (every generated file is 4 path segments under project root).
- `crud: false` (`--no-crud`) → domain + infrastructure files only. `crud: true` → adds application (command/handler) + entrypoints (controller/dto); in THIS task only the create slice is generated (update/delete/get/list come in Task 7).
- DTOs and commands carry VO fields flattened as `<field>_<voField>` primitives (e.g. `price_amount: number`, `price_currency: string`); handlers assemble the VO (e.g. `new Money(command.price_amount, command.price_currency)`).

- [ ] **Step 1: Write the failing integration test**

`test/integration/domain-generator.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Project } from 'ts-morph';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-domain-'));
}

async function scaffold(): Promise<string> {
  const dir = tmpRoot();
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  return path.join(dir, 'app');
}

// ts-morph getDiagnostics() on an in-memory file = syntax diagnostics only,
// so unresolved @nestjs imports do not fail this check.
function assertParses(files: Array<{ path: string; content: string }>): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true, useInMemoryFileSystem: true });
  for (const f of files) {
    const sf = project.createSourceFile(path.basename(f.path), f.content);
    const errors = sf.getDiagnostics();
    expect(errors.map((d) => d.getMessageText().toString())).toEqual([]);
  }
}

describe('generateDomainModule (typeorm, DI)', () => {
  it('generates the create slice with crud enabled and registers the module', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig(
      { fields: [{ name: 'title', type: 'string', required: true }], crud: true },
      'post',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    const files = generateDomainModule(root, model);
    const relative = files.map((f) => path.relative(root, f.path)).sort();
    expect(relative).toEqual([
      path.join('src/application/post/command/create-post.command.ts'),
      path.join('src/application/post/handler/create-post.handler.ts'),
      path.join('src/domain/post/entity/post.entity.ts'),
      path.join('src/domain/post/repository/post.repository.port.ts'),
      path.join('src/entrypoints/http/post/create-post.dto.ts'),
      path.join('src/entrypoints/http/post/post-response.dto.ts'),
      path.join('src/entrypoints/http/post/post.controller.ts'),
      path.join('src/infrastructure/post/config/post.module.ts'),
      path.join('src/infrastructure/post/repository/post.mapper.ts'),
      path.join('src/infrastructure/post/repository/post.repository.ts'),
    ]);

    for (const f of files) expect(fs.existsSync(f.path)).toBe(true);
    assertParses(files);

    // Domain purity: no @nestjs imports in domain layer
    const entity = fs.readFileSync(path.join(root, 'src/domain/post/entity/post.entity.ts'), 'utf-8');
    expect(entity).not.toContain('@nestjs');

    // Port token + interface generated
    const port = fs.readFileSync(path.join(root, 'src/domain/post/repository/post.repository.port.ts'), 'utf-8');
    expect(port).toContain('POST_REPOSITORY_PORT');
    expect(port).toContain('save(entity: Post): Promise<void>');

    // Module registered in app.module.ts
    const appModule = fs.readFileSync(path.join(root, 'src/app.module.ts'), 'utf-8');
    expect(appModule).toContain('PostModule');
  });

  it('generates only domain + infrastructure with crud disabled', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ crud: false }, 'post', {
      orm: 'typeorm', cqrs: false, crud: false,
    });
    const files = generateDomainModule(root, model);
    const relative = files.map((f) => path.relative(root, f.path)).sort();
    expect(relative).toEqual([
      path.join('src/domain/post/entity/post.entity.ts'),
      path.join('src/domain/post/repository/post.repository.port.ts'),
      path.join('src/infrastructure/post/config/post.module.ts'),
      path.join('src/infrastructure/post/repository/post.mapper.ts'),
      path.join('src/infrastructure/post/repository/post.repository.ts'),
    ]);
  });

  it('aborts before writing when files conflict and force is false', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ crud: true }, 'post', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    generateDomainModule(root, model);
    expect(() => generateDomainModule(root, model)).toThrow(/already exist/);
    // Nothing was partially overwritten
    expect(fs.existsSync(path.join(root, 'src/domain/post/entity/post.entity.ts'))).toBe(true);
  });

  it('honors dry-run: returns files without writing', async () => {
    const root = await scaffold();
    const model = buildDomainModuleFromConfig({ crud: true }, 'post', {
      orm: 'typeorm', cqrs: false, crud: true,
    });
    const files = generateDomainModule(root, model, { dryRun: true });
    expect(files.length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(root, 'src/domain/post/entity/post.entity.ts'))).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/integration/domain-generator.spec.ts`
Expected: FAIL — "Cannot find module '../../src/generators/domain.generator'"

- [ ] **Step 3: Implement ORM driver interface + TypeORM driver**

`src/drivers/orm/orm-driver.ts`:
```ts
import { DomainModuleModel } from '../../generators/model/module-model';

export interface OrmDriver {
  name: 'typeorm' | 'prisma';
  templates: { repositoryImpl: string; mapper: string; module: string };
  mergeSchema?(projectRoot: string, model: DomainModuleModel): void;
}

export function getOrmDriver(name: 'typeorm' | 'prisma'): OrmDriver {
  if (name === 'typeorm') return require('./typeorm/typeorm.driver').typeormDriver;
  return require('./prisma/prisma.driver').prismaDriver;
}
```

`src/drivers/orm/typeorm/typeorm.driver.ts`:
```ts
import { OrmDriver } from '../orm-driver';

export const typeormDriver: OrmDriver = {
  name: 'typeorm',
  templates: {
    repositoryImpl: 'drivers/orm/typeorm/repository-impl',
    mapper: 'drivers/orm/typeorm/mapper',
    module: 'drivers/orm/typeorm/module',
  },
};
```

- [ ] **Step 4: Implement templates**

`src/templates/entity.hbs` (field `tsType` is precomputed by the generator and passed in the render data):
```hbs
{{> imports imports=this.imports}}
export class {{name}} extends AggregateRoot {
  private constructor(
{{#each fields}}
    private {{name}}: {{tsType}},
{{/each}}
    id?: string,
  ) {
    super(id);
  }

  public static create(params: {
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
  }): {{name}} {
    const entity = new {{name}}(
{{#each fields}}
      params.{{name}},
{{/each}}
    );
    entity.validate();
    return entity;
  }

  public static hydrate(params: { id: string;
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
  }): {{name}} {
    const entity = new {{name}}(
{{#each fields}}
      params.{{name}},
{{/each}}
      params.id,
    );
    entity.validate();
    return entity;
  }

  public update(params: Partial<{
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
  }>): void {
{{#each fields}}
    if (params.{{name}} !== undefined) {
      this.{{name}} = params.{{name}};
    }
{{/each}}
    this.validate();
  }

  public validate(): void {
{{#each fields}}
{{#if required}}
    if (this.{{name}} === undefined || this.{{name}} === null) {
      throw new DomainException('{{name}} is required');
    }
{{/if}}
{{/each}}
  }

{{#each fields}}
  public get {{name}}(): {{tsType}} {
    return this.{{name}};
  }
{{/each}}
}
```

`src/templates/repository-port.hbs`:
```hbs
import { {{name}} } from '../entity/{{kebabName}}.entity';

export const {{SCREAMING_NAME}}_REPOSITORY_PORT = Symbol('{{SCREAMING_NAME}}_REPOSITORY_PORT');

export interface {{name}}RepositoryPort {
  save(entity: {{name}}): Promise<void>;
  findById(id: string): Promise<{{name}} | null>;
  findAll(): Promise<{{name}}[]>;
  delete(id: string): Promise<void>;
}
```

`src/templates/command.hbs`:
```hbs
{{> imports imports=this.imports}}
export class {{className}} {
  constructor(
{{#each params}}
    public readonly {{name}}: {{type}},
{{/each}}
  ) {}
}
```

`src/templates/handler.hbs` (mode `create` only in this task; other modes added in Task 7):
```hbs
{{> imports imports=this.imports}}
@Injectable()
export class {{className}} {
  constructor(
    @Inject({{portToken}})
    private readonly repository: {{portInterface}},
  ) {}

  public async execute(command: {{commandName}}): Promise<{{returnType}}> {
    const entity = {{entityName}}.create({
{{#each createArgs}}
      {{name}}: {{value}},
{{/each}}
    });
{{#if eventName}}
    entity.addEvent(new {{eventName}}({ id: entity.id{{#each eventPayload}}, {{this}}{{/each}} }));
{{/if}}
    await this.repository.save(entity);
    return entity;
  }
}
```

`src/templates/controller.hbs` (create route only in this task):
```hbs
{{> imports imports=this.imports}}
@Controller('{{kebabPlural}}')
export class {{className}} {
  constructor(
    private readonly createHandler: {{createHandlerName}},
  ) {}

  @Post()
  public async create(@Body() dto: {{createDtoName}}): Promise<{{responseDtoName}}> {
    const entity = await this.createHandler.execute(new {{createCommandName}}(
{{#each dtoToCommandArgs}}
      {{this}},
{{/each}}
    ));
    return {{responseDtoName}}.from(entity);
  }
}
```

`src/templates/dto.hbs`:
```hbs
{{> imports imports=this.imports}}
export class {{className}} {
{{#each properties}}
  {{decorators}}
  {{name}}: {{type}};
{{/each}}
}
```

`src/templates/response-dto.hbs`:
```hbs
{{> imports imports=this.imports}}
export class {{className}} {
  public id!: string;
{{#each properties}}
  public {{name}}!: {{type}};
{{/each}}

  public static from(entity: {{entityName}}): {{className}} {
    const dto = new {{className}}();
    dto.id = entity.id;
{{#each fromArgs}}
    dto.{{name}} = {{value}};
{{/each}}
    return dto;
  }
}
```

`src/drivers/orm/typeorm/templates/repository-impl.hbs`:
```hbs
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Column, Entity, PrimaryColumn, Repository } from 'typeorm';
import { {{name}} } from '../../../../domain/{{kebabName}}/entity/{{kebabName}}.entity';
import { {{name}}RepositoryPort } from '../../../../domain/{{kebabName}}/repository/{{kebabName}}.repository.port';
import { {{name}}Mapper } from './{{kebabName}}.mapper';

@Entity('{{snakePlural}}')
export class {{name}}Persistence {
  @PrimaryColumn()
  id!: string;

{{#each columns}}
  @Column({ type: '{{columnType}}' })
  {{name}}!: {{tsType}};
{{/each}}
}

@Injectable()
export class {{name}}Repository implements {{name}}RepositoryPort {
  constructor(
    @InjectRepository({{name}}Persistence)
    private readonly repo: Repository<{{name}}Persistence>,
    private readonly mapper: {{name}}Mapper,
  ) {}

  public async save(entity: {{name}}): Promise<void> {
    await this.repo.save(this.mapper.toPersistence(entity));
  }

  public async findById(id: string): Promise<{{name}} | null> {
    const row = await this.repo.findOne({ where: { id } });
    return row ? this.mapper.toDomain(row) : null;
  }

  public async findAll(): Promise<{{name}}[]> {
    const rows = await this.repo.find();
    return rows.map((row) => this.mapper.toDomain(row));
  }

  public async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}
```

`src/drivers/orm/typeorm/templates/mapper.hbs`:
```hbs
import { {{name}} } from '../../../../domain/{{kebabName}}/entity/{{kebabName}}.entity';
{{#each voImports}}import { {{vo}} } from '{{path}}';
{{/each}}
import { {{name}}Persistence } from './{{kebabName}}.repository';

export class {{name}}Mapper {
  public toDomain(p: {{name}}Persistence): {{name}} {
    return {{name}}.hydrate({
      id: p.id,
{{#each domainArgs}}
      {{name}}: {{value}},
{{/each}}
    });
  }

  public toPersistence(entity: {{name}}): {{name}}Persistence {
    const p = new {{name}}Persistence();
    p.id = entity.id;
{{#each persistenceArgs}}
    p.{{name}} = {{value}};
{{/each}}
    return p;
  }
}
```

`src/drivers/orm/typeorm/templates/module.hbs`:
```hbs
{{> imports imports=this.imports}}
@Module({
  imports: [TypeOrmModule.forFeature([{{name}}Persistence])],
  providers: [
    {{name}}Mapper,
    {{name}}Repository,
    { provide: {{SCREAMING_NAME}}_REPOSITORY_PORT, useClass: {{name}}Repository },
{{#each handlerNames}}
    {{this}},
{{/each}}
  ],
})
export class {{name}}Module {}
```

- [ ] **Step 5: Implement domain.generator.ts and module-registrar.ts**

`src/generators/module-registrar.ts`:
```ts
import { ArrayLiteralExpression, ObjectLiteralExpression, Project, PropertyAssignment, SyntaxKind } from 'ts-morph';

export function registerNestModule(appModulePath: string, className: string, moduleSpecifier: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(appModulePath);
  sourceFile.addImportDeclaration({ moduleSpecifier, namedImports: [className] });
  const appModule = sourceFile.getClass('AppModule');
  if (!appModule) throw new Error(`Class AppModule not found in ${appModulePath}`);
  const decorator = appModule.getDecorator('Module');
  if (!decorator) throw new Error(`@Module decorator not found on AppModule in ${appModulePath}`);
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const importsProp = obj.getProperty('imports') as PropertyAssignment | undefined;
  if (!importsProp) {
    obj.addPropertyAssignment({ name: 'imports', initializer: `[${className}]` });
  } else {
    (importsProp.getInitializerOrThrow() as ArrayLiteralExpression).addElement(className);
  }
  sourceFile.saveSync();
}
```

`src/generators/domain.generator.ts` (complete):
```ts
import path from 'path';
import { loadDddrc } from '../config/dddrc';
import { kebabCase, pascalCase, pluralize, snakeCase } from '../utils/string.utils';
import { listConflicts, writeFile, WriteOptions } from '../utils/file.utils';
import { renderTemplate } from './render';
import { FieldModel } from './model/field';
import { DomainModuleModel } from './model/module-model';
import { getOrmDriver } from '../drivers/orm/orm-driver';
import { registerNestModule } from './module-registrar';

export interface GeneratedFile { path: string; content: string }

const SHARED_VO_FIELDS: Record<string, Array<{ name: string; type: 'string' | 'number' }>> = {
  Money: [
    { name: 'amount', type: 'number' },
    { name: 'currency', type: 'string' },
  ],
  Email: [{ name: 'value', type: 'string' }],
};

export function voFieldsFor(model: DomainModuleModel, voName: string): Array<{ name: string; type: 'string' | 'number' }> {
  if (SHARED_VO_FIELDS[voName]) return SHARED_VO_FIELDS[voName];
  const vo = model.valueObjects.find((v) => v.name === voName);
  if (!vo) throw new Error(`Unknown value object "${voName}"`);
  return vo.fields.map((f) => {
    if (f.type !== 'string' && f.type !== 'number') {
      throw new Error(`Value object "${voName}" fields must be string or number, got "${f.type}"`);
    }
    return { name: f.name, type: f.type === 'number' ? 'number' : 'string' };
  });
}

export function fieldTsType(field: FieldModel): string {
  switch (field.type) {
    case 'enum': return pascalCase(field.name);
    case 'value-object': return field.valueObject!;
    default: return field.type;
  }
}

export function enumUnionType(field: FieldModel): string {
  return field.enumValues!.map((v) => `'${v}'`).join(' | ');
}

function flattenedVoColumns(field: FieldModel, model: DomainModuleModel): Array<{ name: string; type: 'string' | 'number' }> {
  return voFieldsFor(model, field.valueObject!).map((vf) => ({ name: `${field.name}_${vf.name}`, type: vf.type }));
}

// Fields with precomputed TS types for template rendering
function renderFields(model: DomainModuleModel): Array<FieldModel & { tsType: string }> {
  return model.fields.map((f) => ({ ...f, tsType: fieldTsType(f) }));
}

function entityImports(model: DomainModuleModel): Array<{ statement: string }> {
  const imports: Array<{ statement: string }> = [
    { statement: `{ AggregateRoot } from '../shared/aggregate-root'` },
    { statement: `{ DomainException } from '../shared/domain-exception'` },
  ];
  for (const f of model.fields) {
    if (f.type === 'enum') {
      imports.push({ statement: `{ ${pascalCase(f.name)} } from '../enum/${kebabCase(f.name)}.enum'` });
    }
    if (f.type === 'value-object') {
      const voPath = SHARED_VO_FIELDS[f.valueObject!]
        ? `../../shared/value-object/${kebabCase(f.valueObject!)}.vo`
        : `../value-object/${kebabCase(f.valueObject!)}.vo`;
      imports.push({ statement: `{ ${f.valueObject} } from '${voPath}'` });
    }
  }
  return imports;
}

function persistenceColumns(model: DomainModuleModel): Array<{ name: string; tsType: string; columnType: string }> {
  const cols: Array<{ name: string; tsType: string; columnType: string }> = [];
  for (const f of model.fields) {
    if (f.type === 'value-object') {
      for (const sub of flattenedVoColumns(f, model)) {
        cols.push({ name: sub.name, tsType: sub.type, columnType: sub.type === 'number' ? 'decimal' : 'text' });
      }
    } else {
      cols.push({
        name: f.name,
        tsType: f.type === 'enum' ? enumUnionType(f) : f.type === 'Date' ? 'Date' : fieldTsType(f),
        columnType:
          f.type === 'number' ? 'decimal' : f.type === 'boolean' ? 'boolean' : f.type === 'Date' ? 'datetime' : 'text',
      });
    }
  }
  return cols;
}

function dtoDecorators(field: FieldModel): string[] {
  const decos: string[] = [];
  switch (field.type) {
    case 'string': decos.push('@IsString()'); break;
    case 'number': decos.push('@IsNumber()'); break;
    case 'boolean': decos.push('@IsBoolean()'); break;
    case 'Date': decos.push('@IsDateString()'); break;
    case 'enum': decos.push(`@IsIn([${field.enumValues!.map((v) => `'${v}'`).join(', ')}])`); break;
    case 'value-object': break; // handled via flattened subfields
  }
  if (field.required) decos.unshift('@IsNotEmpty()');
  else decos.unshift('@IsOptional()');
  if (field.validation?.min !== undefined) decos.push(`@Min(${field.validation.min})`);
  if (field.validation?.max !== undefined) decos.push(`@Max(${field.validation.max})`);
  if (field.validation?.pattern !== undefined) decos.push(`@Matches(${field.validation.pattern})`);
  return decos;
}

interface DtoProperty { decorators: string; name: string; type: string }

function dtoPropertiesFor(fields: Array<FieldModel & { tsType: string }>, model: DomainModuleModel, allOptional: boolean): DtoProperty[] {
  const props: DtoProperty[] = [];
  for (const f of fields) {
    const required = allOptional ? false : f.required;
    if (f.type === 'value-object') {
      for (const sub of flattenedVoColumns(f, model)) {
        const decos = sub.type === 'number'
          ? [required ? '@IsNotEmpty()' : '@IsOptional()', '@IsNumber()']
          : [required ? '@IsNotEmpty()' : '@IsOptional()', '@IsString()'];
        props.push({ decorators: decos.join('\n  '), name: sub.name, type: sub.type });
      }
    } else if (f.type === 'Date') {
      props.push({ decorators: dtoDecorators({ ...f, required }).join('\n  '), name: f.name, type: 'string' });
    } else {
      props.push({
        decorators: dtoDecorators({ ...f, required }).join('\n  '),
        name: f.name,
        type: f.type === 'enum' ? enumUnionType(f) : f.tsType,
      });
    }
  }
  return props;
}

function commandParams(fields: Array<FieldModel & { tsType: string }>, model: DomainModuleModel): Array<{ name: string; type: string }> {
  const params: Array<{ name: string; type: string }> = [];
  for (const f of fields) {
    if (f.type === 'value-object') {
      for (const sub of flattenedVoColumns(f, model)) params.push({ name: sub.name, type: sub.type });
    } else {
      params.push({ name: f.name, type: f.type === 'enum' ? 'string' : f.tsType });
    }
  }
  return params;
}

function handlerCreateArgs(fields: Array<FieldModel & { tsType: string }>, model: DomainModuleModel): Array<{ name: string; value: string }> {
  const args: Array<{ name: string; value: string }> = [];
  for (const f of fields) {
    if (f.type === 'value-object') {
      const subs = flattenedVoColumns(f, model);
      args.push({ name: f.name, value: `new ${f.valueObject}(${subs.map((s) => `command.${s.name}`).join(', ')})` });
    } else if (f.type === 'enum') {
      args.push({ name: f.name, value: `command.${f.name} as ${f.tsType}` });
    } else {
      args.push({ name: f.name, value: `command.${f.name}` });
    }
  }
  return args;
}

function dtoToCommandArgs(fields: Array<FieldModel & { tsType: string }>, model: DomainModuleModel): string[] {
  const args: string[] = [];
  for (const f of fields) {
    if (f.type === 'value-object') {
      for (const sub of flattenedVoColumns(f, model)) args.push(`dto.${sub.name}`);
    } else {
      args.push(`dto.${f.name}`);
    }
  }
  return args;
}

function responseProperties(fields: Array<FieldModel & { tsType: string }>, model: DomainModuleModel): { properties: DtoProperty[]; fromArgs: Array<{ name: string; value: string }> } {
  const properties: DtoProperty[] = [];
  const fromArgs: Array<{ name: string; value: string }> = [];
  for (const f of fields) {
    if (f.type === 'value-object') {
      const subs = flattenedVoColumns(f, model);
      properties.push({
        decorators: '',
        name: f.name,
        type: `{ ${subs.map((s) => `${s.name}: ${s.type}`).join('; ')} }`,
      });
      fromArgs.push({
        name: f.name,
        value: `{ ${subs.map((s) => `${s.name}: entity.${f.name}.${s.name}`).join(', ')} }`,
      });
    } else {
      properties.push({ decorators: '', name: f.name, type: f.type === 'enum' ? enumUnionType(f) : f.tsType });
      fromArgs.push({ name: f.name, value: `entity.${f.name}` });
    }
  }
  return { properties, fromArgs };
}

function domainEnumImportsFor(fileRelDir: string, model: DomainModuleModel): Array<{ statement: string }> {
  return model.fields
    .filter((f) => f.type === 'enum')
    .map((f) => ({
      statement: `{ ${pascalCase(f.name)} } from '${fileRelDir}/domain/${kebabCase(model.name)}/enum/${kebabCase(f.name)}.enum'`,
    }));
}
// NOTE: every generated file is 3 path segments below project root (src/<layer>/<module>/<file>),
// so from any generated file the relative prefix to src root is '../../../'.

function domainSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const entity = renderTemplate('entity', { ...data, imports: entityImports(model), fields: renderFields(model) }, { projectRoot });
  const port = renderTemplate('repository-port', { ...data }, { projectRoot });
  return [
    { path: `src/domain/${kebabName}/entity/${kebabName}.entity.ts`, content: entity },
    { path: `src/domain/${kebabName}/repository/${kebabName}.repository.port.ts`, content: port },
  ];
}

function infrastructureSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const driver = getOrmDriver(model.orm);
  const implData = { ...data, columns: persistenceColumns(model) };
  const impl = renderTemplate(driver.templates.repositoryImpl, implData, { projectRoot });
  const mapperData = {
    ...data,
    voImports: model.fields
      .filter((f) => f.type === 'value-object')
      .map((f) => ({
        vo: f.valueObject,
        path: SHARED_VO_FIELDS[f.valueObject!]
          ? `../../../../domain/shared/value-object/${kebabCase(f.valueObject!)}.vo`
          : `../../../../domain/${kebabName}/value-object/${kebabCase(f.valueObject!)}.vo`,
      })),
    domainArgs: mapperDomainArgs(model),
    persistenceArgs: mapperPersistenceArgs(model),
  };
  const mapper = renderTemplate(driver.templates.mapper, mapperData, { projectRoot });
  const moduleData = {
    ...data,
    imports: moduleImports(model),
    handlerNames: model.crud ? [`Create${model.name}Handler`] : [],
    portToken: `${snakeCase(model.name).toUpperCase()}_REPOSITORY_PORT`,
  };
  const nestModule = renderTemplate(driver.templates.module, moduleData, { projectRoot });
  return [
    { path: `src/infrastructure/${kebabName}/repository/${kebabName}.repository.ts`, content: impl },
    { path: `src/infrastructure/${kebabName}/repository/${kebabName}.mapper.ts`, content: mapper },
    { path: `src/infrastructure/${kebabName}/config/${kebabName}.module.ts`, content: nestModule },
  ];
}

function mapperDomainArgs(model: DomainModuleModel): Array<{ name: string; value: string }> {
  const args: Array<{ name: string; value: string }> = [];
  for (const f of model.fields) {
    if (f.type === 'value-object') {
      const subs = flattenedVoColumns(f, model);
      args.push({ name: f.name, value: `new ${f.valueObject}(${subs.map((s) => `p.${s.name}`).join(', ')})` });
    } else {
      args.push({ name: f.name, value: `p.${f.name}` });
    }
  }
  return args;
}

function mapperPersistenceArgs(model: DomainModuleModel): Array<{ name: string; value: string }> {
  const args: Array<{ name: string; value: string }> = [];
  for (const f of model.fields) {
    if (f.type === 'value-object') {
      for (const sub of flattenedVoColumns(f, model)) {
        args.push({ name: sub.name, value: `entity.${f.name}.${sub.name}` });
      }
    } else {
      args.push({ name: f.name, value: `entity.${f.name}` });
    }
  }
  return args;
}

function moduleImports(model: DomainModuleModel): Array<{ statement: string }> {
  const kebabName = kebabCase(model.name);
  const name = model.name;
  const imports: Array<{ statement: string }> = [
    { statement: `{ Module } from '@nestjs/common'` },
  ];
  if (model.orm === 'typeorm') {
    imports.push({ statement: `{ TypeOrmModule } from '@nestjs/typeorm'` });
  }
  imports.push(
    { statement: `{ ${name}Persistence, ${name}Repository } from '../repository/${kebabName}.repository'` },
    { statement: `{ ${name}Mapper } from '../repository/${kebabName}.mapper'` },
    { statement: `{ ${snakeCase(name).toUpperCase()}_REPOSITORY_PORT } from '../../../domain/${kebabName}/repository/${kebabName}.repository.port'` },
  );
  if (model.crud) {
    imports.push({ statement: `{ Create${name}Handler } from '../../../application/${kebabName}/handler/create-${kebabName}.handler'` });
  }
  return imports;
}

function applicationSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const name = model.name;
  const createCommandName = `Create${name}Command`;
  const createHandlerName = `Create${name}Handler`;
  const fields = renderFields(model);
  const command = renderTemplate('command', {
    imports: [],
    className: createCommandName,
    params: commandParams(fields, model),
  }, { projectRoot });
  const handler = renderTemplate('handler', {
    imports: [
      { statement: `{ Inject, Injectable } from '@nestjs/common'` },
      { statement: `{ ${name} } from '../../../domain/${kebabName}/entity/${kebabName}.entity'` },
      { statement: `{ ${createCommandName} } from '../command/${kebabCase(createCommandName)}.command'` },
      { statement: `{ ${snakeCase(name).toUpperCase()}_REPOSITORY_PORT, ${name}RepositoryPort } from '../../../domain/${kebabName}/repository/${kebabName}.repository.port'` },
      ...domainEnumImportsFor('../../..', model),
    ],
    className: createHandlerName,
    mode: 'create',
    portToken: `${snakeCase(name).toUpperCase()}_REPOSITORY_PORT`,
    portInterface: `${name}RepositoryPort`,
    commandName: createCommandName,
    entityName: name,
    returnType: name,
    createArgs: handlerCreateArgs(fields, model),
    eventName: model.events.includes(`${name}Created`) ? `${name}Created` : undefined,
    eventPayload: ['entity.id', ...model.fields.filter((f) => f.type !== 'value-object').map((f) => `entity.${f.name}`)],
  }, { projectRoot });
  return [
    { path: `src/application/${kebabName}/command/${kebabCase(createCommandName)}.command.ts`, content: command },
    { path: `src/application/${kebabName}/handler/${kebabCase(createHandlerName)}.handler.ts`, content: handler },
  ];
}

function entrypointsSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const name = model.name;
  const createDtoName = `Create${name}Dto`;
  const responseDtoName = `${name}ResponseDto`;
  const createCommandName = `Create${name}Command`;
  const createHandlerName = `Create${name}Handler`;
  const fields = renderFields(model);
  const dto = renderTemplate('dto', {
    imports: [
      { statement: `{ IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, Min } from 'class-validator'` },
    ],
    className: createDtoName,
    properties: dtoPropertiesFor(fields, model, false),
  }, { projectRoot });
  const { properties: respProps, fromArgs } = responseProperties(fields, model);
  const response = renderTemplate('response-dto', {
    imports: [{ statement: `{ ${name} } from '../../../domain/${kebabName}/entity/${kebabName}.entity'` }],
    className: responseDtoName,
    entityName: name,
    properties: respProps,
    fromArgs,
  }, { projectRoot });
  const controller = renderTemplate('controller', {
    imports: [
      { statement: `{ Body, Controller, Post } from '@nestjs/common'` },
      { statement: `{ ${createHandlerName} } from '../../../application/${kebabName}/handler/${kebabCase(createHandlerName)}.handler'` },
      { statement: `{ ${createCommandName} } from '../../../application/${kebabName}/command/${kebabCase(createCommandName)}.command'` },
      { statement: `{ ${createDtoName} } from './${kebabCase(createDtoName)}.dto'` },
      { statement: `{ ${responseDtoName} } from './${kebabName}-response.dto'` },
    ],
    className: `${name}Controller`,
    kebabPlural: kebabCase(pluralize(name)),
    createHandlerName,
    createCommandName,
    createDtoName,
    responseDtoName,
    dtoToCommandArgs: dtoToCommandArgs(fields, model),
  }, { projectRoot });
  return [
    { path: `src/entrypoints/http/${kebabName}/${kebabCase(createDtoName)}.dto.ts`, content: dto },
    { path: `src/entrypoints/http/${kebabName}/${kebabName}-response.dto.ts`, content: response },
    { path: `src/entrypoints/http/${kebabName}/${kebabName}.controller.ts`, content: controller },
  ];
}

export function generateDomainModule(projectRoot: string, model: DomainModuleModel, opts: WriteOptions = {}): GeneratedFile[] {
  loadDddrc(projectRoot); // throws if project has no .dddrc
  const data = {
    name: model.name,
    kebabName: kebabCase(model.name),
    kebabPlural: kebabCase(pluralize(model.name)),
    snakePlural: snakeCase(pluralize(model.name)),
    SCREAMING_NAME: snakeCase(model.name).toUpperCase(),
    fields: model.fields,
    relations: model.relations,
    events: model.events,
    crud: model.crud,
    cqrs: model.cqrs,
    orm: model.orm,
  };
  const files: GeneratedFile[] = [
    ...domainSlice(model, data, projectRoot),
    ...infrastructureSlice(model, data, projectRoot),
  ];
  if (model.crud) {
    files.push(...applicationSlice(model, data, projectRoot), ...entrypointsSlice(model, data, projectRoot));
  }
  const conflicts = listConflicts(files.map((f) => path.join(projectRoot, f.path)));
  if (conflicts.length > 0 && !opts.force) {
    throw new Error(`Files already exist:\n  ${conflicts.join('\n  ')}\nUse --force to overwrite.`);
  }
  if (!opts.dryRun) {
    for (const f of files) writeFile(path.join(projectRoot, f.path), f.content, opts);
    registerNestModule(
      path.join(projectRoot, 'src/app.module.ts'),
      `${model.name}Module`,
      `./infrastructure/${kebabCase(model.name)}/config/${kebabCase(model.name)}.module`,
    );
  }
  return files;
}
```

`src/commands/generate.command.ts`:
```ts
import { Command } from 'commander';
import fs from 'fs-extra';
import { loadDddrc } from '../config/dddrc';
import { buildDomainModuleFromConfig, DomainConfigInput } from '../generators/model/from-config';
import { generateDomainModule } from '../generators/domain.generator';

export function registerGenerateCommand(program: Command): void {
  const generate = program.command('generate').description('generate code for a NestJS DDD project');
  generate
    .command('domain')
    .argument('<name>', 'domain name, e.g. order')
    .option('--no-crud', 'skip generating CRUD use cases')
    .option('--config <path>', 'use a JSON config file (non-interactive mode)')
    .option('--dry-run', 'preview files without writing to disk')
    .option('--force', 'overwrite existing files')
    .option('--cqrs', 'use @nestjs/cqrs dispatch')
    .action(async (name: string, opts: { crud: boolean; config?: string; dryRun: boolean; force: boolean; cqrs: boolean }) => {
      const dddrc = loadDddrc(process.cwd());
      if (!opts.config) {
        throw new Error('Interactive wizard arrives in Task 15. For now use --config <path> to generate non-interactively.');
      }
      const config = fs.readJSONSync(opts.config) as DomainConfigInput;
      const model = buildDomainModuleFromConfig(config, name, {
        orm: dddrc.orm,
        cqrs: opts.cqrs || dddrc.cqrs,
        crud: opts.crud,
      });
      const files = generateDomainModule(process.cwd(), model, { force: opts.force, dryRun: opts.dryRun });
      if (opts.dryRun) {
        for (const f of files) {
          console.log(`📄 ${f.path}\n---\n${f.content}\n---`);
        }
      } else {
        console.log(`Generated ${files.length} files for domain ${name}.`);
      }
    });
}
```

- [ ] **Step 6: Register the command in cli.ts**

Add to `src/cli.ts`:
```ts
import { registerGenerateCommand } from './commands/generate.command';
// inside buildProgram(), after registerInitCommand(program):
registerGenerateCommand(program);
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `npm run build && npx jest test/integration/domain-generator.spec.ts`
Expected: PASS (all 5 tests)

- [ ] **Step 8: Commit**

```bash
git add src/drivers/orm/ src/templates/entity.hbs src/templates/repository-port.hbs src/templates/command.hbs src/templates/handler.hbs src/templates/controller.hbs src/templates/dto.hbs src/templates/response-dto.hbs src/generators/domain.generator.ts src/generators/module-registrar.ts src/commands/generate.command.ts src/cli.ts test/integration/domain-generator.spec.ts
git commit -m "feat: generate domain vertical slice for TypeORM with plain DI

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 7: Full CRUD + enums + module VOs + domain events

**Files:**
- Create: `src/templates/enum.hbs`, `src/templates/value-object.hbs`, `src/templates/event.hbs`
- Modify: `src/templates/handler.hbs` (mode blocks), `src/templates/controller.hbs` (all 5 routes), `src/generators/domain.generator.ts` (extend slices), `test/integration/domain-generator.spec.ts` (new tests)

**Interfaces:**
- Consumes: everything from Task 6
- Produces: extended `generateDomainModule` output — full CRUD file set. Handler template contract: render data `{ mode: 'create' | 'update' | 'delete' | 'get' | 'list', ... }`.

**Amendments applied here** (see plan header): enum fields travel through commands/DTOs as `string` (validated via `@IsIn`), handlers cast to the domain enum, response DTOs and persistence entities use union-literal types — so entrypoints and infrastructure never import domain enums. Infrastructure MAY import domain (rule amendment 1).

- [ ] **Step 1: Write failing tests**

Append to `test/integration/domain-generator.spec.ts`:
```ts
it('generates full CRUD with enum, value objects and events', async () => {
  const root = await scaffold();
  const model = buildDomainModuleFromConfig(
    {
      fields: [
        { name: 'name', type: 'string', required: true },
        { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
        { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
      ],
      valueObjects: [{ name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] }],
      events: ['ProductCreated', 'ProductUpdated'],
      crud: true,
    },
    'product',
    { orm: 'typeorm', cqrs: false, crud: true },
  );
  const files = generateDomainModule(root, model);
  const relative = new Set(files.map((f) => path.relative(root, f.path)));
  for (const expected of [
    'src/domain/product/enum/category.enum.ts',
    'src/domain/product/value-object/address.vo.ts',
    'src/domain/product/event/product-created.event.ts',
    'src/domain/product/event/product-updated.event.ts',
    'src/application/product/command/update-product.command.ts',
    'src/application/product/command/delete-product.command.ts',
    'src/application/product/query/get-product.query.ts',
    'src/application/product/query/list-product.query.ts',
    'src/application/product/handler/update-product.handler.ts',
    'src/application/product/handler/delete-product.handler.ts',
    'src/application/product/handler/get-product.handler.ts',
    'src/application/product/handler/list-product.handler.ts',
    'src/entrypoints/http/product/update-product.dto.ts',
  ]) {
    expect(relative.has(path.join(expected))).toBe(true);
  }

  const entity = fs.readFileSync(path.join(root, 'src/domain/product/entity/product.entity.ts'), 'utf-8');
  expect(entity).toContain('import { Money }');
  expect(entity).toContain('import { Category }');

  const createHandler = fs.readFileSync(
    path.join(root, 'src/application/product/handler/create-product.handler.ts'),
    'utf-8',
  );
  expect(createHandler).toContain('new Money(command.price_amount, command.price_currency)');
  expect(createHandler).toContain('command.category as Category');
  expect(createHandler).toContain('new ProductCreated');

  const controller = fs.readFileSync(path.join(root, 'src/entrypoints/http/product/product.controller.ts'), 'utf-8');
  expect(controller).toContain("@Patch(':id')");
  expect(controller).toContain("@Delete(':id')");

  const dto = fs.readFileSync(path.join(root, 'src/entrypoints/http/product/create-product.dto.ts'), 'utf-8');
  expect(dto).toContain("@IsIn(['electronics', 'clothing'])");
  expect(dto).not.toContain('@IsEnum');

  const updateDto = fs.readFileSync(path.join(root, 'src/entrypoints/http/product/update-product.dto.ts'), 'utf-8');
  expect(updateDto).toContain('@IsOptional()');

  assertParses(files);
});

it('does not wire ProductCreated when it is not declared', async () => {
  const root = await scaffold();
  const model = buildDomainModuleFromConfig({ fields: [{ name: 'name', type: 'string' }], crud: true }, 'product', {
    orm: 'typeorm', cqrs: false, crud: true,
  });
  const files = generateDomainModule(root, model);
  const createHandler = files.find((f) => f.path.includes('create-product.handler'));
  expect(createHandler?.content).not.toContain('new ProductCreated');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/integration/domain-generator.spec.ts -t 'full CRUD'`
Expected: FAIL — missing files (e.g. `category.enum.ts`)

- [ ] **Step 3: Implement the new templates**

`src/templates/enum.hbs`:
```hbs
export enum {{name}} {
{{#each values}}
  {{this}} = '{{this}}',
{{/each}}
}
```
(render data: `{ name: 'Category', values: ['electronics', 'clothing'] }` — values passed as PascalCase member names: `Electronics = 'electronics'`; the generator passes `values: enumValues.map(v => pascalCase(v))` plus raw `rawValues` — see Step 4 data prep.)

`src/templates/value-object.hbs`:
```hbs
{{> imports imports=this.imports}}
export class {{name}} extends ValueObject {
  private constructor(
{{#each fields}}
    public readonly {{name}}: {{tsType}},
{{/each}}
  ) {
    super();
  }

  public static of(
{{#each fields}}
    {{name}}: {{tsType}},
{{/each}}
  ): {{name}} {
    return new {{name}}(
{{#each fields}}
      {{name}},
{{/each}}
    );
  }
}
```

`src/templates/event.hbs`:
```hbs
import { DomainEvent } from '../../shared/domain-event';

export class {{name}} extends DomainEvent {
  public readonly name = '{{name}}';

  constructor(
    public readonly payload: {
      id: string;
{{#each payloadFields}}
      {{name}}: {{tsType}};
{{/each}}
    },
  ) {
    super();
  }
}
```

- [ ] **Step 4: Rewrite handler.hbs and controller.hbs with all modes**

`src/templates/handler.hbs` (full):
```hbs
{{> imports imports=this.imports}}
@Injectable()
export class {{className}} {
  constructor(
    @Inject({{portToken}})
    private readonly repository: {{portInterface}},
  ) {}

{{#if (eq mode 'create')}}
  public async execute(command: {{commandName}}): Promise<{{returnType}}> {
    const entity = {{entityName}}.create({
{{#each createArgs}}
      {{name}}: {{value}},
{{/each}}
    });
{{#if eventName}}
    entity.addEvent(new {{eventName}}({ id: entity.id{{#each eventPayload}}, {{this}}{{/each}} }));
{{/if}}
    await this.repository.save(entity);
    return entity;
  }
{{/if}}
{{#if (eq mode 'update')}}
  public async execute(command: {{commandName}}): Promise<{{returnType}}> {
    const entity = await this.repository.findById(command.id);
    if (!entity) throw new DomainException('{{entityName}} not found');
    entity.update({
{{#each updateArgs}}
      {{name}}: {{value}},
{{/each}}
    });
    await this.repository.save(entity);
    return entity;
  }
{{/if}}
{{#if (eq mode 'delete')}}
  public async execute(command: {{commandName}}): Promise<void> {
    await this.repository.delete(command.id);
  }
{{/if}}
{{#if (eq mode 'get')}}
  public async execute(query: {{queryName}}): Promise<{{returnType}}> {
    const entity = await this.repository.findById(query.id);
    if (!entity) throw new DomainException('{{entityName}} not found');
    return entity;
  }
{{/if}}
{{#if (eq mode 'list')}}
  public async execute(query: {{queryName}}): Promise<{{returnType}}[]> {
    return this.repository.findAll();
  }
{{/if}}
}
```

`src/templates/controller.hbs` (full):
```hbs
{{> imports imports=this.imports}}
@Controller('{{kebabPlural}}')
export class {{className}} {
  constructor(
{{#each handlers}}
    private readonly {{varName}}: {{className}},
{{/each}}
  ) {}

  @Post()
  public async create(@Body() dto: {{createDtoName}}): Promise<{{responseDtoName}}> {
    const entity = await this.createHandler.execute(new {{createCommandName}}({{createDtoToCommandArgs}}));
    return {{responseDtoName}}.from(entity);
  }

  @Get()
  public async list(): Promise<{{responseDtoName}}[]> {
    const entities = await this.listHandler.execute(new {{listQueryName}}());
    return entities.map((entity) => {{responseDtoName}}.from(entity));
  }

  @Get(':id')
  public async get(@Param('id') id: string): Promise<{{responseDtoName}}> {
    const entity = await this.getHandler.execute(new {{getQueryName}}(id));
    return {{responseDtoName}}.from(entity);
  }

  @Patch(':id')
  public async update(@Param('id') id: string, @Body() dto: {{updateDtoName}}): Promise<{{responseDtoName}}> {
    const entity = await this.updateHandler.execute(new {{updateCommandName}}(id, {{updateDtoToCommandArgs}}));
    return {{responseDtoName}}.from(entity);
  }

  @Delete(':id')
  public async delete(@Param('id') id: string): Promise<void> {
    await this.deleteHandler.execute(new {{deleteCommandName}}(id));
  }
}
```

- [ ] **Step 5: Extend domain.generator.ts**

Replace these functions in `src/generators/domain.generator.ts` (full replacements, not diffs):

```ts
function enumUnionType(field: FieldModel): string {
  return field.enumValues!.map((v) => `'${v}'`).join(' | ');
}

function dtoDecorators(field: FieldModel): string[] {
  const decos: string[] = [];
  switch (field.type) {
    case 'string': decos.push('@IsString()'); break;
    case 'number': decos.push('@IsNumber()'); break;
    case 'boolean': decos.push('@IsBoolean()'); break;
    case 'Date': decos.push('@IsDateString()'); break;
    case 'enum': decos.push(`@IsIn([${field.enumValues!.map((v) => `'${v}'`).join(', ')}])`); break;
    case 'value-object': break; // handled via flattened subfields
  }
  if (field.required) decos.unshift('@IsNotEmpty()');
  else decos.unshift('@IsOptional()');
  if (field.validation?.min !== undefined) decos.push(`@Min(${field.validation.min})`);
  if (field.validation?.max !== undefined) decos.push(`@Max(${field.validation.max})`);
  if (field.validation?.pattern !== undefined) decos.push(`@Matches(${field.validation.pattern})`);
  return decos;
}
```
In `dtoPropertiesFor`, the enum branch type becomes `enumUnionType(f)`. In `commandParams`, enum type becomes `'string'`. In `handlerCreateArgs`, enum value becomes `command.${f.name} as ${pascalCase(f.name)}`. In `responseProperties`, enum type becomes `enumUnionType(f)`. In `persistenceColumns`, enum tsType becomes `enumUnionType(f)` with columnType `'text'`. In `domainEnumImportsFor`, keep as-is but ONLY pass to handler render data (commands/DTOs no longer import enums).

Add the new slices:

```ts
function enumSlice(model: DomainModuleModel, projectRoot: string): GeneratedFile[] {
  return model.fields
    .filter((f) => f.type === 'enum')
    .map((f) => ({
      path: `src/domain/${kebabCase(model.name)}/enum/${kebabCase(f.name)}.enum.ts`,
      content: renderTemplate(
        'enum',
        { name: pascalCase(f.name), values: f.enumValues!.map((v) => pascalCase(v)) },
        { projectRoot },
      ),
    }));
}

function valueObjectSlice(model: DomainModuleModel, projectRoot: string): GeneratedFile[] {
  return model.valueObjects.map((vo) => ({
    path: `src/domain/${kebabCase(model.name)}/value-object/${kebabCase(vo.name)}.vo.ts`,
    content: renderTemplate(
      'value-object',
      {
        imports: [{ statement: `{ ValueObject } from '../../shared/value-object'` }],
        name: vo.name,
        fields: vo.fields.map((f) => ({ name: f.name, tsType: f.type === 'number' ? 'number' : 'string' })),
      },
      { projectRoot },
    ),
  }));
}

function eventSlice(model: DomainModuleModel, projectRoot: string): GeneratedFile[] {
  const primitiveFields = model.fields
    .filter((f) => f.type !== 'value-object')
    .map((f) => ({ name: f.name, tsType: f.type === 'enum' ? enumUnionType(f) : fieldTsType(f) }));
  return model.events.map((eventName) => ({
    path: `src/domain/${kebabCase(model.name)}/event/${kebabCase(eventName)}.event.ts`,
    content: renderTemplate('event', { name: eventName, payloadFields: primitiveFields }, { projectRoot }),
  }));
}
```

Extend `applicationSlice` — full CRUD render data:

```ts
const updateCommandName = `Update${name}Command`;
const deleteCommandName = `Delete${name}Command`;
const getQueryName = `Get${name}Query`;
const listQueryName = `List${name}Query`;
const handlerSpecs: Array<{ name: string; mode: 'update' | 'delete' | 'get' | 'list'; commandName: string }> = [
  { name: `Update${name}Handler`, mode: 'update', commandName: updateCommandName },
  { name: `Delete${name}Handler`, mode: 'delete', commandName: deleteCommandName },
  { name: `Get${name}Handler`, mode: 'get', commandName: getQueryName },
  { name: `List${name}Handler`, mode: 'list', commandName: listQueryName },
];
```
Commands/queries:
```ts
const updateCommand = renderTemplate('command', {
  imports: [],
  className: updateCommandName,
  params: [{ name: 'id', type: 'string' }, ...commandParams(fields, model)],
}, { projectRoot });
const deleteCommand = renderTemplate('command', {
  imports: [], className: deleteCommandName, params: [{ name: 'id', type: 'string' }],
}, { projectRoot });
const getQuery = renderTemplate('query', {
  imports: [], className: getQueryName, params: [{ name: 'id', type: 'string' }],
}, { projectRoot });
const listQuery = renderTemplate('query', {
  imports: [], className: listQueryName, params: [],
}, { projectRoot });
```
Handlers (all 5, each with `imports`):
```ts
const commonHandlerImports = [
  { statement: `{ Inject, Injectable } from '@nestjs/common'` },
  { statement: `{ ${name} } from '../../../domain/${kebabName}/entity/${kebabName}.entity'` },
  { statement: `{ ${snakeCase(name).toUpperCase()}_REPOSITORY_PORT, ${name}RepositoryPort } from '../../../domain/${kebabName}/repository/${kebabName}.repository.port'` },
];
const createHandler = renderTemplate('handler', {
  imports: [...commonHandlerImports, { statement: `{ ${createCommandName} } from '../command/${kebabCase(createCommandName)}.command'` }, ...domainEnumImportsFor('../../..', model), ...eventImports(model)],
  className: createHandlerName, mode: 'create', portToken: ..., portInterface: ..., commandName: createCommandName,
  entityName: name, returnType: name, createArgs: handlerCreateArgs(fields, model),
  eventName: model.events.includes(`${name}Created`) ? `${name}Created` : undefined,
  eventPayload: ['entity.id', ...model.fields.filter((f) => f.type !== 'value-object').map((f) => `entity.${f.name}`)],
}, { projectRoot });
const updateHandler = renderTemplate('handler', {
  imports: [...commonHandlerImports, { statement: `{ DomainException } from '../../../domain/shared/domain-exception'` }, { statement: `{ ${updateCommandName} } from '../command/${kebabCase(updateCommandName)}.command'` }, ...domainEnumImportsFor('../../..', model)],
  className: `Update${name}Handler`, mode: 'update', portToken, portInterface, commandName: updateCommandName,
  entityName: name, returnType: name, updateArgs: handlerCreateArgs(fields, model),
}, { projectRoot });
const deleteHandler = renderTemplate('handler', {
  imports: [...commonHandlerImports, { statement: `{ ${deleteCommandName} } from '../command/${kebabCase(deleteCommandName)}.command'` }],
  className: `Delete${name}Handler`, mode: 'delete', portToken, portInterface, commandName: deleteCommandName,
}, { projectRoot });
const getHandler = renderTemplate('handler', {
  imports: [...commonHandlerImports, { statement: `{ DomainException } from '../../../domain/shared/domain-exception'` }, { statement: `{ ${getQueryName} } from '../query/${kebabCase(getQueryName)}.query'` }],
  className: `Get${name}Handler`, mode: 'get', portToken, portInterface, queryName: getQueryName,
  entityName: name, returnType: name,
}, { projectRoot });
const listHandler = renderTemplate('handler', {
  imports: [...commonHandlerImports, { statement: `{ ${listQueryName} } from '../query/${kebabCase(listQueryName)}.query'` }],
  className: `List${name}Handler`, mode: 'list', portToken, portInterface, queryName: listQueryName,
  entityName: name, returnType: name,
}, { projectRoot });
return [
  { path: `src/application/${kebabName}/command/${kebabCase(createCommandName)}.command.ts`, content: command },
  { path: `src/application/${kebabName}/command/${kebabCase(updateCommandName)}.command.ts`, content: updateCommand },
  { path: `src/application/${kebabName}/command/${kebabCase(deleteCommandName)}.command.ts`, content: deleteCommand },
  { path: `src/application/${kebabName}/query/${kebabCase(getQueryName)}.query.ts`, content: getQuery },
  { path: `src/application/${kebabName}/query/${kebabCase(listQueryName)}.query.ts`, content: listQuery },
  { path: `src/application/${kebabName}/query/index.ts`, content: queryBarrel },
  { path: `src/application/${kebabName}/handler/${kebabCase(createHandlerName)}.handler.ts`, content: createHandler },
  { path: `src/application/${kebabName}/handler/${kebabCase(updateHandlerName)}.handler.ts`, content: updateHandler },
  { path: `src/application/${kebabName}/handler/${kebabCase(deleteHandlerName)}.handler.ts`, content: deleteHandler },
  { path: `src/application/${kebabName}/handler/${kebabCase(getHandlerName)}.handler.ts`, content: getHandler },
  { path: `src/application/${kebabName}/handler/${kebabCase(listHandlerName)}.handler.ts`, content: listHandler },
];
```
(where `updateHandlerName = 'Update' + name + 'Handler'`, etc.; `portToken`/`portInterface` are the same constants as in Task 6.)

`eventImports(model)`:
```ts
function eventImports(model: DomainModuleModel): Array<{ statement: string }> {
  const kebabName = kebabCase(model.name);
  return model.events
    .filter((e) => e === `${model.name}Created`)
    .map((e) => ({ statement: `{ ${e} } from '../../../domain/${kebabName}/event/${kebabCase(e)}.event'` }));
}
```

`moduleImports` handler names (replace the single create handler line):
```ts
if (model.crud) {
  for (const h of ['Create', 'Update', 'Delete', 'Get', 'List']) {
    imports.push({ statement: `{ ${h}${name}Handler } from '../../../application/${kebabName}/handler/${kebabCase(h)}-${kebabName}.handler'` });
  }
}
```
And module render data `handlerNames` becomes `['CreateXHandler', 'UpdateXHandler', 'DeleteXHandler', 'GetXHandler', 'ListXHandler']`.

`entrypointsSlice` — full controller + update DTO:
```ts
const updateDto = renderTemplate('dto', {
  imports: [{ statement: `{ IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, Min } from 'class-validator'` }],
  className: `Update${name}Dto`,
  properties: dtoPropertiesFor(fields, model, true),
}, { projectRoot });
const controller = renderTemplate('controller', {
  imports: [
    { statement: `{ Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common'` },
    ...['Create', 'Update', 'Delete', 'Get', 'List'].map((h) => ({
      statement: `{ ${h}${name}Handler } from '../../../application/${kebabName}/handler/${kebabCase(h)}-${kebabName}.handler'`,
    })),
    ...['Create', 'Update', 'Delete'].map((h) => ({
      statement: `{ ${h}${name}Command } from '../../../application/${kebabName}/command/${kebabCase(h)}-${kebabName}.command'`,
    })),
    { statement: `{ Get${name}Query, List${name}Query } from '../../../application/${kebabName}/query'` },
    { statement: `{ Create${name}Dto } from './${kebabCase(`Create${name}Dto`)}.dto'` },
    { statement: `{ Update${name}Dto } from './${kebabCase(`Update${name}Dto`)}.dto'` },
    { statement: `{ ${name}ResponseDto } from './${kebabName}-response.dto'` },
  ],
  className: `${name}Controller`,
  kebabPlural: kebabCase(pluralize(name)),
  handlers: [
    { varName: 'createHandler', className: `Create${name}Handler` },
    { varName: 'listHandler', className: `List${name}Handler` },
    { varName: 'getHandler', className: `Get${name}Handler` },
    { varName: 'updateHandler', className: `Update${name}Handler` },
    { varName: 'deleteHandler', className: `Delete${name}Handler` },
  ],
  createDtoName: `Create${name}Dto`,
  updateDtoName: `Update${name}Dto`,
  responseDtoName: `${name}ResponseDto`,
  createCommandName: `Create${name}Command`,
  updateCommandName: `Update${name}Command`,
  deleteCommandName: `Delete${name}Command`,
  getQueryName: `Get${name}Query`,
  listQueryName: `List${name}Query`,
  createDtoToCommandArgs: dtoToCommandArgs(fields, model).join(', '),
  updateDtoToCommandArgs: dtoToCommandArgs(fields, model).join(', '),
}, { projectRoot });
```
Note: the queries import line uses a barrel file `../../../application/<module>/query` (a `query/index.ts` barrel exporting both query classes). Add the barrel to the application slice:
```ts
const queryBarrel = `export { Get${name}Query } from './get-${kebabName}.query';\nexport { List${name}Query } from './list-${kebabName}.query';\n`;
```

In `generateDomainModule`, add the new slices to the file list:
```ts
files.push(...enumSlice(model, projectRoot), ...valueObjectSlice(model, projectRoot), ...eventSlice(model, projectRoot));
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx jest test/integration/domain-generator.spec.ts`
Expected: PASS (all tests, old and new)

- [ ] **Step 7: Commit**

```bash
git add src/templates/enum.hbs src/templates/value-object.hbs src/templates/event.hbs src/templates/handler.hbs src/templates/controller.hbs src/generators/domain.generator.ts test/integration/domain-generator.spec.ts
git commit -m "feat: full CRUD generation with enums, value objects, and domain events

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 8: Relations

**Files:**
- Create: `src/templates/child-entity.hbs`
- Modify: `src/templates/entity.hbs` (relation blocks), `src/drivers/orm/typeorm/templates/{repository-impl,mapper}.hbs` (relation columns/args), `src/generators/domain.generator.ts` (relation data prep + missing-target warning), `test/integration/domain-generator.spec.ts`

**Interfaces:**
- Produces: relation render data contract — `relationParams: Array<{ name: string; tsType: string; required: boolean; defaultValue?: string }>` and `childEntities: Array<{ childName: string; kebabChild: string; parentKebab: string; fields: Array<{ name: string; tsType: string; required: boolean }> }>`; persistence additions `relationColumns: Array<{ name: string; tsType: string; columnType: string }>`.

**Persistence refinement (plan header amendment 3):** one-to-one → `<name>Id` text column; one-to-many → child table (`<child>Persistence` entity) with `<parent>Id` column, children NOT hydrated by the mapper; many-to-many → `<name>Ids` JSON text column (mapper does `JSON.stringify` / `JSON.parse`).

- [ ] **Step 1: Write failing tests**

Append to `test/integration/domain-generator.spec.ts`:
```ts
it('generates child entities and relation fields with a missing-target warning', async () => {
  const root = await scaffold();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const model = buildDomainModuleFromConfig(
    {
      fields: [{ name: 'total', type: 'number', required: true }],
      relations: [
        { name: 'customer', type: 'one-to-one', target: 'Customer' },
        {
          name: 'items',
          type: 'one-to-many',
          target: 'OrderItem',
          fields: [
            { name: 'productId', type: 'string', required: true },
            { name: 'quantity', type: 'number', required: true },
          ],
        },
        { name: 'tags', type: 'many-to-many', target: 'Tag' },
      ],
      crud: true,
    },
    'order',
    { orm: 'typeorm', cqrs: false, crud: true },
  );
  const files = generateDomainModule(root, model);
  const relative = new Set(files.map((f) => path.relative(root, f.path)));
  expect(relative.has(path.join('src/domain/order/entity/order-item.entity.ts'))).toBe(true);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Customer'));
  warn.mockRestore();

  const entity = fs.readFileSync(path.join(root, 'src/domain/order/entity/order.entity.ts'), 'utf-8');
  expect(entity).toContain('customerId');
  expect(entity).toContain('items: OrderItem[]');
  expect(entity).toContain('tagIds: string[]');

  const repo = fs.readFileSync(path.join(root, 'src/infrastructure/order/repository/order.repository.ts'), 'utf-8');
  expect(repo).toContain('customerId');
  expect(repo).toContain('OrderItemPersistence');
  expect(repo).toContain('tagIds');

  const mapper = fs.readFileSync(path.join(root, 'src/infrastructure/order/repository/order.mapper.ts'), 'utf-8');
  expect(mapper).toContain('JSON.parse(p.tagIds');
  expect(mapper).toContain('JSON.stringify(entity.tagIds');
  assertParses(files);
});

it('does not warn when the relation target module exists', async () => {
  const root = await scaffold();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const model = buildDomainModuleFromConfig(
    { relations: [{ name: 'customer', type: 'one-to-one', target: 'Customer' }], crud: false },
    'order',
    { orm: 'typeorm', cqrs: false, crud: false },
  );
  generateDomainModule(root, model);
  const customer = buildDomainModuleFromConfig({ crud: false }, 'customer', { orm: 'typeorm', cqrs: false, crud: false });
  generateDomainModule(root, customer);
  warn.mockClear();
  generateDomainModule(root, model, { force: true });
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/integration/domain-generator.spec.ts -t 'Relations|relation target'`
Expected: FAIL — relation fields absent

- [ ] **Step 3: Extend entity.hbs with relation blocks**

Add before the closing `}` of `entity.hbs` (constructor params, create/hydrate params, getters — full replacement of entity.hbs):
```hbs
{{> imports imports=this.imports}}
export class {{name}} extends AggregateRoot {
  private constructor(
{{#each fields}}
    private {{name}}: {{tsType}},
{{/each}}
{{#each relationParams}}
    private {{name}}: {{tsType}}{{#if defaultValue}} = {{defaultValue}}{{/if}},
{{/each}}
    id?: string,
  ) {
    super(id);
  }

  public static create(params: {
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
{{#each relationParams}}
    {{name}}{{#unless required}}?{{/unless}}: {{tsType}};
{{/each}}
  }): {{name}} {
    const entity = new {{name}}(
{{#each fields}}
      params.{{name}},
{{/each}}
{{#each relationParams}}
{{#if required}}
      params.{{name}},
{{else}}
      params.{{name}} ?? {{defaultValue}},
{{/if}}
{{/each}}
    );
    entity.validate();
    return entity;
  }

  public static hydrate(params: { id: string;
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
{{#each relationParams}}
    {{name}}{{#unless required}}?{{/unless}}: {{tsType}};
{{/each}}
  }): {{name}} {
    const entity = new {{name}}(
{{#each fields}}
      params.{{name}},
{{/each}}
{{#each relationParams}}
{{#if required}}
      params.{{name}},
{{else}}
      params.{{name}} ?? {{defaultValue}},
{{/if}}
{{/each}}
      params.id,
    );
    entity.validate();
    return entity;
  }

  public update(params: Partial<{
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
  }>): void {
{{#each fields}}
    if (params.{{name}} !== undefined) {
      this.{{name}} = params.{{name}};
    }
{{/each}}
    this.validate();
  }

  public validate(): void {
{{#each fields}}
{{#if required}}
    if (this.{{name}} === undefined || this.{{name}} === null) {
      throw new DomainException('{{name}} is required');
    }
{{/if}}
{{/each}}
  }

{{#each fields}}
  public get {{name}}(): {{tsType}} {
    return this.{{name}};
  }
{{/each}}
{{#each relationParams}}
  public get {{name}}(): {{tsType}} {
    return this.{{name}};
  }
{{/each}}
}
```

`src/templates/child-entity.hbs`:
```hbs
import { Entity } from '../shared/entity';
import { DomainException } from '../shared/domain-exception';

export class {{childName}} extends Entity {
  private constructor(
    private readonly {{parentKebab}}Id: string,
{{#each fields}}
    private {{name}}: {{tsType}},
{{/each}}
    id?: string,
  ) {
    super(id);
  }

  public static create(params: {
    {{parentKebab}}Id: string;
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
  }): {{childName}} {
    const entity = new {{childName}}(
      params.{{parentKebab}}Id,
{{#each fields}}
      params.{{name}},
{{/each}}
    );
    entity.validate();
    return entity;
  }

  public static hydrate(params: {
    id: string;
    {{parentKebab}}Id: string;
{{#each fields}}
    {{name}}: {{tsType}};
{{/each}}
  }): {{childName}} {
    const entity = new {{childName}}(
      params.{{parentKebab}}Id,
{{#each fields}}
      params.{{name}},
{{/each}}
      params.id,
    );
    entity.validate();
    return entity;
  }

  public validate(): void {
{{#each fields}}
{{#if required}}
    if (this.{{name}} === undefined || this.{{name}} === null) {
      throw new DomainException('{{name}} is required');
    }
{{/if}}
{{/each}}
  }

  public get {{parentKebab}}Id(): string {
    return this.{{parentKebab}}Id;
  }

{{#each fields}}
  public get {{name}}(): {{tsType}} {
    return this.{{name}};
  }
{{/each}}
}
```

- [ ] **Step 4: Extend the TypeORM templates with relation columns**

In `src/drivers/orm/typeorm/templates/repository-impl.hbs`, after the parent persistence class add child persistence classes (render data `childEntities`), and after `{{#each columns}}` add:
```hbs
{{#each relationColumns}}
  @Column({ type: '{{columnType}}' })
  {{name}}!: {{tsType}};
{{/each}}
```
plus, for each child entity, a second `@Entity` class:
```hbs
{{#each childEntities}}
@Entity('{{snakePluralChild}}')
export class {{childName}}Persistence {
  @PrimaryColumn()
  id!: string;

  @Column({ type: 'text' })
  {{parentKebab}}Id!: string;

{{#each childColumns}}
  @Column({ type: '{{columnType}}' })
  {{name}}!: {{tsType}};
{{/each}}
}
{{/each}}
```

In `src/drivers/orm/typeorm/templates/mapper.hbs`, after the persistenceArgs loop add relation args (render data `relationPersistenceArgs` / `relationDomainArgs`):
```hbs
{{#each relationDomainArgs}}
      {{name}}: {{value}},
{{/each}}
```
and in toPersistence:
```hbs
{{#each relationPersistenceArgs}}
    p.{{name}} = {{value}};
{{/each}}
```

- [ ] **Step 5: Implement relation data prep in domain.generator.ts**

```ts
interface ChildEntityData {
  childName: string;
  kebabChild: string;
  snakePluralChild: string;
  parentKebab: string;
  childColumns: Array<{ name: string; tsType: string; columnType: string }>;
}

function relationRenderData(model: DomainModuleModel): {
  relationParams: Array<{ name: string; tsType: string; required: boolean; defaultValue?: string }>;
  childEntities: ChildEntityData[];
  relationColumns: Array<{ name: string; tsType: string; columnType: string }>;
  relationDomainArgs: Array<{ name: string; value: string }>;
  relationPersistenceArgs: Array<{ name: string; value: string }>;
} {
  const relationParams: Array<{ name: string; tsType: string; required: boolean; defaultValue?: string }> = [];
  const childEntities: ChildEntityData[] = [];
  const relationColumns: Array<{ name: string; tsType: string; columnType: string }> = [];
  const relationDomainArgs: Array<{ name: string; value: string }> = [];
  const relationPersistenceArgs: Array<{ name: string; value: string }> = [];
  for (const r of model.relations) {
    if (r.type === 'one-to-one') {
      const name = `${r.name}Id`;
      relationParams.push({ name, tsType: 'string', required: true });
      relationColumns.push({ name, tsType: 'string', columnType: 'text' });
      relationDomainArgs.push({ name, value: `p.${name}` });
      relationPersistenceArgs.push({ name, value: `entity.${name}` });
    } else if (r.type === 'one-to-many') {
      relationParams.push({ name: r.name, tsType: `${r.target}[]`, required: false, defaultValue: '[]' });
      childEntities.push({
        childName: r.target,
        kebabChild: kebabCase(r.target),
        snakePluralChild: snakeCase(pluralize(r.target)),
        parentKebab: kebabCase(model.name),
        childColumns: (r.fields ?? []).map((f) => ({
          name: f.name,
          tsType: f.type === 'enum' ? enumUnionType(f) : f.type === 'Date' ? 'Date' : f.type,
          columnType: f.type === 'number' ? 'decimal' : f.type === 'boolean' ? 'boolean' : f.type === 'Date' ? 'datetime' : 'text',
        })),
      });
    } else {
      const name = `${r.name}Ids`;
      relationParams.push({ name, tsType: 'string[]', required: false, defaultValue: '[]' });
      relationColumns.push({ name, tsType: 'string', columnType: 'text' });
      relationDomainArgs.push({ name, value: `p.${name} ? (JSON.parse(p.${name}) as string[]) : []` });
      relationPersistenceArgs.push({ name, value: `JSON.stringify(entity.${name})` });
    }
  }
  return { relationParams, childEntities, relationColumns, relationDomainArgs, relationPersistenceArgs };
}
```

Wire into slices: pass `...relationRenderData(model)` into entity render data, impl render data, and mapper render data. Entity render data additionally needs the child entity imports:
```ts
function entityRelationImports(model: DomainModuleModel): Array<{ statement: string }> {
  return model.relations
    .filter((r) => r.type === 'one-to-many')
    .map((r) => ({ statement: `{ ${r.target} } from './${kebabCase(r.target)}.entity'` }));
}
```
Child entity files are rendered by domainSlice:
```ts
for (const child of relationRenderData(model).childEntities) {
  files.push({
    path: `src/domain/${kebabName}/entity/${child.kebabChild}.entity.ts`,
    content: renderTemplate('child-entity', {
      childName: child.childName,
      parentKebab: child.parentKebab,
      fields: (model.relations.find((r) => r.target === child.childName)!.fields ?? []).map((f) => ({ name: f.name, tsType: f.type === 'enum' ? enumUnionType(f) : fieldTsType(f), required: f.required })),
    }, { projectRoot }),
  });
}
```

Missing-target warning in `generateDomainModule` before rendering:
```ts
for (const r of model.relations) {
  const targetDir = path.join(projectRoot, 'src/domain', kebabCase(r.target));
  if (!fs.existsSync(targetDir)) {
    console.warn(
      `Warning: relation "${r.name}" targets module "${r.target}" which does not exist yet. ` +
      `Generate it to satisfy layer rules (verify will flag until it exists).`,
    );
  }
}
```
(add `import fs from 'fs-extra';` at the top.)

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx jest test/integration/domain-generator.spec.ts`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/templates/entity.hbs src/templates/child-entity.hbs src/drivers/orm/typeorm/templates/ src/generators/domain.generator.ts test/integration/domain-generator.spec.ts
git commit -m "feat: relation support with child entities and id-reference persistence

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 9: CQRS mode

**Files:**
- Create: `src/templates/handler-cqrs.hbs`, `src/templates/controller-cqrs.hbs`
- Modify: `src/drivers/orm/typeorm/templates/module.hbs` (CqrsModule import when cqrs), `src/generators/domain.generator.ts` (template selection by `model.cqrs`), `src/generators/module-registrar.ts` (`ensureCqrsModuleImported`), `src/commands/generate.command.ts` (cqrs sync), `test/integration/domain-generator.spec.ts`

**Interfaces:**
- Consumes: Task 6/7 generator
- Produces: `ensureCqrsModuleImported(appModulePath: string): void`; cqrs-sync behavior in the command (package.json + .dddrc + app.module.ts)

- [ ] **Step 1: Write failing tests**

Append to `test/integration/domain-generator.spec.ts`:
```ts
it('generates CQRS wiring when model.cqrs is true', async () => {
  const root = await scaffold();
  const model = buildDomainModuleFromConfig({ fields: [{ name: 'name', type: 'string' }], crud: true }, 'order', {
    orm: 'typeorm', cqrs: true, crud: true,
  });
  const files = generateDomainModule(root, model);
  const handler = files.find((f) => f.path.includes('create-order.handler'));
  expect(handler?.content).toContain('@CommandHandler(CreateOrderCommand)');
  expect(handler?.content).toContain("@nestjs/cqrs");
  const moduleFile = files.find((f) => f.path.endsWith('order.module.ts'));
  expect(moduleFile?.content).toContain('CqrsModule');
  const controller = files.find((f) => f.path.endsWith('order.controller.ts'));
  expect(controller?.content).toContain('CommandBus');
  expect(controller?.content).toContain('QueryBus');
  assertParses(files);
});

it('enables cqrs on a project generated without it (sync)', async () => {
  const root = await scaffold();
  const pkgPath = path.join(root, 'package.json');
  const dddrcPath = path.join(root, '.dddrc');
  const before = fs.readJSONSync(pkgPath);
  expect(before.dependencies['@nestjs/cqrs']).toBeUndefined();
  enableCqrs(root);  const after = fs.readJSONSync(pkgPath);
  expect(after.dependencies['@nestjs/cqrs']).toBe('^10.2.7');
  expect(fs.readJSONSync(dddrcPath).cqrs).toBe(true);
  const appModule = fs.readFileSync(path.join(root, 'src/app.module.ts'), 'utf-8');
  expect(appModule).toContain('CqrsModule');
});
```
(add `import { enableCqrs } from '../../src/commands/generate.command';` at the top of the test file)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/integration/domain-generator.spec.ts -t 'CQRS|enables cqrs'`
Expected: FAIL — `enableCqrs` not exported

- [ ] **Step 3: Implement the CQRS templates**

`src/templates/handler-cqrs.hbs` (full — same bodies as handler.hbs, decorators/imports differ):
```hbs
{{> imports imports=this.imports}}
{{#if (eq mode 'create')}}
@CommandHandler({{commandName}})
{{/if}}
{{#if (eq mode 'update')}}
@CommandHandler({{commandName}})
{{/if}}
{{#if (eq mode 'delete')}}
@CommandHandler({{commandName}})
{{/if}}
{{#if (eq mode 'get')}}
@QueryHandler({{queryName}})
{{/if}}
{{#if (eq mode 'list')}}
@QueryHandler({{queryName}})
{{/if}}
export class {{className}} {
  constructor(
    @Inject({{portToken}})
    private readonly repository: {{portInterface}},
  ) {}

{{#if (eq mode 'create')}}
  public async execute(command: {{commandName}}): Promise<{{returnType}}> {
    const entity = {{entityName}}.create({
{{#each createArgs}}
      {{name}}: {{value}},
{{/each}}
    });
{{#if eventName}}
    entity.addEvent(new {{eventName}}({ id: entity.id{{#each eventPayload}}, {{this}}{{/each}} }));
{{/if}}
    await this.repository.save(entity);
    return entity;
  }
{{/if}}
{{#if (eq mode 'update')}}
  public async execute(command: {{commandName}}): Promise<{{returnType}}> {
    const entity = await this.repository.findById(command.id);
    if (!entity) throw new DomainException('{{entityName}} not found');
    entity.update({
{{#each updateArgs}}
      {{name}}: {{value}},
{{/each}}
    });
    await this.repository.save(entity);
    return entity;
  }
{{/if}}
{{#if (eq mode 'delete')}}
  public async execute(command: {{commandName}}): Promise<void> {
    await this.repository.delete(command.id);
  }
{{/if}}
{{#if (eq mode 'get')}}
  public async execute(query: {{queryName}}): Promise<{{returnType}}> {
    const entity = await this.repository.findById(query.id);
    if (!entity) throw new DomainException('{{entityName}} not found');
    return entity;
  }
{{/if}}
{{#if (eq mode 'list')}}
  public async execute(query: {{queryName}}): Promise<{{returnType}}[]> {
    return this.repository.findAll();
  }
{{/if}}
}
```

`src/templates/controller-cqrs.hbs`:
```hbs
{{> imports imports=this.imports}}
@Controller('{{kebabPlural}}')
export class {{className}} {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post()
  public async create(@Body() dto: {{createDtoName}}): Promise<{{responseDtoName}}> {
    const entity = await this.commandBus.execute(new {{createCommandName}}({{createDtoToCommandArgs}}));
    return {{responseDtoName}}.from(entity);
  }

  @Get()
  public async list(): Promise<{{responseDtoName}}[]> {
    const entities = await this.queryBus.execute(new {{listQueryName}}());
    return entities.map((entity) => {{responseDtoName}}.from(entity));
  }

  @Get(':id')
  public async get(@Param('id') id: string): Promise<{{responseDtoName}}> {
    const entity = await this.queryBus.execute(new {{getQueryName}}(id));
    return {{responseDtoName}}.from(entity);
  }

  @Patch(':id')
  public async update(@Param('id') id: string, @Body() dto: {{updateDtoName}}): Promise<{{responseDtoName}}> {
    const entity = await this.commandBus.execute(new {{updateCommandName}}(id, {{updateDtoToCommandArgs}}));
    return {{responseDtoName}}.from(entity);
  }

  @Delete(':id')
  public async delete(@Param('id') id: string): Promise<void> {
    await this.commandBus.execute(new {{deleteCommandName}}(id));
  }
}
```
(imports: `{ CommandBus, QueryBus } from '@nestjs/cqrs'` + the same DTO/command/response imports as controller.hbs.)

- [ ] **Step 4: Wire template selection and cqrs sync**

In `src/generators/domain.generator.ts`:
```ts
const handlerTemplate = model.cqrs ? 'handler-cqrs' : 'handler';
const controllerTemplate = model.cqrs ? 'controller-cqrs' : 'controller';
// use these names in all renderTemplate calls for handlers and the controller
```
CQRS handler imports add (per mode): create/update/delete →
```ts
{ statement: `{ CommandHandler } from '@nestjs/cqrs'` },
```
get/list →
```ts
{ statement: `{ QueryHandler } from '@nestjs/cqrs'` },
```

In `src/drivers/orm/typeorm/templates/module.hbs`, change the imports line to:
```hbs
  imports: [TypeOrmModule.forFeature([{{name}}Persistence]){{#if cqrs}}, CqrsModule{{/if}}],
```
and add `{ statement: `{ CqrsModule } from '@nestjs/cqrs'` }` to moduleImports when `model.cqrs`.

In `src/generators/module-registrar.ts`:
```ts
export function ensureCqrsModuleImported(appModulePath: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(appModulePath);
  if (sourceFile.getImportDeclaration('@nestjs/cqrs')) return;
  sourceFile.addImportDeclaration({ moduleSpecifier: '@nestjs/cqrs', namedImports: ['CqrsModule'] });
  const appModule = sourceFile.getClassOrThrow('AppModule');
  const decorator = appModule.getDecoratorOrThrow('Module');
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const importsProp = obj.getProperty('imports') as PropertyAssignment | undefined;
  if (!importsProp) {
    obj.addPropertyAssignment({ name: 'imports', initializer: '[CqrsModule]' });
  } else {
    (importsProp.getInitializerOrThrow() as ArrayLiteralExpression).addElement('CqrsModule');
  }
  sourceFile.saveSync();
}
```

In `src/commands/generate.command.ts`:
```ts
export function enableCqrs(projectRoot: string): void {
  const dddrc = loadDddrc(projectRoot);
  if (dddrc.cqrs) return;
  const pkgPath = path.join(projectRoot, 'package.json');
  const pkg = fs.readJSONSync(pkgPath);
  pkg.dependencies = { ...(pkg.dependencies ?? {}), '@nestjs/cqrs': '^10.2.7' };
  fs.writeJSONSync(pkgPath, pkg, { spaces: 2 });
  writeDddrc(projectRoot, { ...dddrc, cqrs: true });
  ensureCqrsModuleImported(path.join(projectRoot, 'src/app.module.ts'));
  console.log('Enabled @nestjs/cqrs for this project (updated package.json, .dddrc, app.module.ts). Run npm install.');
}
```
In the domain command action, call `enableCqrs(process.cwd())` when `opts.cqrs` is set, before building the model.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest test/integration/domain-generator.spec.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/templates/handler-cqrs.hbs src/templates/controller-cqrs.hbs src/drivers/orm/typeorm/templates/module.hbs src/generators/domain.generator.ts src/generators/module-registrar.ts src/commands/generate.command.ts test/integration/domain-generator.spec.ts
git commit -m "feat: @nestjs/cqrs mode with template variants and project sync

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 10: Prisma driver + schema merger

**Files:**
- Create: `src/drivers/orm/prisma/prisma.driver.ts`, `src/drivers/orm/prisma/templates/{repository-impl,mapper,module}.hbs`, `src/drivers/orm/prisma/schema-merger.ts`, `src/drivers/orm/prisma/schema-merger.spec.ts`
- Modify: `src/generators/domain.generator.ts` (export `flattenedVoColumns`, call `driver.mergeSchema` after writes), `test/integration/domain-generator.spec.ts` (prisma tests)

**Interfaces:**
- Consumes: `OrmDriver` contract (Task 6), `DomainModuleModel`
- Produces: `buildPrismaBlocks(model: DomainModuleModel): string[]`, `mergePrismaSchema(projectRoot: string, model: DomainModuleModel): void`

- [ ] **Step 1: Write failing tests**

`src/drivers/orm/prisma/schema-merger.spec.ts`:
```ts
import { buildPrismaBlocks } from './schema-merger';
import { buildDomainModuleFromConfig } from '../../../generators/model/from-config';

const defaults = { orm: 'prisma' as const, cqrs: false, crud: true };

describe('buildPrismaBlocks', () => {
  it('builds enum, model, and flattened VO columns', () => {
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
          { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
        ],
        crud: true,
      },
      'product',
      defaults,
    );
    const blocks = buildPrismaBlocks(model);
    expect(blocks.some((b) => b.includes('enum Category'))).toBe(true);
    const modelBlock = blocks.find((b) => b.startsWith('model Product'));
    expect(modelBlock).toContain('id String @id');
    expect(modelBlock).toContain('price_amount Float');
    expect(modelBlock).toContain('price_currency String');
    expect(modelBlock).toContain('category Category');
  });

  it('builds child models and relation columns', () => {
    const model = buildDomainModuleFromConfig(
      {
        relations: [
          {
            name: 'items',
            type: 'one-to-many',
            target: 'OrderItem',
            fields: [{ name: 'quantity', type: 'number', required: true }],
          },
          { name: 'tags', type: 'many-to-many', target: 'Tag' },
          { name: 'customer', type: 'one-to-one', target: 'Customer' },
        ],
        crud: false,
      },
      'order',
      defaults,
    );
    const blocks = buildPrismaBlocks(model);
    const child = blocks.find((b) => b.startsWith('model OrderItem'));
    expect(child).toContain('orderId String');
    expect(child).toContain('quantity Float');
    const parent = blocks.find((b) => b.startsWith('model Order'));
    expect(parent).toContain('tagIds String');
    expect(parent).toContain('customerId String?');
  });
});
```

Append to `test/integration/domain-generator.spec.ts`:
```ts
async function scaffoldPrisma(): Promise<string> {
  const dir = tmpRoot();
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'prisma', cqrs: false, git: false, install: false, force: false,
  });
  return path.join(dir, 'app');
}

it('generates a prisma repository and merges the schema', async () => {
  const root = await scaffoldPrisma();
  const model = buildDomainModuleFromConfig(
    {
      fields: [
        { name: 'name', type: 'string', required: true },
        { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
        { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
      ],
      crud: true,
    },
    'product',
    { orm: 'prisma', cqrs: false, crud: true },
  );
  const files = generateDomainModule(root, model);
  const repo = files.find((f) => f.path.endsWith('product.repository.ts'));
  expect(repo?.content).toContain('PrismaService');
  expect(repo?.content).toContain('this.prisma.product');
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf-8');
  expect(schema).toContain('model Product');
  expect(schema).toContain('price_amount Float');
  expect(schema).toContain('enum Category');
  assertParses(files);
});

it('does not merge the schema in dry-run mode', async () => {
  const root = await scaffoldPrisma();
  const model = buildDomainModuleFromConfig({ fields: [{ name: 'name', type: 'string' }], crud: true }, 'thing', {
    orm: 'prisma', cqrs: false, crud: true,
  });
  generateDomainModule(root, model, { dryRun: true });
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf-8');
  expect(schema).not.toContain('model Thing');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/drivers/orm/prisma/schema-merger.spec.ts test/integration/domain-generator.spec.ts -t 'prisma|Prisma'`
Expected: FAIL — module not found

- [ ] **Step 3: Implement schema-merger.ts**

```ts
import fs from 'fs-extra';
import path from 'path';
import { DomainModuleModel } from '../../../generators/model/module-model';
import { pascalCase, kebabCase } from '../../../utils/string.utils';
import { flattenedVoColumns } from '../../../generators/domain.generator';

function prismaScalarType(type: string): string {
  switch (type) {
    case 'string': return 'String';
    case 'number': return 'Float';
    case 'boolean': return 'Boolean';
    case 'Date': return 'DateTime';
    default: return 'String';
  }
}

function fieldLines(model: DomainModuleModel): string[] {
  const lines: string[] = [];
  for (const f of model.fields) {
    if (f.type === 'value-object') {
      for (const sub of flattenedVoColumns(f, model)) {
        lines.push(`  ${sub.name} ${sub.type === 'number' ? 'Float' : 'String'}${f.required ? '' : '?'}`);
      }
    } else if (f.type === 'enum') {
      lines.push(`  ${f.name} ${pascalCase(f.name)}${f.required ? '' : '?'}`);
    } else {
      lines.push(`  ${f.name} ${prismaScalarType(f.type)}${f.required ? '' : '?'}`);
    }
  }
  for (const r of model.relations) {
    if (r.type === 'one-to-one') lines.push(`  ${r.name}Id String?`);
    if (r.type === 'many-to-many') lines.push(`  ${r.name}Ids String`);
  }
  return lines;
}

function childModelBlocks(model: DomainModuleModel): string[] {
  return model.relations
    .filter((r) => r.type === 'one-to-many')
    .map((r) => {
      const lines = ['  id String @id', `  ${kebabCase(model.name)}Id String`];
      for (const f of r.fields ?? []) {
        lines.push(`  ${f.name} ${prismaScalarType(f.type === 'enum' ? 'string' : f.type)}${f.required ? '' : '?'}`);
      }
      return `model ${r.target} {\n${lines.join('\n')}\n}`;
    });
}

export function buildPrismaBlocks(model: DomainModuleModel): string[] {
  const blocks: string[] = [];
  for (const f of model.fields) {
    if (f.type === 'enum') {
      blocks.push(`enum ${pascalCase(f.name)} {\n${f.enumValues!.map((v) => `  ${v}`).join('\n')}\n}`);
    }
  }
  blocks.push(...childModelBlocks(model));
  blocks.push(`model ${model.name} {\n  id String @id\n${fieldLines(model).join('\n')}\n}`);
  return blocks;
}

export function mergePrismaSchema(projectRoot: string, model: DomainModuleModel): void {
  const schemaPath = path.join(projectRoot, 'prisma/schema.prisma');
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`prisma/schema.prisma not found in ${projectRoot}. Run "nestjs-hexagonal-ddd init" with --orm prisma first.`);
  }
  const existing = fs.readFileSync(schemaPath, 'utf-8');
  // Idempotent: re-running generate (e.g. with --force) must not duplicate blocks
  if (existing.includes(`model ${model.name} `)) return;
  fs.writeFileSync(schemaPath, `${existing.trimEnd()}\n\n${buildPrismaBlocks(model).join('\n\n')}\n`);
}
```

- [ ] **Step 4: Implement the Prisma driver + templates**

`src/drivers/orm/prisma/prisma.driver.ts`:
```ts
import { OrmDriver } from '../orm-driver';
import { mergePrismaSchema } from './schema-merger';

export const prismaDriver: OrmDriver = {
  name: 'prisma',
  templates: {
    repositoryImpl: 'drivers/orm/prisma/repository-impl',
    mapper: 'drivers/orm/prisma/mapper',
    module: 'drivers/orm/prisma/module',
  },
  mergeSchema: (projectRoot, model) => {
    mergePrismaSchema(projectRoot, model);
  },
};
```

`src/drivers/orm/prisma/templates/repository-impl.hbs`:
```hbs
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { {{name}} } from '../../../../domain/{{kebabName}}/entity/{{kebabName}}.entity';
import { {{name}}RepositoryPort } from '../../../../domain/{{kebabName}}/repository/{{kebabName}}.repository.port';
import { {{name}}Mapper } from './{{kebabName}}.mapper';

@Injectable()
export class {{name}}Repository implements {{name}}RepositoryPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mapper: {{name}}Mapper,
  ) {}

  public async save(entity: {{name}}): Promise<void> {
    await this.prisma.{{camelPlural}}.upsert({
      where: { id: entity.id },
      create: this.mapper.toPersistence(entity),
      update: this.mapper.toPersistence(entity),
    });
  }

  public async findById(id: string): Promise<{{name}} | null> {
    const row = await this.prisma.{{camelPlural}}.findUnique({ where: { id } });
    return row ? this.mapper.toDomain(row) : null;
  }

  public async findAll(): Promise<{{name}}[]> {
    const rows = await this.prisma.{{camelPlural}}.findMany();
    return rows.map((row) => this.mapper.toDomain(row));
  }

  public async delete(id: string): Promise<void> {
    await this.prisma.{{camelPlural}}.delete({ where: { id } }).catch(() => undefined);
  }
}
```

`src/drivers/orm/prisma/templates/mapper.hbs`:
```hbs
import { Prisma } from '@prisma/client';
import { {{name}} as {{name}}Model } from '@prisma/client';
import { {{name}} } from '../../../../domain/{{kebabName}}/entity/{{kebabName}}.entity';
{{#each voImports}}import { {{vo}} } from '{{path}}';
{{/each}}

export class {{name}}Mapper {
  public toDomain(p: {{name}}Model): {{name}} {
    return {{name}}.hydrate({
      id: p.id,
{{#each domainArgs}}
      {{name}}: {{value}},
{{/each}}
{{#each relationDomainArgs}}
      {{name}}: {{value}},
{{/each}}
    });
  }

  public toPersistence(entity: {{name}}): Prisma.{{name}}UncheckedCreateInput {
    return {
      id: entity.id,
{{#each persistenceArgs}}
      {{name}}: {{value}},
{{/each}}
{{#each relationPersistenceArgs}}
      {{name}}: {{value}},
{{/each}}
    };
  }
}
```

`src/drivers/orm/prisma/templates/module.hbs`:
```hbs
{{> imports imports=this.imports}}
@Module({
{{#if cqrs}}
  imports: [CqrsModule],
{{/if}}
  providers: [
    {{name}}Mapper,
    {{name}}Repository,
    { provide: {{SCREAMING_NAME}}_REPOSITORY_PORT, useClass: {{name}}Repository },
{{#each handlerNames}}
    {{this}},
{{/each}}
  ],
})
export class {{name}}Module {}
```
`moduleImports` for prisma — the shared function gains an ORM branch (prisma needs no `TypeOrmModule` import because `PrismaModule` is `@Global`):
```ts
if (model.orm === 'typeorm') {
  imports.push({ statement: `{ TypeOrmModule } from '@nestjs/typeorm'` });
}
```

In `src/generators/domain.generator.ts`:
1. Change `function flattenedVoColumns` to `export function flattenedVoColumns`.
2. In `generateDomainModule`, after the write loop:
```ts
if (!opts.dryRun) {
  getOrmDriver(model.orm).mergeSchema?.(projectRoot, model);
}
```
3. Add `camelPlural: camelCase(pluralize(model.name))` to the base render data (import `camelCase`).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest src/drivers/orm/prisma/schema-merger.spec.ts test/integration/domain-generator.spec.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/drivers/orm/prisma/ src/generators/domain.generator.ts test/integration/domain-generator.spec.ts
git commit -m "feat: prisma driver with schema merging

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 11: generate use-case

**Files:**
- Create: `src/generators/model/use-case-parse.ts`, `src/generators/model/use-case-parse.spec.ts`, `src/generators/use-case.generator.ts`, `src/templates/query.hbs`
- Modify: `src/templates/handler.hbs` + `src/templates/handler-cqrs.hbs` (add `custom` mode), `src/generators/module-registrar.ts` (`addProviderToModule`), `src/commands/generate.command.ts` (use-case subcommand), `test/integration/use-case-generator.spec.ts` (new)

**Interfaces:**
- Consumes: `UseCaseModel` (Task 4), `addProviderToModule`
- Produces: `parseFieldsSpec(spec: string): FieldModel[]`, `generateUseCase(projectRoot: string, model: UseCaseModel, opts?: WriteOptions): GeneratedFile[]`

- [ ] **Step 1: Write failing tests**

`src/generators/model/use-case-parse.spec.ts`:
```ts
import { parseFieldsSpec } from './use-case-parse';

describe('parseFieldsSpec', () => {
  it('parses name:type pairs with required markers', () => {
    expect(parseFieldsSpec('orderId:string,reason:string')).toEqual([
      { name: 'orderId', type: 'string', required: false },
      { name: 'reason', type: 'string', required: false },
    ]);
    expect(parseFieldsSpec('orderId:string!')).toEqual([{ name: 'orderId', type: 'string', required: true }]);
    expect(parseFieldsSpec('amount:number!')).toEqual([{ name: 'amount', type: 'number', required: true }]);
  });
  it('defaults type to string and handles empty spec', () => {
    expect(parseFieldsSpec('reason')).toEqual([{ name: 'reason', type: 'string', required: false }]);
    expect(parseFieldsSpec('')).toEqual([]);
  });
  it('rejects non-primitive types', () => {
    expect(() => parseFieldsSpec('x:enum')).toThrow(/string, number, boolean, Date/);
  });
});
```

`test/integration/use-case-generator.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Project } from 'ts-morph';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';
import { generateUseCase } from '../../src/generators/use-case.generator';
import { UseCaseModel } from '../../src/generators/model/module-model';

async function scaffoldWithOrder(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-usecase-'));
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  const root = path.join(dir, 'app');
  generateDomainModule(root, buildDomainModuleFromConfig({ crud: true }, 'order', { orm: 'typeorm', cqrs: false, crud: true }));
  return root;
}

function assertParses(files: Array<{ path: string; content: string }>): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true, useInMemoryFileSystem: true });
  for (const f of files) {
    const sf = project.createSourceFile(path.basename(f.path), f.content);
    expect(sf.getDiagnostics().map((d) => d.getMessageText().toString())).toEqual([]);
  }
}

describe('generateUseCase', () => {
  it('generates a query use case and registers the handler in the module', async () => {
    const root = await scaffoldWithOrder();
    const model: UseCaseModel = {
      name: 'GetOrderDetails',
      module: 'Order',
      fields: [{ name: 'orderId', type: 'string', required: true }],
      returnsData: true,
      cqrs: false,
    };
    const files = generateUseCase(root, model);
    const relative = new Set(files.map((f) => path.relative(root, f.path)));
    expect(relative.has(path.join('src/application/order/query/get-order-details.query.ts'))).toBe(true);
    expect(relative.has(path.join('src/application/order/handler/get-order-details.handler.ts'))).toBe(true);
    const moduleFile = fs.readFileSync(path.join(root, 'src/infrastructure/order/config/order.module.ts'), 'utf-8');
    expect(moduleFile).toContain('GetOrderDetailsHandler');
    assertParses(files);
  });

  it('generates a command with an associated domain event', async () => {
    const root = await scaffoldWithOrder();
    const model: UseCaseModel = {
      name: 'CancelOrder',
      module: 'Order',
      fields: [
        { name: 'orderId', type: 'string', required: true },
        { name: 'reason', type: 'string', required: false },
      ],
      returnsData: false,
      eventName: 'OrderCancelled',
      cqrs: false,
    };
    const files = generateUseCase(root, model);
    const relative = new Set(files.map((f) => path.relative(root, f.path)));
    expect(relative.has(path.join('src/application/order/command/cancel-order.command.ts'))).toBe(true);
    expect(relative.has(path.join('src/domain/order/event/order-cancelled.event.ts'))).toBe(true);
    const handler = files.find((f) => f.path.endsWith('cancel-order.handler.ts'));
    expect(handler?.content).toContain('OrderCancelled');
    assertParses(files);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/generators/model/use-case-parse.spec.ts test/integration/use-case-generator.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement use-case-parse.ts and query.hbs**

```ts
import { FieldModel, FieldType } from './field';

const USE_CASE_TYPES: FieldType[] = ['string', 'number', 'boolean', 'Date'];

export function parseFieldsSpec(spec: string): FieldModel[] {
  if (!spec.trim()) return [];
  return spec.split(',').map((raw) => {
    const [rawName, rawType = 'string'] = raw.trim().split(':');
    if (!rawName) throw new Error(`Invalid field spec "${raw}": expected name:type (e.g. "orderId:string!")`);
    const required = rawType.endsWith('!');
    const type = (required ? rawType.slice(0, -1) : rawType) as FieldType;
    if (!USE_CASE_TYPES.includes(type)) {
      throw new Error(`Field "${rawName}": use-case fields must be one of ${USE_CASE_TYPES.join(', ')}, got "${type}"`);
    }
    return { name: rawName, type, required };
  });
}
```

`src/templates/query.hbs` (same shape as command.hbs):
```hbs
{{> imports imports=this.imports}}
export class {{className}} {
  constructor(
{{#each params}}
    public readonly {{name}}: {{type}},
{{/each}}
  ) {}
}
```

- [ ] **Step 4: Implement use-case.generator.ts**

```ts
import path from 'path';
import { loadDddrc } from '../config/dddrc';
import { kebabCase, pascalCase } from '../utils/string.utils';
import { listConflicts, writeFile, WriteOptions } from '../utils/file.utils';
import { renderTemplate } from './render';
import { UseCaseModel } from './model/module-model';
import { GeneratedFile } from './domain.generator';
import { addProviderToModule } from './module-registrar';

export function generateUseCase(projectRoot: string, model: UseCaseModel, opts: WriteOptions = {}): GeneratedFile[] {
  loadDddrc(projectRoot);
  const kebabModule = kebabCase(model.module);
  const kebabName = kebabCase(model.name);
  const kind = model.returnsData ? 'query' : 'command';
  const className = model.returnsData ? `${model.name}Query` : `${model.name}Command`;
  const handlerName = `${model.name}Handler`;
  const params = model.fields.map((f) => ({ name: f.name, type: f.type === 'Date' ? 'Date' : f.type }));
  const handlerTemplate = model.cqrs ? 'handler-cqrs' : 'handler';

  const files: GeneratedFile[] = [];
  files.push({
    path: `src/application/${kebabModule}/${kind}/${kebabName}.${kind}.ts`,
    content: renderTemplate(kind === 'command' ? 'command' : 'query', { imports: [], className, params }, { projectRoot }),
  });
  files.push({
    path: `src/application/${kebabModule}/handler/${kebabName}.handler.ts`,
    content: renderTemplate(handlerTemplate, {
      imports: model.cqrs
        ? [
            { statement: `{ ${model.returnsData ? 'QueryHandler' : 'CommandHandler'} } from '@nestjs/cqrs'` },
            { statement: `{ ${className} } from '../${kind}/${kebabName}.${kind}'` },
          ]
        : [
            { statement: `{ Injectable } from '@nestjs/common'` },
            { statement: `{ ${className} } from '../${kind}/${kebabName}.${kind}'` },
          ],
      className: handlerName,
      mode: 'custom',
      commandName: className,
      queryName: className,
      useCaseName: model.name,
      eventName: model.eventName,
      customBody: [
        `    // TODO: implement the ${model.name} use case`,
        '    // Inject dependencies via the constructor and call ports to execute business logic',
      ].join('\n'),
    }, { projectRoot }),
  });
  if (model.eventName) {
    files.push({
      path: `src/domain/${kebabModule}/event/${kebabCase(model.eventName)}.event.ts`,
      content: renderTemplate('event', { name: model.eventName, payloadFields: [] }, { projectRoot }),
    });
  }

  const conflicts = listConflicts(files.map((f) => path.join(projectRoot, f.path)));
  if (conflicts.length > 0 && !opts.force) {
    throw new Error(`Files already exist:\n  ${conflicts.join('\n  ')}\nUse --force to overwrite.`);
  }
  if (!opts.dryRun) {
    for (const f of files) writeFile(path.join(projectRoot, f.path), f.content, opts);
    addProviderToModule(
      path.join(projectRoot, `src/infrastructure/${kebabModule}/config/${kebabModule}.module.ts`),
      handlerName,
      `../../../application/${kebabModule}/handler/${kebabName}.handler`,
    );
  }
  return files;
}
```

- [ ] **Step 5: Add the custom mode to handler templates + addProviderToModule**

In `src/templates/handler.hbs`, append before the final `}`:
```hbs
{{#if (eq mode 'custom')}}
  public async execute(command: {{commandName}}): Promise<void> {
{{customBody}}
  }
{{/if}}
```
Same block in `handler-cqrs.hbs` — the decorator goes in the decorator section BEFORE `export class` (next to the mode decorator conditionals from Task 9), and the execute body goes before the final `}`:
```hbs
{{! decorator section, before "export class" }}
{{#if (eq mode 'custom')}}
{{#if returnsData}}
@QueryHandler({{queryName}})
{{else}}
@CommandHandler({{commandName}})
{{/if}}
{{/if}}
```
```hbs
{{! body section, before the final "}" of the class }}
{{#if (eq mode 'custom')}}
  public async execute(command: {{commandName}}): Promise<void> {
{{customBody}}
  }
{{/if}}
```
(custom CQRS handler render data adds `returnsData: model.returnsData`).

In `src/generators/module-registrar.ts`:
```ts
export function addProviderToModule(nestModulePath: string, providerName: string, moduleSpecifier: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(nestModulePath);
  sourceFile.addImportDeclaration({ moduleSpecifier, namedImports: [providerName] });
  const classDecl = sourceFile.getClasses()[0];
  const decorator = classDecl?.getDecorator('Module');
  if (!decorator) throw new Error(`@Module decorator not found in ${nestModulePath}`);
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const providersProp = obj.getProperty('providers') as PropertyAssignment | undefined;
  if (!providersProp) {
    obj.addPropertyAssignment({ name: 'providers', initializer: `[${providerName}]` });
  } else {
    (providersProp.getInitializerOrThrow() as ArrayLiteralExpression).addElement(providerName);
  }
  sourceFile.saveSync();
}
```

- [ ] **Step 6: Add the use-case subcommand**

In `src/commands/generate.command.ts`, inside `registerGenerateCommand`:
```ts
generate
  .command('use-case')
  .argument('<name>', 'use case name, e.g. CancelOrder')
  .requiredOption('--module <name>', 'target module, e.g. order')
  .option('--event [name]', 'generate an associated domain event (event name)')
  .option('--fields <spec>', 'command fields: "orderId:string,reason:string"')
  .option('--return', 'generate a Query instead of a Command (reads data)')
  .option('--dry-run', 'preview output')
  .action(async (name: string, opts: { module: string; event?: string; fields?: string; return?: boolean; dryRun: boolean }) => {
    const dddrc = loadDddrc(process.cwd());
    if (opts.event !== undefined && opts.event === true) {
      throw new Error('--event requires the event name in non-interactive mode, e.g. --event OrderCancelled');
    }
    const model: UseCaseModel = {
      name: pascalCase(name),
      module: pascalCase(opts.module),
      fields: opts.fields ? parseFieldsSpec(opts.fields) : [],
      returnsData: !!opts.return,
      eventName: typeof opts.event === 'string' ? pascalCase(opts.event) : undefined,
      cqrs: dddrc.cqrs,
    };
    const files = generateUseCase(process.cwd(), model, { dryRun: opts.dryRun });
    if (opts.dryRun) {
      for (const f of files) console.log(`📄 ${f.path}\n---\n${f.content}\n---`);
    } else {
      console.log(`Generated ${files.length} files for use case ${model.name}.`);
    }
  });
```
(add `import { UseCaseModel } from '../generators/model/module-model';`, `import { pascalCase } from '../utils/string.utils';` and `import { parseFieldsSpec } from '../generators/model/use-case-parse';` and `import { generateUseCase } from '../generators/use-case.generator';`)

- [ ] **Step 7: Run tests to verify they pass**

Run: `npx jest src/generators/model/use-case-parse.spec.ts test/integration/use-case-generator.spec.ts`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add src/generators/model/use-case-parse.ts src/generators/model/use-case-parse.spec.ts src/generators/use-case.generator.ts src/templates/query.hbs src/templates/handler.hbs src/templates/handler-cqrs.hbs src/generators/module-registrar.ts src/commands/generate.command.ts test/integration/use-case-generator.spec.ts
git commit -m "feat: generate use-case command with fields spec and domain events

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 12: verify command

**Files:**
- Create: `src/verifier/ast-parser.ts`, `src/verifier/rules.ts`, `src/verifier/verifier.ts`, `src/verifier/reporters.ts`, `src/verifier/reporters.spec.ts`, `src/commands/verify.command.ts`, `test/integration/verifier.spec.ts`
- Modify: `src/cli.ts` (register verify)

**Interfaces:**
- Consumes: `loadDddrc`, `LayerName` (Task 3)
- Produces: `analyzeImports`, `checkImport`, `verifyProject`, `formatText`, `formatJson`, `formatJunit`, `Violation` (signatures in Shared interfaces)

- [ ] **Step 1: Write failing tests**

`test/integration/verifier.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { defaultDddrc, writeDddrc } from '../../src/config/dddrc';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';
import { verifyProject } from '../../src/verifier/verifier';

function fixtureWithViolations(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-verify-'));
  writeDddrc(dir, defaultDddrc());
  fs.outputFileSync(
    path.join(dir, 'src/domain/order/entity/order.entity.ts'),
    "import { OrderRepository } from '../../infrastructure/order/repository/order.repository';\nexport class Order {}\n",
  );
  fs.outputFileSync(path.join(dir, 'src/infrastructure/order/repository/order.repository.ts'), 'export class OrderRepository {}\n');
  fs.outputFileSync(
    path.join(dir, 'src/application/order/handler/create.handler.ts'),
    "import { OrderRepository } from '../../infrastructure/order/repository/order.repository';\nexport class CreateHandler {}\n",
  );
  return dir;
}

describe('verifyProject', () => {
  it('reports domain→infrastructure as error and application→impl as warning', () => {
    const violations = verifyProject(fixtureWithViolations());
    expect(violations).toHaveLength(2);
    expect(violations[0]).toMatchObject({ severity: 'error', line: 1 });
    expect(violations[0].rule).toContain('cannot import infrastructure');
    expect(violations[1]).toMatchObject({ severity: 'warning', line: 1 });
    expect(violations[1].rule).toContain('port');
  });

  it('passes a clean generated project', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-verify-clean-'));
    await generateProject(path.join(dir, 'app'), {
      projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
    });
    const root = path.join(dir, 'app');
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'value-object', valueObject: 'Money' },
          { name: 'category', type: 'enum', values: ['a', 'b'] },
        ],
        relations: [{ name: 'items', type: 'one-to-many', target: 'OrderItem', fields: [{ name: 'quantity', type: 'number' }] }],
        crud: true,
      },
      'order',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    generateDomainModule(root, model);
    expect(verifyProject(root)).toEqual([]);
  });

  it('filters by module', () => {
    const root = fixtureWithViolations();
    const violations = verifyProject(root, { module: 'user' });
    expect(violations).toEqual([]);
  });
});
```

`src/verifier/reporters.spec.ts`:
```ts
import { formatText, formatJson, formatJunit } from './reporters';
import { Violation } from './verifier';

const violation: Violation = {
  file: 'src/domain/order/entity/order.entity.ts',
  line: 5,
  imported: '../infrastructure/order.repository',
  rule: 'Domain layer cannot import infrastructure layer',
  severity: 'error',
};

describe('reporters', () => {
  it('formats text with the spec style', () => {
    const out = formatText([violation]);
    expect(out).toContain('❌ src/domain/order/entity/order.entity.ts:5');
    expect(out).toContain('Domain layer cannot import infrastructure layer');
  });
  it('formats empty text', () => {
    expect(formatText([])).toContain('No architecture violations');
  });
  it('formats json as parseable structure', () => {
    const parsed = JSON.parse(formatJson([violation]));
    expect(parsed.violations).toHaveLength(1);
    expect(parsed.violations[0].severity).toBe('error');
  });
  it('formats junit xml', () => {
    const out = formatJunit([violation]);
    expect(out).toContain('<testsuite');
    expect(out).toContain('failure');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/integration/verifier.spec.ts src/verifier/reporters.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement ast-parser.ts, rules.ts, verifier.ts, reporters.ts**

`src/verifier/verifier.ts`:
```ts
export interface Violation {
  file: string;
  line: number;
  imported: string;
  rule: string;
  severity: 'error' | 'warning';
}
```
(The interface lives here so rules.ts can `import type` from it without a runtime cycle.)

`src/verifier/ast-parser.ts`:
```ts
import fs from 'fs-extra';
import path from 'path';
import { Project, SourceFile } from 'ts-morph';
import { DddrcConfig, LayerName, LAYER_NAMES } from '../config/dddrc';

export interface ImportInfo {
  from: string;
  raw: string;
  targetFile: string | null;
  targetLayer: LayerName | null;
  line: number;
}

export function layerOf(filePath: string, layers: DddrcConfig['layers'], projectRoot: string): LayerName | null {
  const rel = path.relative(projectRoot, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  for (const layer of LAYER_NAMES) {
    const layerRel = path.relative(path.join(projectRoot, layers[layer]), filePath);
    if (layerRel !== '' && !layerRel.startsWith('..') && !path.isAbsolute(layerRel)) {
      return layer;
    }
  }
  return null;
}

function resolveSpecifier(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null; // npm package or alias — not a layer import
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function analyzeImports(projectRoot: string, files: string[], layers: DddrcConfig['layers']): ImportInfo[] {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFiles: SourceFile[] = [];
  for (const f of files) sourceFiles.push(project.addSourceFileAtPath(f));
  const infos: ImportInfo[] = [];
  for (const sf of sourceFiles) {
    for (const imp of sf.getImportDeclarations()) {
      const specifier = imp.getModuleSpecifierValue();
      const target = resolveSpecifier(sf.getFilePath(), specifier);
      infos.push({
        from: sf.getFilePath(),
        raw: specifier,
        targetFile: target,
        targetLayer: target ? layerOf(target, layers, projectRoot) : null,
        line: imp.getStartLineNumber(),
      });
    }
  }
  return infos;
}
```

`src/verifier/rules.ts`:
```ts
import { DddrcConfig, LayerName } from '../config/dddrc';
import { capitalize } from '../utils/string.utils';
import { ImportInfo } from './ast-parser';
import type { Violation } from './verifier';

export function isRepositoryImplementation(targetFile: string | null): boolean {
  return !!targetFile && /[/\\]repository[/\\][^/\\]*repository\.ts$/.test(targetFile) && !/\.port\.ts$/.test(targetFile);
}

export function checkImport(info: ImportInfo, fromLayer: LayerName, config: DddrcConfig): Violation | null {
  if (info.targetLayer && !config.importRules[fromLayer].includes(info.targetLayer)) {
    return {
      file: info.from,
      line: info.line,
      imported: info.raw,
      rule: `${capitalize(fromLayer)} layer cannot import ${info.targetLayer} layer`,
      severity: 'error',
    };
  }
  if (fromLayer === 'application' && isRepositoryImplementation(info.targetFile)) {
    return {
      file: info.from,
      line: info.line,
      imported: info.raw,
      rule: 'Application layer should import the repository port (…/repository/….repository.port.ts) instead of the implementation',
      severity: 'warning',
    };
  }
  return null;
}
```

`src/verifier/verifier.ts` (rest of file):
```ts
import fs from 'fs-extra';
import path from 'path';
import { globSync } from 'glob';
import { DddrcConfig, LAYER_NAMES, loadDddrc } from '../config/dddrc';
import { kebabCase } from '../utils/string.utils';
import { analyzeImports, layerOf } from './ast-parser';
import { checkImport } from './rules';

export function collectProjectFiles(projectRoot: string, config: DddrcConfig, module?: string): string[] {
  const files: string[] = [];
  for (const layer of LAYER_NAMES) {
    const root = path.join(projectRoot, config.layers[layer]);
    if (!fs.existsSync(root)) continue;
    for (const file of globSync('**/*.ts', { cwd: root })) {
      const abs = path.join(root, file);
      if (abs.includes(`${path.sep}node_modules${path.sep}`)) continue;
      if (module && !abs.includes(`${path.sep}${kebabCase(module)}${path.sep}`)) continue;
      files.push(abs);
    }
  }
  return files;
}

export function verifyProject(projectRoot: string, opts: { module?: string } = {}): Violation[] {
  const config = loadDddrc(projectRoot);
  const files = collectProjectFiles(projectRoot, config, opts.module);
  const imports = analyzeImports(projectRoot, files, config.layers);
  const violations: Violation[] = [];
  for (const info of imports) {
    const fromLayer = layerOf(info.from, config.layers, projectRoot);
    if (!fromLayer) continue;
    const v = checkImport(info, fromLayer, config);
    if (v) violations.push({ ...v, file: path.relative(projectRoot, v.file) });
  }
  return violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
```

`src/verifier/reporters.ts`:
```ts
import type { Violation } from './verifier';

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function formatText(violations: Violation[]): string {
  if (violations.length === 0) return '✔ No architecture violations found.';
  return violations
    .map((v) => `${v.severity === 'error' ? '❌' : '⚠️'} ${v.file}:${v.line}\n   Import: ${v.imported}\n   ${v.rule}`)
    .join('\n\n');
}

export function formatJson(violations: Violation[]): string {
  return JSON.stringify({ violations }, null, 2);
}

export function formatJunit(violations: Violation[]): string {
  const failures = violations
    .map((v) => `    <failure file="${escapeXml(v.file)}" line="${v.line}" type="${v.severity}">${escapeXml(v.rule)}</failure>`)
    .join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<testsuite name="ddd-verify" tests="${violations.length}" failures="${violations.length}">\n${failures}\n</testsuite>\n`
  );
}
```

`src/commands/verify.command.ts`:
```ts
import { Command } from 'commander';
import { verifyProject } from '../verifier/verifier';
import { formatText, formatJson, formatJunit } from '../verifier/reporters';

export function registerVerifyCommand(program: Command): void {
  program
    .command('verify')
    .description('check that imports respect layer boundaries defined in .dddrc')
    .option('--module <name>', 'check only a specific module')
    .option('--format <type>', 'output format: text, json, junit', 'text')
    .action(async (opts: { module?: string; format: string }) => {
      const violations = verifyProject(process.cwd(), { module: opts.module });
      if (opts.format === 'json') console.log(formatJson(violations));
      else if (opts.format === 'junit') console.log(formatJunit(violations));
      else console.log(formatText(violations));
      if (violations.some((v) => v.severity === 'error')) process.exitCode = 1;
    });
}
```

- [ ] **Step 4: Register the command in cli.ts**

```ts
import { registerVerifyCommand } from './commands/verify.command';
// inside buildProgram(): registerVerifyCommand(program);
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run build && npx jest test/integration/verifier.spec.ts src/verifier/reporters.spec.ts`
Expected: PASS — including the clean-generated-project test (this proves amendments 1–2 make the generated code rule-compliant)

- [ ] **Step 6: Commit**

```bash
git add src/verifier/ src/commands/verify.command.ts src/cli.ts test/integration/verifier.spec.ts
git commit -m "feat: verify command enforcing layer boundaries with three output formats

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 13: doc command

**Files:**
- Create: `src/doc/extractor.ts`, `src/doc/markdown.ts`, `src/doc/plantuml.ts`, `src/doc/extractor.spec.ts`, `src/commands/doc.command.ts`
- Modify: `src/cli.ts` (register doc)

**Interfaces:**
- Consumes: `loadDddrc` (Task 3)
- Produces: `ModuleDoc`, `extractModuleDoc(projectRoot: string, moduleName: string): ModuleDoc`, `renderMarkdownDoc(doc: ModuleDoc): string`, `renderPlantUmlDoc(doc: ModuleDoc): string`

- [ ] **Step 1: Write failing tests**

`src/doc/extractor.spec.ts`:
```ts
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { generateProject } from '../generators/project.generator';
import { generateDomainModule } from '../generators/domain.generator';
import { buildDomainModuleFromConfig } from '../generators/model/from-config';
import { extractModuleDoc } from './extractor';
import { renderMarkdownDoc } from './markdown';
import { renderPlantUmlDoc } from './plantuml';

async function scaffoldWithOrder(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-doc-'));
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  const root = path.join(dir, 'app');
  const model = buildDomainModuleFromConfig(
    {
      fields: [
        { name: 'name', type: 'string', required: true },
        { name: 'price', type: 'value-object', valueObject: 'Money' },
      ],
      valueObjects: [{ name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] }],
      events: ['OrderCreated'],
      crud: true,
    },
    'order',
    { orm: 'typeorm', cqrs: false, crud: true },
  );
  generateDomainModule(root, model);
  return root;
}

describe('extractModuleDoc', () => {
  it('extracts the module inventory from source files', async () => {
    const root = await scaffoldWithOrder();
    const doc = extractModuleDoc(root, 'order');
    expect(doc.entities).toEqual(['Order']);
    expect(doc.valueObjects).toContain('Address');
    expect(doc.useCases).toContain('CreateOrder');
    expect(doc.useCases).toContain('GetOrder');
    expect(doc.repositoryPorts).toEqual(['OrderRepositoryPort']);
    expect(doc.events).toEqual(['OrderCreated']);
  });

  it('renders markdown in the spec 4.5 layout', async () => {
    const root = await scaffoldWithOrder();
    const md = renderMarkdownDoc(extractModuleDoc(root, 'order'));
    expect(md).toContain('# Module: Order');
    expect(md).toContain('## Entities');
    expect(md).toContain('## Use Cases');
    expect(md).toContain('## Repository');
    expect(md).toContain('## Events');
  });

  it('renders a plantuml class diagram', async () => {
    const root = await scaffoldWithOrder();
    const puml = renderPlantUmlDoc(extractModuleDoc(root, 'order'));
    expect(puml).toContain('@startuml');
    expect(puml).toContain('class Order');
    expect(puml).toContain('@enduml');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/doc/extractor.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement extractor.ts**

```ts
import path from 'path';
import { globSync } from 'glob';
import { Project } from 'ts-morph';
import { loadDddrc } from '../config/dddrc';
import { kebabCase, pascalCase } from '../utils/string.utils';

export interface ModuleDoc {
  module: string;
  entities: string[];
  valueObjects: string[];
  useCases: string[];
  repositoryPorts: string[];
  events: string[];
}

function classNameOf(filePath: string): string | null {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sf = project.addSourceFileAtPath(filePath);
  return sf.getClasses()[0]?.getName() ?? sf.getInterfaces()[0]?.getName() ?? null;
}

function scan(projectRoot: string, pattern: string): string[] {
  const names: string[] = [];
  for (const file of globSync(pattern, { cwd: projectRoot })) {
    const name = classNameOf(path.join(projectRoot, file));
    if (name) names.push(name);
  }
  return names.sort();
}

export function extractModuleDoc(projectRoot: string, moduleName: string): ModuleDoc {
  const config = loadDddrc(projectRoot);
  const kebab = kebabCase(moduleName);
  const entries = scan(projectRoot, path.join(config.layers.domain, kebab, 'entity', '*.entity.ts'));
  const vos = [
    ...scan(projectRoot, path.join(config.layers.domain, kebab, 'value-object', '*.vo.ts')),
  ];
  const useCases = scan(projectRoot, path.join(config.layers.application, kebab, 'handler', '*.handler.ts'))
    .map((name) => name.replace(/Handler$/, ''))
    .sort();
  const ports = scan(projectRoot, path.join(config.layers.domain, kebab, 'repository', '*.repository.port.ts'));
  const events = scan(projectRoot, path.join(config.layers.domain, kebab, 'event', '*.event.ts'));
  return {
    module: pascalCase(moduleName),
    entities: entries,
    valueObjects: vos,
    useCases,
    repositoryPorts: ports,
    events,
  };
}
```

`src/doc/markdown.ts`:
```ts
import { ModuleDoc } from './extractor';

export function renderMarkdownDoc(doc: ModuleDoc): string {
  const lines: string[] = [];
  lines.push(`# Module: ${doc.module}`, '');
  lines.push('## Entities');
  for (const e of doc.entities) lines.push(`- **${e}**`);
  lines.push('', '## Value Objects');
  for (const v of doc.valueObjects) lines.push(`- **${v}**`);
  lines.push('', '## Use Cases');
  for (const u of doc.useCases) lines.push(`- ${u}`);
  lines.push('', '## Repository');
  for (const p of doc.repositoryPorts) lines.push(`- ${p}`);
  lines.push('', '## Events');
  for (const ev of doc.events) lines.push(`- ${ev}`);
  lines.push('');
  return lines.join('\n');
}
```

`src/doc/plantuml.ts`:
```ts
import { ModuleDoc } from './extractor';

export function renderPlantUmlDoc(doc: ModuleDoc): string {
  const lines: string[] = ['@startuml', `title Module: ${doc.module}`, ''];
  lines.push('package "domain" {');
  for (const e of doc.entities) lines.push(`  class ${e}`);
  for (const v of doc.valueObjects) lines.push(`  class ${v}`);
  for (const ev of doc.events) lines.push(`  class ${ev}`);
  for (const p of doc.repositoryPorts) lines.push(`  interface ${p}`);
  lines.push('}');
  lines.push('package "application" {');
  for (const u of doc.useCases) lines.push(`  class ${u}`);
  lines.push('}');
  lines.push('', '@enduml', '');
  return lines.join('\n');
}
```

`src/commands/doc.command.ts`:
```ts
import { Command } from 'commander';
import fs from 'fs-extra';
import path from 'path';
import { extractModuleDoc } from '../doc/extractor';
import { renderMarkdownDoc } from '../doc/markdown';
import { renderPlantUmlDoc } from '../doc/plantuml';

export function registerDocCommand(program: Command): void {
  program
    .command('doc')
    .description('generate Markdown or PlantUML documentation for a module')
    .requiredOption('--module <name>', 'module to document, e.g. order')
    .option('--format <type>', 'markdown or plantuml', 'markdown')
    .option('--output <path>', 'output directory', './docs')
    .action(async (opts: { module: string; format: string; output: string }) => {
      const doc = extractModuleDoc(process.cwd(), opts.module);
      fs.ensureDirSync(opts.output);
      if (opts.format === 'plantuml') {
        const out = path.join(opts.output, `${doc.module.toLowerCase()}.puml`);
        fs.writeFileSync(out, renderPlantUmlDoc(doc));
        console.log(`Written ${out}`);
      } else if (opts.format === 'markdown') {
        const out = path.join(opts.output, `${doc.module.toLowerCase()}.md`);
        fs.writeFileSync(out, renderMarkdownDoc(doc));
        console.log(`Written ${out}`);
      } else {
        throw new Error(`--format must be "markdown" or "plantuml", got "${opts.format}"`);
      }
    });
}
```

- [ ] **Step 4: Register the command in cli.ts**

```ts
import { registerDocCommand } from './commands/doc.command';
// inside buildProgram(): registerDocCommand(program);
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest src/doc/extractor.spec.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/doc/ src/commands/doc.command.ts src/cli.ts
git commit -m "feat: doc command generating markdown and plantuml from source scan

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 14: Template override + --list-templates

**Files:**
- Modify: `src/generators/render.ts` (`listTemplateNames`, `listOverriddenTemplates`), `src/commands/generate.command.ts` (`--list-templates`), `src/generators/render.spec.ts`, `test/integration/domain-generator.spec.ts`

**Interfaces:**
- Produces: `listTemplateNames(): string[]`, `listOverriddenTemplates(projectRoot: string): string[]`

- [ ] **Step 1: Write failing tests**

Append to `src/generators/render.spec.ts`:
```ts
it('lists built-in template names', () => {
  const names = listTemplateNames();
  expect(names).toContain('entity');
  expect(names).toContain('repository-port');
  expect(names).toContain('handler');
  expect(names).toContain('controller');
});

it('lists overridden templates in a project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-render-'));
  fs.outputFileSync(path.join(dir, '.ddd/templates/entity.hbs'), 'custom');
  expect(listOverriddenTemplates(dir)).toEqual(['entity']);
  expect(listOverriddenTemplates(path.join(dir, 'nested'))).toEqual([]);
});
```

Append to `test/integration/domain-generator.spec.ts`:
```ts
it('uses a project-level template override for entity generation', async () => {
  const root = await scaffold();
  fs.outputFileSync(
    path.join(root, '.ddd/templates/entity.hbs'),
    '// CUSTOM ENTITY {{name}} {{#each fields}}field {{name}};{{/each}}',
  );
  const model = buildDomainModuleFromConfig({ fields: [{ name: 'title', type: 'string' }], crud: false }, 'post', {
    orm: 'typeorm', cqrs: false, crud: false,
  });
  const files = generateDomainModule(root, model);
  const entity = files.find((f) => f.path.endsWith('post.entity.ts'));
  expect(entity?.content).toBe('// CUSTOM ENTITY Post field title;');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/generators/render.spec.ts test/integration/domain-generator.spec.ts -t 'lists|override'`
Expected: FAIL — functions not exported

- [ ] **Step 3: Implement listTemplateNames and listOverriddenTemplates**

In `src/generators/render.ts`:
```ts
export function listTemplateNames(): string[] {
  const names = new Set<string>();
  for (const file of fs.readdirSync(BUILTIN_DIR).filter((f) => f.endsWith('.hbs'))) {
    names.add(path.basename(file, '.hbs'));
  }
  const driverDir = path.join(BUILTIN_DIR, '..', 'drivers', 'orm');
  for (const driver of fs.readdirSync(driverDir)) {
    const templatesDir = path.join(driverDir, driver, 'templates');
    if (!fs.existsSync(templatesDir)) continue;
    for (const file of fs.readdirSync(templatesDir).filter((f) => f.endsWith('.hbs'))) {
      names.add(path.basename(file, '.hbs'));
    }
  }
  return [...names].sort();
}

export function listOverriddenTemplates(projectRoot: string): string[] {
  const dir = path.join(projectRoot, '.ddd', 'templates');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.hbs'))
    .map((f) => path.basename(f, '.hbs'))
    .sort();
}
```

- [ ] **Step 4: Wire --list-templates**

In `src/commands/generate.command.ts`, before defining subcommands:
```ts
if (program.parent && process.argv.includes('--list-templates')) {
  const names = listTemplateNames();
  const overridden = listOverriddenTemplates(process.cwd());
  console.log('Available templates (override in .ddd/templates/):');
  for (const n of names) {
    console.log(`  ${n}${overridden.includes(n) ? ' (overridden in this project)' : ''}`);
  }
  process.exit(0);
}
generate.option('--list-templates', 'list templates available for override');
```
(Simpler and testable: add `--list-templates` as an option on the `generate` command and handle it in the command's own action hook:)
```ts
generate.on('command:list-templates', () => undefined);
generate.option('--list-templates', 'list templates available for override')
  .hook('preAction', (thisCommand) => {
    const opts = thisCommand.opts<{ listTemplates?: boolean }>();
    if (opts.listTemplates) {
      const names = listTemplateNames();
      const overridden = listOverriddenTemplates(process.cwd());
      console.log('Available templates (override in .ddd/templates/):');
      for (const n of names) {
        console.log(`  ${n}${overridden.includes(n) ? ' (overridden in this project)' : ''}`);
      }
      process.exit(0);
    }
  });
```
(add imports `listTemplateNames`, `listOverriddenTemplates` from `../generators/render`)

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest src/generators/render.spec.ts test/integration/domain-generator.spec.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/generators/render.ts src/generators/render.spec.ts src/commands/generate.command.ts test/integration/domain-generator.spec.ts
git commit -m "feat: template override listing with --list-templates

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 15: Interactive wizards + CLI e2e

**Files:**
- Create: `src/wizard/domain-wizard.ts`, `src/wizard/use-case-wizard.ts`, `src/wizard/domain-wizard.spec.ts`, `e2e/cli.e2e.ts`
- Modify: `src/commands/generate.command.ts` (invoke wizards when no `--config`), `package.json` (`pretest:e2e` script)

**Interfaces:**
- Consumes: model types, `buildDomainModuleFromConfig`
- Produces: `runDomainWizard(initial, defaults, answers?): Promise<DomainModuleModel>`, `buildDomainModelFromAnswers(...)`, `runUseCaseWizard(defaults, answers?): Promise<UseCaseModel>`

- [ ] **Step 1: Write failing tests**

`src/wizard/domain-wizard.spec.ts`:
```ts
import { buildDomainModelFromAnswers, DomainWizardAnswers } from './domain-wizard';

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
});
```

`e2e/cli.e2e.ts`:
```ts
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
```

Add to `package.json` scripts: `"pretest:e2e": "npm run build"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest src/wizard/domain-wizard.spec.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement domain-wizard.ts**

```ts
import { FieldModel, RelationModel, RelationType, ValueObjectModel } from '../generators/model/field';
import { DomainModuleModel } from '../generators/model/module-model';
import { pascalCase } from '../utils/string.utils';

export interface DomainWizardAnswers {
  fields: FieldModel[];
  relations: Array<{ name: string; type: RelationType; target: string; fields?: FieldModel[] }>;
  valueObjects: ValueObjectModel[];
  events: string[];
  crud: boolean;
  cqrs: boolean;
}

const SHARED_VOS = ['Money', 'Email'];

export function buildDomainModelFromAnswers(
  name: string,
  answers: DomainWizardAnswers,
  defaults: { orm: 'typeorm' | 'prisma'; cqrs: boolean; crud: boolean },
): DomainModuleModel {
  const moduleVO = answers.valueObjects.map((v) => ({ name: pascalCase(v.name), fields: v.fields }));
  const knownVOs = [...SHARED_VOS, ...moduleVO.map((v) => v.name)];
  for (const f of answers.fields) {
    if (f.type === 'value-object' && f.valueObject && !knownVOs.includes(f.valueObject)) {
      throw new Error(
        `Field "${f.name}": unknown value object "${f.valueObject}". Known: ${knownVOs.join(', ') || 'none'}`,
      );
    }
    if (f.type === 'enum' && (!f.enumValues || f.enumValues.length === 0)) {
      throw new Error(`Field "${f.name}": enum fields require at least one value`);
    }
  }
  const relations: RelationModel[] = answers.relations.map((r) => ({
    name: r.name,
    type: r.type,
    target: pascalCase(r.target),
    fields: r.fields,
  }));
  const model: DomainModuleModel = {
    name: pascalCase(name),
    fields: answers.fields,
    relations,
    events: answers.events.map((e) => pascalCase(e)),
    valueObjects: moduleVO,
    sharedValueObjects: SHARED_VOS,
    crud: answers.crud,
    cqrs: defaults.cqrs,
    orm: defaults.orm,
  };
  return model;
}

interface FieldPrompt { fieldName: string; fieldType: string; required: boolean; values: string; min: string; max: string; pattern: string; voName: string; more: boolean }
interface RelationPrompt { relName: string; relType: string; relTarget: string; more: boolean }
interface VoPrompt { voName: string; voFields: string; more: boolean }

export async function runDomainWizard(
  initial: { name: string },
  defaults: { orm: 'typeorm' | 'prisma'; cqrs: boolean; crud: boolean },
  answers?: DomainWizardAnswers,
): Promise<DomainModuleModel> {
  if (answers) return buildDomainModelFromAnswers(initial.name, answers, defaults);
  const inquirer = (await import('inquirer')).default;

  const fields: FieldModel[] = [];
  let moreFields = true;
  while (moreFields) {
    const fp = await inquirer.prompt<FieldPrompt>([
      { type: 'input', name: 'fieldName', message: 'Field name:' },
      {
        type: 'list',
        name: 'fieldType',
        message: 'Data type:',
        choices: ['string', 'number', 'boolean', 'Date', 'enum', 'value-object'],
      },
      { type: 'confirm', name: 'required', message: 'Required?', default: false },
      { type: 'input', name: 'values', message: 'Enum values (comma-separated):', when: (a) => (a as FieldPrompt).fieldType === 'enum' },
      { type: 'input', name: 'voName', message: 'Value object name (Money, Email, or a module VO):', when: (a) => (a as FieldPrompt).fieldType === 'value-object' },
      { type: 'input', name: 'min', message: 'Min (empty to skip):', when: (a) => ['string', 'number'].includes((a as FieldPrompt).fieldType) },
      { type: 'input', name: 'max', message: 'Max (empty to skip):', when: (a) => ['string', 'number'].includes((a as FieldPrompt).fieldType) },
      { type: 'input', name: 'pattern', message: 'Pattern (empty to skip):', when: (a) => (a as FieldPrompt).fieldType === 'string' },
      { type: 'confirm', name: 'more', message: 'Add another field?', default: false },
    ]);
    fields.push({
      name: fp.fieldName,
      type: fp.fieldType as FieldModel['type'],
      required: fp.required,
      enumValues: fp.values ? fp.values.split(',').map((v) => v.trim()) : undefined,
      valueObject: fp.voName || undefined,
      validation:
        fp.min || fp.max || fp.pattern
          ? { min: fp.min ? Number(fp.min) : undefined, max: fp.max ? Number(fp.max) : undefined, pattern: fp.pattern || undefined }
          : undefined,
    });
    moreFields = fp.more;
  }

  const relations: DomainWizardAnswers['relations'] = [];
  let moreRelations = true;
  while (moreRelations) {
    const rp = await inquirer.prompt<RelationPrompt>([
      { type: 'input', name: 'relName', message: 'Relation name:' },
      { type: 'list', name: 'relType', message: 'Relation type:', choices: ['one-to-one', 'one-to-many', 'many-to-many'] },
      { type: 'input', name: 'relTarget', message: 'Target module (e.g. Customer):' },
      { type: 'confirm', name: 'more', message: 'Add another relation?', default: false },
    ]);
    relations.push({ name: rp.relName, type: rp.relType as RelationType, target: rp.relTarget });
    moreRelations = rp.more;
  }

  const valueObjects: ValueObjectModel[] = [];
  let moreVOs = true;
  while (moreVOs) {
    const vp = await inquirer.prompt<VoPrompt>([
      { type: 'input', name: 'voName', message: 'Value object name (e.g. Address):' },
      { type: 'input', name: 'voFields', message: 'Fields ("street:string!,city:string"):' },
      { type: 'confirm', name: 'more', message: 'Add another value object?', default: false },
    ]);
    const voFields: FieldModel[] = vp.voFields
      .split(',')
      .filter((s) => s.trim())
      .map((raw) => {
        const [rawName, rawType = 'string'] = raw.trim().split(':');
        const required = rawType.endsWith('!');
        const type = (required ? rawType.slice(0, -1) : rawType) as FieldModel['type'];
        return { name: rawName, type, required };
      });
    valueObjects.push({ name: vp.voName, fields: voFields });
    moreVOs = vp.more;
  }

  const ep = await inquirer.prompt<{ events: string; crud: boolean; cqrs: boolean }>([
    { type: 'input', name: 'events', message: 'Domain events (comma-separated, e.g. OrderCreated):' },
    { type: 'confirm', name: 'crud', message: 'Generate default CRUD use cases?', default: true },
    { type: 'confirm', name: 'cqrs', message: 'Use @nestjs/cqrs dispatch?', default: defaults.cqrs },
  ]);

  return buildDomainModelFromAnswers(
    initial.name,
    {
      fields,
      relations,
      valueObjects,
      events: ep.events.split(',').filter(Boolean),
      crud: ep.crud,
      cqrs: ep.cqrs,
    },
    defaults,
  );
}
```

`src/wizard/use-case-wizard.ts`:
```ts
import { FieldModel } from '../generators/model/field';
import { UseCaseModel } from '../generators/model/module-model';
import { parseFieldsSpec } from '../generators/model/use-case-parse';
import { pascalCase } from '../utils/string.utils';

export interface UseCaseWizardAnswers {
  module: string;
  fieldsSpec: string;
  returnsData: boolean;
  eventName?: string;
}

export function buildUseCaseModel(name: string, answers: UseCaseWizardAnswers, cqrs: boolean): UseCaseModel {
  return {
    name: pascalCase(name),
    module: pascalCase(answers.module),
    fields: parseFieldsSpec(answers.fieldsSpec),
    returnsData: answers.returnsData,
    eventName: answers.eventName ? pascalCase(answers.eventName) : undefined,
    cqrs,
  };
}

export async function runUseCaseWizard(
  initial: { name: string },
  defaults: { cqrs: boolean; module?: string },
  answers?: UseCaseWizardAnswers,
): Promise<UseCaseModel> {
  if (answers) return buildUseCaseModel(initial.name, answers, defaults.cqrs);
  const inquirer = (await import('inquirer')).default;
  const a = await inquirer.prompt<UseCaseWizardAnswers>([
    { type: 'input', name: 'module', message: 'Target module:', default: defaults.module },
    { type: 'input', name: 'fieldsSpec', message: 'Command fields ("orderId:string!,reason:string"):' },
    { type: 'confirm', name: 'returnsData', message: 'Return data? (Query instead of Command)', default: false },
    { type: 'input', name: 'eventName', message: 'Domain event name (empty to skip):' },
  ]);
  return buildUseCaseModel(initial.name, a, defaults.cqrs);
}
```

- [ ] **Step 4: Wire wizards into generate.command.ts**

In the domain subcommand action, replace the `--config`-missing error with:
```ts
let model: DomainModuleModel;
if (opts.config) {
  const config = fs.readJSONSync(opts.config) as DomainConfigInput;
  model = buildDomainModuleFromConfig(config, name, { orm: dddrc.orm, cqrs: opts.cqrs || dddrc.cqrs, crud: opts.crud });
} else {
  model = await runDomainWizard(
    { name },
    { orm: dddrc.orm, cqrs: dddrc.cqrs, crud: opts.crud },
  );
}
```
(add `import { runDomainWizard } from '../wizard/domain-wizard';` and `import { DomainModuleModel } from '../generators/model/module-model';`)
```
In the use-case subcommand action, replace the `--fields`-only model construction with:
```ts
let model: UseCaseModel;
if (opts.fields !== undefined) {
  if (opts.event === true) {
    throw new Error('--event requires the event name, e.g. --event OrderCancelled');
  }
  model = {
    name: pascalCase(name),
    module: pascalCase(opts.module),
    fields: parseFieldsSpec(opts.fields),
    returnsData: !!opts.return,
    eventName: typeof opts.event === 'string' ? pascalCase(opts.event) : undefined,
    cqrs: dddrc.cqrs,
  };
} else {
  model = await runUseCaseWizard({ name }, { cqrs: dddrc.cqrs, module: opts.module });
}
```
(add `import { runUseCaseWizard } from '../wizard/use-case-wizard';`)

- [ ] **Step 5: Run all tests**

Run: `npm run build && npx jest src/wizard/domain-wizard.spec.ts && npm run test:e2e`
Expected: PASS (e2e spawns the built CLI; `pretest:e2e` rebuilds)

- [ ] **Step 6: Commit**

```bash
git add src/wizard/ src/commands/generate.command.ts e2e/cli.e2e.ts package.json
git commit -m "feat: interactive wizards and CLI e2e suite

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 16: Compile matrix, perf script, README

**Files:**
- Create: `e2e/compile-matrix.e2e.ts`, `perf/perf.js`, `README.md` (full docs)

**Interfaces:**
- Consumes: everything — final verification of the whole product

- [ ] **Step 1: Write the compile-matrix e2e test**

`e2e/compile-matrix.e2e.ts`:
```ts
import { execFileSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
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
    { name: 'price', type: 'value-object', valueObject: 'Money', required: true },
    { name: 'category', type: 'enum', values: ['electronics', 'clothing'] },
    { name: 'publishedAt', type: 'Date', required: false },
  ],
  relations: [
    { name: 'items', type: 'one-to-many', target: 'OrderItem', fields: [{ name: 'quantity', type: 'number', required: true }] },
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
```

- [ ] **Step 2: Write perf/perf.js**

```js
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
```

- [ ] **Step 3: Write README.md**

Full documentation (mirroring requirements structure, concise):
```markdown
# @nestjs-hexagonal-ddd/cli

CLI to scaffold NestJS projects with Hexagonal Architecture + DDD.

## Installation
npm install -g @nestjs-hexagonal-ddd/cli
# or
npx @nestjs-hexagonal-ddd/cli <command>

## Commands
### init
nestjs-hexagonal-ddd init my-app [--orm typeorm|prisma] [--git] [--install] [--cqrs] [--force]
### generate domain
nestjs-hexagonal-ddd generate domain order [--no-crud] [--config config.json] [--dry-run] [--force] [--cqrs]
### generate use-case
nestjs-hexagonal-ddd generate use-case CancelOrder --module order [--event OrderCancelled] [--fields "orderId:string,reason:string"] [--return] [--dry-run]
### verify
nestjs-hexagonal-ddd verify [--module order] [--format text|json|junit]
### doc
nestjs-hexagonal-ddd doc --module order [--format markdown|plantuml] [--output docs/]

## Configuration (.dddrc)
[document layers, importRules, orm, cqrs — with the infrastructure-imports-domain note]

## Template override
Create .ddd/templates/<name>.hbs — run `nestjs-hexagonal-ddd generate --list-templates` for names.
Helpers: {{camelCase}} {{pascalCase}} {{snakeCase}} {{capitalize}} {{pluralize}} {{kebabCase}} {{eq}}.

## Architecture
[hexagonal diagram + generated file tree]

## Development
npm install && npm test && npm run test:e2e && npm run perf
```

- [ ] **Step 4: Run the full test suite and coverage**

Run: `npm run test:e2e && npm run coverage`
Expected: e2e matrix PASS (first run installs fixtures — slow); coverage ≥ 80% global

- [ ] **Step 5: Run perf manually**

Run: `npm run perf`
Expected: startup < 500 ms, generation < 2 s, verify < 5 s

- [ ] **Step 6: Commit**

```bash
git add e2e/compile-matrix.e2e.ts perf/perf.js README.md
git commit -m "feat: compile matrix e2e, perf script, and README documentation

Co-Authored-By: Claude <noreply@anthropic.com>"
```

