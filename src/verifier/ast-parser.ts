import fs from 'fs-extra';
import path from 'path';
import { Project, SourceFile } from 'ts-morph';
import { DddrcConfig, LayerName, LAYER_NAMES } from '../config/dddrc';

export interface ImportInfo {
  from: string;
  raw: string;
  targetFile: string | null;
  targetLayer: LayerName | null;
  line: number;
}

export function layerOf(filePath: string, layers: DddrcConfig['layers'], projectRoot: string): LayerName | null {
  const rel = path.relative(projectRoot, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  for (const layer of LAYER_NAMES) {
    const layerRel = path.relative(path.join(projectRoot, layers[layer]), filePath);
    if (layerRel !== '' && !layerRel.startsWith('..') && !path.isAbsolute(layerRel)) {
      return layer;
    }
  }
  return null;
}

function resolveSpecifier(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null; // npm package or alias — not a layer import
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function analyzeImports(projectRoot: string, files: string[], layers: DddrcConfig['layers']): ImportInfo[] {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFiles: SourceFile[] = [];
  for (const f of files) sourceFiles.push(project.addSourceFileAtPath(f));
  const infos: ImportInfo[] = [];
  for (const sf of sourceFiles) {
    for (const imp of sf.getImportDeclarations()) {
      // type-only imports are erased at compile time — layer rules guard the runtime dependency graph
      if (imp.isTypeOnly()) continue;
      const specifier = imp.getModuleSpecifierValue();
      const target = resolveSpecifier(sf.getFilePath(), specifier);
      infos.push({
        from: sf.getFilePath(),
        raw: specifier,
        targetFile: target,
        targetLayer: target ? layerOf(target, layers, projectRoot) : null,
        line: imp.getStartLineNumber(),
      });
    }
  }
  return infos;
}
