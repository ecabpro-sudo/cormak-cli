# Cormak CLI — guide for AI agents

This file tells coding agents (Claude Code, Codex, Cursor, OpenClaw, Aider and others) how to use the `cormak` CLI to generate images, video and 3D models safely. Humans: see [README.md](README.md).

## Rules

1. **Always pass `--json`.** stdout then holds exactly one JSON object: `{"ok": true, …}` or `{"ok": false, "error": {"code", "message", "exit_code", …}}`. Nothing else is printed.
2. **Never spend without a cap.** Paid commands need `--yes` or `--max-credits N`. Prefer `--max-credits` with the smallest value that covers the task, or rely on `CORMAK_MAX_CREDITS` set by the user. Do not raise a cap the user set.
3. **Price before you start.** `cormak quote <kind> … --json` is free. Tell the user the price when it is above what they asked for.
4. **Never retry a paid command blindly.** Reuse the same `--request-id <uuid>` when you retry, so Cormak replays the job instead of charging again. After exit code `7` with `result_unknown`, ask the user before starting again.
5. **Never print, log or commit the API key.** Read it from `CORMAK_API_KEY`. Do not pass it as an argument; do not write it to files in the repository.
6. **Use async for long jobs.** Video and 3D can take minutes: start with `--async`, then `cormak status <id> --wait --json` (or poll `status` yourself).

## Setup check

```bash
cormak --version                     # installed? (npm install -g cormak-cli)
cormak balance --json                # key works? plan, ai_credits, video_credits
```

Exit code `3` → no or invalid key: ask the user to create one at https://app.cormak.app/api and set `CORMAK_API_KEY`. Exit code `4` with `plan_required` → the account needs Pro or higher.

## Recipes

Image into the project:

```bash
cormak generate image "Isometric illustration of a rocket, pastel colors" \
  --aspect 16:9 -o public/images --max-credits 10 --json
```

Read `files[0].path` from the result.

Video, without blocking:

```bash
cormak generate video "Slow pan over a coffee shop counter" --model veo-3.1-lite \
  --request-id "$(uuidgen)" --max-credits 40 --async --json      # → job.id
cormak status <job-id> --wait --timeout 1200 --json               # → job.status
cormak download <job-id> -o assets/video --json                   # → files[0].path
```

3D model from photos:

```bash
cormak generate 3d --image product-front.jpg --image product-side.jpg \
  --quality medium --max-credits 35 -o assets/3d --json            # → .glb
```

Discover options and prices:

```bash
cormak models --kind video --json
cormak quote video "test" --model seedance-2.0-fast --duration 9 --resolution 480p --json
```

## Exit codes

| Code | What to do |
| --- | --- |
| 0 | Done |
| 2 | Fix the arguments (`error.message` says what) |
| 3 | Ask the user for a valid `CORMAK_API_KEY` |
| 4 | `plan_required` → Pro needed; `ai_consent_required` → user accepts AI terms in Cormak settings |
| 5 | Not enough credits; tell the user `error.required` and `error.available` |
| 6 | Over the cap or consent missing; report `error.credits` to the user, do not raise the cap yourself |
| 7 | Generation failed; `error.reason`, `error.refunded`. Rephrase only if `content_blocked` and the user agrees |
| 8 | Rate limit; wait `error.retry_after_seconds`, then retry with the same `--request-id` |
| 9 | Network or service down; retry later with the same `--request-id` |
| 10 | Still running; `cormak status <error.job_id> --wait --json` |
| 11 | Not found; for `output_expired` run `cormak download <job>` again |
| 12 | The `--request-id` was used for different parameters; use a new UUID |
| 13 | Not supported (for example audio) |

## Limits worth knowing

- Prompts: up to 2000 characters (3D: 600). 3D from text needs at least 10 characters.
- Input images: PNG, JPEG or WebP up to about 2.2 MB each; one for image and video, up to four for 3D.
- Seedance models reject photos of real people; use Wan 3.0 or Veo for those.
- Result links expire after an hour; download soon or call `download` again.
- Each key has a daily limit of paid starts, set by the user in the API dashboard.
- Audio generation is not available.
