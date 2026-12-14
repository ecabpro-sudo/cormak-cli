#!/usr/bin/env bash
# Generate one image per non-empty line of prompts.txt into ./out.
# Each prompt gets a stable request id (derived from the line), so re-running the script after a
# failure replays finished jobs instead of paying for them again.
set -euo pipefail

prompts=${1:-prompts.txt}
cap=${CORMAK_MAX_CREDITS:-5}
mkdir -p out

while IFS= read -r prompt; do
  [ -z "$prompt" ] && continue
  # UUID-shaped id from a hash of the prompt (same prompt → same id → no double charge).
  h=$(printf %s "$prompt" | shasum -a 256 | cut -c1-32)
  id="${h:0:8}-${h:8:4}-4${h:13:3}-8${h:17:3}-${h:20:12}"
  if result=$(cormak generate image "$prompt" --aspect 16:9 -o out --max-credits "$cap" --request-id "$id" --json); then
    echo "$result" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).files[0].path))'
  else
    code=$?
    echo "skipped ($code): $prompt" >&2
    [ "$code" -eq 5 ] && { echo "out of credits, stopping" >&2; exit 5; }
  fi
done < "$prompts"
