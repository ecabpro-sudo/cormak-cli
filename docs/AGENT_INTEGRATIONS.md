# Using the Cormak CLI with AI coding agents

The CLI works in any agent that can run shell commands. Each section shows where to put the API key, how to cap spending and what to tell the agent.

Common setup for all of them:

```bash
npm install -g cormak-cli
```

Create an API key at [app.cormak.app/api](https://app.cormak.app/api) (Pro plan or higher) and choose a per-generation cap. Keep the key out of the repository.

## Claude Code

1. Put the key and the cap in your shell profile (`~/.zshrc`, `~/.bashrc`) so Claude Code inherits them:

   ```bash
   export CORMAK_API_KEY=ck_live_...
   export CORMAK_MAX_CREDITS=30
   ```

   Or keep them out of your profile and set them per project in `.claude/settings.local.json` (not committed):

   ```json
   { "env": { "CORMAK_API_KEY": "ck_live_...", "CORMAK_MAX_CREDITS": "30" } }
   ```

2. Allow the read-only commands so Claude Code does not ask each time, and keep paid ones behind a prompt. In `.claude/settings.json`:

   ```json
   {
     "permissions": {
       "allow": ["Bash(cormak models:*)", "Bash(cormak quote:*)", "Bash(cormak balance:*)", "Bash(cormak status:*)", "Bash(cormak history:*)", "Bash(cormak download:*)"],
       "ask": ["Bash(cormak generate:*)"]
     }
   }
   ```

3. Tell Claude about the CLI in your project's `CLAUDE.md`:

   ```markdown
   ## Media generation
   Use the `cormak` CLI for images, video and 3D assets. Follow node_modules/cormak-cli/AGENTS.md
   (or https://github.com/ecabpro-sudo/cormak-cli/blob/main/AGENTS.md). Always pass --json.
   Save images to public/images, video to public/video, 3D models to public/models.
   ```

Example request: *"Generate a 16:9 hero image for the landing page and wire it into Hero.tsx."*

## OpenAI Codex CLI

Codex runs commands in a sandbox. Network access must be allowed for `cormak` to reach `api.cormak.app`.

1. Export the key before starting Codex (`export CORMAK_API_KEY=… CORMAK_MAX_CREDITS=30`), or add them to the shell environment policy in `~/.codex/config.toml` so they are passed through:

   ```toml
   [shell_environment_policy]
   include_only = ["PATH", "HOME", "CORMAK_API_KEY", "CORMAK_MAX_CREDITS"]
   ```

2. Let the workspace sandbox reach the network, in the same file:

   ```toml
   [sandbox_workspace_write]
   network_access = true
   ```

   Or keep the network off and approve `cormak` commands when Codex asks to run them outside the sandbox.

3. Add the rules to `AGENTS.md` in your repository (Codex reads it automatically):

   ```markdown
   ## Media generation
   Generate images, video and 3D with the `cormak` CLI. Always use --json and --max-credits.
   Never retry a paid command without reusing its --request-id. Details: node_modules/cormak-cli/AGENTS.md
   ```

## Cursor

1. Start Cursor from a shell where `CORMAK_API_KEY` and `CORMAK_MAX_CREDITS` are exported, or add them to the terminal environment in Cursor settings (`terminal.integrated.env.osx` / `.linux` / `.windows`).

2. Add a project rule at `.cursor/rules/cormak.mdc`:

   ```markdown
   ---
   description: Generating images, videos and 3D models
   alwaysApply: false
   ---
   Use the `cormak` CLI in the terminal to generate media assets.
   - Always pass --json and parse stdout.
   - Pass --max-credits with the smallest value that covers the task; check prices with `cormak quote … --json`.
   - For video and 3D use --async, then `cormak status <id> --wait --json`.
   - Exit code 6 means the price is above the cap: report it, do not raise the cap.
   ```

3. In Agent mode Cursor asks before running terminal commands unless you allow them. Keep `cormak generate` on the ask list.

## Other agents (OpenClaw, Aider, Continue, Cline, custom)

Any agent that runs shell commands can use the same contract: `--json` output, exit codes from [AGENTS.md](../AGENTS.md), `CORMAK_API_KEY` from the environment and a cap in `CORMAK_MAX_CREDITS`. Point the agent at `AGENTS.md`.

## MCP instead of a CLI

If your assistant supports MCP and you prefer tool calls to shell commands, Cormak also has an MCP server: see [cormak.app/developers](https://cormak.app/developers). The CLI is the simpler choice for scripts, CI and terminal-first agents.
