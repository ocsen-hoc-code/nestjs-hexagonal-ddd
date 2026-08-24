import fs from 'fs-extra';
import path from 'path';
import { globSync } from 'glob';
import { DddrcConfig, LAYER_NAMES, loadDddrc } from '../config/dddrc';
import { kebabCase } from '../utils/string.utils';
import { analyzeImports, layerOf } from './ast-parser';
import { checkImport } from './rules';

export interface Violation {
  file: string;
  line: number;
  imported: string;
  rule: string;
  severity: 'error' | 'warning';
}

export function collectProjectFiles(projectRoot: string, config: DddrcConfig, module?: string): string[] {
  const files: string[] = [];
  for (const layer of LAYER_NAMES) {
    const root = path.join(projectRoot, config.layers[layer]);
    if (!fs.existsSync(root)) continue;
    for (const file of globSync('**/*.ts', { cwd: root })) {
      const abs = path.join(root, file);
      if (abs.includes(`${path.sep}node_modules${path.sep}`)) continue;
      if (module && !abs.includes(`${path.sep}${kebabCase(module)}${path.sep}`)) continue;
      files.push(abs);
    }
  }
  return files;
}

export function verifyProject(projectRoot: string, opts: { module?: string } = {}): Violation[] {
  const config = loadDddrc(projectRoot);
  const files = collectProjectFiles(projectRoot, config, opts.module);
  const imports = analyzeImports(projectRoot, files, config.layers);
  const violations: Violation[] = [];
  for (const info of imports) {
    const fromLayer = layerOf(info.from, config.layers, projectRoot);
    if (!fromLayer) continue;
    const v = checkImport(info, fromLayer, config);
    if (v) violations.push({ ...v, file: path.relative(projectRoot, v.file) });
  }
  return violations.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return a.file.localeCompare(b.file) || a.line - b.line;
  });
}
