import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CliError, EXIT } from './errors.js';

export const KEY_PATTERN = /^ck_live_[a-f0-9]{64}$/;

export interface Settings {
  max_credits?: number;
  output_dir?: string;
}

export const SETTING_KEYS = {
  'max-credits': 'max_credits',
  'output-dir': 'output_dir',
} as const satisfies Record<string, keyof Settings>;

export type Env = Record<string, string | undefined>;

/** Per-user config folder: %APPDATA%\cormak on Windows, $XDG_CONFIG_HOME/cormak or ~/.config/cormak elsewhere. */
export function configDir(env: Env, platform: NodeJS.Platform = process.platform): string {
  if (env.CORMAK_CONFIG_DIR) return env.CORMAK_CONFIG_DIR;
  if (platform === 'win32') return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'cormak');
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'cormak');
}

const credentialsFile = (env: Env) => join(configDir(env), 'credentials.json');
const settingsFile = (env: Env) => join(configDir(env), 'config.json');

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    throw new CliError('config_corrupt', `Cannot parse ${path}. Delete it or run \`cormak logout\`.`, EXIT.error);
  }
}

/** Writes through a temp file so a crash never leaves a half-written key, and keeps the file private (0600). */
async function writePrivateJson(path: string, dir: string, value: unknown) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await rename(temp, path);
  // chmod is a no-op on Windows, where the file inherits the user-profile ACL.
  await chmod(path, 0o600).catch(() => undefined);
}

export interface ResolvedKey {
  key: string;
  source: 'env' | 'file';
}

/** CORMAK_API_KEY wins over the stored key so CI and agents never depend on local state. */
export async function resolveApiKey(env: Env): Promise<ResolvedKey | null> {
  const fromEnv = env.CORMAK_API_KEY?.trim();
  if (fromEnv) {
    if (!KEY_PATTERN.test(fromEnv)) {
      throw new CliError('invalid_api_key', 'CORMAK_API_KEY is not a Cormak API key (expected ck_live_ followed by 64 hex characters).', EXIT.auth);
    }
    return { key: fromEnv, source: 'env' };
  }
  const stored = await readJson(credentialsFile(env));
  const key = typeof stored?.api_key === 'string' ? stored.api_key : '';
  return KEY_PATTERN.test(key) ? { key, source: 'file' } : null;
}

export async function saveApiKey(env: Env, key: string): Promise<string> {
  const path = credentialsFile(env);
  await writePrivateJson(path, configDir(env), { api_key: key, saved_at: new Date().toISOString() });
  return path;
}

export async function deleteApiKey(env: Env): Promise<boolean> {
  const path = credentialsFile(env);
  try {
    await stat(path);
  } catch {
    return false;
  }
  await rm(path, { force: true });
  return true;
}

/** True when the credentials file is readable by group or others (POSIX only). */
export async function credentialsTooOpen(env: Env, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  if (platform === 'win32') return false;
  try {
    return ((await stat(credentialsFile(env))).mode & 0o077) !== 0;
  } catch {
    return false;
  }
}

export async function readSettings(env: Env): Promise<Settings> {
  const raw = (await readJson(settingsFile(env))) ?? {};
  const settings: Settings = {};
  if (typeof raw.max_credits === 'number' && Number.isSafeInteger(raw.max_credits) && raw.max_credits >= 0) settings.max_credits = raw.max_credits;
  if (typeof raw.output_dir === 'string' && raw.output_dir) settings.output_dir = raw.output_dir;
  return settings;
}

export async function writeSettings(env: Env, settings: Settings) {
  await writePrivateJson(settingsFile(env), configDir(env), settings);
}

export function credentialsPath(env: Env) {
  return credentialsFile(env);
}
