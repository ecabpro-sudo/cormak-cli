export const MAIN_HELP = `Cormak CLI — AI image, video and 3D generation from your terminal.

Usage
  cormak <command> [options]

Account
  login                 Save your Cormak API key (Pro, Business or Elite plan)
  logout                Remove the saved key from this computer
  balance               Plan, AI credits, video credits and key limits (alias: whoami)
  usage                 Requests and credits spent per day

Generation (paid with Cormak credits; the price is shown before anything starts)
  generate image <prompt>   Image with Nano Banana or Seedream
  generate video <prompt>   Video with Veo, Seedance, Kling, Wan, Hailuo, Runway and more
  generate 3d [prompt]      GLB 3D model with Meshy, from text or 1–4 photos
  quote <kind> <prompt>     Price a generation without starting it (free)

Jobs
  status <job>          Status, progress, cost and a fresh result link
  download <job>        Save the result of a finished job
  history               Recent jobs started with your API keys

Info
  models                Available models, settings and prices (free, no key needed)
  config                Show or change defaults (max-credits, output-dir)
  help [command]        Help for a command
  version               Print the CLI version

Global options
  --json                Machine-readable output on stdout, nothing else printed
  -q, --quiet           Only print results
  -h, --help            Help for the command

Environment
  CORMAK_API_KEY        API key; takes priority over the saved one
  CORMAK_MAX_CREDITS    Spend cap per generation; also counts as consent up to that amount
  CORMAK_CONFIG_DIR     Where the key and config are stored
  NO_COLOR              Disable colors

Examples
  cormak generate image "Matte black coffee bag on a marble table" --aspect 3:4 -o ./out
  cormak generate video "Drone shot over a pine forest at dawn" --model veo-3.1-lite --yes
  cormak generate 3d --image mug.jpg --quality medium --max-credits 40
  cormak generate video "Product turntable" --async --json --yes

Docs: https://cormak.app/cli · API keys: https://app.cormak.app/api`;

export const COMMAND_HELP: Record<string, string> = {
  login: `Save a Cormak API key on this computer.

Usage
  cormak login                 Paste the key when asked (input is hidden)
  cormak login --with-key      Read the key from stdin, for scripts:
                               printf %s "$KEY" | cormak login --with-key

Create a key at https://app.cormak.app/api (Pro, Business or Elite plan). The key is
checked against Cormak before it is saved, then stored in a file only your user can read.
Never pass the key as a command-line argument: it would end up in your shell history.
In CI and agents prefer the CORMAK_API_KEY environment variable.`,

  logout: `Remove the saved API key from this computer.

Usage
  cormak logout

The key stays active on Cormak. Revoke it at https://app.cormak.app/api if it leaked.`,

  balance: `Show your plan, credit balances and the limits of the current key.

Usage
  cormak balance [--json]`,

  usage: `Requests and credits spent per day with your API keys.

Usage
  cormak usage [--days 30] [--json]`,

  generate: `Start a paid generation, wait for it and save the result.

Usage
  cormak generate image <prompt> [options]
  cormak generate video <prompt> [options]
  cormak generate 3d [prompt] [--image photo.jpg ...] [options]

Model and quality
  -m, --model <id>        Model id from \`cormak models\`
      --quality <q>       image: standard | high · 3d: basic | medium | high
      --aspect <ratio>    Frame format, e.g. 1:1, 16:9, 9:16, 4:3, 3:4, 21:9
      --style <s>         image: realistic | vector | gold | neon | logo
      --duration <sec>    video length in seconds (default 8)
      --resolution <r>    video: 480p | 720p | 1080p | 2k | 4k (default 720p)
      --no-audio          video without sound, where the model allows it

Input
  -i, --image <file>      image: reference · video: first frame · 3d: photo (repeat up to 4)
                          PNG, JPEG or WebP up to about 2.2 MB each
      --prompt-file <f>   Read the prompt from a file, or "-" for stdin

Output
  -o, --output <dir>      Folder for the result (default: current folder)
      --file <path>       Exact file path for the result
      --async             Return the job id right away instead of waiting
      --no-download       Wait, but do not save the file
      --timeout <sec>     Stop waiting after this long (the job keeps running)

Spending
  -y, --yes               Confirm the price without a prompt
      --max-credits <n>   Refuse if the price is above n; allows up to n without a prompt
      --dry-run           Show the price only; nothing starts and nothing is charged
      --request-id <uuid> Idempotency key: retrying with the same id never charges twice

Without a terminal (CI, agents, pipes) a paid run needs --yes or --max-credits.
Formats are fixed by the model: images as PNG/JPEG/WebP, video as MP4, 3D as GLB.
Audio generation is not available in the Cormak API yet.`,

  quote: `Price a generation without starting it. Free, no API key needed.

Usage
  cormak quote image <prompt> [options]
  cormak quote video <prompt> [--model id] [--duration s] [--resolution r]
  cormak quote 3d [--quality basic|medium|high]

Takes the same options as \`cormak generate\`.`,

  status: `Show the status of a job and a fresh result link.

Usage
  cormak status <job> [--wait] [--timeout sec] [--json]

  --wait    Keep polling until the job finishes`,

  download: `Save the result of a job.

Usage
  cormak download <job> [-o dir] [--file path] [--wait]

Result links expire after an hour; this command always asks Cormak for a fresh one.
  --wait    If the job is still running, wait for it first`,

  history: `List recent jobs started with your API keys.

Usage
  cormak history [--limit 20] [--json]`,

  models: `List models with their settings and prices. Free, no API key needed.

Usage
  cormak models [--kind image|video|3d] [--json]`,

  config: `Show or change CLI defaults.

Usage
  cormak config                         Show all settings and file locations
  cormak config set max-credits <n>     Refuse any generation that costs more than n
  cormak config set output-dir <dir>    Default folder for results
  cormak config unset <name>

max-credits from config is a cap only. To skip the confirmation prompt, pass --yes,
--max-credits or set CORMAK_MAX_CREDITS.`,

  version: `Print the CLI version.

Usage
  cormak version`,
};
COMMAND_HELP.whoami = COMMAND_HELP.balance!;
