import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { generateProject } from '../generators/project.generator';
import { generateDomainModule } from '../generators/domain.generator';
import { buildDomainModuleFromConfig } from '../generators/model/from-config';
import { extractModuleDoc } from './extractor';
import { renderMarkdownDoc } from './markdown';
import { renderPlantUmlDoc } from './plantuml';

async function scaffoldWithOrder(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-doc-'));
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  const root = path.join(dir, 'app');
  const model = buildDomainModuleFromConfig(
    {
      fields: [
        { name: 'name', type: 'string', required: true },
        { name: 'price', type: 'value-object', valueObject: 'Money' },
      ],
      valueObjects: [{ name: 'Address', fields: [{ name: 'city', type: 'string', required: true }] }],
      events: ['OrderCreated'],
      crud: true,
    },
    'order',
    { orm: 'typeorm', cqrs: false, crud: true },
  );
  generateDomainModule(root, model);
  return root;
}

describe('extractModuleDoc', () => {
  it('extracts the module inventory from source files', async () => {
    const root = await scaffoldWithOrder();
    const doc = extractModuleDoc(root, 'order');
    expect(doc.entities).toEqual(['Order']);
    expect(doc.valueObjects).toContain('Address');
    expect(doc.useCases).toContain('CreateOrder');
    expect(doc.useCases).toContain('GetOrder');
    expect(doc.repositoryPorts).toEqual(['OrderRepositoryPort']);
    expect(doc.events).toEqual(['OrderCreated']);
  });

  it('renders markdown in the spec 4.5 layout', async () => {
    const root = await scaffoldWithOrder();
    const md = renderMarkdownDoc(extractModuleDoc(root, 'order'));
    expect(md).toContain('# Module: Order');
    expect(md).toContain('## Entities');
    expect(md).toContain('## Use Cases');
    expect(md).toContain('## Repository');
    expect(md).toContain('## Events');
  });

  it('renders a plantuml class diagram', async () => {
    const root = await scaffoldWithOrder();
    const puml = renderPlantUmlDoc(extractModuleDoc(root, 'order'));
    expect(puml).toContain('@startuml');
    expect(puml).toContain('class Order');
    expect(puml).toContain('@enduml');
  });
});
