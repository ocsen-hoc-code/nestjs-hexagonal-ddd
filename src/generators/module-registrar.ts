import { ArrayLiteralExpression, ObjectLiteralExpression, Project, PropertyAssignment, SyntaxKind } from 'ts-morph';

export function registerNestModule(appModulePath: string, className: string, moduleSpecifier: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(appModulePath);
  // Idempotent: skip the import if the moduleSpecifier + className pair already exists
  const existingImport = sourceFile.getImportDeclaration((d) => d.getModuleSpecifierValue() === moduleSpecifier);
  if (existingImport) {
    if (!existingImport.getNamedImports().some((ni) => ni.getName() === className)) {
      existingImport.addNamedImport(className);
    }
  } else {
    sourceFile.addImportDeclaration({ moduleSpecifier, namedImports: [className] });
  }
  const appModule = sourceFile.getClass('AppModule');
  if (!appModule) throw new Error(`Class AppModule not found in ${appModulePath}`);
  const decorator = appModule.getDecorator('Module');
  if (!decorator) throw new Error(`@Module decorator not found on AppModule in ${appModulePath}`);
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const importsProp = obj.getProperty('imports') as PropertyAssignment | undefined;
  if (!importsProp) {
    obj.addPropertyAssignment({ name: 'imports', initializer: `[${className}]` });
  } else {
    const arrayLiteral = importsProp.getInitializerOrThrow() as ArrayLiteralExpression;
    // Idempotent: skip the element if it is already present
    if (!arrayLiteral.getElements().some((e) => e.getText() === className)) {
      arrayLiteral.addElement(className);
    }
  }
  sourceFile.saveSync();
}

export function addProviderToModule(nestModulePath: string, providerName: string, moduleSpecifier: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(nestModulePath);
  // Idempotent: skip the import if the moduleSpecifier + provider pair already exists
  const existingImport = sourceFile.getImportDeclaration((d) => d.getModuleSpecifierValue() === moduleSpecifier);
  if (existingImport) {
    if (!existingImport.getNamedImports().some((ni) => ni.getName() === providerName)) {
      existingImport.addNamedImport(providerName);
    }
  } else {
    sourceFile.addImportDeclaration({ moduleSpecifier, namedImports: [providerName] });
  }
  const classDecl = sourceFile.getClasses()[0];
  const decorator = classDecl?.getDecorator('Module');
  if (!decorator) throw new Error(`@Module decorator not found in ${nestModulePath}`);
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const providersProp = obj.getProperty('providers') as PropertyAssignment | undefined;
  if (!providersProp) {
    obj.addPropertyAssignment({ name: 'providers', initializer: `[${providerName}]` });
  } else {
    const arrayLiteral = providersProp.getInitializerOrThrow() as ArrayLiteralExpression;
    // Idempotent: skip the element if it is already present
    if (!arrayLiteral.getElements().some((e) => e.getText() === providerName)) {
      arrayLiteral.addElement(providerName);
    }
  }
  sourceFile.saveSync();
}

export function ensureCqrsModuleImported(appModulePath: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(appModulePath);
  if (sourceFile.getImportDeclaration('@nestjs/cqrs')) return;
  sourceFile.addImportDeclaration({ moduleSpecifier: '@nestjs/cqrs', namedImports: ['CqrsModule'] });
  const appModule = sourceFile.getClassOrThrow('AppModule');
  const decorator = appModule.getDecoratorOrThrow('Module');
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const importsProp = obj.getProperty('imports') as PropertyAssignment | undefined;
  if (!importsProp) {
    obj.addPropertyAssignment({ name: 'imports', initializer: '[CqrsModule]' });
  } else {
    (importsProp.getInitializerOrThrow() as ArrayLiteralExpression).addElement('CqrsModule');
  }
  sourceFile.saveSync();
}
