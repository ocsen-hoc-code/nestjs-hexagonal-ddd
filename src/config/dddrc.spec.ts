import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { defaultDddrc, loadDddrc, writeDddrc, DddrcError } from './dddrc';

function tmpProject(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ddd-dddrc-'));
}

describe('dddrc', () => {
  it('provides spec defaults', () => {
    const config = defaultDddrc();
    expect(config.layers.domain).toBe('src/domain');
    expect(config.importRules.domain).toEqual(['domain', 'application']);
    expect(config.importRules.application).toEqual(['domain', 'application', 'infrastructure']);
    expect(config.importRules.infrastructure).toEqual(['domain', 'application', 'infrastructure']);
    expect(config.importRules.entrypoints).toEqual(['application', 'infrastructure']);
    expect(config.orm).toBe('typeorm');
    expect(config.cqrs).toBe(false);
  });

  it('round-trips a config through write/load', () => {
    const dir = tmpProject();
    const config = defaultDddrc('prisma', true);
    writeDddrc(dir, config);
    expect(loadDddrc(dir)).toEqual(config);
  });

  it('throws when .dddrc is missing', () => {
    expect(() => loadDddrc(tmpProject())).toThrow(DddrcError);
    expect(() => loadDddrc(tmpProject())).toThrow(/\.dddrc not found/);
  });

  it('names the offending field for a wrong shape', () => {
    const dir = tmpProject();
    fs.outputJSONSync(path.join(dir, '.dddrc'), { layers: { domain: 'src/domain' }, importRules: {}, orm: 'typeorm' });
    expect(() => loadDddrc(dir)).toThrow(/layers\.application/);
  });

  it('rejects an unknown ORM', () => {
    const dir = tmpProject();
    fs.outputJSONSync(path.join(dir, '.dddrc'), { ...defaultDddrc(), orm: 'mysql' });
    expect(() => loadDddrc(dir)).toThrow(/orm/);
  });
});
