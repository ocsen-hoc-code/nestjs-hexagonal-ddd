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
        `Field "${f.name}": "${f.valueObject}" is an unknown value object. Known: ${knownVOs.join(', ') || 'none'}`,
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
      fields: r.type === 'one-to-many'
        ? (r.fields ?? []).map((f) => {
            if (f.type === 'value-object') {
              throw new Error(`Relation "${r.name}": value-object fields are not supported in one-to-many children`);
            }
            return toFieldModel(f, knownVOs);
          })
        : undefined,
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
