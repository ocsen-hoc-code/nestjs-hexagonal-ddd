import { camelCase, pascalCase, snakeCase, kebabCase, capitalize, pluralize } from './string.utils';

describe('string utils', () => {
  it('camelCase converts separators', () => {
    expect(camelCase('user_profile')).toBe('userProfile');
    expect(camelCase('UserProfile')).toBe('userProfile');
  });
  it('pascalCase capitalizes each word', () => {
    expect(pascalCase('user_profile')).toBe('UserProfile');
    expect(pascalCase('order')).toBe('Order');
  });
  it('snakeCase joins with underscores', () => {
    expect(snakeCase('userProfile')).toBe('user_profile');
  });
  it('kebabCase joins with dashes', () => {
    expect(kebabCase('userProfile')).toBe('user-profile');
  });
  it('capitalize uppercases the first letter only', () => {
    expect(capitalize('user')).toBe('User');
    expect(capitalize('USER')).toBe('USER');
  });
  it('pluralize handles regular and irregular nouns', () => {
    expect(pluralize('user')).toBe('users');
    expect(pluralize('category')).toBe('categories');
    expect(pluralize('status')).toBe('statuses');
  });
  it('handles empty input', () => {
    expect(camelCase('')).toBe('');
    expect(pascalCase('')).toBe('');
    expect(snakeCase('')).toBe('');
    expect(kebabCase('')).toBe('');
    expect(capitalize('')).toBe('');
  });
});
