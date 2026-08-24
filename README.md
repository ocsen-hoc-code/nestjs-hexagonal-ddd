# @nestjs-hexagonal-ddd/cli

CLI to scaffold NestJS projects with Hexagonal Architecture + DDD.

It generates domain modules (entities, value objects, enums, events, repository ports),
full CRUD across all layers, use cases, and enforces layer-boundary rules — with pluggable
ORM drivers (TypeORM, Prisma) and dispatch modes (plain NestJS DI or `@nestjs/cqrs`).

## Installation

```bash
npm install -g @nestjs-hexagonal-ddd/cli
# or
npx @nestjs-hexagonal-ddd/cli <command>
```

Requires Node.js >= 18.

## Commands

### init

```bash
nestjs-hexagonal-ddd init my-app [--orm typeorm|prisma] [--git] [--install] [--cqrs] [--force]
```

Scaffolds a new project: `package.json` (strict `tsconfig`, Jest), `.dddrc`,
`src/main.ts` + `src/app.module.ts` (health module wired), and the shared domain base
classes under `src/domain/shared/` (`AggregateRoot`, `Entity`, `DomainEvent`, `ValueObject`,
`DomainException`, `Money`, `Email`) — all pure TypeScript, no NestJS imports.

- `--orm` — TypeORM (default) or Prisma (`prisma` + `@prisma/client`, `PrismaService`,
  and `prisma/schema.prisma` scaffolded). The Prisma scaffold uses a PostgreSQL
  datasource and requires a `DATABASE_URL` environment variable — copy
  `.env.example` (scaffolded with the project) to `.env` and set your connection
  string before running the app.
- `--git` — `git init` + initial commit (fails gracefully without git identity).
- `--install` — run `npm install` after scaffolding.
- `--cqrs` — dispatch via `@nestjs/cqrs` instead of plain DI.
- `--force` — overwrite an existing non-empty directory.

### generate domain

```bash
nestjs-hexagonal-ddd generate domain order [--no-crud] [--config config.json] [--dry-run] [--force] [--cqrs]
```

With `--config`, runs non-interactively from a JSON file:

```json
{
  "fields": [
    { "name": "name", "type": "string", "required": true, "min": 2 },
    { "name": "price", "type": "value-object", "valueObject": "Money", "required": true },
    { "name": "category", "type": "enum", "values": ["electronics", "clothing"] },
    { "name": "publishedAt", "type": "Date", "required": false }
  ],
  "relations": [
    { "name": "items", "type": "one-to-many", "target": "OrderItem",
      "fields": [{ "name": "quantity", "type": "number", "required": true }] }
  ],
  "events": ["OrderCreated"],
  "valueObjects": [{ "name": "Address", "fields": [{ "name": "city", "type": "string", "required": true }] }],
  "crud": true
}
```

Without `--config`, an interactive wizard collects the same inputs. `--no-crud` skips the
application/entrypoints CRUD set. Relations persist as ID references (child tables for
one-to-many); a relation targeting a module that does not exist yet prints a warning.
Enum-typed fields use const-object enums (union-type compatible) — entrypoints never
import domain.

### generate use-case

```bash
nestjs-hexagonal-ddd generate use-case CancelOrder --module order [--event OrderCancelled] [--fields "orderId:string,reason:string"] [--return] [--dry-run]
```

Generates a command (or query with `--return`) plus a TODO-skeleton handler and registers
it in the module's Nest config module. `--fields` grammar: `name:type` pairs with `!` for
required (`orderId:string!`). `--event` also generates a domain event.

### verify

```bash
nestjs-hexagonal-ddd verify [--module order] [--format text|json|junit]
```

Checks every source file's imports against the `.dddrc` layer rules (ts-morph import
analysis, relative imports resolved). Exit code 1 only on ERROR-severity violations;
warnings (and junit warnings-as-failures) do not affect the exit code.
`json`/`junit` formats are CI-friendly. Known v1.0 limitations: non-relative
(tsconfig-alias) imports are treated as external and not resolved, same-layer imports
are always allowed, and type-only imports (`import type`) are exempt.

### doc

```bash
nestjs-hexagonal-ddd doc --module order [--format markdown|plantuml] [--output docs/]
```

Scans the module's source with ts-morph and renders `docs/<module>.md` (entities, value
objects, use cases, repository port, events) or a `.puml` class diagram (packages and
classes only, no dependency arrows).

## Configuration (.dddrc)

Generated at the project root by `init` and read by `generate`/`verify`:

```json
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
  "orm": "typeorm",
  "cqrs": false
}
```

- `layers` maps each layer name to its root directory; `importRules` lists the layers each
  layer may import from.
- **Note:** `infrastructure` is allowed to import `domain` — infrastructure implements the
  domain's repository ports, so a literal "domain never imports infrastructure, nothing
  imports domain" reading would flag every generated project.
- `orm` and `cqrs` record the project's choices; `generate --cqrs` on a project whose
  `.dddrc` says otherwise upgrades the project (adds the dependency, wires `CqrsModule`,
  updates `.dddrc`) with a notice.

## Template override

Create `.ddd/templates/<name>.hbs` in the project root — it wins over the built-in
template of the same name. Run `nestjs-hexagonal-ddd generate --list-templates` for the
full list of overridable templates (entity, value-object, event, repository-port,
repository-impl and mapper per ORM driver, command, query, handler, controller, dto,
response-dto, module). Handlebars helpers available in every template:

```
{{camelCase}} {{pascalCase}} {{snakeCase}} {{capitalize}} {{pluralize}} {{kebabCase}} {{eq}}
```

## Architecture

```
Entrypoints (HTTP controllers, DTOs)
      │  calls use cases / dispatches to the bus
      ▼
Application (commands, queries, handlers)
      │  depends on the repository port
      ▼
Domain (entities, value objects, events, ports) — the heart, no framework imports
      ▲
      │  implements the port
Infrastructure (repository impls, mappers, config modules, ORM schema)
```

Generated file tree for a domain module `order` (CRUD enabled):

```
src/
├── domain/order/
│   ├── entity/order.entity.ts
│   ├── entity/<child>.entity.ts          # one per one-to-many child
│   ├── enum/<field>.enum.ts              # per enum-typed field
│   ├── value-object/<vo>.vo.ts
│   ├── event/<name>.event.ts
│   └── repository/order.repository.port.ts
├── application/order/
│   ├── command/create-order.command.ts, update-…, delete-…
│   ├── query/get-order.query.ts, list-…
│   └── handler/create-…, update-…, delete-…, get-…, list-….handler.ts
├── infrastructure/order/
│   ├── repository/order.repository.ts    # implements the port
│   ├── repository/order.mapper.ts        # domain ↔ persistence
│   └── config/order.module.ts
├── entrypoints/http/order/
│   ├── order.controller.ts               # POST/GET/GET:id/PATCH/DELETE /orders
│   ├── create-order.dto.ts, update-order.dto.ts
│   └── order-response.dto.ts
└── domain/shared/                         # AggregateRoot, Entity, ValueObject, Money, …
```

Runtime flow: HTTP → Controller (class-validator on DTOs) → Handler (business logic on the
aggregate, calls the port) → Repository impl → Mapper → TypeORM/Prisma → response DTO.

## Development

```bash
npm install && npm test && npm run test:e2e && npm run perf
```

- `npm test` — unit tests + coverage (threshold ≥ 80%).
- `npm run test:e2e` — builds, then runs the CLI e2e suite plus the compile matrix
  (typeorm/prisma × DI/cqrs: real `npm install`, `tsc --noEmit`, generated-app jest,
  and `verify` on each combo; fixture installs are cached under `e2e/.fixtures/`).
- `npm run perf` — manual performance check: startup, generation, and verify timings
  (targets: startup < 500 ms, generation < 2 s, verify < 5 s on 100+ modules).
- `npm run lint` — ESLint over `src` and `e2e`.
