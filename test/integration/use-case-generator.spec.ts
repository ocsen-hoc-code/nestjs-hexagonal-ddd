import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Project } from 'ts-morph';
import { generateProject } from '../../src/generators/project.generator';
import { generateDomainModule } from '../../src/generators/domain.generator';
import { buildDomainModuleFromConfig } from '../../src/generators/model/from-config';
import { generateUseCase } from '../../src/generators/use-case.generator';
import { UseCaseModel } from '../../src/generators/model/module-model';

async function scaffoldWithOrder(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-usecase-'));
  await generateProject(path.join(dir, 'app'), {
    projectName: 'app', orm: 'typeorm', cqrs: false, git: false, install: false, force: false,
  });
  const root = path.join(dir, 'app');
  generateDomainModule(root, buildDomainModuleFromConfig({ crud: true }, 'order', { orm: 'typeorm', cqrs: false, crud: true }));
  return root;
}

// ts-morph v22 has no SourceFile.getDiagnostics(); getProgram().getSyntacticDiagnostics(sf)
// returns syntax-only diagnostics, so unresolved @nestjs imports do not fail this check.
function assertParses(files: Array<{ path: string; content: string }>): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true, useInMemoryFileSystem: true });
  for (const f of files) {
    const sf = project.createSourceFile(path.basename(f.path), f.content);
    const errors = project.getProgram().getSyntacticDiagnostics(sf);
    expect(errors.map((d) => d.getMessageText().toString())).toEqual([]);
  }
}

describe('generateUseCase', () => {
  it('generates a query use case and registers the handler in the module', async () => {
    const root = await scaffoldWithOrder();
    const model: UseCaseModel = {
      name: 'GetOrderDetails',
      module: 'Order',
      fields: [{ name: 'orderId', type: 'string', required: true }],
      returnsData: true,
      cqrs: false,
    };
    const files = generateUseCase(root, model);
    // generateUseCase returns paths relative to the project root (same contract as generateDomainModule)
    const relative = new Set(files.map((f) => f.path));
    expect(relative.has(path.join('src/application/order/query/get-order-details.query.ts'))).toBe(true);
    expect(relative.has(path.join('src/application/order/handler/get-order-details.handler.ts'))).toBe(true);
    const moduleFile = fs.readFileSync(path.join(root, 'src/infrastructure/order/config/order.module.ts'), 'utf-8');
    expect(moduleFile).toContain('GetOrderDetailsHandler');
    assertParses(files);
  });

  it('generates a command with an associated domain event', async () => {
    const root = await scaffoldWithOrder();
    const model: UseCaseModel = {
      name: 'CancelOrder',
      module: 'Order',
      fields: [
        { name: 'orderId', type: 'string', required: true },
        { name: 'reason', type: 'string', required: false },
      ],
      returnsData: false,
      eventName: 'OrderCancelled',
      cqrs: false,
    };
    const files = generateUseCase(root, model);
    // generateUseCase returns paths relative to the project root (same contract as generateDomainModule)
    const relative = new Set(files.map((f) => f.path));
    expect(relative.has(path.join('src/application/order/command/cancel-order.command.ts'))).toBe(true);
    expect(relative.has(path.join('src/domain/order/event/order-cancelled.event.ts'))).toBe(true);
    const handler = files.find((f) => f.path.endsWith('cancel-order.handler.ts'));
    expect(handler?.content).toContain('OrderCancelled');
    assertParses(files);
  });
});
