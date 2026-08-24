import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import {
  findTemplate,
  listOverriddenTemplates,
  listTemplateNames,
  renderTemplate,
  TemplateNotFoundError,
} from './render';
import { registerHelpers } from '../utils/template.utils';

describe('render', () => {
  beforeAll(() => registerHelpers());

  it('findTemplate falls back to built-in when no override exists', () => {
    const p = findTemplate('entity', '/nonexistent-project');
    expect(p).toBe(path.resolve(__dirname, '../templates/entity.hbs'));
  });

  it('findTemplate prefers project override', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-render-'));
    fs.outputFileSync(path.join(dir, '.ddd/templates/entity.hbs'), 'override');
    const p = findTemplate('entity', dir);
    expect(p).toBe(path.join(dir, '.ddd/templates/entity.hbs'));
  });

  it('renderTemplate renders from override with helpers', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-render-'));
    fs.outputFileSync(path.join(dir, '.ddd/templates/entity.hbs'), 'class {{pascalCase name}} {}');
    expect(renderTemplate('entity', { name: 'order_item' }, { projectRoot: dir })).toBe('class OrderItem {}');
  });

  it('renderTemplate throws TemplateNotFoundError for unknown template', () => {
    expect(() => renderTemplate('nope', {})).toThrow(TemplateNotFoundError);
  });

  it('lists built-in template names', () => {
    const names = listTemplateNames();
    expect(names).toContain('entity');
    expect(names).toContain('repository-port');
    expect(names).toContain('handler');
    expect(names).toContain('controller');
  });

  it('lists overridden templates in a project', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-render-'));
    fs.outputFileSync(path.join(dir, '.ddd/templates/entity.hbs'), 'custom');
    expect(listOverriddenTemplates(dir)).toEqual(['entity']);
    expect(listOverriddenTemplates(path.join(dir, 'nested'))).toEqual([]);
  });
});
