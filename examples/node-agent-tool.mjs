// A tool an agent framework can expose as `generate_image`. It shells out to the CLI and maps
// exit codes to outcomes the model can act on. Run: node node-agent-tool.mjs "a red apple"
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';

export function generateImage({ prompt, maxCredits = 10, outputDir = './out', requestId = randomUUID() }) {
  const args = ['generate', 'image', prompt, '-o', outputDir, '--max-credits', String(maxCredits), '--request-id', requestId, '--json'];
  return new Promise((resolve) => {
    execFile('cormak', args, { shell: process.platform === 'win32' }, (error, stdout) => {
      const result = JSON.parse(stdout || '{}');
      if (!error) return resolve({ ok: true, path: result.files?.[0]?.path, credits: result.job?.credits });
      const e = result.error ?? { code: 'unknown', exit_code: error.code };
      switch (e.exit_code) {
        case 6: return resolve({ ok: false, needsApproval: true, credits: e.credits, message: `Costs ${e.credits} credits; ask the user.` });
        case 8: case 9: return resolve({ ok: false, retryable: true, requestId, message: e.message }); // retry with the SAME requestId
        default: return resolve({ ok: false, message: e.message, code: e.code });
      }
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(await generateImage({ prompt: process.argv.slice(2).join(' ') || 'A red apple on a white table' }));
}
