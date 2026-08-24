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
