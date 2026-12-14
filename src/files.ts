import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { CliError, EXIT, usageError } from './errors.js';

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
export interface InlineImage {
  mime_type: ImageMime;
  data: string;
}

/** The API accepts about 3 MB per image; base64 adds a third, so this keeps us under its 3,000,000-character limit. */
export const MAX_IMAGE_BYTES = 2_200_000;
export const MAX_3D_TOTAL_BASE64 = 10_000_000;

/** Detects PNG, JPEG and WebP by their magic bytes, not by the file name. */
export function sniffImage(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export async function readImage(path: string): Promise<InlineImage> {
  let bytes: Buffer;
  try {
    const info = await stat(path);
    if (!info.isFile()) throw usageError(`${path} is not a file.`);
    if (info.size > MAX_IMAGE_BYTES) {
      throw usageError(`${basename(path)} is ${(info.size / 1e6).toFixed(1)} MB; the Cormak API accepts images up to about ${(MAX_IMAGE_BYTES / 1e6).toFixed(1)} MB. Resize or compress it first.`);
    }
    bytes = await readFile(path);
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw usageError(`Cannot read ${path}: ${(error as Error).message}`);
  }
  const mime = sniffImage(bytes);
  if (!mime) throw usageError(`${basename(path)} is not a PNG, JPEG or WebP image.`);
  return { mime_type: mime, data: bytes.toString('base64') };
}

const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'model/gltf-binary': '.glb',
};

export function extensionFor(mime: string | undefined, url: string): string {
  const known = mime ? EXTENSIONS[mime.split(';')[0]!.trim().toLowerCase()] : undefined;
  if (known) return known;
  try {
    const ext = extname(new URL(url).pathname).toLowerCase();
    if (/^\.[a-z0-9]{2,5}$/.test(ext)) return ext;
  } catch {
    // fall through
  }
  return '.bin';
}

/** Picks a file name that does not exist yet: name.ext, name-2.ext, … */
async function freePath(dir: string, stem: string, ext: string): Promise<string> {
  for (let i = 1; i < 1000; i++) {
    const candidate = join(dir, i === 1 ? `${stem}${ext}` : `${stem}-${i}${ext}`);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
  throw new CliError('output_exists', `Too many files named ${stem}${ext} in ${dir}.`, EXIT.error);
}

export interface Downloaded {
  path: string;
  bytes: number;
  mime_type?: string;
}

/**
 * Saves a result from its signed URL. The API key is never sent there: the URL itself grants access.
 * Writes to a temp file first, so an interrupted download never leaves a truncated result behind.
 */
export async function downloadTo(url: string, dir: string, stem: string, mime: string | undefined,
  fetchImpl: typeof fetch = fetch, explicitFile?: string): Promise<Downloaded> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new CliError('invalid_output_url', 'The job returned an invalid result URL.', EXIT.error);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) {
    throw new CliError('invalid_output_url', 'Refusing to download a result over plain HTTP.', EXIT.error);
  }
  const response = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) })
    .catch((error: unknown) => { throw new CliError('download_failed', `Download failed: ${(error as Error).message}`, EXIT.unavailable); });
  if (response.status === 400 || response.status === 403 || response.status === 404) {
    throw new CliError('output_expired', 'The result link expired. Run `cormak download <job>` again to get a fresh one.', EXIT.not_found, { http_status: response.status });
  }
  if (!response.ok || !response.body) {
    throw new CliError('download_failed', `Download failed with HTTP ${response.status}.`, EXIT.unavailable, { http_status: response.status });
  }
  const contentType = mime || response.headers.get('Content-Type') || undefined;
  const target = explicitFile ? resolve(explicitFile) : await freePath(resolve(dir), stem, extensionFor(contentType, url));
  await mkdir(dirname(target), { recursive: true });
  if (explicitFile) {
    // An explicit --file must not silently replace something the user already has.
    const exists = await stat(target).then(() => true, () => false);
    if (exists) throw new CliError('output_exists', `${target} already exists.`, EXIT.usage);
  }
  const temp = `${target}.part`;
  try {
    await pipeline(Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>), createWriteStream(temp, { flags: 'wx' }));
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    if (error instanceof CliError) throw error;
    throw new CliError('download_failed', `Download failed: ${(error as Error).message}`, EXIT.unavailable);
  }
  return { path: target, bytes: (await stat(target)).size, mime_type: contentType };
}
