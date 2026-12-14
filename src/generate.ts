import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Account, CormakClient, Job, Kind, Quote } from './client.js';
import type { Settings } from './config.js';
import { bold, confirm, info, warn, type Ctx } from './context.js';
import { CliError, EXIT, usageError } from './errors.js';
import { downloadTo, MAX_3D_TOTAL_BASE64, readImage, type Downloaded, type InlineImage } from './files.js';
import { credits } from './format.js';

export interface GenerateOptions {
  kind: Kind;
  prompt: string;
  model?: string;
  quality?: string;
  aspect?: string;
  style?: string;
  duration?: number;
  resolution?: string;
  audio?: boolean;
  images: string[];
  outputDir?: string;
  file?: string;
  async: boolean;
  download: boolean;
  yes: boolean;
  dryRun: boolean;
  /** Spend cap given explicitly on this run (flag or CORMAK_MAX_CREDITS). */
  maxCredits?: number;
  requestId?: string;
  timeoutSeconds?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const DEFAULT_TIMEOUT: Record<Kind, number> = { image: 300, video: 1800, '3d': 1800 };

export async function promptFrom(positional: string[], promptFile: string | undefined, ctx: Ctx): Promise<string> {
  if (promptFile && positional.length) throw usageError('Give the prompt either as an argument or with --prompt-file, not both.');
  if (promptFile === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of ctx.stdin) chunks.push(Buffer.from(chunk as Buffer));
    return Buffer.concat(chunks).toString('utf8').trim();
  }
  if (promptFile) {
    try {
      return (await readFile(promptFile, 'utf8')).trim();
    } catch (error) {
      throw usageError(`Cannot read ${promptFile}: ${(error as Error).message}`);
    }
  }
  return positional.join(' ').trim();
}

/** Request body shared by /quote and the start endpoints. Images are attached only for the start call. */
export function requestBody(o: GenerateOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => { if (value !== undefined) body[key] = value; };
  if (o.kind === '3d') {
    if (o.model && o.model !== 'meshy-7.1') throw usageError(`3D generation uses meshy-7.1; "${o.model}" is not a 3D model.`);
    if (o.aspect || o.style || o.duration !== undefined || o.resolution || o.audio === false) {
      throw usageError('--aspect, --style, --duration, --resolution and --no-audio do not apply to 3D.');
    }
    if (o.images.length > 4) throw usageError('3D accepts one to four photos.');
    body.input_mode = o.images.length ? 'photo' : 'prompt';
    if (!o.dryRun && o.images.length === 0 && o.prompt.length < 10) throw usageError('Describe the 3D object in at least 10 characters, or pass --image photos.');
    if (o.prompt) body.prompt = o.prompt;
    put('quality', o.quality);
    return body;
  }
  if (!o.prompt) throw usageError(`A prompt is required: cormak generate ${o.kind} "your prompt"`);
  if (o.prompt.length > 2000) throw usageError('The prompt is longer than 2000 characters.');
  if (o.images.length > 1) throw usageError(`${o.kind === 'image' ? 'Image' : 'Video'} generation accepts one --image.`);
  body.prompt = o.prompt;
  put('model', o.model);
  put('aspect_ratio', o.aspect);
  if (o.kind === 'image') {
    if (o.duration !== undefined || o.resolution || o.audio === false) throw usageError('--duration, --resolution and --no-audio apply to video only.');
    put('quality', o.quality);
    put('style', o.style);
  } else {
    if (o.quality || o.style) throw usageError('--quality and --style do not apply to video; use --resolution and --duration.');
    put('duration_seconds', o.duration);
    put('resolution', o.resolution);
    if (o.audio === false) body.audio = false;
  }
  return body;
}

function describe(o: GenerateOptions, quote: Quote): string {
  const parts = [quote.model];
  if (o.kind === 'video') parts.push(`${o.duration ?? 8}s`, o.resolution ?? '720p');
  if (o.kind === 'image' && o.quality) parts.push(o.quality);
  if (o.kind === '3d') parts.push(o.quality ?? 'basic', o.images.length ? `${o.images.length} photo${o.images.length > 1 ? 's' : ''}` : 'from text');
  return parts.join(', ');
}

/** The single gate every paid start passes: price shown, cap enforced, consent given, balance checked. */
async function costGate(ctx: Ctx, o: GenerateOptions, quote: Quote, account: Account, settings: Settings) {
  const cap = o.maxCredits ?? settings.max_credits;
  const balance = quote.currency === 'video_credits' ? account.video_credits : account.ai_credits;
  const note = o.kind === '3d' ? ' (maximum before account discounts)' : '';
  info(ctx, `Cost:    ${bold(ctx, credits(quote.credits, quote.currency))}${note} · ${describe(o, quote)}`);
  info(ctx, `Balance: ${credits(balance, quote.currency)}`);

  if (cap !== undefined && quote.credits > cap) {
    throw new CliError('spend_limit_exceeded', `This generation costs ${credits(quote.credits, quote.currency)}, above the limit of ${cap}.`, EXIT.spend_limit,
      { credits: quote.credits, currency: quote.currency, max_credits: cap });
  }
  if (account.ai_consent_required) {
    throw new CliError('ai_consent_required', 'Accept the AI terms once in Cormak settings before generating.', EXIT.forbidden,
      { settings_url: 'https://app.cormak.app/settings' });
  }
  // 3D discounts are applied on the server, so a lower balance may still be enough there.
  if (balance < quote.credits && o.kind !== '3d') {
    throw new CliError('insufficient_credits', `Not enough credits: needs ${credits(quote.credits, quote.currency)}, you have ${balance}.`, EXIT.insufficient_credits,
      { required: quote.credits, available: balance, currency: quote.currency, billing_url: 'https://app.cormak.app/billing' });
  }
  const consented = o.yes || (o.maxCredits !== undefined && quote.credits <= o.maxCredits);
  if (consented) return;
  if (!ctx.interactive || ctx.json) {
    throw new CliError('confirmation_required', `This generation costs ${credits(quote.credits, quote.currency)}. Pass --yes or --max-credits to run it without a prompt.`, EXIT.spend_limit,
      { credits: quote.credits, currency: quote.currency });
  }
  if (!(await confirm(ctx, `Spend ${credits(quote.credits, quote.currency)}?`))) {
    throw new CliError('cancelled', 'Cancelled. Nothing was charged.', EXIT.spend_limit);
  }
}

export interface GenerateResult {
  ok: true;
  dry_run?: boolean;
  request_id?: string;
  quote: Quote;
  job?: Job;
  files?: Downloaded[];
  next?: Record<string, string>;
}

export async function generate(ctx: Ctx, client: CormakClient, o: GenerateOptions, settings: Settings): Promise<GenerateResult> {
  const body = requestBody(o);
  if (o.requestId && !UUID.test(o.requestId)) throw usageError('--request-id must be a UUID.');
  const quoteBody = o.kind === '3d' ? { kind: '3d', ...(o.quality ? { quality: o.quality } : {}) } : { kind: o.kind, ...body };
  const quote = await client.quote(quoteBody);
  if (o.dryRun) {
    info(ctx, `Cost: ${bold(ctx, credits(quote.credits, quote.currency))}${o.kind === '3d' ? ' (maximum before account discounts)' : ''} · ${describe(o, quote)}`);
    info(ctx, 'Dry run: nothing was started or charged.');
    return { ok: true, dry_run: true, quote };
  }

  const images: InlineImage[] = [];
  for (const path of o.images) images.push(await readImage(path));
  if (o.kind === '3d' && images.reduce((n, i) => n + i.data.length, 0) > MAX_3D_TOTAL_BASE64) {
    throw usageError('The photos are larger than 10 MB in total after encoding. Use fewer or smaller photos.');
  }

  const account = await client.account();
  await costGate(ctx, o, quote, account, settings);

  const requestId = o.requestId ?? randomUUID();
  const start: Record<string, unknown> & { request_id: string } = { ...body, request_id: requestId };
  if (o.kind === 'image' && images[0]) start.reference_image = images[0];
  if (o.kind === 'video' && images[0]) start.image = images[0];
  if (o.kind === '3d') {
    if (images.length) start.images = images;
    // The server refuses with quote_changed rather than charge more than the price shown above.
    start.expected_max_credits = quote.credits;
  }

  let job = await client.start(o.kind, start);
  info(ctx, `${job.replay ? 'Resumed existing job' : 'Started job'} ${bold(ctx, job.id)}${job.replay ? ' (same request id, not charged again)' : ''}`);
  const next = {
    status: `cormak status ${job.id}`,
    download: `cormak download ${job.id}${o.outputDir ? ` --output ${JSON.stringify(o.outputDir)}` : ''}`,
  };
  if (o.async) {
    info(ctx, `Running in the background. Check it with: ${next.status}`);
    return { ok: true, request_id: requestId, quote, job, next };
  }

  job = await waitForJob(ctx, client, job, o.timeoutSeconds ?? DEFAULT_TIMEOUT[o.kind]);
  info(ctx, `Done. Charged ${credits(job.credits, job.currency ?? quote.currency)}.`);
  if (!o.download || !job.output?.url) return { ok: true, request_id: requestId, quote, job, next };
  const saved = await downloadTo(job.output.url, o.outputDir ?? settings.output_dir ?? '.', `cormak-${job.kind}-${job.id.slice(0, 8)}`,
    job.output.mime_type, ctx.fetch, o.file);
  info(ctx, `Saved ${saved.path}`);
  return { ok: true, request_id: requestId, quote, job, files: [saved], next };
}

/** Polls until the job finishes. Survives brief outages; Ctrl+C stops waiting but never cancels the job. */
export async function waitForJob(ctx: Ctx, client: CormakClient, initial: Job, timeoutSeconds: number): Promise<Job> {
  const now = ctx.now ?? Date.now;
  const sleep = ctx.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + timeoutSeconds * 1000;
  let job = initial;
  let interrupted = false;
  let transientFailures = 0;
  let lastLine = '';
  const off = ctx.onInterrupt?.(() => { interrupted = true; });
  const stopped = (code: string, message: string, exitCode: (typeof EXIT)[keyof typeof EXIT]) =>
    new CliError(code, message, exitCode, { job_id: job.id, status: job.status, resume: `cormak status ${job.id}` });
  try {
    while (job.status === 'running') {
      if (interrupted) throw stopped('interrupted', `Stopped waiting. Job ${job.id} keeps running on Cormak.`, EXIT.interrupted);
      if (now() >= deadline) throw stopped('job_timeout', `Job ${job.id} is still running after ${timeoutSeconds}s.`, EXIT.timeout);
      const pause = Math.min(Math.max((job.poll_after_seconds ?? (job.kind === 'image' ? 3 : 10)) * 1000, 1000), 15_000);
      await sleep(Math.min(pause, Math.max(deadline - now(), 0) + 1));
      if (interrupted) continue;
      try {
        const fresh = await client.job(job.id);
        job = { ...fresh, poll_after_seconds: job.poll_after_seconds };
        transientFailures = 0;
      } catch (error) {
        if (error instanceof CliError && error.exitCode === EXIT.unavailable && ++transientFailures <= 5) continue;
        throw error;
      }
      const line = `Status: ${job.status}${typeof job.progress === 'number' ? ` ${job.progress}%` : ''}`;
      if (line !== lastLine && job.status === 'running') info(ctx, line);
      lastLine = line;
    }
  } finally {
    off?.();
  }
  if (job.status === 'failed') {
    const code = job.error?.code ?? 'generation_failed';
    const refunded = job.error?.refunded === true;
    throw new CliError('generation_failed', `Generation failed: ${code}.${refunded ? ' Credits were refunded.' : ''}`, EXIT.generation_failed,
      { job_id: job.id, reason: code, refunded });
  }
  if (job.status === 'unknown') {
    throw new CliError('result_unknown', `Cormak lost track of job ${job.id}. Check your library in the app before starting it again.`, EXIT.generation_failed,
      { job_id: job.id });
  }
  if (job.status === 'complete' && !job.output?.url) warn(ctx, 'The job finished without a downloadable result link.');
  return job;
}
