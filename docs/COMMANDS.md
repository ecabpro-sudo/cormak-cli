# Command reference

Every command accepts `--json`, `-q/--quiet` and `-h/--help`. `cormak help <command>` prints the same text as below.

## cormak login

```
cormak login                 # paste the key when asked (hidden input)
printf %s "$KEY" | cormak login --with-key
```

Verifies the key with `GET /v1/account` before saving it. A key that Cormak rejects is not saved.

## cormak logout

Deletes the saved key. The key stays valid on Cormak until you revoke it in the dashboard.

## cormak balance (alias: whoami)

```
cormak balance --json
```

```json
{ "ok": true, "key_source": "env", "object": "account", "plan": "pro", "ai_credits": 480, "video_credits": 0,
  "ai_consent_required": false, "key": { "name": "ci", "prefix": "ck_live_a1b2c3", "daily_job_limit": 100, "jobs_24h": 3 } }
```

## cormak usage

```
cormak usage --days 7 --json
```

Requests and credits spent per day through the API (`GET /v1/usage`).

## cormak models

```
cormak models [--kind image|video|3d] [--json]
```

Public catalog from `GET /v1/models`: ids, vendors, durations, resolutions, aspect ratios and sample prices. No key needed.

## cormak quote

```
cormak quote image "<prompt>" [--model id] [--quality q]
cormak quote video "<prompt>" [--model id] [--duration s] [--resolution r] [--no-audio]
cormak quote 3d [--quality basic|medium|high]
```

Exact price from `POST /v1/quote`. Free, no key needed. Same as `generate … --dry-run`.

## cormak generate

```
cormak generate image "<prompt>" [options]
cormak generate video "<prompt>" [options]
cormak generate 3d ["<prompt>"] [--image photo …] [options]
```

| Option | image | video | 3d |
| --- | --- | --- | --- |
| `-m, --model` | `nano-banana-2`, `nano-banana-pro`, `seedream-5-pro` | 14 ids, see `cormak models --kind video` | `meshy-7.1` |
| `--quality` | `standard`, `high` | — | `basic`, `medium`, `high` |
| `--aspect` | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9` (per model) | — |
| `--style` | `realistic`, `vector`, `gold`, `neon`, `logo` | — | — |
| `--duration` | — | seconds, per model | — |
| `--resolution` | — | `480p` … `4k`, per model | — |
| `--no-audio` | — | where the model allows | — |
| `-i, --image` | 1 reference | 1 first frame | 1–4 photos |

Output and spending options: `-o/--output`, `--file`, `--async`, `--no-download`, `--timeout`, `-y/--yes`, `--max-credits`, `--dry-run`, `--request-id`, `--prompt-file`.

Flow: `POST /v1/quote` → `GET /v1/account` (balance, consent) → confirmation → `POST /v1/images|videos|3d` with `request_id` and `Idempotency-Key` → `GET /v1/jobs/{id}` until done → download from the signed `output.url`.

Default wait limits: image 5 minutes, video and 3D 30 minutes. Exceeding it exits with code `10`; the job keeps running.

## cormak status

```
cormak status <job-id> [--wait] [--timeout sec] [--json]
```

## cormak download

```
cormak download <job-id> [-o dir | --file path] [--wait] [--json]
```

File names: `cormak-<kind>-<first 8 chars of job id>.<ext>`; an existing file is never overwritten (`-2`, `-3`… are added). `--file` refuses to overwrite.

## cormak history (alias: jobs)

```
cormak history [--limit 1-100] [--json]
```

Recent jobs started through the API with any of your keys (`GET /v1/jobs`).

## cormak config

```
cormak config
cormak config get max-credits
cormak config set max-credits 50
cormak config set output-dir ./media
cormak config unset output-dir
```
