import { ArrayLiteralExpression, ObjectLiteralExpression, Project, PropertyAssignment, SyntaxKind } from 'ts-morph';

export function registerNestModule(appModulePath: string, className: string, moduleSpecifier: string): void {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(appModulePath);
  sourceFile.addImportDeclaration({ moduleSpecifier, namedImports: [className] });
  const appModule = sourceFile.getClass('AppModule');
  if (!appModule) throw new Error(`Class AppModule not found in ${appModulePath}`);
  const decorator = appModule.getDecorator('Module');
  if (!decorator) throw new Error(`@Module decorator not found on AppModule in ${appModulePath}`);
  const obj = decorator.getArguments()[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) as ObjectLiteralExpression;
  const importsProp = obj.getProperty('imports') as PropertyAssignment | undefined;
  if (!importsProp) {
    obj.addPropertyAssignment({ name: 'imports', initializer: `[${className}]` });
  } else {
    (importsProp.getInitializerOrThrow() as ArrayLiteralExpression).addElement(className);
  }
  sourceFile.saveSync();
}
