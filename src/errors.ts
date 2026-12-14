/**
 * Stable exit codes. Agents and scripts branch on these, so never renumber them;
 * add new codes at the end instead.
 */
export const EXIT = {
  ok: 0,
  error: 1,
  usage: 2,
  auth: 3,
  forbidden: 4,
  insufficient_credits: 5,
  spend_limit: 6,
  generation_failed: 7,
  rate_limited: 8,
  unavailable: 9,
  timeout: 10,
  not_found: 11,
  conflict: 12,
  unsupported: 13,
  interrupted: 130,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** A failure with a machine-readable code, a human message and a stable exit code. */
export class CliError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;
  readonly details: Record<string, unknown>;

  constructor(code: string, message: string, exitCode: ExitCode = EXIT.error, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
    this.details = details;
  }

  toJSON() {
    return { code: this.code, message: this.message, exit_code: this.exitCode, ...this.details };
  }
}

export const usageError = (message: string, details: Record<string, unknown> = {}) =>
  new CliError('usage_error', message, EXIT.usage, details);

/** Exit code for an error code returned by the Cormak API (see the OpenAPI spec). */
export function exitForApiError(code: string, status: number): ExitCode {
  switch (code) {
    case 'missing_api_key':
    case 'invalid_api_key':
      return EXIT.auth;
    case 'plan_required':
    case 'ai_consent_required':
    case 'account_unavailable':
    case 'account_blocked':
      return EXIT.forbidden;
    case 'insufficient_credits':
      return EXIT.insufficient_credits;
    case 'quote_changed':
      return EXIT.spend_limit;
    case 'content_blocked':
      return EXIT.generation_failed;
    case 'rate_limit_reached':
    case 'daily_job_limit_reached':
      return EXIT.rate_limited;
    case 'idempotency_conflict':
      return EXIT.conflict;
    case 'not_found':
      return EXIT.not_found;
    case 'api_disabled':
    case 'service_unavailable':
    case 'status_unavailable':
      return EXIT.unavailable;
  }
  if (status === 401) return EXIT.auth;
  if (status === 403) return EXIT.forbidden;
  if (status === 402) return EXIT.insufficient_credits;
  if (status === 404) return EXIT.not_found;
  if (status === 409) return EXIT.conflict;
  if (status === 422) return EXIT.generation_failed;
  if (status === 429) return EXIT.rate_limited;
  if (status >= 500) return EXIT.unavailable;
  if (status >= 400) return EXIT.usage;
  return EXIT.error;
}

/** Hints shown in human mode (never in JSON) for the errors people hit most. */
export function hintFor(code: string): string | undefined {
  switch (code) {
    case 'not_logged_in':
    case 'missing_api_key':
    case 'invalid_api_key':
      return 'Run `cormak login`, or set CORMAK_API_KEY. Create a key at https://app.cormak.app/api';
    case 'plan_required':
      return 'API keys work on Pro, Business and Elite plans: https://app.cormak.app/billing?plan=pro';
    case 'ai_consent_required':
      return 'Accept the AI terms once in Cormak settings: https://app.cormak.app/settings';
    case 'insufficient_credits':
      return 'Top up credits: https://app.cormak.app/billing';
    case 'confirmation_required':
      return 'Pass --yes to confirm, or --max-credits N to allow spending up to N credits.';
    case 'spend_limit_exceeded':
      return 'Raise the cap with --max-credits, CORMAK_MAX_CREDITS or `cormak config set max-credits N`.';
    case 'daily_job_limit_reached':
      return 'Raise the daily limit of this key in the API dashboard: https://app.cormak.app/api';
    case 'job_timeout':
      return 'The job is still running on Cormak. Check it later with `cormak status <job>`.';
  }
  return undefined;
}
