import Handlebars from 'handlebars';
import { registerHelpers } from './template.utils';

describe('template.utils', () => {
  beforeAll(() => registerHelpers());

  it('registers all helpers', () => {
    for (const name of ['pascalCase', 'camelCase', 'snakeCase', 'kebabCase', 'capitalize', 'pluralize', 'eq']) {
      expect(Handlebars.helpers[name]).toBeDefined();
    }
  });

  it('helpers produce correct output', () => {
    const tpl = Handlebars.compile('{{pascalCase name}} {{camelCase name}} {{kebabCase name}}');
    expect(tpl({ name: 'order_item' })).toBe('OrderItem orderItem order-item');
  });
});
