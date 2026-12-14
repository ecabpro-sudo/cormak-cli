// Fails the publish when the npm tarball would carry tests, sources maps, env files or anything key-shaped.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const [pack] = JSON.parse(execFileSync(npm, ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }));
const files = pack.files.map((f) => f.path);
const problems = [];

for (const file of files) {
  if (/(^|\/)\.env|\.pem$|\.key$|credentials|(^|\/)test\/|\.map$/.test(file)) problems.push(`unexpected file: ${file}`);
  const text = readFileSync(join(root, file), 'utf8');
  if (/ck_live_[a-f0-9]{64}|sk_live_|whsec_[A-Za-z0-9]{16,}|eyJhbGciOi/.test(text)) problems.push(`secret-like value in ${file}`);
}
for (const required of ['dist/src/bin.js', 'dist/src/index.js', 'README.md', 'AGENTS.md', 'LICENSE']) {
  if (!files.includes(required)) problems.push(`missing ${required}`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`npm package OK: ${files.length} files, ${(pack.size / 1024).toFixed(1)} kB packed`);
