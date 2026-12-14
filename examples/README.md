# Examples

| File | What it shows |
| --- | --- |
| [batch-images.sh](batch-images.sh) | Generate one image per line of a prompts file, with a cap and safe retries |
| [async-video.sh](async-video.sh) | Start a video without blocking, poll, then download |
| [github-actions.yml](github-actions.yml) | Generate assets in CI with a repository secret |
| [node-agent-tool.mjs](node-agent-tool.mjs) | Call the CLI from a Node.js agent tool and branch on exit codes |
| [product-3d.sh](product-3d.sh) | Turn product photos into a GLB model |

All examples need `CORMAK_API_KEY` in the environment. Each paid call is capped with `--max-credits`.
