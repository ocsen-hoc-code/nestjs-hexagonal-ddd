import { formatText, formatJson, formatJunit } from './reporters';
import { Violation } from './verifier';

const violation: Violation = {
  file: 'src/domain/order/entity/order.entity.ts',
  line: 5,
  imported: '../infrastructure/order.repository',
  rule: 'Domain layer cannot import infrastructure layer',
  severity: 'error',
};

describe('reporters', () => {
  it('formats text with the spec style', () => {
    const out = formatText([violation]);
    expect(out).toContain('❌ src/domain/order/entity/order.entity.ts:5');
    expect(out).toContain('Domain layer cannot import infrastructure layer');
  });
  it('formats empty text', () => {
    expect(formatText([])).toContain('No architecture violations');
  });
  it('formats json as parseable structure', () => {
    const parsed = JSON.parse(formatJson([violation]));
    expect(parsed.violations).toHaveLength(1);
    expect(parsed.violations[0].severity).toBe('error');
  });
  it('formats junit xml', () => {
    const out = formatJunit([violation]);
    expect(out).toContain('<testsuite');
    expect(out).toContain('failure');
  });
});
