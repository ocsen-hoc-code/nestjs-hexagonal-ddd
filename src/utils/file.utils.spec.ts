import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { writeFile, listConflicts, FileExistsError } from './file.utils';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-file-utils-'));
}

describe('file.utils', () => {
  it('writes a file creating parent directories', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a/b/c.txt');
    writeFile(filePath, 'hello');
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('hello');
  });

  it('throws FileExistsError when target exists and force is false', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a.txt');
    fs.writeFileSync(filePath, 'old');
    expect(() => writeFile(filePath, 'new')).toThrow(FileExistsError);
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('old');
  });

  it('overwrites when force is true', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a.txt');
    fs.writeFileSync(filePath, 'old');
    writeFile(filePath, 'new', { force: true });
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('new');
  });

  it('writes nothing in dry-run mode', () => {
    const dir = tmpDir();
    const filePath = path.join(dir, 'a.txt');
    writeFile(filePath, 'content', { dryRun: true });
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('lists conflicting files', () => {
    const dir = tmpDir();
    const existing = path.join(dir, 'exists.txt');
    fs.writeFileSync(existing, 'x');
    const conflicts = listConflicts([existing, path.join(dir, 'missing.txt')]);
    expect(conflicts).toEqual([existing]);
  });
});
