# Changelog

## [0.1.0] - 2026-12-14

First public version.

- `login`, `logout`, `balance`, `usage`, `models`, `quote`, `generate image|video|3d`, `status`, `download`, `history`, `config`, `help`, `version`.
- Price shown before every paid run, spend cap (`--max-credits`, `CORMAK_MAX_CREDITS`, config), confirmation or `--yes`, balance check.
- Idempotent starts: `request_id` + `Idempotency-Key`, safe network retries, `--request-id` for retries across runs.
- `--json` output, stable exit codes, `--async` jobs, `CORMAK_API_KEY`.
- API key stored in a private file (`0600`); no telemetry; HTTPS only.
