import { OrmDriver } from '../orm-driver';
import { mergePrismaSchema } from './schema-merger';

export const prismaDriver: OrmDriver = {
  name: 'prisma',
  templates: {
    repositoryImpl: 'drivers/orm/prisma/repository-impl',
    mapper: 'drivers/orm/prisma/mapper',
    module: 'drivers/orm/prisma/module',
  },
  mergeSchema: (projectRoot, model) => {
    mergePrismaSchema(projectRoot, model);
  },
};
