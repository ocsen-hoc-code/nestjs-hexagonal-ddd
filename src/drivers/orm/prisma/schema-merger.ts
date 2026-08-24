import fs from 'fs-extra';
import path from 'path';
import { DomainModuleModel } from '../../../generators/model/module-model';
import { pascalCase, kebabCase, singularize } from '../../../utils/string.utils';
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
    // one-to-one domain params are required (entity.create() guards at runtime), so the
    // column must be non-null to match the Prisma row type (TS2322 in the mapper otherwise)
    if (r.type === 'one-to-one') lines.push(`  ${r.name}Id String`);
    // singular + "Ids" must match the entity field and mapper column (tagIds, not tagsIds)
    if (r.type === 'many-to-many') lines.push(`  ${singularize(r.name)}Ids String`);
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
