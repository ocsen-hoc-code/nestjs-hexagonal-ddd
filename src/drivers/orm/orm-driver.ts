import { DomainModuleModel } from '../../generators/model/module-model';

export interface OrmDriver {
  name: 'typeorm' | 'prisma';
  templates: { repositoryImpl: string; mapper: string; module: string };
  mergeSchema?(projectRoot: string, model: DomainModuleModel): void;
}

export function getOrmDriver(name: 'typeorm' | 'prisma'): OrmDriver {
  // lazy require: prisma driver may not be implemented yet; a static import would break the typeorm path
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  if (name === 'typeorm') return require('./typeorm/typeorm.driver').typeormDriver;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('./prisma/prisma.driver').prismaDriver;
}
