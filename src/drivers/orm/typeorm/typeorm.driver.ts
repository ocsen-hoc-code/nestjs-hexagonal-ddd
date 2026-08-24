import { OrmDriver } from '../orm-driver';

export const typeormDriver: OrmDriver = {
  name: 'typeorm',
  templates: {
    repositoryImpl: 'drivers/orm/typeorm/repository-impl',
    mapper: 'drivers/orm/typeorm/mapper',
    module: 'drivers/orm/typeorm/module',
  },
};
