#!/usr/bin/env node
import { run } from './cli';

run(process.argv).then(
  (code) => {
    process.exit(code);
  },
  (err: Error) => {
    console.error(err.message);
    process.exit(1);
  },
);
