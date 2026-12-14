#!/usr/bin/env bash
# Photos of one product (1–4, PNG/JPEG/WebP) → one GLB model.
set -euo pipefail
[ "$#" -ge 1 ] || { echo "usage: $0 photo1.jpg [photo2.jpg …]" >&2; exit 2; }

args=()
for photo in "$@"; do args+=(--image "$photo"); done

cormak quote 3d --quality medium            # free price check
cormak generate 3d "${args[@]}" --quality medium --max-credits 35 -o ./models
