import { DddrcConfig, LayerName } from '../config/dddrc';
import { capitalize } from '../utils/string.utils';
import { ImportInfo } from './ast-parser';
import type { Violation } from './verifier';

export function isRepositoryImplementation(targetFile: string | null): boolean {
  return !!targetFile && /[/\\]repository[/\\][^/\\]*repository\.ts$/.test(targetFile) && !/\.port\.ts$/.test(targetFile);
}

export function checkImport(info: ImportInfo, fromLayer: LayerName, config: DddrcConfig): Violation | null {
  // importing within one's own layer is never a layer-boundary violation
  // (the rules tables list allowed cross-layer targets only)
  if (info.targetLayer === fromLayer) return null;
  if (info.targetLayer && !config.importRules[fromLayer].includes(info.targetLayer)) {
    return {
      file: info.from,
      line: info.line,
      imported: info.raw,
      rule: `${capitalize(fromLayer)} layer cannot import ${info.targetLayer} layer`,
      severity: 'error',
    };
  }
  if (fromLayer === 'application' && isRepositoryImplementation(info.targetFile)) {
    return {
      file: info.from,
      line: info.line,
      imported: info.raw,
      rule: 'Application layer should import the repository port (…/repository/….repository.port.ts) instead of the implementation',
      severity: 'warning',
    };
  }
  return null;
}
