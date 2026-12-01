/**
 * Entry program for make.fun bounty-entrants-daily-20261201-1400.
 *
 * Reads BOUNTY.json from the repository root, verifies that the manifest
 * matches the competition schema, and writes the exact bytes to the output
 * directory for the server-side scorer.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface BountyManifest {
  bounties?: unknown;
  url?: unknown;
}

const MANIFEST_NAME = 'BOUNTY.json';
const MAX_MANIFEST_BYTES = 16_384;
const MAX_ITEM_CHARS = 2_048;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function validateBountyRef(ref: string): void {
  if (ref.length > MAX_ITEM_CHARS) {
    throw new Error(`Bounty reference exceeds ${MAX_ITEM_CHARS} characters.`);
  }
  if (UUID_PATTERN.test(ref) || SLUG_PATTERN.test(ref)) {
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(ref);
  } catch {
    throw new Error(`Invalid bounty reference (expected make.fun URL, slug, or UUID): ${ref}`);
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isMakeFunHost = host === 'make.fun' || host.endsWith('.make.fun');
  const isValidProtocol = parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:';
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  const isValidPath =
    segments.length >= 2 &&
    (segments[0] === 'bounty' || segments[0] === 'c') &&
    SLUG_PATTERN.test(segments[1]);

  if (!isMakeFunHost || !isValidProtocol || !isValidPath) {
    throw new Error(`Invalid make.fun bounty URL: ${ref}`);
  }
}

function parseManifest(rawText: string): string[] {
  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('BOUNTY.json must contain a top-level JSON object.');
  }

  const manifest = parsed as BountyManifest;
  const hasBounties = Object.prototype.hasOwnProperty.call(manifest, 'bounties');
  const hasUrl = Object.prototype.hasOwnProperty.call(manifest, 'url');

  if (hasBounties && hasUrl) {
    throw new Error('BOUNTY.json must not declare both "bounties" and "url".');
  }

  if (hasUrl) {
    if (typeof manifest.url !== 'string' || manifest.url.trim().length === 0) {
      throw new Error('Field "url" must be a non-empty string.');
    }
    const singleRef = manifest.url.trim();
    validateBountyRef(singleRef);
    return [singleRef];
  }

  if (!hasBounties || !Array.isArray(manifest.bounties)) {
    throw new Error('BOUNTY.json must provide a "bounties" array.');
  }

  const items: string[] = [];
  for (const entry of manifest.bounties) {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new Error('Every element of "bounties" must be a non-empty string.');
    }
    const normalized = entry.trim();
    validateBountyRef(normalized);
    items.push(normalized);
  }

  if (items.length < 1 || items.length > 100) {
    throw new Error(`Expected between 1 and 100 bounties, found ${items.length}.`);
  }

  return items;
}

function run(): void {
  const sourceDir = process.env.MAKEFUN_BOT_DIR || '/bot';
  const targetDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

  const sourcePath = resolve(sourceDir, MANIFEST_NAME);
  const targetPath = resolve(targetDir, MANIFEST_NAME);

  const rawBuffer = readFileSync(sourcePath);
  if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > MAX_MANIFEST_BYTES) {
    throw new Error(
      `BOUNTY.json byte size (${rawBuffer.byteLength}) must be between 1 and ${MAX_MANIFEST_BYTES} bytes.`
    );
  }

  const entries = parseManifest(rawBuffer.toString('utf8'));

  mkdirSync(targetDir, { recursive: true });
  writeFileSync(targetPath, rawBuffer);

  const written = readFileSync(targetPath);
  if (!written.equals(rawBuffer)) {
    throw new Error('Output BOUNTY.json verification failed: written bytes differ from source.');
  }

  console.log(`Published ${entries.length} validated bounty target(s) to ${targetPath}`);
}

try {
  run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Entry execution failed: ${message}`);
  process.exit(1);
}
