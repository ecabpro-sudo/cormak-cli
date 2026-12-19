# Cormak CLI

**AI image, video and 3D generation from the command line.** One free CLI for Veo, Seedance, Kling, Wan, Hailuo, Runway, Nano Banana, Seedream and Meshy, paid with the credits in your [Cormak](https://cormak.app) account. Built for developers, CI pipelines and AI agents such as Claude Code, Codex and Cursor.

```bash
npm install -g cormak-cli
cormak login
cormak generate image "Matte black coffee bag on a marble table, soft daylight"
```

- **Shows the price before every paid run** and refuses anything above your spend cap.
- **Never charges twice**: every start carries an idempotency key, so retries replay the same job.
- **Agent-ready**: `--json` output, stable exit codes, no prompts without a terminal, `CORMAK_API_KEY`.
- **Async jobs**: start with `--async`, check with `cormak status`, save with `cormak download`.
- **No dependencies**, Node.js 20+, macOS, Linux and Windows.

> The CLI is free and open source (MIT). Generations spend Cormak credits. API keys need a Pro, Business or Elite plan; see [pricing](https://cormak.app/pricing).

[Estimate a batch before scripting multiple requests](https://cormak-group.gitlab.io/#budget) in the Cormak API field guide.

## Contents

- [Install](#install)
- [Log in](#log-in)
- [Generate images, video and 3D](#generate)
- [Jobs: status, download, history](#jobs)
- [Spending safeguards](#spending-safeguards)
- [Use with AI agents](#use-with-ai-agents)
- [JSON output and exit codes](#json-output-and-exit-codes)
- [Configuration](#configuration)
- [Command reference](docs/COMMANDS.md)
- [Integration guides: Claude Code, Codex, Cursor](docs/AGENT_INTEGRATIONS.md)
- [Examples](examples/)

## Install

```bash
npm install -g cormak-cli        # or: pnpm add -g cormak-cli · yarn global add cormak-cli
cormak --version
```

Without installing: `npx cormak-cli models`.

## Log in

1. Open [app.cormak.app/api](https://app.cormak.app/api) and create an API key (Pro plan or higher). It is shown once.
2. Run `cormak login` and paste it. Input is hidden; the key is verified with Cormak before it is saved.

```bash
cormak login
cormak balance
```

For CI, containers and agents, use an environment variable instead. It always takes priority over a saved key:

```bash
export CORMAK_API_KEY=ck_live_...
```

Scripts can also pipe the key: `printf %s "$KEY" | cormak login --with-key`. The CLI refuses a key typed as an argument, because it would land in your shell history.

The key is stored in `~/.config/cormak/credentials.json` (macOS, Linux) or `%APPDATA%\cormak\credentials.json` (Windows), readable only by your user (mode `0600`). `cormak logout` deletes it; revoke a leaked key in the API dashboard.

## Generate

Every generation follows the same steps: free price check → your confirmation → start → wait → download.

### Images

```bash
cormak generate image "Minimal logo of a fox, flat, orange on white" --style logo --aspect 1:1
cormak generate image "Same bottle on a beach at sunset" --image bottle.png --model nano-banana-pro --quality high -o ./renders
```

Models: `nano-banana-2` (default), `nano-banana-pro`, `seedream-5-pro`. Options: `--quality standard|high`, `--aspect 1:1|16:9|9:16|4:3|3:4`, `--style realistic|vector|gold|neon|logo`, `--image` as a reference.

### Video

```bash
cormak generate video "Slow dolly shot of a ceramic mug on a wooden table, steam rising" --model veo-3.1-lite
cormak generate video "The product rotates on a turntable" --image product.jpg --model kling-3.0-standard --duration 5 --aspect 9:16
```

14 models, including `veo-3.1`, `veo-3.1-fast`, `veo-3.1-lite`, `seedance-2.5`, `seedance-2.0`, `seedance-2.0-fast`, `kling-3.0-pro`, `kling-o1`, `wan-3.0`, `hailuo-3`, `runway-gen-4.5`. Options: `--duration`, `--resolution 480p|720p|1080p|2k|4k`, `--aspect`, `--no-audio`, `--image` as the first frame. Allowed values differ per model; `cormak models --kind video` lists them.

### 3D models (GLB)

```bash
cormak generate 3d "A single white ceramic mug with a round handle" --quality basic
cormak generate 3d --image front.jpg --image side.jpg --quality high -o ./models
```

Meshy 7.1, from a text description or one to four photos. `--quality basic|medium|high` costs at most 25, 35 or 50 AI credits before account discounts. The result is a `.glb` file.

### Audio

Not available yet: the Cormak API has no audio endpoint. `cormak generate audio` exits with code `13` (`unsupported_kind`) instead of pretending.

### Common options

| Option | Meaning |
| --- | --- |
| `-m, --model <id>` | Model from `cormak models` |
| `-i, --image <file>` | PNG, JPEG or WebP input, up to about 2.2 MB |
| `--prompt-file <file>` | Read the prompt from a file, or `-` for stdin |
| `-o, --output <dir>` | Folder for the result (default: current folder) |
| `--file <path>` | Exact output path; never overwrites |
| `--async` | Return the job id immediately |
| `--no-download` | Wait, but keep the result in Cormak only |
| `--timeout <sec>` | Stop waiting (the job keeps running) |
| `-y, --yes` | Confirm the price without a prompt |
| `--max-credits <n>` | Refuse above `n`; allow up to `n` without a prompt |
| `--dry-run` | Price only, nothing is charged |
| `--request-id <uuid>` | Your own idempotency key |

Output formats are fixed by each model: images as PNG/JPEG/WebP, video as MP4, 3D as GLB. "Format" in the sense of frame shape is `--aspect`.

## Jobs

```bash
cormak generate video "Ocean waves at night" --async --yes   # prints a job id
cormak status 3f0c…                                        # status, progress, cost, fresh link
cormak status 3f0c… --wait                                 # poll until it finishes
cormak download 3f0c… -o ./out                             # save the result
cormak history --limit 50                                  # recent API jobs
```

Result links expire after an hour. `cormak download` always asks Cormak for a fresh one. Generated files also stay in your Cormak library.

Ctrl+C while waiting stops waiting, not the job. You are not charged for failed generations; the CLI reports whether credits were refunded.

## Spending safeguards

1. **Price first.** `POST /v1/quote` runs before every paid start and the price is printed. `cormak quote …` and `--dry-run` show it without starting.
2. **Spend cap.** `--max-credits N`, `CORMAK_MAX_CREDITS=N` or `cormak config set max-credits N`. A run above the cap is refused before anything starts. For 3D the cap is also sent to Cormak as `expected_max_credits`, so the server refuses to charge more than the price shown.
3. **Consent.** In a terminal the CLI asks `Spend N credits? [y/N]`. Without a terminal (CI, agents, pipes) a paid run needs `--yes`, or `--max-credits` / `CORMAK_MAX_CREDITS` covering the price. The config-file cap limits spending but does not count as consent.
4. **Balance check.** The CLI reads your balance and stops if it is too low, before starting.
5. **No double charges.** Each start sends a `request_id` and the same `Idempotency-Key` header. Network retries reuse it, and Cormak returns the existing job. Pass your own `--request-id` to make retries across separate runs safe too.
6. **Server-side limits.** Each API key has a daily limit of paid starts that you set in the [API dashboard](https://app.cormak.app/api).

## Use with AI agents

The CLI is designed to be called by coding agents:

```bash
export CORMAK_API_KEY=ck_live_...
export CORMAK_MAX_CREDITS=40     # the agent may spend up to 40 credits per generation

cormak generate image "Hero illustration for a pricing page, isometric, pastel" -o public/img --json
```

- `--json` prints exactly one JSON document on stdout, for both success and failure.
- Exit codes are stable (see below), so agents can branch without parsing text.
- Nothing waits for input when there is no terminal.
- Long video and 3D jobs: `--async --json`, then `cormak status <id> --wait --json`.

See [AGENTS.md](AGENTS.md) for the agent contract and [docs/AGENT_INTEGRATIONS.md](docs/AGENT_INTEGRATIONS.md) for Claude Code, Codex and Cursor setup.

## JSON output and exit codes

```json
{ "ok": true, "request_id": "…", "quote": { "kind": "image", "model": "nano-banana-2", "credits": 2, "currency": "ai_credits" },
  "job": { "id": "…", "status": "complete", "credits": 2, "output": { "url": "https://…", "mime_type": "image/png", "expires_in": 3600 } },
  "files": [{ "path": "/work/cormak-image-1a2b3c4d.png", "bytes": 1832211, "mime_type": "image/png" }] }
```

```json
{ "ok": false, "error": { "code": "spend_limit_exceeded", "message": "…", "exit_code": 6, "credits": 50, "max_credits": 40 } }
```

| Code | Meaning | Typical `error.code` |
| --- | --- | --- |
| 0 | Success | |
| 1 | Unexpected error | `internal_error` |
| 2 | Bad arguments or input | `usage_error`, `invalid_request` |
| 3 | No key or invalid key | `not_logged_in`, `invalid_api_key` |
| 4 | Plan, consent or account | `plan_required`, `ai_consent_required` |
| 5 | Not enough credits | `insufficient_credits` |
| 6 | Spend cap or confirmation | `spend_limit_exceeded`, `confirmation_required`, `quote_changed` |
| 7 | Generation failed | `generation_failed`, `content_blocked`, `result_unknown` |
| 8 | Rate or daily limit | `rate_limit_reached`, `daily_job_limit_reached` |
| 9 | Network or service down | `network_error`, `service_unavailable` |
| 10 | Still running | `job_timeout`, `job_not_ready` |
| 11 | Not found | `not_found`, `output_expired` |
| 12 | Idempotency conflict | `idempotency_conflict` |
| 13 | Not supported | `unsupported_kind` |
| 130 | Interrupted (Ctrl+C) | `interrupted` |

## Configuration

```bash
cormak config                         # show settings and file locations
cormak config set max-credits 50
cormak config set output-dir ~/Pictures/cormak
cormak config unset max-credits
```

| Variable | Purpose |
| --- | --- |
| `CORMAK_API_KEY` | API key; overrides the saved one |
| `CORMAK_MAX_CREDITS` | Spend cap per generation and consent up to it |
| `CORMAK_CONFIG_DIR` | Folder for `credentials.json` and `config.json` |
| `CORMAK_API_URL` | API base URL (default `https://api.cormak.app/v1`; HTTPS only) |
| `NO_COLOR` | Disable colors |

## Programmatic use

```js
import { CormakClient } from 'cormak-cli';

const cormak = new CormakClient({ apiKey: process.env.CORMAK_API_KEY });
const quote = await cormak.quote({ kind: 'image', prompt: 'A red apple' });
const job = await cormak.start('image', { prompt: 'A red apple', request_id: crypto.randomUUID() });
```

The REST API itself is documented at [cormak.app/api/docs](https://cormak.app/api/docs) ([OpenAPI](https://cormak.app/developers/cormak-rest-api.openapi.json)).

## Privacy and security

- No telemetry. The CLI talks only to `api.cormak.app` and to the signed result URLs it returns; the API key is never sent to result URLs.
- Plain-HTTP API URLs are refused (except `localhost` for testing).
- Prompts and images go to Cormak and its model providers to generate the result, as in the Cormak app. See the [privacy policy](https://cormak.app/privacy).

## Development

```bash
npm ci
npm test          # builds and runs the test suite against a local mock API
npm run typecheck
```

Releasing: see [docs/PUBLISHING.md](docs/PUBLISHING.md).

## Official Cormak SDKs

Use a server-side SDK to track generation jobs from your application. Choose the client for your runtime and keep the request ID with your queue record.

| Task | PHP | Python |
| --- | --- | --- |
| Video | [PHP guide](https://cormak.app/developers/php-ai-video-generator) · [Source](https://github.com/ecabpro-sudo/cormak-video-php) · [Composer](https://packagist.org/packages/cormak/video) | [Python SDK](https://github.com/ecabpro-sudo/cormak-video) |
| 3D | [PHP guide](https://cormak.app/developers/php-ai-3d-generator) · [Source](https://github.com/ecabpro-sudo/cormak-3d-php) · [Composer](https://packagist.org/packages/cormak/3d) | [Python SDK](https://github.com/ecabpro-sudo/cormak-3d) |

## License

MIT © Cormak
