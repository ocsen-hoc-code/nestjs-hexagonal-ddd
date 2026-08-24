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
