import fs from 'fs-extra';
import path from 'path';

export const LAYER_NAMES = ['domain', 'application', 'infrastructure', 'entrypoints'] as const;
export type LayerName = (typeof LAYER_NAMES)[number];

export interface DddrcConfig {
  layers: Record<LayerName, string>;
  importRules: Record<LayerName, LayerName[]>;
  orm: 'typeorm' | 'prisma';
  cqrs: boolean;
}

export class DddrcError extends Error {}

const IMPORT_RULES: Record<LayerName, LayerName[]> = {
  domain: ['domain', 'application'],
  application: ['domain', 'application', 'infrastructure'],
  infrastructure: ['domain', 'application', 'infrastructure'],
  entrypoints: ['application', 'infrastructure'],
};

export function defaultDddrc(orm: 'typeorm' | 'prisma' = 'typeorm', cqrs = false): DddrcConfig {
  return {
    layers: {
      domain: 'src/domain',
      application: 'src/application',
      infrastructure: 'src/infrastructure',
      entrypoints: 'src/entrypoints',
    },
    importRules: IMPORT_RULES,
    orm,
    cqrs,
  };
}

export function loadDddrc(projectRoot: string): DddrcConfig {
  const filePath = path.join(projectRoot, '.dddrc');
  if (!fs.existsSync(filePath)) {
    throw new DddrcError(
      `.dddrc not found in ${projectRoot}. Run "nestjs-hexagonal-ddd init" first or create the file.`,
    );
  }
  let raw: unknown;
  try {
    raw = fs.readJSONSync(filePath);
  } catch {
    throw new DddrcError(`.dddrc is not valid JSON: ${filePath}`);
  }
  const config = raw as Partial<DddrcConfig>;
  if (!config.layers || typeof config.layers !== 'object') throw new DddrcError('.dddrc: "layers" is missing or not an object');
  for (const layer of LAYER_NAMES) {
    if (typeof config.layers[layer] !== 'string') {
      throw new DddrcError(`.dddrc: "layers.${layer}" must be a string`);
    }
  }
  if (!config.importRules || typeof config.importRules !== 'object') {
    throw new DddrcError('.dddrc: "importRules" is missing or not an object');
  }
  for (const layer of LAYER_NAMES) {
    if (!Array.isArray(config.importRules[layer])) {
      throw new DddrcError(`.dddrc: "importRules.${layer}" must be an array`);
    }
  }
  if (config.orm !== 'typeorm' && config.orm !== 'prisma') {
    throw new DddrcError(`.dddrc: "orm" must be "typeorm" or "prisma", got "${String(config.orm)}"`);
  }
  return {
    layers: config.layers as Record<LayerName, string>,
    importRules: config.importRules as Record<LayerName, LayerName[]>,
    orm: config.orm,
    cqrs: config.cqrs ?? false,
  };
}

export function writeDddrc(projectRoot: string, config: DddrcConfig): void {
  fs.outputJSONSync(path.join(projectRoot, '.dddrc'), config, { spaces: 2 });
}
