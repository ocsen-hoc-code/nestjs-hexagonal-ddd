import { Command } from 'commander';
import { registerInitCommand } from './commands/init.command';
import { registerGenerateCommand } from './commands/generate.command';
import { registerVerifyCommand } from './commands/verify.command';
import { registerDocCommand } from './commands/doc.command';

export function buildProgram(): Command {
  const program = new Command();
  program
    .name('nestjs-hexagonal-ddd')
    .description('CLI to scaffold NestJS projects with Hexagonal Architecture + DDD')
    .version('1.0.0')
    .option('-v, --verbose', 'show stack traces on errors', false);
  registerInitCommand(program);
  registerGenerateCommand(program);
  registerVerifyCommand(program);
  registerDocCommand(program);
  return program;
}

export async function run(argv: string[]): Promise<number> {
  const program = buildProgram();
  try {
    await program.parseAsync(argv);
    return 0;
  } catch (err) {
    const { verbose } = program.opts<{ verbose: boolean }>();
    const chalk = (await import('chalk')).default;
    if (err instanceof Error) {
      console.error(chalk.red(`Error: ${err.message}`));
      if (verbose && err.stack) console.error(err.stack);
    } else {
      console.error(chalk.red(String(err)));
    }
    return 1;
  }
}
