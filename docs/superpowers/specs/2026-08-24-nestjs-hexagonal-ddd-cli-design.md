# Design Spec: `@nestjs-hexagonal-ddd/cli`

- **Date:** 2026-08-24
- **Package:** `@nestjs-hexagonal-ddd/cli`
- **Command:** `nestjs-hexagonal-ddd`
- **Source of requirements:** `requirements/requirements.txt` (version 1.0.0)

## 1. Overview

A CLI that scaffolds NestJS projects following Hexagonal Architecture + DDD, generates domain modules and use cases across all layers, enforces layer-boundary rules, and generates module documentation.

### 1.1 Confirmed decisions

| Topic | Decision |
|---|---|
| Scope | Full spec in one delivery; architecture designed up front, implementation split into small testable steps |
| Base classes | Self-contained in each generated project under `src/domain/shared/` — no external core package |
| Language | English for all CLI messages, docs, and generated code comments |
| Use-case dispatch | Two modes: plain NestJS DI (default) or `@nestjs/cqrs`, selected by `--cqrs` flag on `init` and `generate` |
| Generation approach | Template-driven: Handlebars renders from a normalized "generation model"; ts-morph used only for import analysis (`verify`) and AST edits (`app.module.ts` registration, `doc` scanning) |
| Domain events | Defined and recorded only (`addEvent`/`pullEvents` on aggregates); **no event bus** in v1.0 |
| `doc` command | Scans source files with ts-morph (accurate even after manual edits); no stored metadata |
| `verify` | `.dddrc` path-based import rules are the primary check; importing a repository *implementation* from the application layer triggers a warning suggesting the port |

### 1.2 Non-goals (v1.0)

- GraphQL resolvers, gRPC, microservice transports (structure allows them later)
- Event bus / event publisher
- Prisma migration generation (schema model merging only; user runs `prisma migrate`)
- i18n of CLI messages
- Windows-specific shell behaviors (all file ops via fs-extra, cross-platform)
- Interop with `@nestjs/cli` schematics

## 2. CLI Architecture

### 2.1 Source tree

The repo `nestjs-hexagonal-ddd` hosts the CLI package at its root.

```
src/
├── index.ts                    # Entry point: parses args, lazy-loads, calls run()
├── cli.ts                      # Commander program setup + global --verbose flag
├── commands/
│   ├── init.command.ts
│   ├── generate.command.ts     # Subcommands: domain | use-case
│   ├── verify.command.ts
│   └── doc.command.ts
├── config/
│   └── dddrc.ts                # Load, validate, and default .dddrc
├── generators/
│   ├── model/                  # Generation model interfaces (section 2.3)
│   ├── project.generator.ts    # init scaffold
│   ├── domain.generator.ts
│   ├── use-case.generator.ts
│   ├── module-registrar.ts     # ts-morph edit of app.module.ts
│   └── render.ts               # Template resolution (override → built-in) + compile
├── templates/                  # Built-in Handlebars templates (section 2.4)
├── drivers/orm/
│   ├── orm-driver.ts           # Driver interface
│   ├── typeorm/
│   │   └── templates/          # repository-impl.hbs, mapper.hbs
│   └── prisma/
│       ├── templates/          # repository-impl.hbs, mapper.hbs
│       └── schema-merger.ts    # Append models/enums to prisma/schema.prisma + `prisma format`
├── verifier/
│   ├── verifier.ts
│   ├── ast-parser.ts           # ts-morph import analysis
│   └── rules.ts                # Rule loading from .dddrc
├── wizard/
│   ├── domain-wizard.ts
│   └── use-case-wizard.ts
├── utils/
│   ├── file.utils.ts           # fs-extra wrapper: writeFile (respects --force), dryRun
│   ├── template.utils.ts       # Handlebars setup + helpers
│   └── string.utils.ts         # Case helpers, pluralization
└── types/
    └── index.ts                # Public TypeScript interfaces
```

Deltas from requirements section 5.1: added `config/`, `generators/model/`, `generators/module-registrar.ts`, `drivers/orm/orm-driver.ts`, `drivers/orm/prisma/schema-merger.ts`.

### 2.2 Module system & lazy loading

- Compiled to **CommonJS** (`module: commonjs`, target ES2020+, strict mode).
- `chalk@5` and `inquirer@9` are ESM-only: loaded via dynamic `import()` inside async command handlers. This also serves the startup budget: only `commander` + arg parsing load at startup; `inquirer` (wizard only), `handlebars` (render only), `ts-morph` (verify/doc/registrar only) load lazily.
- Bin entry: `nestjs-hexagonal-ddd → dist/index.js`. Engines: `node >= 18`.

### 2.3 Generation model

All inputs (interactive wizard or `--config` JSON) normalize to this model; all templates render from it. ORM drivers and CQRS modes consume the same model.

```ts
interface FieldModel {
  name: string;                        // camelCase
  type: 'string' | 'number' | 'boolean' | 'Date' | 'enum' | 'value-object';
  required: boolean;
  enumValues?: string[];               // when type = 'enum'
  valueObject?: string;                // VO name when type = 'value-object'
  validation?: { min?: number; max?: number; pattern?: string };
}

interface RelationModel {
  name: string;                        // e.g. 'items', 'customer'
  type: 'one-to-one' | 'one-to-many' | 'many-to-many';
  target: string;                      // PascalCase target module, e.g. 'Product'
}

interface ValueObjectModel {
  name: string;                        // PascalCase, e.g. 'Address'
  fields: FieldModel[];                // VOs contain only primitive-typed fields
}

interface DomainModuleModel {
  name: string;                        // PascalCase, e.g. 'Order'
  fields: FieldModel[];
  relations: RelationModel[];
  events: string[];                    // PascalCase names, e.g. 'OrderCreated'
  valueObjects: ValueObjectModel[];
  crud: boolean;
  cqrs: boolean;
  orm: 'typeorm' | 'prisma';
}
```

### 2.4 Built-in templates

User-overridable templates (lookup: `<project>/.ddd/templates/<name>.hbs`, fallback to built-in):

`entity.hbs`, `value-object.hbs`, `event.hbs`, `repository-port.hbs`, `repository-impl.hbs` (per ORM driver), `mapper.hbs` (per ORM driver), `command.hbs`, `query.hbs`, `handler.hbs` (2 variants: DI / CQRS), `controller.hbs` (2 variants), `dto.hbs`, `response-dto.hbs`, `module.hbs`.

(Delta from requirements 4.6: `query.hbs` and `response-dto.hbs` are added because `--return` use cases and response DTOs need renderable templates.)

Non-overridable scaffold templates under `templates/init/`: `package.json.hbs`, `tsconfig.json.hbs`, `tsconfig.build.json.hbs`, `jest.config.js.hbs`, `.gitignore.hbs`, `main.ts.hbs`, `app.module.ts.hbs`, `shared/*` (aggregate-root, entity, domain-event, domain-exception, value-object base, money.vo, email.vo), `entrypoints/http/health/*` (controller + spec test), `prisma/*` (schema.prisma, PrismaService/Module, .env.example).

Handlebars helpers: `{{camelCase}}`, `{{pascalCase}}`, `{{snakeCase}}`, `{{capitalize}}`, `{{pluralize}}`, `{{kebabCase}}`. Shared partials: `imports-header` (license banner + sorted import block), `class-validator-decorators` (map FieldModel → decorators).

### 2.5 Data flow

```
wizard / --config JSON ──► DomainModuleModel ──► generator
   (picks ORM driver + CQRS variant) ──► render.ts renders each file
   (project template if present, else built-in)
   ──► file.utils: ensureDir + writeFile (honors --dry-run / --force)
   ──► module-registrar: register Nest module in app.module.ts (ts-morph)
   ──► Prisma only: schema-merger appends to prisma/schema.prisma, runs `prisma format`
```

## 3. Commands

### 3.1 `init <project-name>`

```
nestjs-hexagonal-ddd init <project-name> [options]
  --orm <type>    typeorm | prisma                (default: typeorm)
  --git           git init + initial commit       (default: false)
  --install       run npm install                 (default: false)
  --cqrs          use @nestjs/cqrs dispatch       (default: false)
```

- Validates project name against npm naming rules before doing anything; existing non-empty target dir → error unless `--force`.
- Scaffolds from `templates/init/` rendered with project name, ORM, and CQRS choices. Scaffold contents:
  - `package.json` — deps: `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `class-validator`, `class-transformer`, `reflect-metadata`, `rxjs`; plus `typeorm` + `@nestjs/typeorm` (TypeORM) or `@prisma/client` + `prisma` (Prisma); plus `@nestjs/cqrs` when `--cqrs`.
<<<<<<< HEAD
  - `tsconfig.json` (strict), `tsconfig.build.json`, ESLint config, Jest config, `.gitignore`.
=======
  - `tsconfig.json` (strict), `tsconfig.build.json`, Jest config, `.gitignore` (the scaffold intentionally ships no ESLint config).
>>>>>>> worktree-sdd-nestjs-cli
  - `.dddrc` — layers/importRules as in requirements section 3 with one deviation: `importRules.infrastructure` includes `domain` (infrastructure must import domain to implement ports; the literal requirements rules would flag every generated project). Plus `"orm": <chosen>` and `"cqrs": <chosen>`.
  - `src/main.ts`, `src/app.module.ts` (health module wired).
  - `src/domain/shared/` — `aggregate-root.ts`, `entity.ts` (base for child entities), `domain-event.ts`, `domain-exception.ts`, `value-object.ts` base, `value-object/money.vo.ts`, `value-object/email.vo.ts`. Pure TypeScript — no NestJS imports.
  - `src/entrypoints/http/health/` — health controller + one passing spec test, so a fresh project runs and tests immediately.
- `--install` runs `npm install` after scaffolding. `--git` runs `git init`, then attempts `git add -A && git commit -m "chore: initial scaffold"`; if commit fails (e.g. no git identity), print a warning and continue (exit 0).

### 3.2 `generate domain <name>`

```
nestjs-hexagonal-ddd generate domain <name> [options]
  --no-crud          skip CRUD use cases
  --config <path>    non-interactive: JSON in the shape of requirements 4.2
  --dry-run          print files, write nothing
  --force            overwrite existing files
  --cqrs             use @nestjs/cqrs dispatch
```

- **Wizard flow** (when no `--config`): domain name (pre-filled from arg) → fields (name, type, required, validation) → relations (type + target module) → module value objects (name + fields) → domain events → CQRS prompt if flag absent. Validation rules map to `class-validator` decorators on DTOs.
- **Generated files** (CRUD enabled; `--no-crud` skips the application/entrypoints CRUD set):

```
src/domain/<kebab-name>/
├── entity/<name>.entity.ts            # AggregateRoot
├── entity/<child>.entity.ts           # one per OneToMany child
├── enum/<field>.enum.ts               # one per enum-typed field
├── value-object/<vo>.vo.ts            # per module-defined VO
├── event/<name>-<action>.event.ts     # per domain event
└── repository/<name>.repository.port.ts

src/application/<kebab-name>/
├── command/create-<name>.command.ts, update-<name>.command.ts, delete-<name>.command.ts
├── query/get-<name>.query.ts, list-<name>.query.ts
└── handler/create-<name>.handler.ts, update-<name>.handler.ts, delete-<name>.handler.ts,
    get-<name>.handler.ts, list-<name>.handler.ts

src/infrastructure/<kebab-name>/
├── repository/<name>.repository.ts    # implements Port
├── repository/<name>.mapper.ts        # Domain ↔ Persistence
└── config/<name>.module.ts            # providers: handlers + { provide: PortToken, useClass: Impl }

src/entrypoints/http/<kebab-name>/
├── <name>.controller.ts
├── create-<name>.dto.ts, update-<name>.dto.ts
└── <name>-response.dto.ts             # static from(domain): DTO
```

- **Conventions** (uniform across templates):
  - Entity ids are `string`, generated with `crypto.randomUUID()`.
  - Handlers: create → construct aggregate → `port.save` → return id; update/delete → `port.findById` → mutate → save/delete; get/list → `port.findById`/`findAll` → return domain object. Create handler emits declared create-events via `addEvent`.
  - Port methods: `save`, `findById`, `findAll`, `delete`. Same port interface for both ORMs.
  - Controller routes: `POST /<kebab-plural>`, `GET /<kebab-plural>`, `GET /<kebab-plural>/:id`, `PATCH /<kebab-plural>/:id`, `DELETE /<kebab-plural>/:id`. DTO validation via `class-validator`; responses mapped by `<name>-response.dto.ts` `static from()` — entities never leave the controller layer.
  - DI mode: controller injects handlers directly and calls `execute()`; CQRS mode: handlers carry `@CommandHandler`/`@QueryHandler`, controller dispatches through `CommandBus`/`QueryBus`, and the generator ensures `CqrsModule` is imported in `app.module.ts`.
  - Enum fields travel through commands/DTOs as `string` (DTO validates with `@IsIn`, response DTOs and persistence entities use union-literal types, handlers cast to the domain enum) — entrypoints never import domain.
  - A `value-object`-typed field must reference a VO that exists: either one of the shared VOs (`Money`, `Email`) or a module-defined VO from the same wizard run. Referencing an unknown VO aborts with a clear message.
  - When `--cqrs` on `generate` contradicts the project's `.dddrc` `cqrs` setting, the generator adds `@nestjs/cqrs` to `package.json`, imports `CqrsModule` in `app.module.ts`, and updates `.dddrc` — with a notice printed.
- **Relations**: generated in domain layer + mapper only.
  - one-to-one: id reference field on both sides.
  - one-to-many: child entity (own class, base `Entity`) with `<parent>Id` reference; aggregate holds `items: Child[]` collection.
  - many-to-many: id-list reference on the owning side.
  - Persistence (v1.0): id-reference columns only — one-to-one `<name>Id` column; one-to-many child table with `<parent>Id` column (children NOT hydrated by the mapper); many-to-many JSON string column.
  - Target module not yet generated → print a warning naming the missing module; code is still generated (verify will flag until the module exists).
<<<<<<< HEAD
- **Enums**: TS enum in `src/domain/<module>/enum/`, `IsEnum` on DTOs; TypeORM column `type: 'enum'`; Prisma `enum` block appended to schema.
=======
- **Enums**: const-object enum (`export const X = {...} as const; export type X = ...`) in `src/domain/<module>/enum/` — union-type compatible so entrypoints/persistence/event payloads can use the literal union without importing domain (TS `enum` is nominal and fails TS2322 when assigned to literal unions; Prisma's own generated enums use the same const-object pattern). DTOs validate with `@IsIn`; TypeORM column `type: 'text'`; Prisma `enum` block appended to schema.
>>>>>>> worktree-sdd-nestjs-cli
- **Registration**: `module-registrar.ts` imports the infrastructure module into `app.module.ts` via ts-morph (no text concatenation).

### 3.3 `generate use-case <Name> --module <module>`

```
  --event [name]      also generate a domain event (event name; required in non-interactive mode)
  --fields "<spec>"   e.g. "orderId:string,reason:string"
  --return            generate Query instead of Command (reads data)
  --dry-run           preview output
```

- Wizard asks fields + "return data?" when flags absent. `--fields` spec grammar: comma-separated `name:type` with `!` suffix for required (`orderId:string!`).
- Generates `command/<name>.command.ts` (or `query/`) + `handler/<name>.handler.ts` + registers the handler in the module's Nest config module. `--event` adds `src/domain/<module>/event/<name>.event.ts`. The generated handler is a TODO skeleton — the use case's business logic is the user's.

### 3.4 `verify`

```
nestjs-hexagonal-ddd verify [--module <name>] [--format text|json|junit]
```

- Loads `.dddrc`; determines each `.ts` file's layer from its path under the configured layer roots; skips `node_modules`, `dist`, `test` unless under a configured layer.
<<<<<<< HEAD
- ts-morph: one `Project` instance for all files; resolves relative imports and tsconfig path aliases; validates each import against `importRules`.
- Secondary rule (warning level): application-layer imports resolving to a file matching `infrastructure/**/*repository.ts` (an implementation) → "Application should import the port" warning.
- Output formats: `text` (spec 4.4 example format), `json` (array of violations with file/line/import/rule), `junit` (CI). Exit code 1 when any violation exists, 0 otherwise. No `.dddrc` → exit 1 with guidance to run `init` or create the file.
=======
- ts-morph: one `Project` instance for all files; resolves relative imports (`.ts`/`index.ts`) and validates each import against `importRules`. **v1.0 limitations (recorded rulings):** non-relative (tsconfig-alias) imports are treated as external and not resolved — generated code uses relative imports only; same-layer imports are always allowed; type-only imports (`import type`) are exempt because they carry no runtime dependency; dynamic `import()` / `require()` are not analyzed.
- Secondary rule (warning level): application-layer imports resolving to a file matching `infrastructure/**/*repository.ts` (an implementation) → "Application should import the port" warning.
- Output formats: `text` (spec 4.4 example format), `json` (array of violations with file/line/import/rule), `junit` (CI). Exit code 1 when any ERROR-severity violation exists (warnings do not affect the exit code; the junit reporter lists warnings as failures for CI display), 0 otherwise. No `.dddrc` → exit 1 with guidance to run `init` or create the file.
>>>>>>> worktree-sdd-nestjs-cli

### 3.5 `doc`

```
nestjs-hexagonal-ddd doc --module <name> [--format markdown|plantuml] [--output ./docs]
```

- Scans the module's source with ts-morph and derives: entities, value objects, use cases (commands/queries + handlers), repository port, events → renders the markdown layout of requirements 4.5 to `<output>/<module>.md`.
<<<<<<< HEAD
- `plantuml` writes a `.puml` class diagram (domain classes + application use cases, with dependency arrows between layers) — source only, no image rendering.
=======
- `plantuml` writes a `.puml` class diagram (domain classes + application use cases in packages; no dependency arrows — packages/classes only) — source only, no image rendering.
>>>>>>> worktree-sdd-nestjs-cli

### 3.6 Template override

- `.ddd/templates/<name>.hbs` in the project root wins over built-in templates of the same name; helpers and partials from section 2.4 are available.
- `generate --list-templates` prints the names of overridable templates plus which are currently overridden in this project.

## 4. Generated Project Design

### 4.1 Shared domain (`src/domain/shared/`)

- `AggregateRoot`: `id: string`, `addEvent(event)`, `pullEvents(): DomainEvent[]`, equality by id.
- `Entity` (base for child entities): id + equality.
- `DomainEvent`: `name`, `occurredAt`, `payload`.
- `ValueObject`: value-based equality, `toString`.
- `DomainException`: base for business errors.
- `Money` (amount: number, currency: string) and `Email` (validated on construction) — immutable, used by `value-object` typed fields.

No event bus: handlers call `pullEvents()` after `save` — sufficient for v1.0.

### 4.2 CQRS modes

| Concern | Plain DI (default) | `--cqrs` |
|---|---|---|
| Handler | `@Injectable()`, implements a small `UseCase<In, Out>` interface | `@CommandHandler(Command)` / `@QueryHandler(Query)` |
| Controller | injects handler, calls `execute(cmd)` | injects `CommandBus`/`QueryBus`, calls `bus.execute(cmd)` |
| Module wiring | handler listed as provider | `CqrsModule` imported; handlers self-register |
| Dependency | `@nestjs/common` only | + `@nestjs/cqrs` |

Domain and infrastructure layers are identical in both modes; only application + controller templates differ.

### 4.3 ORM drivers

Driver interface: `{ packageDeps, templateSet, mapFieldType(field): DbType, schemaMerger? }`.

- **TypeORM**: persistence entity with `@Entity`/`@Column`/relation decorators; mapper converts both directions; module imports `TypeOrmModule.forFeature([...])`.
- **Prisma**: persistence type is the generated Prisma model; mapper maps Prisma type ↔ domain; `schema-merger.ts` appends `model`/`enum` blocks to `prisma/schema.prisma` then runs `npx prisma format` (skipped with a warning if `prisma` is not installed in the project); scaffold includes `PrismaService` and a `PrismaModule`.
- Field type mapping: string→`varchar`/`String`, number→`decimal`/`Float`, boolean→`boolean`/`Boolean`, Date→`datetime`/`DateTime`, enum→`enum`/schema enum, value-object→embedded column (TypeORM) / flattened `<vo>Amount`+`<vo>Currency`-style columns (Prisma; mapper reassembles).
- Relations: ID-reference persistence only (see §3.2) — both ORMs use id columns, child tables, and JSON columns; no FK decorators or join tables in v1.0.

### 4.4 Runtime call flow (generated app)

```
HTTP → Controller (class-validator on DTO) → Handler/Use case (business logic on Aggregate,
calls Port) → Repository Impl (Port) → Mapper → TypeORM/Prisma → DB → Response DTO
```

## 5. Error Handling

- Exit codes: 0 success, 1 any error or verify violation.
- All errors print clear colored messages (chalk); stack traces only with global `--verbose`.
- Pre-flight checks before writing: project-name validity (`init`); `.dddrc` presence and shape with the offending field named (`generate`/`verify`); conflicting files listed in full when `--force` is absent; target module existence warnings (relations).
- Template errors (user's broken `.hbs`): wrapped with template name + line hint.
- `--dry-run` prints path + content per file, writes nothing.

## 6. Performance (requirements 9.3)

| Target | How achieved |
|---|---|
| Startup < 500 ms | Lazy dynamic imports of chalk, inquirer, handlebars, ts-morph |
| Generation < 2 s / module | Handlebars render of 10–15 small files |
| Verify < 5 s / 100+ modules | Single ts-morph `Project`, path filter before parse |

Measured by `npm run perf` (manual, not CI — perf assertions are flaky in CI).

## 7. Testing

Coverage target ≥ 80% (jest, global threshold).

| Level | Scope |
|---|---|
| Unit | string/utils, config→model build, `.dddrc` validation, template override resolution, handlebars helpers, verifier rules (fixture projects in temp dirs), doc parser, wizard (inquirer answers mocked; logic tested through pure functions) |
| Generation integration | `init` + `generate domain --config` into temp dir → assert tree + content spot-checks → run `verify` on the result (must be clean) → run `tsc --noEmit` to prove it compiles. Matrix: 4 combos = {typeorm, prisma} × {DI, --cqrs}; `npm install` per fixture cached by (orm, cqrs) hash |
| CLI e2e | Spawn the CLI binary, assert exit codes and output for success, violation, and error paths |

## 8. Dependencies

```
dependencies:    commander ^12, inquirer ^9, handlebars ^4.7, fs-extra ^11,
                 ts-morph ^22, chalk ^5, glob ^10, pluralize ^8
devDependencies: @types/node ^20, @types/inquirer ^9, @types/pluralize,
                 typescript ^5, jest ^29, ts-jest
```

Deltas from requirements 5.2: added `pluralize` + `@types/pluralize` (robust `{{pluralize}}` helper) and `ts-jest`.

## 9. Implementation order (dependencies drive this)

1. Project setup: strict TS, ESLint, Jest, commander skeleton, `utils/`, `config/dddrc.ts`, lazy-load plumbing
2. `init` command + scaffold templates (both ORMs, both CQRS modes)
3. `generate domain` — fields only, TypeORM, DI mode (thin vertical slice end-to-end)
4. Full CRUD + relations + VOs + events + enums
5. CQRS-mode templates + registration
6. Prisma driver + schema merger
7. `generate use-case`
8. `verify`
9. `doc`
10. Template override + `--list-templates`
11. E2E matrix, perf script, README
