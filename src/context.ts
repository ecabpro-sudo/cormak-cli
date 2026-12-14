import type { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import type { Env } from './config.js';

export interface Io {
  stdout: Writable;
  stderr: Writable;
  stdin: Readable & { isTTY?: boolean; setRawMode?: (mode: boolean) => unknown };
  env: Env;
  /** Interactive only when both stdin and stderr are terminals. */
  interactive: boolean;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Registers a handler for Ctrl+C while a job is being waited on. */
  onInterrupt?: (handler: () => void) => () => void;
}

export interface Ctx extends Io {
  json: boolean;
  quiet: boolean;
  color: boolean;
}

export function makeCtx(io: Io, json: boolean, quiet: boolean): Ctx {
  const color = !json && !io.env.NO_COLOR && io.env.TERM !== 'dumb' && Boolean((io.stderr as { isTTY?: boolean }).isTTY);
  return { ...io, json, quiet, color };
}

/** Status and progress lines go to stderr so stdout stays clean for results and pipes. */
export function info(ctx: Ctx, line: string) {
  if (!ctx.json && !ctx.quiet) ctx.stderr.write(line + '\n');
}

export function warn(ctx: Ctx, line: string) {
  if (!ctx.json) ctx.stderr.write((ctx.color ? '\x1b[33mwarning:\x1b[0m ' : 'warning: ') + line + '\n');
}

export function printJson(ctx: Ctx, value: unknown) {
  ctx.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

export function bold(ctx: Ctx, text: string) {
  return ctx.color ? `\x1b[1m${text}\x1b[0m` : text;
}

export function dim(ctx: Ctx, text: string) {
  return ctx.color ? `\x1b[2m${text}\x1b[0m` : text;
}

export async function confirm(ctx: Ctx, question: string): Promise<boolean> {
  const rl = createInterface({ input: ctx.stdin, output: ctx.stderr, terminal: true });
  try {
    const answer: string = await new Promise((resolve) => rl.question(`${question} [y/N] `, resolve));
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

/** Reads a secret without echoing it. Falls back to a plain line when stdin cannot enter raw mode. */
export async function readSecret(ctx: Ctx, question: string): Promise<string> {
  const { stdin, stderr } = ctx;
  stderr.write(question);
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') return readLine(ctx);
  return new Promise((resolve, reject) => {
    let value = '';
    stdin.setRawMode!(true);
    stdin.resume();
    const done = (error?: Error) => {
      stdin.setRawMode!(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      stderr.write('\n');
      if (error) reject(error);
      else resolve(value.trim());
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n' || char === '\u0004') return done();
        if (char === '\u0003') return done(Object.assign(new Error('interrupted'), { code: 'interrupted' }));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on('data', onData);
  });
}

/** Reads one line from stdin (piped input such as `echo $KEY | cormak login --with-key`). */
export async function readLine(ctx: Ctx): Promise<string> {
  const rl = createInterface({ input: ctx.stdin, terminal: false });
  try {
    for await (const line of rl) return line.trim();
    return '';
  } finally {
    rl.close();
  }
}
