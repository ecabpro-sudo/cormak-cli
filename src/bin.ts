#!/usr/bin/env node
import { run } from './cli.js';

const [major] = process.versions.node.split('.').map(Number);
if ((major ?? 0) < 20) {
  process.stderr.write(`cormak needs Node.js 20 or newer (found ${process.version}).\n`);
  process.exit(1);
}

let interruptHandlers: (() => void)[] = [];
process.on('SIGINT', () => {
  // While a job is being waited on, the first Ctrl+C stops waiting cleanly; otherwise exit.
  if (interruptHandlers.length) interruptHandlers.forEach((handler) => handler());
  else process.exit(130);
});

const code = await run(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  stdin: process.stdin,
  env: process.env,
  interactive: Boolean(process.stdin.isTTY && process.stderr.isTTY),
  onInterrupt(handler) {
    interruptHandlers.push(handler);
    return () => { interruptHandlers = interruptHandlers.filter((h) => h !== handler); };
  },
});
process.exitCode = code;
