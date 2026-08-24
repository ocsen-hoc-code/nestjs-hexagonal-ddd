import { Command } from 'commander';
import { verifyProject } from '../verifier/verifier';
import { formatText, formatJson, formatJunit } from '../verifier/reporters';

export function registerVerifyCommand(program: Command): void {
  program
    .command('verify')
    .description('check that imports respect layer boundaries defined in .dddrc')
    .option('--module <name>', 'check only a specific module')
    .option('--format <type>', 'output format: text, json, junit', 'text')
    .action(async (opts: { module?: string; format: string }) => {
      const violations = verifyProject(process.cwd(), { module: opts.module });
      if (opts.format === 'json') console.log(formatJson(violations));
      else if (opts.format === 'junit') console.log(formatJunit(violations));
      else console.log(formatText(violations));
      if (violations.some((v) => v.severity === 'error')) process.exitCode = 1;
    });
}
