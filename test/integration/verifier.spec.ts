import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { defaultDddrc, writeDddrc } from '../../src/config/dddrc';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';
import { verifyProject } from '../../src/verifier/verifier';

function fixtureWithViolations(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-verify-'));
  writeDddrc(dir, defaultDddrc());
  fs.outputFileSync(
    path.join(dir, 'src/domain/order/entity/order.entity.ts'),
    "import { OrderRepository } from '../../../infrastructure/order/repository/order.repository';\nexport class Order {}\n",
  );
  fs.outputFileSync(path.join(dir, 'src/infrastructure/order/repository/order.repository.ts'), 'export class OrderRepository {}\n');
  fs.outputFileSync(
    path.join(dir, 'src/application/order/handler/create.handler.ts'),
    "import { OrderRepository } from '../../../infrastructure/order/repository/order.repository';\nexport class CreateHandler {}\n",
  );
  return dir;
}

describe('verifyProject', () => {
  it('reports domain→infrastructure as error and application→impl as warning', () => {
    const violations = verifyProject(fixtureWithViolations());
    expect(violations).toHaveLength(2);
    expect(violations[0]).toMatchObject({ severity: 'error', line: 1 });
    expect(violations[0].rule).toContain('cannot import infrastructure');
    expect(violations[1]).toMatchObject({ severity: 'warning', line: 1 });
    expect(violations[1].rule).toContain('port');
  });

  it('passes a clean generated project', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-verify-clean-'));
    await generateProject(path.join(dir, 'app'), {
      projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
    });
    const root = path.join(dir, 'app');
    const model = buildDomainModuleFromConfig(
      {
        fields: [
          { name: 'name', type: 'string', required: true },
          { name: 'price', type: 'value-object', valueObject: 'Money' },
          { name: 'category', type: 'enum', values: ['a', 'b'] },
        ],
        relations: [{ name: 'items', type: 'one-to-many', target: 'OrderItem', fields: [{ name: 'quantity', type: 'number' }] }],
        crud: true,
      },
      'order',
      { orm: 'typeorm', cqrs: false, crud: true },
    );
    generateDomainModule(root, model);
    expect(verifyProject(root)).toEqual([]);
  });

  it('filters by module', () => {
    const root = fixtureWithViolations();
    const violations = verifyProject(root, { module: 'user' });
    expect(violations).toEqual([]);
  });
});
