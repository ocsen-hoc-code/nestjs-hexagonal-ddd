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
    cqrs: answers.cqrs,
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
    { type: 'confirm', name: 'crud', message: 'Generate default CRUD use cases?', default: defaults.crud },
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
