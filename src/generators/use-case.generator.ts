import path from 'path';
import { loadDddrc } from '../config/dddrc';
import { kebabCase } from '../utils/string.utils';
import { listConflicts, writeFile, WriteOptions } from '../utils/file.utils';
import { renderTemplate } from './render';
import { UseCaseModel } from './model/module-model';
import { GeneratedFile } from './domain.generator';
import { addProviderToModule } from './module-registrar';

export function generateUseCase(projectRoot: string, model: UseCaseModel, opts: WriteOptions = {}): GeneratedFile[] {
  loadDddrc(projectRoot);
  const kebabModule = kebabCase(model.module);
  const kebabName = kebabCase(model.name);
  const kind = model.returnsData ? 'query' : 'command';
  const className = model.returnsData ? `${model.name}Query` : `${model.name}Command`;
  const handlerName = `${model.name}Handler`;
  const params = model.fields.map((f) => ({ name: f.name, type: f.type === 'Date' ? 'Date' : f.type }));
  const handlerTemplate = model.cqrs ? 'handler-cqrs' : 'handler';

  const files: GeneratedFile[] = [];
  files.push({
    path: `src/application/${kebabModule}/${kind}/${kebabName}.${kind}.ts`,
    content: renderTemplate(kind === 'command' ? 'command' : 'query', { imports: [], className, params }, { projectRoot }),
  });
  files.push({
    path: `src/application/${kebabModule}/handler/${kebabName}.handler.ts`,
    content: renderTemplate(handlerTemplate, {
      imports: model.cqrs
        ? [
            { statement: `{ ${model.returnsData ? 'QueryHandler' : 'CommandHandler'} } from '@nestjs/cqrs'` },
            { statement: `{ ${className} } from '../${kind}/${kebabName}.${kind}'` },
          ]
        : [
            { statement: `{ Injectable } from '@nestjs/common'` },
            { statement: `{ ${className} } from '../${kind}/${kebabName}.${kind}'` },
          ],
      className: handlerName,
      mode: 'custom',
      commandName: className,
      queryName: className,
      useCaseName: model.name,
      eventName: model.eventName,
      returnsData: model.returnsData,
      customBody: [
        `    // TODO: implement the ${model.name} use case`,
        '    // Inject dependencies via the constructor and call ports to execute business logic',
      ].join('\n'),
    }, { projectRoot }),
  });
  if (model.eventName) {
    files.push({
      path: `src/domain/${kebabModule}/event/${kebabCase(model.eventName)}.event.ts`,
      content: renderTemplate('event', { name: model.eventName, payloadFields: [] }, { projectRoot }),
    });
  }

  const conflicts = listConflicts(files.map((f) => path.join(projectRoot, f.path)));
  if (conflicts.length > 0 && !opts.force) {
    throw new Error(`Files already exist:\n  ${conflicts.join('\n  ')}\nUse --force to overwrite.`);
  }
  if (!opts.dryRun) {
    for (const f of files) writeFile(path.join(projectRoot, f.path), f.content, opts);
    addProviderToModule(
      path.join(projectRoot, `src/infrastructure/${kebabModule}/config/${kebabModule}.module.ts`),
      handlerName,
      `../../../application/${kebabModule}/handler/${kebabName}.handler`,
    );
  }
  return files;
}
