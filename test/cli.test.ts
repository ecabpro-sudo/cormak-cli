import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { EXIT } from '../src/errors.js';
import { sniffImage } from '../src/files.js';
import { VERSION } from '../src/version.js';
import { account, cli, KEY, mockApi, PNG, tempDir, type MockApi } from './helpers.js';

const JOB_ID = '11111111-2222-4333-8444-555555555555';
let api: MockApi;
let configDir: string;
let outDir: string;
let env: Record<string, string>;

const job = (over: Record<string, unknown> = {}) => ({
  id: JOB_ID, request_id: 'r', object: 'job', kind: 'image', model: 'nano-banana-2', status: 'running', credits: 0, currency: 'ai_credits',
  error: null, created_at: '2026-12-14T10:00:00Z', finished_at: null, ...over,
});

const posts = (path: string) => api.requests.filter((r) => r.method === 'POST' && r.path === path);

before(async () => { api = await mockApi(); });
after(async () => { await api.close(); });
beforeEach(async () => {
  api.requests.length = 0;
  configDir = await tempDir();
  outDir = await tempDir('cormak-out-');
  env = { CORMAK_API_URL: api.url, CORMAK_CONFIG_DIR: configDir, CORMAK_API_KEY: KEY };
  api.route('GET', '/v1/account', () => ({ body: account() }));
  api.route('POST', '/v1/quote', (r) => ({ body: { object: 'quote', kind: r.body!.kind, model: r.body!.kind === '3d' ? 'meshy-7.1' : 'nano-banana-2', credits: r.body!.kind === '3d' ? 25 : 4, currency: 'ai_credits' } }));
  api.route('GET', '/v1/models', () => ({ body: {
    images: [{ id: 'nano-banana-2', name: 'Nano Banana 2', vendor: 'Google', currency: 'ai_credits', prices: [{ quality: 'standard', credits: 4 }, { quality: 'high', credits: 8 }] }],
    videos: [{ id: 'veo-3.1-lite', name: 'Veo 3.1 Lite', vendor: 'Google', currency: 'ai_credits', durations: [8], resolutions: ['720p'], prices: [{ credits: 19 }] }],
    models_3d: [{ id: 'meshy-7.1', name: 'Meshy 7.1', vendor: 'Meshy', currency: 'ai_credits', prices: [{ quality: 'basic', credits: 25 }] }],
    notes: [] } }));
  let polls = 0;
  api.route('POST', '/v1/images', () => ({ status: 202, body: { ...job(), poll_after_seconds: 3 } }));
  api.route('GET', `/v1/jobs/${JOB_ID}`, () => ++polls < 2
    ? { body: job() }
    : { body: job({ status: 'complete', credits: 4, output: { url: `${api.origin}/files/result.png`, mime_type: 'image/png', expires_in: 3600 } }) });
  api.route('GET', '/files/result.png', () => ({ raw: PNG }));
});

describe('basics', () => {
  test('version matches package.json', async () => {
    const pkg = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
    assert.equal(VERSION, pkg.version);
    const r = await cli(['--version']);
    assert.equal(r.stdout.trim(), VERSION);
  });

  test('help and unknown commands', async () => {
    assert.match((await cli([])).stdout, /cormak generate image/);
    assert.match((await cli(['help', 'generate'])).stdout, /--max-credits/);
    assert.match((await cli(['generate', '--help'])).stdout, /--request-id/);
    const r = await cli(['frobnicate', '--json'], { env });
    assert.equal(r.code, EXIT.usage);
    assert.equal(r.json().error.code, 'usage_error');
  });

  test('unknown flags are rejected', async () => {
    const r = await cli(['generate', 'image', 'cat', '--colour', 'red'], { env });
    assert.equal(r.code, EXIT.usage);
    assert.match(r.stderr, /colour/);
  });

  test('audio is reported as unsupported, not faked', async () => {
    const r = await cli(['generate', 'audio', 'jingle', '--json'], { env });
    assert.equal(r.code, EXIT.unsupported);
    assert.equal(r.json().error.code, 'unsupported_kind');
    assert.equal(api.requests.length, 0);
  });

  test('plain http to a remote host is refused so the key never travels in clear text', async () => {
    const r = await cli(['balance', '--json'], { env: { ...env, CORMAK_API_URL: 'http://api.example.com/v1' } });
    assert.equal(r.code, EXIT.usage);
    assert.equal(r.json().error.code, 'invalid_api_url');
  });

  test('sniffs image types by content', () => {
    assert.equal(sniffImage(PNG), 'image/png');
    assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
    assert.equal(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
    assert.equal(sniffImage(Buffer.from('GIF89a')), null);
  });
});

describe('account', () => {
  test('balance works with CORMAK_API_KEY and sends a bearer token', async () => {
    const r = await cli(['balance', '--json'], { env });
    assert.equal(r.code, 0);
    assert.equal(r.json().ai_credits, 500);
    assert.equal(r.json().key_source, 'env');
    assert.equal(api.requests[0]!.headers.authorization, `Bearer ${KEY}`);
  });

  test('no key gives a structured auth error', async () => {
    const r = await cli(['balance', '--json'], { env: { ...env, CORMAK_API_KEY: undefined } });
    assert.equal(r.code, EXIT.auth);
    assert.equal(r.json().error.code, 'not_logged_in');
  });

  test('malformed env key is rejected before any request', async () => {
    const r = await cli(['balance', '--json'], { env: { ...env, CORMAK_API_KEY: 'sk-nope' } });
    assert.equal(r.code, EXIT.auth);
    assert.equal(api.requests.length, 0);
  });

  test('API errors keep their code, status and exit code', async () => {
    api.route('GET', '/v1/account', () => ({ status: 403, body: { error: { code: 'plan_required', message: 'Pro needed', upgrade_url: 'https://x' } } }));
    const r = await cli(['balance', '--json'], { env });
    assert.equal(r.code, EXIT.forbidden);
    assert.deepEqual(r.json().error, { code: 'plan_required', message: 'Pro needed', exit_code: EXIT.forbidden, http_status: 403, upgrade_url: 'https://x' });
  });

  test('login --with-key verifies, saves privately; logout removes', async () => {
    const noEnv = { ...env, CORMAK_API_KEY: undefined };
    const r = await cli(['login', '--with-key', '--json'], { env: noEnv, stdin: KEY + '\n' });
    assert.equal(r.code, 0, r.stdout);
    const file = join(configDir, 'credentials.json');
    assert.equal(JSON.parse(await readFile(file, 'utf8')).api_key, KEY);
    if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);
    const b = await cli(['balance', '--json'], { env: noEnv });
    assert.equal(b.json().key_source, 'file');
    const out = await cli(['logout', '--json'], { env: noEnv });
    assert.equal(out.json().removed, true);
    assert.equal((await cli(['balance', '--json'], { env: noEnv })).code, EXIT.auth);
  });

  test('login does not save a key Cormak rejects', async () => {
    api.route('GET', '/v1/account', () => ({ status: 401, body: { error: { code: 'invalid_api_key', message: 'revoked' } } }));
    const r = await cli(['login', '--with-key', '--json'], { env: { ...env, CORMAK_API_KEY: undefined }, stdin: KEY });
    assert.equal(r.code, EXIT.auth);
    await assert.rejects(stat(join(configDir, 'credentials.json')));
  });

  test('login refuses a key passed as an argument', async () => {
    const r = await cli(['login', KEY, '--json'], { env });
    assert.equal(r.code, EXIT.usage);
    assert.equal(api.requests.length, 0);
  });
});

describe('models and quotes', () => {
  test('models are public: no Authorization header', async () => {
    const r = await cli(['models', '--kind', 'video', '--json'], { env: { ...env, CORMAK_API_KEY: undefined } });
    assert.equal(r.code, 0);
    assert.equal(r.json().video[0].id, 'veo-3.1-lite');
    assert.equal(r.json().image, undefined);
    assert.equal(api.requests[0]!.headers.authorization, undefined);
  });

  test('quote is free and needs no key', async () => {
    const r = await cli(['quote', 'image', 'a red apple', '--quality', 'high', '--json'], { env: { ...env, CORMAK_API_KEY: undefined } });
    assert.equal(r.code, 0);
    assert.equal(r.json().quote.credits, 4);
    assert.deepEqual(api.requests[0]!.body, { kind: 'image', prompt: 'a red apple', quality: 'high' });
    assert.equal(posts('/v1/images').length, 0);
  });

  test('human models table', async () => {
    const r = await cli(['models'], { env });
    assert.match(r.stdout, /nano-banana-2\s+Nano Banana 2\s+Google\s+4–8 AI cr\./);
  });
});

describe('spending safeguards', () => {
  test('non-interactive paid run without consent is refused before any charge', async () => {
    const r = await cli(['generate', 'image', 'a red apple', '--json'], { env });
    assert.equal(r.code, EXIT.spend_limit);
    assert.equal(r.json().error.code, 'confirmation_required');
    assert.equal(r.json().error.credits, 4);
    assert.equal(posts('/v1/images').length, 0);
  });

  test('--max-credits below the price refuses', async () => {
    const r = await cli(['generate', 'image', 'a red apple', '--max-credits', '3', '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.spend_limit);
    assert.equal(r.json().error.code, 'spend_limit_exceeded');
    assert.equal(posts('/v1/images').length, 0);
  });

  test('config max-credits caps even with --yes', async () => {
    assert.equal((await cli(['config', 'set', 'max-credits', '2'], { env })).code, 0);
    const r = await cli(['generate', 'image', 'a red apple', '--yes', '--json'], { env });
    assert.equal(r.json().error.code, 'spend_limit_exceeded');
  });

  test('CORMAK_MAX_CREDITS counts as consent up to the cap', async () => {
    const r = await cli(['generate', 'image', 'a red apple', '-o', outDir, '--json'], { env: { ...env, CORMAK_MAX_CREDITS: '10' } });
    assert.equal(r.code, 0, r.stdout);
  });

  test('low balance stops before starting', async () => {
    api.route('GET', '/v1/account', () => ({ body: account({ ai_credits: 1 }) }));
    const r = await cli(['generate', 'image', 'a red apple', '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.insufficient_credits);
    assert.equal(r.json().error.required, 4);
    assert.equal(posts('/v1/images').length, 0);
  });

  test('pending AI consent is surfaced before starting', async () => {
    api.route('GET', '/v1/account', () => ({ body: account({ ai_consent_required: true }) }));
    const r = await cli(['generate', 'image', 'a red apple', '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.forbidden);
    assert.equal(r.json().error.code, 'ai_consent_required');
  });

  test('dry run never starts a job', async () => {
    const r = await cli(['generate', 'image', 'a red apple', '--dry-run', '--json'], { env });
    assert.equal(r.code, 0);
    assert.equal(r.json().dry_run, true);
    assert.equal(posts('/v1/images').length, 0);
  });
});

describe('generation', () => {
  test('image: start, poll, download; idempotency key equals request_id; key never sent to the file host', async () => {
    const r = await cli(['generate', 'image', 'a red apple', '--aspect', '1:1', '--style', 'vector', '-o', outDir, '--yes', '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    const result = r.json();
    const [start] = posts('/v1/images');
    assert.equal(start!.headers['idempotency-key'], start!.body!.request_id);
    assert.equal(result.request_id, start!.body!.request_id);
    assert.deepEqual({ ...start!.body, request_id: undefined }, { prompt: 'a red apple', aspect_ratio: '1:1', style: 'vector', request_id: undefined });
    assert.equal(result.job.status, 'complete');
    const saved = result.files[0].path as string;
    assert.ok(saved.startsWith(outDir) && saved.endsWith('.png'));
    assert.deepEqual(await readFile(saved), PNG);
    const fileRequest = api.requests.find((q) => q.path === '/files/result.png')!;
    assert.equal(fileRequest.headers.authorization, undefined);
  });

  test('a second download never overwrites the first file', async () => {
    await cli(['generate', 'image', 'a red apple', '-o', outDir, '--yes'], { env });
    const r = await cli(['download', JOB_ID, '-o', outDir, '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    assert.match(r.json().files[0].path, /-2\.png$/);
  });

  test('--request-id is passed through so retries across runs are replays', async () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    api.route('POST', '/v1/images', () => ({ status: 200, body: { ...job({ status: 'complete', credits: 4 }), replay: true } }));
    const r = await cli(['generate', 'image', 'a red apple', '--request-id', id, '--yes', '--no-download', '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    assert.equal(posts('/v1/images')[0]!.headers['idempotency-key'], id);
    assert.equal(r.json().job.replay, true);
  });

  test('a transient 503 on start is retried with the same idempotency key', async () => {
    let calls = 0;
    api.route('POST', '/v1/images', () => (++calls === 1
      ? { status: 503, body: { error: { code: 'service_unavailable', message: 'busy' } } }
      : { status: 202, body: job() }));
    const r = await cli(['generate', 'image', 'a red apple', '--yes', '--async', '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    const [a, b] = posts('/v1/images');
    assert.equal(a!.headers['idempotency-key'], b!.headers['idempotency-key']);
  });

  test('--async returns the job without polling', async () => {
    const r = await cli(['generate', 'image', 'a red apple', '--yes', '--async', '--json'], { env });
    assert.equal(r.code, 0);
    assert.equal(r.json().job.id, JOB_ID);
    assert.equal(r.json().next.status, `cormak status ${JOB_ID}`);
    assert.equal(api.requests.filter((q) => q.path.startsWith('/v1/jobs/')).length, 0);
  });

  test('video sends video options and the first-frame image', async () => {
    const frame = join(outDir, 'frame.png');
    await writeFile(frame, PNG);
    api.route('POST', '/v1/videos', () => ({ status: 202, body: job({ kind: 'video', model: 'veo-3.1-lite' }) }));
    const r = await cli(['generate', 'video', 'waves', '-m', 'veo-3.1-lite', '--duration', '8', '--resolution', '720p', '--aspect', '9:16',
      '--no-audio', '-i', frame, '--yes', '--async', '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    const body = posts('/v1/videos')[0]!.body!;
    assert.equal(body.model, 'veo-3.1-lite');
    assert.equal(body.duration_seconds, 8);
    assert.equal(body.audio, false);
    assert.deepEqual(body.image, { mime_type: 'image/png', data: PNG.toString('base64') });
    assert.equal(posts('/v1/quote')[0]!.body!.image, undefined, 'images are not uploaded to the free quote');
  });

  test('3d from photos caps the charge at the quoted price', async () => {
    const photo = join(outDir, 'mug.png');
    await writeFile(photo, PNG);
    api.route('POST', '/v1/3d', () => ({ status: 202, body: job({ kind: '3d', model: 'meshy-7.1' }) }));
    const r = await cli(['generate', '3d', '--image', photo, '--image', photo, '--quality', 'basic', '--max-credits', '25', '--async', '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    const body = posts('/v1/3d')[0]!.body!;
    assert.equal(body.input_mode, 'photo');
    assert.equal((body.images as unknown[]).length, 2);
    assert.equal(body.expected_max_credits, 25);
    assert.deepEqual(posts('/v1/quote')[0]!.body, { kind: '3d', quality: 'basic' });
  });

  test('3d from text needs a real description', async () => {
    const r = await cli(['generate', '3d', 'mug', '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.usage);
  });

  test('a non-image input file is refused locally', async () => {
    const bad = join(outDir, 'notes.txt');
    await writeFile(bad, 'hello');
    const r = await cli(['generate', 'image', 'apple', '-i', bad, '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.usage);
    assert.equal(posts('/v1/images').length, 0);
  });

  test('failed jobs report the reason and the refund', async () => {
    api.route('GET', `/v1/jobs/${JOB_ID}`, () => ({ body: job({ status: 'failed', error: { code: 'content_blocked', refunded: true } }) }));
    const r = await cli(['generate', 'image', 'apple', '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.generation_failed);
    assert.deepEqual([r.json().error.reason, r.json().error.refunded, r.json().error.job_id], ['content_blocked', true, JOB_ID]);
  });

  test('timeout leaves the job running and says how to resume', async () => {
    api.route('GET', `/v1/jobs/${JOB_ID}`, () => ({ body: job() }));
    let t = 0;
    const r = await cli(['generate', 'image', 'apple', '--yes', '--timeout', '5', '--json'], { env, now: () => (t += 2000) });
    assert.equal(r.code, EXIT.timeout);
    assert.equal(r.json().error.code, 'job_timeout');
    assert.equal(r.json().error.resume, `cormak status ${JOB_ID}`);
  });

  test('server-side errors on start keep their exit codes', async () => {
    api.route('POST', '/v1/images', () => ({ status: 429, headers: { 'Retry-After': '60' }, body: { error: { code: 'daily_job_limit_reached', message: 'limit' } } }));
    const r = await cli(['generate', 'image', 'apple', '--yes', '--json'], { env });
    assert.equal(r.code, EXIT.rate_limited);
    assert.equal(r.json().error.retry_after_seconds, 60);
  });
});

describe('jobs', () => {
  test('status shows the job; download of a running job is not ready', async () => {
    api.route('GET', `/v1/jobs/${JOB_ID}`, () => ({ body: job({ progress: 40 }) }));
    const s = await cli(['status', JOB_ID], { env });
    assert.match(s.stdout, /Status:\s+running \(40%\)/);
    const d = await cli(['download', JOB_ID, '--json'], { env });
    assert.equal(d.code, EXIT.timeout);
    assert.equal(d.json().error.code, 'job_not_ready');
  });

  test('status --wait polls until done', async () => {
    const r = await cli(['status', JOB_ID, '--wait', '--json'], { env });
    assert.equal(r.code, 0);
    assert.equal(r.json().job.status, 'complete');
  });

  test('download with --file writes exactly there and refuses to overwrite', async () => {
    const target = join(outDir, 'nested', 'apple.png');
    const r = await cli(['download', JOB_ID, '--wait', '--file', target, '--json'], { env });
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(await readFile(target), PNG);
    const again = await cli(['download', JOB_ID, '--file', target, '--json'], { env });
    assert.equal(again.json().error.code, 'output_exists');
  });

  test('an expired link asks for a fresh download', async () => {
    api.route('GET', `/v1/jobs/${JOB_ID}`, () => ({ body: job({ status: 'complete', output: { url: `${api.origin}/files/gone.png`, mime_type: 'image/png' } }) }));
    api.route('GET', '/files/gone.png', () => ({ status: 400, body: {} }));
    const r = await cli(['download', JOB_ID, '-o', outDir, '--json'], { env });
    assert.equal(r.json().error.code, 'output_expired');
  });

  test('invalid job ids are caught locally', async () => {
    const r = await cli(['status', 'abc', '--json'], { env });
    assert.equal(r.code, EXIT.usage);
    assert.equal(api.requests.length, 0);
  });

  test('history lists jobs', async () => {
    api.route('GET', '/v1/jobs', (q) => ({ body: { object: 'list', data: [job({ status: 'complete', credits: 4 })], _limit: q.path } }));
    const r = await cli(['history', '--limit', '5'], { env });
    assert.equal(r.code, 0);
    assert.match(r.stdout, new RegExp(`${JOB_ID}\\s+image\\s+nano-banana-2\\s+complete\\s+4 AI credits`));
    assert.equal(api.requests[0]!.path, '/v1/jobs?limit=5');
  });
});

test('quote 3d needs no description', async () => {
  const r = await cli(['quote', '3d', '--quality', 'medium', '--json'], { env: { CORMAK_API_URL: api.url, CORMAK_CONFIG_DIR: configDir } });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json().quote.model, 'meshy-7.1');
});

test('usage summarises the API response', async () => {
  api.route('GET', '/v1/usage', () => ({ body: { object: 'usage', days: 7, daily: [{ day: '2026-12-13', requests: 5, errors: 1 }],
    jobs: { total: 3, complete: 2, failed: 1 }, credits_spent: { ai_credits: 12, video_credits: 0 } } }));
  const r = await cli(['usage', '--days', '7'], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /2026-12-13\s+5\s+1/);
  assert.match(r.stdout, /Last 7 days: 3 jobs \(2 complete, 1 failed\)/);
  assert.match(r.stdout, /Spent: 12 AI credits/);
});
