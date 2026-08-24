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
      { statement: `{ ${createCommandName} } from '../command/create-${kebabName}.command'` },
      { statement: `{ ${snakeCase(name).toUpperCase()}_REPOSITORY_PORT, ${name}RepositoryPort } from '../../../domain/${kebabName}/repository/${kebabName}.repository.port'` },
      ...domainEnumImportsFor('../../..', model),
      ...domainVoImportsFor('../../..', model),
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
    // the template already emits "id: entity.id"; payload carries the remaining fields
    eventPayload: model.fields.filter((f) => f.type !== 'value-object').map((f) => `entity.${f.name}`),
  }, { projectRoot });
  return [
    { path: `src/application/${kebabName}/command/create-${kebabName}.command.ts`, content: command },
    { path: `src/application/${kebabName}/handler/create-${kebabName}.handler.ts`, content: handler },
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
      { statement: `{ ${createHandlerName} } from '../../../application/${kebabName}/handler/create-${kebabName}.handler'` },
      { statement: `{ ${createCommandName} } from '../../../application/${kebabName}/command/create-${kebabName}.command'` },
      { statement: `{ ${createDtoName} } from './create-${kebabName}.dto'` },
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
    { path: `src/entrypoints/http/${kebabName}/create-${kebabName}.dto.ts`, content: dto },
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
