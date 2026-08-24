import fs from 'fs-extra';
import path from 'path';

export interface WriteOptions { force?: boolean; dryRun?: boolean }

export class FileExistsError extends Error {
  constructor(filePath: string) {
    super(`File ${filePath} already exists. Use --force to overwrite.`);
  }
}

export function listConflicts(filePaths: string[]): string[] {
  return filePaths.filter((p) => fs.existsSync(p));
}

export function writeFile(filePath: string, content: string, opts: WriteOptions = {}): void {
  if (opts.dryRun) return;
  if (!opts.force && fs.existsSync(filePath)) {
    throw new FileExistsError(filePath);
  }
  fs.ensureDirSync(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf-8');
}
