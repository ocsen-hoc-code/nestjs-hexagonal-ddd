#!/usr/bin/env node
import { run } from './cli';

run(process.argv).then(
  (code) => {
    // respect process.exitCode set by command handlers (e.g. verify → 1 on violations)
    process.exit(code || process.exitCode || 0);
  },
  (err: Error) => {
    console.error(err.message);
    process.exit(1);
  },
);
