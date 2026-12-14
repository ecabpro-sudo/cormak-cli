import { CliError, EXIT, exitForApiError } from './errors.js';
import { VERSION } from './version.js';

export const DEFAULT_API_URL = 'https://api.cormak.app/v1';

export type Kind = 'image' | 'video' | '3d';
export type Currency = 'ai_credits' | 'video_credits';

export interface Job {
  id: string;
  request_id?: string;
  object?: 'job';
  kind: Kind;
  model: string;
  status: 'running' | 'complete' | 'failed' | 'unknown';
  credits?: number;
  credits_quoted?: number;
  currency?: Currency;
  error?: { code: string; refunded?: boolean; [key: string]: unknown } | null;
  output?: { url?: string; mime_type?: string; expires_in?: number; thumbnail_url?: string };
  created_at?: string;
  finished_at?: string | null;
  progress?: number;
  poll?: string;
  poll_after_seconds?: number;
  replay?: boolean;
}

export interface Quote {
  object?: 'quote';
  kind: Kind;
  model: string;
  credits: number;
  currency: Currency;
}

export interface Account {
  object?: 'account';
  plan: string;
  ai_credits: number;
  video_credits: number;
  ai_consent_required?: boolean;
  key?: { name?: string; prefix?: string; daily_job_limit?: number; jobs_24h?: number };
  links?: Record<string, string>;
}

export interface ClientOptions {
  apiUrl?: string;
  apiKey?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Attempts for transient failures (network errors and 502/503/504). */
  retries?: number;
}

const sleepReal = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const TRANSIENT = new Set([502, 503, 504]);

/** Only HTTPS, or plain HTTP to this machine for local testing: the key must never travel in clear text. */
export function checkApiUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CliError('invalid_api_url', `CORMAK_API_URL is not a valid URL: ${value}`, EXIT.usage);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new CliError('invalid_api_url', 'CORMAK_API_URL must use https:// (plain http is allowed only for localhost).', EXIT.usage);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new CliError('invalid_api_url', 'CORMAK_API_URL must not contain credentials, a query or a fragment.', EXIT.usage);
  }
  return url.toString().replace(/\/+$/, '');
}

export class CormakClient {
  readonly apiUrl: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly retries: number;

  constructor(options: ClientOptions = {}) {
    this.apiUrl = checkApiUrl(options.apiUrl || DEFAULT_API_URL);
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? sleepReal;
    this.retries = options.retries ?? 3;
  }

  /** Free and public: no key needed. */
  models() {
    return this.request<Record<string, unknown>>('GET', '/models', { auth: false });
  }

  /** Free and public: prices a request without starting it. */
  quote(body: Record<string, unknown>) {
    return this.request<Quote>('POST', '/quote', { auth: false, body });
  }

  account() {
    return this.request<Account>('GET', '/account');
  }

  usage(days: number) {
    return this.request<Record<string, unknown>>('GET', `/usage?days=${days}`);
  }

  job(id: string) {
    return this.request<Job>('GET', `/jobs/${encodeURIComponent(id)}`);
  }

  jobs(limit: number) {
    return this.request<{ object: 'list'; data: Job[] }>('GET', `/jobs?limit=${limit}`);
  }

  /**
   * Starts a paid generation. The same request_id goes in the body and the Idempotency-Key header,
   * so a retry after a dropped connection replays the job instead of charging again.
   */
  start(kind: Kind, body: Record<string, unknown> & { request_id: string }) {
    const path = kind === 'image' ? '/images' : kind === 'video' ? '/videos' : '/3d';
    return this.request<Job>('POST', path, { body, headers: { 'Idempotency-Key': body.request_id }, timeoutMs: 120_000 });
  }

  private async request<T>(method: 'GET' | 'POST', path: string,
    opts: { auth?: boolean; body?: unknown; headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<T> {
    const auth = opts.auth ?? true;
    if (auth && !this.apiKey) {
      throw new CliError('not_logged_in', 'No Cormak API key. Run `cormak login` or set CORMAK_API_KEY.', EXIT.auth);
    }
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': `cormak-cli/${VERSION} (node ${process.version}; ${process.platform})`,
      ...opts.headers,
    };
    if (auth && this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    let payload: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(opts.body);
    }

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) await this.sleep(Math.min(1000 * 2 ** (attempt - 1), 8000));
      let response: Response;
      try {
        response = await this.fetchImpl(this.apiUrl + path, {
          method, headers, body: payload, redirect: 'error', signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
        });
      } catch (error) {
        lastError = error;
        continue;
      }
      if (TRANSIENT.has(response.status) && attempt < this.retries) {
        lastError = await apiError(response);
        continue;
      }
      if (!response.ok) throw await apiError(response);
      if (response.status === 204) return null as T;
      try {
        return (await response.json()) as T;
      } catch {
        throw new CliError('invalid_response', `Cormak returned a response that is not JSON (HTTP ${response.status}).`, EXIT.unavailable);
      }
    }
    if (lastError instanceof CliError) throw lastError;
    const reason = lastError instanceof Error ? (lastError.cause instanceof Error ? lastError.cause.message : lastError.message) : String(lastError);
    throw new CliError('network_error', `Cannot reach ${this.apiUrl}: ${reason}`, EXIT.unavailable);
  }
}

async function apiError(response: Response): Promise<CliError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON (for example an HTML error page from a proxy).
  }
  const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
  const record = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = typeof error === 'string' ? error : typeof record.code === 'string' ? record.code : `http_${response.status}`;
  const message = typeof record.message === 'string' ? record.message : `Cormak API returned HTTP ${response.status}.`;
  const { code: _code, message: _message, ...rest } = record;
  void _code; void _message;
  const details: Record<string, unknown> = { http_status: response.status, ...rest };
  const retryAfter = response.headers.get('Retry-After');
  if (retryAfter && /^\d+$/.test(retryAfter)) details.retry_after_seconds = Number(retryAfter);
  return new CliError(code, message, exitForApiError(code, response.status), details);
}
