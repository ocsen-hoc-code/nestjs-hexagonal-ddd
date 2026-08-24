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
