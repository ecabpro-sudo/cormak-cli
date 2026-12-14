import { parseArgs, type ParseArgsConfig } from 'node:util';
import { CormakClient, type Job, type Kind } from './client.js';
import {
  configDir, credentialsPath, credentialsTooOpen, deleteApiKey, KEY_PATTERN, readSettings, resolveApiKey, saveApiKey,
  SETTING_KEYS, writeSettings, type Settings,
} from './config.js';
import { bold, dim, info, makeCtx, printJson, readLine, readSecret, warn, type Ctx, type Io } from './context.js';
import { CliError, EXIT, hintFor, usageError } from './errors.js';
import { downloadTo } from './files.js';
import { credits, jobLines, shortDate, table } from './format.js';
import { DEFAULT_TIMEOUT, generate, promptFrom, waitForJob, type GenerateOptions } from './generate.js';
import { COMMAND_HELP, MAIN_HELP } from './help.js';
import { VERSION } from './version.js';

type Options = NonNullable<ParseArgsConfig['options']>;

const GLOBAL: Options = {
  json: { type: 'boolean' },
  quiet: { type: 'boolean', short: 'q' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

const GENERATE: Options = {
  model: { type: 'string', short: 'm' },
  quality: { type: 'string' },
  aspect: { type: 'string' },
  'aspect-ratio': { type: 'string' },
  style: { type: 'string' },
  duration: { type: 'string' },
  resolution: { type: 'string' },
  'no-audio': { type: 'boolean' },
  image: { type: 'string', short: 'i', multiple: true },
  'prompt-file': { type: 'string' },
  output: { type: 'string', short: 'o' },
  file: { type: 'string' },
  async: { type: 'boolean' },
  'no-wait': { type: 'boolean' },
  'no-download': { type: 'boolean' },
  timeout: { type: 'string' },
  yes: { type: 'boolean', short: 'y' },
  'max-credits': { type: 'string' },
  'dry-run': { type: 'boolean' },
  'request-id': { type: 'string' },
};

const COMMAND_OPTIONS: Record<string, Options> = {
  login: { 'with-key': { type: 'boolean' } },
  logout: {},
  balance: {},
  whoami: {},
  usage: { days: { type: 'string' } },
  generate: GENERATE,
  quote: GENERATE,
  status: { wait: { type: 'boolean' }, timeout: { type: 'string' } },
  download: { output: { type: 'string', short: 'o' }, file: { type: 'string' }, wait: { type: 'boolean' }, timeout: { type: 'string' } },
  history: { limit: { type: 'string' } },
  jobs: { limit: { type: 'string' } },
  models: { kind: { type: 'string' } },
  config: {},
  help: {},
  version: {},
};

type Values = Record<string, string | boolean | string[] | undefined>;

function int(value: string | undefined, name: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw usageError(`${name} must be a whole number.`);
  const n = Number(value);
  if (n < min || n > max) throw usageError(`${name} must be between ${min} and ${max}.`);
  return n;
}

const str = (v: Values, key: string) => (typeof v[key] === 'string' ? (v[key] as string) : undefined);
const flag = (v: Values, key: string) => v[key] === true;

function kindOf(value: string | undefined, command: string): Kind {
  if (value === 'image' || value === 'video' || value === '3d') return value;
  if (value === 'audio' || value === 'music' || value === 'speech') {
    throw new CliError('unsupported_kind', 'Audio generation is not available in the Cormak API yet. Supported: image, video, 3d.', EXIT.unsupported,
      { supported: ['image', 'video', '3d'] });
  }
  throw usageError(value ? `Unknown kind "${value}". Use image, video or 3d.` : `Usage: cormak ${command} image|video|3d <prompt>`);
}

async function clientFor(ctx: Ctx, needKey: boolean) {
  const resolved = needKey ? await resolveApiKey(ctx.env) : null;
  if (needKey && !resolved) {
    throw new CliError('not_logged_in', 'No Cormak API key. Run `cormak login` or set CORMAK_API_KEY.', EXIT.auth);
  }
  if (resolved?.source === 'file' && await credentialsTooOpen(ctx.env)) {
    warn(ctx, `${credentialsPath(ctx.env)} is readable by other users. Fix it with: chmod 600 "${credentialsPath(ctx.env)}"`);
  }
  return {
    client: new CormakClient({ apiUrl: ctx.env.CORMAK_API_URL, apiKey: resolved?.key, fetch: ctx.fetch, sleep: ctx.sleep }),
    source: resolved?.source,
  };
}

function envCap(ctx: Ctx): number | undefined {
  const raw = ctx.env.CORMAK_MAX_CREDITS?.trim();
  return raw ? int(raw, 'CORMAK_MAX_CREDITS', 0, 1_000_000) : undefined;
}

/* ------------------------------------------------------------------ commands */

async function login(ctx: Ctx, values: Values, positionals: string[]) {
  if (positionals.some((p) => p.startsWith('ck_'))) {
    throw usageError('Do not pass the key as an argument: it would be saved in your shell history. Run `cormak login` and paste it, or pipe it to `cormak login --with-key`.');
  }
  if (positionals.length) throw usageError('Usage: cormak login [--with-key]');
  let key: string;
  if (flag(values, 'with-key')) key = await readLine(ctx);
  else if (!ctx.interactive) throw usageError('No terminal to paste a key into. Pipe it with `cormak login --with-key`, or set CORMAK_API_KEY.');
  else {
    info(ctx, `Create an API key at ${bold(ctx, 'https://app.cormak.app/api')} (Pro, Business or Elite plan).`);
    key = await readSecret(ctx, 'Paste your Cormak API key: ');
  }
  key = key.trim();
  if (!KEY_PATTERN.test(key)) throw new CliError('invalid_api_key', 'That is not a Cormak API key (expected ck_live_ followed by 64 hex characters).', EXIT.auth);
  const client = new CormakClient({ apiUrl: ctx.env.CORMAK_API_URL, apiKey: key, fetch: ctx.fetch, sleep: ctx.sleep });
  const account = await client.account();
  const path = await saveApiKey(ctx.env, key);
  if (ctx.env.CORMAK_API_KEY) warn(ctx, 'CORMAK_API_KEY is set in this shell and takes priority over the saved key.');
  if (ctx.json) return printJson(ctx, { ok: true, saved_to: path, plan: account.plan, key_prefix: account.key?.prefix ?? key.slice(0, 14) });
  info(ctx, `Logged in. Plan: ${account.plan} · ${credits(account.ai_credits, 'ai_credits')} · ${credits(account.video_credits, 'video_credits')}`);
  info(ctx, dim(ctx, `Key saved to ${path}`));
}

async function logout(ctx: Ctx) {
  const removed = await deleteApiKey(ctx.env);
  if (ctx.json) return printJson(ctx, { ok: true, removed, env_key_set: Boolean(ctx.env.CORMAK_API_KEY) });
  info(ctx, removed ? 'Removed the saved key from this computer.' : 'No saved key on this computer.');
  if (removed) info(ctx, 'The key still works on Cormak. Revoke it at https://app.cormak.app/api if it leaked.');
  if (ctx.env.CORMAK_API_KEY) warn(ctx, 'CORMAK_API_KEY is still set in this shell.');
}

async function balance(ctx: Ctx) {
  const { client, source } = await clientFor(ctx, true);
  const account = await client.account();
  if (ctx.json) return printJson(ctx, { ok: true, key_source: source, ...account });
  const key = account.key;
  const lines = [
    `Plan:          ${account.plan}`,
    `AI credits:    ${account.ai_credits}`,
    `Video credits: ${account.video_credits}`,
  ];
  if (key) lines.push(`Key:           ${key.name ?? ''} ${key.prefix ? `(${key.prefix}…)` : ''} · ${key.jobs_24h ?? 0}/${key.daily_job_limit ?? '?'} paid starts in 24 h`.replace(/\s+·/, ' ·'));
  lines.push(`Key source:    ${source === 'env' ? 'CORMAK_API_KEY' : credentialsPath(ctx.env)}`);
  if (account.ai_consent_required) lines.push('', 'Accept the AI terms once in Cormak settings before generating: https://app.cormak.app/settings');
  ctx.stdout.write(lines.join('\n') + '\n');
}

async function usage(ctx: Ctx, values: Values) {
  const { client } = await clientFor(ctx, true);
  const result = await client.usage(int(str(values, 'days'), '--days', 1, 90) ?? 30);
  if (ctx.json) return printJson(ctx, { ok: true, ...result });
  const daily = Array.isArray(result.daily) ? (result.daily as { day: string; requests: number; errors: number }[]) : [];
  const spent = (result.credits_spent ?? {}) as Record<string, number>;
  const jobs = (result.jobs ?? {}) as Record<string, number>;
  if (daily.length) ctx.stdout.write(table(['DAY', 'REQUESTS', 'ERRORS'], daily.map((d) => [d.day, String(d.requests), String(d.errors)])) + '\n\n');
  ctx.stdout.write(`Last ${result.days ?? ''} days: ${jobs.total ?? 0} jobs (${jobs.complete ?? 0} complete, ${jobs.failed ?? 0} failed)\n`);
  ctx.stdout.write(`Spent: ${credits(spent.ai_credits, 'ai_credits')}, ${credits(spent.video_credits, 'video_credits')}\n`);
}

async function models(ctx: Ctx, values: Values) {
  const { client } = await clientFor(ctx, false);
  const catalog = await client.models();
  const want = str(values, 'kind');
  if (want && !['image', 'video', '3d'].includes(want)) throw usageError('--kind must be image, video or 3d.');
  type Model = { id: string; name?: string; vendor?: string; currency?: string; prices?: { credits: number }[]; resolutions?: string[]; durations?: number[] };
  const groups: [Kind, Model[]][] = [
    ['image', (catalog.images as Model[]) ?? []],
    ['video', (catalog.videos as Model[]) ?? []],
    ['3d', (catalog.models_3d as Model[]) ?? []],
  ];
  const selected = groups.filter(([kind]) => !want || kind === want);
  if (ctx.json) return printJson(ctx, { ok: true, ...Object.fromEntries(selected.map(([k, m]) => [k, m])), notes: catalog.notes });
  for (const [kind, list] of selected) {
    ctx.stdout.write(bold(ctx, kind.toUpperCase()) + '\n');
    ctx.stdout.write(table(['ID', 'NAME', 'VENDOR', 'PRICE', 'OPTIONS'], list.map((m) => {
      const prices = (m.prices ?? []).map((p) => p.credits);
      const range = prices.length ? (Math.min(...prices) === Math.max(...prices) ? `${prices[0]}` : `${Math.min(...prices)}–${Math.max(...prices)}`) : '';
      const unit = m.currency === 'video_credits' ? 'video cr.' : 'AI cr.';
      const d = m.durations ?? [];
      const span = d.length > 3 ? `${Math.min(...d)}–${Math.max(...d)}` : d.join('/');
      const options = kind === 'video' ? `${span}s · ${(m.resolutions ?? []).join(', ')}` : '';
      return [m.id, m.name ?? '', m.vendor ?? '', range ? `${range} ${unit}` : '', options];
    })) + '\n\n');
  }
  info(ctx, 'Exact price for your settings: cormak quote <kind> "<prompt>" [options]');
}

async function runGenerate(ctx: Ctx, values: Values, positionals: string[], dryRun: boolean) {
  const kind = kindOf(positionals[0], dryRun ? 'quote' : 'generate');
  const prompt = await promptFrom(positionals.slice(1), str(values, 'prompt-file'), ctx);
  const aspect = str(values, 'aspect') ?? str(values, 'aspect-ratio');
  const options: GenerateOptions = {
    kind,
    prompt,
    model: str(values, 'model'),
    quality: str(values, 'quality'),
    aspect,
    style: str(values, 'style'),
    duration: int(str(values, 'duration'), '--duration', 1, 120),
    resolution: str(values, 'resolution'),
    audio: flag(values, 'no-audio') ? false : undefined,
    images: (values.image as string[] | undefined) ?? [],
    outputDir: str(values, 'output'),
    file: str(values, 'file'),
    async: flag(values, 'async') || flag(values, 'no-wait'),
    download: !flag(values, 'no-download'),
    yes: flag(values, 'yes'),
    dryRun: dryRun || flag(values, 'dry-run'),
    maxCredits: int(str(values, 'max-credits'), '--max-credits', 0, 1_000_000) ?? envCap(ctx),
    requestId: str(values, 'request-id'),
    timeoutSeconds: int(str(values, 'timeout'), '--timeout', 1, 86_400),
  };
  if (options.file && options.outputDir) throw usageError('Use either --output or --file.');
  const { client } = await clientFor(ctx, !options.dryRun);
  const settings: Settings = await readSettings(ctx.env);
  const result = await generate(ctx, client, options, settings);
  if (ctx.json) return printJson(ctx, result);
  if (result.dry_run) {
    ctx.stdout.write(`${credits(result.quote.credits, result.quote.currency)}\n`);
  } else if (result.files?.length) {
    for (const file of result.files) ctx.stdout.write(file.path + '\n');
  } else if (result.job) {
    ctx.stdout.write((options.async ? result.job.id : jobLines(result.job).join('\n')) + '\n');
  }
}

function jobId(positionals: string[], command: string): string {
  const id = positionals[0];
  if (!id || positionals.length > 1) throw usageError(`Usage: cormak ${command} <job-id>`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw usageError(`"${id}" is not a job id. Find yours with \`cormak history\`.`);
  return id;
}

async function maybeWait(ctx: Ctx, client: CormakClient, job: Job, values: Values) {
  if (job.status !== 'running' || !flag(values, 'wait')) return job;
  return waitForJob(ctx, client, job, int(str(values, 'timeout'), '--timeout', 1, 86_400) ?? DEFAULT_TIMEOUT[job.kind] ?? 1800);
}

async function status(ctx: Ctx, values: Values, positionals: string[]) {
  const { client } = await clientFor(ctx, true);
  const job = await maybeWait(ctx, client, await client.job(jobId(positionals, 'status')), values);
  if (ctx.json) return printJson(ctx, { ok: true, job });
  ctx.stdout.write(jobLines(job).join('\n') + '\n');
  if (job.status === 'complete') info(ctx, `Save it with: cormak download ${job.id}`);
}

async function download(ctx: Ctx, values: Values, positionals: string[]) {
  const { client } = await clientFor(ctx, true);
  const output = str(values, 'output');
  const file = str(values, 'file');
  if (output && file) throw usageError('Use either --output or --file.');
  const job = await maybeWait(ctx, client, await client.job(jobId(positionals, 'download')), values);
  if (job.status === 'running') {
    throw new CliError('job_not_ready', `Job ${job.id} is still running${typeof job.progress === 'number' ? ` (${job.progress}%)` : ''}. Add --wait to wait for it.`, EXIT.timeout,
      { job_id: job.id, status: job.status });
  }
  if (job.status !== 'complete') {
    throw new CliError('generation_failed', `Job ${job.id} has no result: ${job.error?.code ?? job.status}.`, EXIT.generation_failed,
      { job_id: job.id, status: job.status, reason: job.error?.code, refunded: job.error?.refunded === true });
  }
  if (!job.output?.url) throw new CliError('no_output', `Job ${job.id} finished without a downloadable result.`, EXIT.not_found, { job_id: job.id });
  const settings = await readSettings(ctx.env);
  const saved = await downloadTo(job.output.url, output ?? settings.output_dir ?? '.', `cormak-${job.kind}-${job.id.slice(0, 8)}`,
    job.output.mime_type, ctx.fetch, file);
  if (ctx.json) return printJson(ctx, { ok: true, job, files: [saved] });
  ctx.stdout.write(saved.path + '\n');
}

async function history(ctx: Ctx, values: Values) {
  const { client } = await clientFor(ctx, true);
  const list = await client.jobs(int(str(values, 'limit'), '--limit', 1, 100) ?? 20);
  if (ctx.json) return printJson(ctx, { ok: true, jobs: list.data });
  if (!list.data.length) return info(ctx, 'No API jobs yet. Start one with: cormak generate image "your prompt"');
  ctx.stdout.write(table(['JOB', 'KIND', 'MODEL', 'STATUS', 'CREDITS', 'CREATED'], list.data.map((j) => [
    j.id, j.kind, j.model, j.status + (j.error?.code ? ` (${j.error.code})` : ''), j.credits ? credits(j.credits, j.currency) : '', shortDate(j.created_at),
  ])) + '\n');
}

async function config(ctx: Ctx, positionals: string[]) {
  const [action, name, value] = positionals;
  const settings = await readSettings(ctx.env);
  if (!action || action === 'list' || action === 'get') {
    if (action === 'get' && name) {
      const key = SETTING_KEYS[name as keyof typeof SETTING_KEYS];
      if (!key) throw usageError(`Unknown setting "${name}". Settings: ${Object.keys(SETTING_KEYS).join(', ')}`);
      if (ctx.json) return printJson(ctx, { ok: true, [name]: settings[key] ?? null });
      return void ctx.stdout.write(`${settings[key] ?? ''}\n`);
    }
    const resolved = await resolveApiKey(ctx.env).catch(() => null);
    const view = {
      'max-credits': settings.max_credits ?? null,
      'output-dir': settings.output_dir ?? null,
      config_dir: configDir(ctx.env),
      api_url: ctx.env.CORMAK_API_URL || 'https://api.cormak.app/v1',
      key_source: resolved ? (resolved.source === 'env' ? 'CORMAK_API_KEY' : credentialsPath(ctx.env)) : null,
    };
    if (ctx.json) return printJson(ctx, { ok: true, ...view });
    return void ctx.stdout.write(Object.entries(view).map(([k, v]) => `${k.padEnd(12)} ${v ?? dim(ctx, '(not set)')}`).join('\n') + '\n');
  }
  const key = name ? SETTING_KEYS[name as keyof typeof SETTING_KEYS] : undefined;
  if (!key) throw usageError(`Usage: cormak config ${action} <${Object.keys(SETTING_KEYS).join('|')}>${action === 'set' ? ' <value>' : ''}`);
  if (action === 'set') {
    if (value === undefined) throw usageError(`Usage: cormak config set ${name} <value>`);
    if (key === 'max_credits') settings.max_credits = int(value, 'max-credits', 0, 1_000_000);
    else settings.output_dir = value;
  } else if (action === 'unset') {
    delete settings[key];
  } else throw usageError('Usage: cormak config [get|set|unset] …');
  await writeSettings(ctx.env, settings);
  if (ctx.json) return printJson(ctx, { ok: true, [name!]: settings[key] ?? null });
  info(ctx, action === 'set' ? `${name} = ${settings[key]}` : `${name} unset`);
}

/* ------------------------------------------------------------------ entry */

function parse(command: string, args: string[]) {
  const options = { ...GLOBAL, ...(COMMAND_OPTIONS[command] ?? {}) };
  try {
    const { values, positionals } = parseArgs({ args, options, allowPositionals: true, strict: true });
    return { values: values as Values, positionals };
  } catch (error) {
    throw usageError(`${(error as Error).message.replace(/^.*?: /, '')} Run \`cormak help ${command}\` for options.`);
  }
}

/** Runs the CLI and returns the exit code. Never calls process.exit, so it is easy to test. */
export async function run(argv: string[], io: Io): Promise<number> {
  const json = argv.includes('--json');
  const quiet = argv.includes('--quiet') || argv.includes('-q');
  const ctx = makeCtx(io, json, quiet);
  const first = argv.findIndex((a) => !a.startsWith('-'));
  const command = first === -1 ? '' : argv[first]!;
  const rest = first === -1 ? argv : [...argv.slice(0, first), ...argv.slice(first + 1)];

  try {
    if (!command) {
      if (rest.includes('--version') || rest.includes('-v')) return void ctx.stdout.write(VERSION + '\n'), EXIT.ok;
      if (json) printJson(ctx, { ok: true, version: VERSION, commands: Object.keys(COMMAND_OPTIONS) });
      else ctx.stdout.write(MAIN_HELP + '\n');
      return EXIT.ok;
    }
    if (!(command in COMMAND_OPTIONS)) throw usageError(`Unknown command "${command}". Run \`cormak help\`.`);
    const { values, positionals } = parse(command, rest);
    if (values.help || command === 'help') {
      const topic = command === 'help' ? positionals[0] : command;
      const text = topic ? COMMAND_HELP[topic === 'jobs' ? 'history' : topic] : MAIN_HELP;
      if (!text) throw usageError(`No help for "${topic}". Run \`cormak help\`.`);
      ctx.stdout.write(text + '\n');
      return EXIT.ok;
    }
    switch (command) {
      case 'version': ctx.json ? printJson(ctx, { ok: true, version: VERSION }) : ctx.stdout.write(VERSION + '\n'); break;
      case 'login': await login(ctx, values, positionals); break;
      case 'logout': await logout(ctx); break;
      case 'balance': case 'whoami': await balance(ctx); break;
      case 'usage': await usage(ctx, values); break;
      case 'models': await models(ctx, values); break;
      case 'generate': await runGenerate(ctx, values, positionals, false); break;
      case 'quote': await runGenerate(ctx, values, positionals, true); break;
      case 'status': await status(ctx, values, positionals); break;
      case 'download': await download(ctx, values, positionals); break;
      case 'history': case 'jobs': await history(ctx, values); break;
      case 'config': await config(ctx, positionals); break;
    }
    return EXIT.ok;
  } catch (error) {
    return report(ctx, error);
  }
}

function report(ctx: Ctx, error: unknown): number {
  const failure = error instanceof CliError ? error
    : (error as { code?: string })?.code === 'interrupted' ? new CliError('interrupted', 'Interrupted.', EXIT.interrupted)
    : new CliError('internal_error', error instanceof Error ? error.message : String(error), EXIT.error);
  if (ctx.json) {
    printJson(ctx, { ok: false, error: failure.toJSON() });
  } else {
    ctx.stderr.write(`${ctx.color ? '\x1b[31merror:\x1b[0m' : 'error:'} ${failure.message}\n`);
    const hint = hintFor(failure.code);
    if (hint) ctx.stderr.write(`hint: ${hint}\n`);
  }
  return failure.exitCode;
}
