import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { run } from '../src/cli.js';
import type { Io } from '../src/context.js';

export const KEY = 'ck_live_' + 'a1'.repeat(32);

export interface Recorded {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown> | null;
}

export type Route = (req: Recorded) => { status?: number; body?: unknown; raw?: Buffer; headers?: Record<string, string> } | undefined;

export interface MockApi {
  url: string;
  origin: string;
  requests: Recorded[];
  route: (method: string, path: string, handler: Route) => void;
  close: () => Promise<void>;
}

/** A local stand-in for api.cormak.app with the response shapes from the published OpenAPI spec. */
export async function mockApi(): Promise<MockApi> {
  const routes = new Map<string, Route>();
  const requests: Recorded[] = [];
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const recorded: Recorded = { method: req.method ?? 'GET', path: url.pathname + url.search, headers: req.headers, body: text ? JSON.parse(text) : null };
    requests.push(recorded);
    const handler = routes.get(`${req.method} ${url.pathname}`);
    const answer = handler?.(recorded) ?? { status: 404, body: { error: { code: 'not_found', message: 'Not found' } } };
    res.writeHead(answer.status ?? 200, { 'Content-Type': answer.raw ? 'application/octet-stream' : 'application/json', ...answer.headers });
    res.end(answer.raw ?? JSON.stringify(answer.body ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const origin = `http://127.0.0.1:${port}`;
  return {
    url: `${origin}/v1`,
    origin,
    requests,
    route: (method, path, handler) => routes.set(`${method} ${path}`, handler),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export const account = (over: Record<string, unknown> = {}) => ({
  object: 'account', plan: 'pro', ai_credits: 500, video_credits: 3, ai_consent_required: false,
  key: { name: 'ci', prefix: 'ck_live_a1a1a1', daily_job_limit: 100, jobs_24h: 2 }, ...over,
});

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  json: () => any;
}

export async function tempDir(prefix = 'cormak-cli-') {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function cli(args: string[], options: { env?: Record<string, string | undefined>; stdin?: string; interactive?: boolean; now?: () => number } = {}): Promise<RunResult> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (c) => { out += c; });
  stderr.on('data', (c) => { err += c; });
  if (options.stdin !== undefined) stdin.end(options.stdin);
  else stdin.end();
  const io: Io = {
    stdout, stderr, stdin, env: { ...options.env }, interactive: options.interactive ?? false,
    sleep: async () => undefined, now: options.now,
  };
  const code = await run(args, io);
  return { code, stdout: out, stderr: err, json: () => JSON.parse(out) };
}

/** A minimal valid PNG header followed by filler bytes. */
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
