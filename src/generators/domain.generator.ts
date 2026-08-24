import fs from 'fs-extra';
import path from 'path';
import { loadDddrc } from '../config/dddrc';
import { camelCase, kebabCase, pascalCase, pluralize, singularize, snakeCase } from '../utils/string.utils';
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

export function flattenedVoColumns(field: FieldModel, model: DomainModuleModel): Array<{ name: string; type: 'string' | 'number' }> {
  return voFieldsFor(model, field.valueObject!).map((vf) => ({ name: `${field.name}_${vf.name}`, type: vf.type }));
}

// Fields with precomputed TS types for template rendering
function renderFields(model: DomainModuleModel): Array<FieldModel & { tsType: string }> {
  return model.fields.map((f) => ({ ...f, tsType: fieldTsType(f) }));
}

function entityRelationImports(model: DomainModuleModel): Array<{ statement: string }> {
  return model.relations
    .filter((r) => r.type === 'one-to-many')
    .map((r) => ({ statement: `{ ${r.target} } from './${kebabCase(r.target)}.entity'` }));
}

interface ChildEntityData {
  childName: string;
  kebabChild: string;
  snakePluralChild: string;
  parentKebab: string;
  parentCamel: string;
  childColumns: Array<{ name: string; tsType: string; columnType: string }>;
}

// one-to-many children each get a `<Child>Persistence` class in the repository file;
// the TypeORM module must register them (forFeature) or their tables are never created
function childPersistenceNames(model: DomainModuleModel): string[] {
  return model.relations.filter((r) => r.type === 'one-to-many').map((r) => `${r.target}Persistence`);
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
        parentCamel: camelCase(model.name),
        childColumns: (r.fields ?? []).map((f) => ({
          name: f.name,
          tsType: f.type === 'enum' ? enumUnionType(f) : f.type === 'Date' ? 'Date' : f.type,
          columnType: f.type === 'number' ? 'decimal' : f.type === 'boolean' ? 'boolean' : f.type === 'Date' ? 'datetime' : 'text',
        })),
      });
    } else {
      const name = `${singularize(r.name)}Ids`;
      relationParams.push({ name, tsType: 'string[]', required: false, defaultValue: '[]' });
      relationColumns.push({ name, tsType: 'string', columnType: 'text' });
      relationDomainArgs.push({ name, value: `p.${name} ? (JSON.parse(p.${name}) as string[]) : []` });
      relationPersistenceArgs.push({ name, value: `JSON.stringify(entity.${name})` });
    }
  }
  return { relationParams, childEntities, relationColumns, relationDomainArgs, relationPersistenceArgs };
}

function entityImports(model: DomainModuleModel): Array<{ statement: string }> {
  const imports: Array<{ statement: string }> = [
    // entity files live at src/domain/<mod>/entity/ — two levels up to src/domain/shared
    { statement: `{ AggregateRoot } from '../../shared/aggregate-root'` },
    { statement: `{ DomainException } from '../../shared/domain-exception'` },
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
  // pattern config values are regex SOURCE strings (no slashes); wrap them in a regex literal
  if (field.validation?.pattern !== undefined) decos.push(`@Matches(/${field.validation.pattern}/)`);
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
      args.push({ name: f.name, value: `${f.valueObject}.of(${subs.map((s) => `command.${s.name}`).join(', ')})` });
    } else if (f.type === 'enum') {
      args.push({ name: f.name, value: `command.${f.name} as ${f.tsType}` });
    } else {
      args.push({ name: f.name, value: `command.${f.name}` });
    }
  }
  return args;
}

// PATCH bodies are partial: VO fields assemble only when the first flattened subfield
// was actually provided (entity.update() skips undefined), so a partial PATCH cannot
// crash Money.of(undefined, ...) and non-sent VOs are preserved.
function handlerUpdateArgs(fields: Array<FieldModel & { tsType: string }>, model: DomainModuleModel): Array<{ name: string; value: string }> {
  const args: Array<{ name: string; value: string }> = [];
  for (const f of fields) {
    if (f.type === 'value-object') {
      const subs = flattenedVoColumns(f, model);
      args.push({
        name: f.name,
        value: `command.${subs[0].name} !== undefined ? ${f.valueObject}.of(${subs.map((s) => `command.${s.name}`).join(', ')}) : undefined`,
      });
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
    } else if (f.type === 'Date') {
      // DTO carries Date fields as ISO strings (@IsDateString) while the command param is Date
      args.push(`new Date(dto.${f.name})`);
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
      // response exposes the VO as a nested object keyed by the VO's own field names
      const subs = voFieldsFor(model, f.valueObject!);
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

function domainVoImportsFor(fileRelDir: string, model: DomainModuleModel): Array<{ statement: string }> {
  return model.fields
    .filter((f) => f.type === 'value-object')
    .map((f) => ({
      statement: SHARED_VO_FIELDS[f.valueObject!]
        ? `{ ${f.valueObject} } from '${fileRelDir}/domain/shared/value-object/${kebabCase(f.valueObject!)}.vo'`
        : `{ ${f.valueObject} } from '${fileRelDir}/domain/${kebabCase(model.name)}/value-object/${kebabCase(f.valueObject!)}.vo'`,
    }));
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

function enumSlice(model: DomainModuleModel, projectRoot: string): GeneratedFile[] {
  return model.fields
    .filter((f) => f.type === 'enum')
    .map((f) => ({
      path: `src/domain/${kebabCase(model.name)}/enum/${kebabCase(f.name)}.enum.ts`,
      content: renderTemplate(
        'enum',
        {
          name: pascalCase(f.name),
          // PascalCase member keys mapped to the RAW (lowercase) values so the
          // const-object type equals the literal union used in DTOs, events,
          // response DTOs, and persistence columns.
          members: f.enumValues!.map((v) => ({ key: pascalCase(v), value: v })),
        },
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

function eventImports(model: DomainModuleModel): Array<{ statement: string }> {
  const kebabName = kebabCase(model.name);
  return model.events
    .filter((e) => e === `${model.name}Created`)
    .map((e) => ({ statement: `{ ${e} } from '../../../domain/${kebabName}/event/${kebabCase(e)}.event'` }));
}

function domainSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const relData = relationRenderData(model);
  const entity = renderTemplate(
    'entity',
    { ...data, imports: [...entityImports(model), ...entityRelationImports(model)], fields: renderFields(model), ...relData },
    { projectRoot },
  );
  const port = renderTemplate('repository-port', { ...data }, { projectRoot });
  const files: GeneratedFile[] = [
    { path: `src/domain/${kebabName}/entity/${kebabName}.entity.ts`, content: entity },
    { path: `src/domain/${kebabName}/repository/${kebabName}.repository.port.ts`, content: port },
  ];
  for (const child of relData.childEntities) {
    files.push({
      path: `src/domain/${kebabName}/entity/${child.kebabChild}.entity.ts`,
      content: renderTemplate(
        'child-entity',
        {
          childName: child.childName,
          parentKebab: child.parentKebab,
          parentCamel: child.parentCamel,
          fields: (model.relations.find((r) => r.target === child.childName)!.fields ?? []).map((f) => ({
            name: f.name,
            tsType: f.type === 'enum' ? enumUnionType(f) : fieldTsType(f),
            required: f.required,
          })),
        },
        { projectRoot },
      ),
    });
  }
  return files;
}

function infrastructureSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const driver = getOrmDriver(model.orm);
  const implData = { ...data, columns: persistenceColumns(model), ...relationRenderData(model) };
  const impl = renderTemplate(driver.templates.repositoryImpl, implData, { projectRoot });
  const mapperData = {
    ...data,
    voImports: model.fields
      .filter((f) => f.type === 'value-object')
      .map((f) => ({
        vo: f.valueObject,
        // repository files live at src/infrastructure/<mod>/repository/ — three levels up to src
        path: SHARED_VO_FIELDS[f.valueObject!]
          ? `../../../domain/shared/value-object/${kebabCase(f.valueObject!)}.vo`
          : `../../../domain/${kebabName}/value-object/${kebabCase(f.valueObject!)}.vo`,
      })),
    // prisma mapper casts non-required enum columns to the domain enum type, so import it
    enumImports: model.orm === 'prisma'
      ? model.fields
          .filter((f) => f.type === 'enum' && !f.required)
          .map((f) => ({
            name: pascalCase(f.name),
            path: `../../../domain/${kebabName}/enum/${kebabCase(f.name)}.enum`,
          }))
      : [],
    domainArgs: mapperDomainArgs(model),
    persistenceArgs: mapperPersistenceArgs(model),
    ...relationRenderData(model),
  };
  const mapper = renderTemplate(driver.templates.mapper, mapperData, { projectRoot });
  const moduleData = {
    ...data,
    imports: moduleImports(model),
    childNames: childPersistenceNames(model),
    handlerNames: model.crud
      ? ['Create', 'Update', 'Delete', 'Get', 'List'].map((h) => `${h}${model.name}Handler`)
      : [],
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
  const prisma = model.orm === 'prisma';
  for (const f of model.fields) {
    if (f.type === 'value-object') {
      const subs = flattenedVoColumns(f, model);
      // runtime NULL flows through as-is (compile-time cast only); optional columns are not null-checked by v1.0
      const col = (s: { name: string; type: string }): string =>
        prisma && !f.required ? `p.${s.name} as ${s.type}` : `p.${s.name}`;
      args.push({ name: f.name, value: `${f.valueObject}.of(${subs.map(col).join(', ')})` });
    } else {
      // runtime NULL flows through as-is (compile-time cast only); optional columns are not null-checked by v1.0
      args.push({ name: f.name, value: prisma && !f.required ? `p.${f.name} as ${fieldTsType(f)}` : `p.${f.name}` });
    }
  }
  return args;
}

function mapperPersistenceArgs(model: DomainModuleModel): Array<{ name: string; value: string }> {
  const args: Array<{ name: string; value: string }> = [];
  for (const f of model.fields) {
    if (f.type === 'value-object') {
      // persistence column names are flattened (price_amount), the VO accessor uses its own field names
      for (const sub of voFieldsFor(model, f.valueObject!)) {
        args.push({ name: `${f.name}_${sub.name}`, value: `entity.${f.name}.${sub.name}` });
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
  if (model.cqrs) {
    imports.push({ statement: `{ CqrsModule } from '@nestjs/cqrs'` });
  }
  // child persistence classes are declared in the same repository file; the module
  // registers them in TypeOrmModule.forFeature so their tables actually exist
  const childPersistence = childPersistenceNames(model);
  imports.push(
    { statement: model.orm === 'typeorm'
        ? `{ ${name}Persistence, ${name}Repository${childPersistence.length ? `, ${childPersistence.join(', ')}` : ''} } from '../repository/${kebabName}.repository'`
        : `{ ${name}Repository } from '../repository/${kebabName}.repository'` },
    { statement: `{ ${name}Mapper } from '../repository/${kebabName}.mapper'` },
    { statement: `{ ${snakeCase(name).toUpperCase()}_REPOSITORY_PORT } from '../../../domain/${kebabName}/repository/${kebabName}.repository.port'` },
  );
  if (model.crud) {
    for (const h of ['Create', 'Update', 'Delete', 'Get', 'List']) {
      imports.push({ statement: `{ ${h}${name}Handler } from '../../../application/${kebabName}/handler/${kebabCase(h)}-${kebabName}.handler'` });
    }
  }
  return imports;
}

function applicationSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const name = model.name;
  const fields = renderFields(model);
  const createCommandName = `Create${name}Command`;
  const updateCommandName = `Update${name}Command`;
  const deleteCommandName = `Delete${name}Command`;
  const getQueryName = `Get${name}Query`;
  const listQueryName = `List${name}Query`;
  const createHandlerName = `Create${name}Handler`;
  const updateHandlerName = `Update${name}Handler`;
  const deleteHandlerName = `Delete${name}Handler`;
  const getHandlerName = `Get${name}Handler`;
  const listHandlerName = `List${name}Handler`;
  const portToken = `${snakeCase(name).toUpperCase()}_REPOSITORY_PORT`;
  const portInterface = `${name}RepositoryPort`;

  const command = renderTemplate('command', {
    imports: [],
    className: createCommandName,
    params: commandParams(fields, model),
  }, { projectRoot });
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
  const queryBarrel = `export { ${getQueryName} } from './get-${kebabName}.query';\nexport { ${listQueryName} } from './list-${kebabName}.query';\n`;

  const commonHandlerImports = [
    { statement: `{ Inject, Injectable } from '@nestjs/common'` },
    { statement: `{ ${name} } from '../../../domain/${kebabName}/entity/${kebabName}.entity'` },
    { statement: `{ ${snakeCase(name).toUpperCase()}_REPOSITORY_PORT, ${name}RepositoryPort } from '../../../domain/${kebabName}/repository/${kebabName}.repository.port'` },
  ];
  const handlerTemplate = model.cqrs ? 'handler-cqrs' : 'handler';
  const commandHandlerCqrsImport = model.cqrs ? [{ statement: `{ CommandHandler } from '@nestjs/cqrs'` }] : [];
  const queryHandlerCqrsImport = model.cqrs ? [{ statement: `{ QueryHandler } from '@nestjs/cqrs'` }] : [];
  const createHandler = renderTemplate(handlerTemplate, {
    imports: [
      ...commonHandlerImports,
      ...commandHandlerCqrsImport,
      { statement: `{ ${createCommandName} } from '../command/create-${kebabName}.command'` },
      ...domainEnumImportsFor('../../..', model),
      ...domainVoImportsFor('../../..', model),
      ...eventImports(model),
    ],
    className: createHandlerName,
    mode: 'create',
    portToken,
    portInterface,
    commandName: createCommandName,
    entityName: name,
    returnType: name,
    createArgs: handlerCreateArgs(fields, model),
    eventName: model.events.includes(`${name}Created`) ? `${name}Created` : undefined,
    // the template already emits "id: entity.id"; payload carries the remaining fields as key: value pairs
    eventPayload: model.fields.filter((f) => f.type !== 'value-object').map((f) => `${f.name}: entity.${f.name}`),
  }, { projectRoot });
  const updateHandler = renderTemplate(handlerTemplate, {
    imports: [
      ...commonHandlerImports,
      ...commandHandlerCqrsImport,
      { statement: `{ DomainException } from '../../../domain/shared/domain-exception'` },
      { statement: `{ ${updateCommandName} } from '../command/update-${kebabName}.command'` },
      ...domainEnumImportsFor('../../..', model),
      ...domainVoImportsFor('../../..', model),
    ],
    className: updateHandlerName,
    mode: 'update',
    portToken,
    portInterface,
    commandName: updateCommandName,
    entityName: name,
    returnType: name,
    updateArgs: handlerUpdateArgs(fields, model),
  }, { projectRoot });
  const deleteHandler = renderTemplate(handlerTemplate, {
    imports: [
      ...commonHandlerImports,
      ...commandHandlerCqrsImport,
      { statement: `{ ${deleteCommandName} } from '../command/delete-${kebabName}.command'` },
    ],
    className: deleteHandlerName,
    mode: 'delete',
    portToken,
    portInterface,
    commandName: deleteCommandName,
  }, { projectRoot });
  const getHandler = renderTemplate(handlerTemplate, {
    imports: [
      ...commonHandlerImports,
      ...queryHandlerCqrsImport,
      { statement: `{ DomainException } from '../../../domain/shared/domain-exception'` },
      { statement: `{ ${getQueryName} } from '../query/get-${kebabName}.query'` },
    ],
    className: getHandlerName,
    mode: 'get',
    portToken,
    portInterface,
    queryName: getQueryName,
    entityName: name,
    returnType: name,
  }, { projectRoot });
  const listHandler = renderTemplate(handlerTemplate, {
    imports: [
      ...commonHandlerImports,
      ...queryHandlerCqrsImport,
      { statement: `{ ${listQueryName} } from '../query/list-${kebabName}.query'` },
    ],
    className: listHandlerName,
    mode: 'list',
    portToken,
    portInterface,
    queryName: listQueryName,
    entityName: name,
    returnType: name,
  }, { projectRoot });

  return [
    { path: `src/application/${kebabName}/command/create-${kebabName}.command.ts`, content: command },
    { path: `src/application/${kebabName}/command/update-${kebabName}.command.ts`, content: updateCommand },
    { path: `src/application/${kebabName}/command/delete-${kebabName}.command.ts`, content: deleteCommand },
    { path: `src/application/${kebabName}/query/get-${kebabName}.query.ts`, content: getQuery },
    { path: `src/application/${kebabName}/query/list-${kebabName}.query.ts`, content: listQuery },
    { path: `src/application/${kebabName}/query/index.ts`, content: queryBarrel },
    { path: `src/application/${kebabName}/handler/create-${kebabName}.handler.ts`, content: createHandler },
    { path: `src/application/${kebabName}/handler/update-${kebabName}.handler.ts`, content: updateHandler },
    { path: `src/application/${kebabName}/handler/delete-${kebabName}.handler.ts`, content: deleteHandler },
    { path: `src/application/${kebabName}/handler/get-${kebabName}.handler.ts`, content: getHandler },
    { path: `src/application/${kebabName}/handler/list-${kebabName}.handler.ts`, content: listHandler },
  ];
}

function entrypointsSlice(model: DomainModuleModel, data: Record<string, unknown>, projectRoot: string): GeneratedFile[] {
  const kebabName = data.kebabName as string;
  const name = model.name;
  const createDtoName = `Create${name}Dto`;
  const updateDtoName = `Update${name}Dto`;
  const responseDtoName = `${name}ResponseDto`;
  const createCommandName = `Create${name}Command`;
  const updateCommandName = `Update${name}Command`;
  const deleteCommandName = `Delete${name}Command`;
  const getQueryName = `Get${name}Query`;
  const listQueryName = `List${name}Query`;
  const fields = renderFields(model);
  const classValidatorImports = [
    { statement: `{ IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, Min } from 'class-validator'` },
  ];
  const dto = renderTemplate('dto', {
    imports: classValidatorImports,
    className: createDtoName,
    properties: dtoPropertiesFor(fields, model, false),
  }, { projectRoot });
  const updateDto = renderTemplate('dto', {
    imports: classValidatorImports,
    className: updateDtoName,
    properties: dtoPropertiesFor(fields, model, true),
  }, { projectRoot });
  const { properties: respProps, fromArgs } = responseProperties(fields, model);
  const response = renderTemplate('response-dto', {
    // the entity is used only as a type in from() — type-only import keeps entrypoints free of
    // runtime domain dependencies (verify treats import type as non-violating)
    imports: [{ statement: `type { ${name} } from '../../../domain/${kebabName}/entity/${kebabName}.entity'` }],
    className: responseDtoName,
    entityName: name,
    properties: respProps,
    fromArgs,
  }, { projectRoot });
  const controller = renderTemplate(model.cqrs ? 'controller-cqrs' : 'controller', {
    imports: model.cqrs
      ? [
          { statement: `{ CommandBus, QueryBus } from '@nestjs/cqrs'` },
          { statement: `{ Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common'` },
          { statement: `type { ${name} } from '../../../domain/${kebabName}/entity/${kebabName}.entity'` },
          ...['Create', 'Update', 'Delete'].map((h) => ({
            statement: `{ ${h}${name}Command } from '../../../application/${kebabName}/command/${kebabCase(h)}-${kebabName}.command'`,
          })),
          { statement: `{ ${getQueryName}, ${listQueryName} } from '../../../application/${kebabName}/query'` },
          { statement: `{ ${createDtoName} } from './create-${kebabName}.dto'` },
          { statement: `{ ${updateDtoName} } from './update-${kebabName}.dto'` },
          { statement: `{ ${responseDtoName} } from './${kebabName}-response.dto'` },
        ]
      : [
          { statement: `{ Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common'` },
          ...['Create', 'Update', 'Delete', 'Get', 'List'].map((h) => ({
            statement: `{ ${h}${name}Handler } from '../../../application/${kebabName}/handler/${kebabCase(h)}-${kebabName}.handler'`,
          })),
          ...['Create', 'Update', 'Delete'].map((h) => ({
            statement: `{ ${h}${name}Command } from '../../../application/${kebabName}/command/${kebabCase(h)}-${kebabName}.command'`,
          })),
          { statement: `{ ${getQueryName}, ${listQueryName} } from '../../../application/${kebabName}/query'` },
          { statement: `{ ${createDtoName} } from './create-${kebabName}.dto'` },
          { statement: `{ ${updateDtoName} } from './update-${kebabName}.dto'` },
          { statement: `{ ${responseDtoName} } from './${kebabName}-response.dto'` },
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
    createDtoName,
    updateDtoName,
    responseDtoName,
    entityName: name,
    createCommandName,
    updateCommandName,
    deleteCommandName,
    getQueryName,
    listQueryName,
    createDtoToCommandArgs: dtoToCommandArgs(fields, model).join(', '),
    updateDtoToCommandArgs: dtoToCommandArgs(fields, model).join(', '),
  }, { projectRoot });
  return [
    { path: `src/entrypoints/http/${kebabName}/create-${kebabName}.dto.ts`, content: dto },
    { path: `src/entrypoints/http/${kebabName}/update-${kebabName}.dto.ts`, content: updateDto },
    { path: `src/entrypoints/http/${kebabName}/${kebabName}-response.dto.ts`, content: response },
    { path: `src/entrypoints/http/${kebabName}/${kebabName}.controller.ts`, content: controller },
  ];
}

export function generateDomainModule(projectRoot: string, model: DomainModuleModel, opts: WriteOptions = {}): GeneratedFile[] {
  loadDddrc(projectRoot); // throws if project has no .dddrc
  for (const r of model.relations) {
    const targetDir = path.join(projectRoot, 'src/domain', kebabCase(r.target));
    if (!fs.existsSync(targetDir)) {
      console.warn(
        `Warning: relation "${r.name}" targets module "${r.target}" which does not exist yet. ` +
        `Generate it to satisfy layer rules (verify will flag until it exists).`,
      );
    }
  }
  const data = {
    name: model.name,
    kebabName: kebabCase(model.name),
    kebabPlural: kebabCase(pluralize(model.name)),
    camelPlural: camelCase(pluralize(model.name)),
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
  files.push(...enumSlice(model, projectRoot), ...valueObjectSlice(model, projectRoot), ...eventSlice(model, projectRoot));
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
    getOrmDriver(model.orm).mergeSchema?.(projectRoot, model);
  }
  return files;
}
