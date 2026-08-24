import { parseFieldsSpec } from './use-case-parse';

describe('parseFieldsSpec', () => {
  it('parses name:type pairs with required markers', () => {
    expect(parseFieldsSpec('orderId:string,reason:string')).toEqual([
      { name: 'orderId', type: 'string', required: false },
      { name: 'reason', type: 'string', required: false },
    ]);
    expect(parseFieldsSpec('orderId:string!')).toEqual([{ name: 'orderId', type: 'string', required: true }]);
    expect(parseFieldsSpec('amount:number!')).toEqual([{ name: 'amount', type: 'number', required: true }]);
  });
  it('defaults type to string and handles empty spec', () => {
    expect(parseFieldsSpec('reason')).toEqual([{ name: 'reason', type: 'string', required: false }]);
    expect(parseFieldsSpec('')).toEqual([]);
  });
  it('rejects non-primitive types', () => {
    expect(() => parseFieldsSpec('x:enum')).toThrow(/string, number, boolean, Date/);
  });
});
