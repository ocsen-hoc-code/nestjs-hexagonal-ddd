import { getOrmDriver } from './orm-driver';

describe('getOrmDriver', () => {
  it('returns the typeorm driver', () => {
    const driver = getOrmDriver('typeorm');
    expect(driver.name).toBe('typeorm');
    expect(driver.templates.repositoryImpl).toBe('drivers/orm/typeorm/repository-impl');
  });
});
