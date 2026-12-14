#!/usr/bin/env bash
# Start a video, do other work, then collect it.
set -euo pipefail

job=$(cormak generate video "Slow dolly shot of a ceramic mug, steam rising, morning light" \
  --model veo-3.1-lite --aspect 9:16 --max-credits 40 --async --json \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).job.id')
echo "started $job"

# … other work …

cormak status "$job" --wait --timeout 1800 --json > /dev/null
cormak download "$job" -o ./video
