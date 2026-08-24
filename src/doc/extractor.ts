import path from 'path';
import { globSync } from 'glob';
import { Project } from 'ts-morph';
import { loadDddrc } from '../config/dddrc';
import { kebabCase, pascalCase } from '../utils/string.utils';

export interface ModuleDoc {
  module: string;
  entities: string[];
  valueObjects: string[];
  useCases: string[];
  repositoryPorts: string[];
  events: string[];
}

function classNameOf(filePath: string): string | null {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sf = project.addSourceFileAtPath(filePath);
  return sf.getClasses()[0]?.getName() ?? sf.getInterfaces()[0]?.getName() ?? null;
}

function scan(projectRoot: string, pattern: string): string[] {
  const names: string[] = [];
  for (const file of globSync(pattern, { cwd: projectRoot })) {
    const name = classNameOf(path.join(projectRoot, file));
    if (name) names.push(name);
  }
  return names.sort();
}

export function extractModuleDoc(projectRoot: string, moduleName: string): ModuleDoc {
  const config = loadDddrc(projectRoot);
  const kebab = kebabCase(moduleName);
  const entries = scan(projectRoot, path.join(config.layers.domain, kebab, 'entity', '*.entity.ts'));
  const vos = [
    ...scan(projectRoot, path.join(config.layers.domain, kebab, 'value-object', '*.vo.ts')),
  ];
  const useCases = scan(projectRoot, path.join(config.layers.application, kebab, 'handler', '*.handler.ts'))
    .map((name) => name.replace(/Handler$/, ''))
    .sort();
  const ports = scan(projectRoot, path.join(config.layers.domain, kebab, 'repository', '*.repository.port.ts'));
  const events = scan(projectRoot, path.join(config.layers.domain, kebab, 'event', '*.event.ts'));
  return {
    module: pascalCase(moduleName),
    entities: entries,
    valueObjects: vos,
    useCases,
    repositoryPorts: ports,
    events,
  };
}
