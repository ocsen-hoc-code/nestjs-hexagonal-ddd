import { FieldModel, FieldType } from './field';

const USE_CASE_TYPES: FieldType[] = ['string', 'number', 'boolean', 'Date'];

export function parseFieldsSpec(spec: string): FieldModel[] {
  if (!spec.trim()) return [];
  return spec.split(',').map((raw) => {
    const [rawName, rawType = 'string'] = raw.trim().split(':');
    if (!rawName) throw new Error(`Invalid field spec "${raw}": expected name:type (e.g. "orderId:string!")`);
    const required = rawType.endsWith('!');
    const type = (required ? rawType.slice(0, -1) : rawType) as FieldType;
    if (!USE_CASE_TYPES.includes(type)) {
      throw new Error(`Field "${rawName}": use-case fields must be one of ${USE_CASE_TYPES.join(', ')}, got "${type}"`);
    }
    return { name: rawName, type, required };
  });
}
