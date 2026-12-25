import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { verifyLock } from './prepare-benchmark-data.mjs';

// The prepared release file pages and the public API read: one SQLite file per
// release, published by the producer as a GitHub Release asset and pinned in
// benchmark-data.lock.json by tag, file name and SHA-256.
export const SERVING_DIRECTORY = 'serving';
const MAX_BYTES = 2 * 1024 ** 3;

/** The lock's serving pin: tag serving/<release_id> holding catalogue-<release_id>.sqlite. */
export function verifyServing(lock) {
  verifyLock(lock);
  const serving = lock.serving;
  if (!serving || serving.tag !== `serving/${lock.release_id}` || serving.file !== `catalogue-${lock.release_id}.sqlite` ||
      !/^[a-f0-9]{64}$/.test(serving.sha256 || ''))
    throw new Error('benchmark-data.lock.json needs serving.tag, serving.file and serving.sha256 for its release');
  return serving;
}

// The pipeline's extracted data (rewire-benchmark-data, `pipeline export`): one SQLite file, an
// asset of its own release, pinned beside the serving file and apart from it. Only /mcp reads it.
export const EXTRACTED_DIRECTORY = 'extracted';
const EXTRACTED_ID = /^\d{4}-\d{2}-\d{2}-[a-f0-9]{12}$/;

/** The lock's extracted-data pin, or null when none is pinned: tag extracted/<id> holding extracted-<id>.sqlite. */
export function verifyExtracted(lock) {
  const extracted = lock.extracted;
  if (extracted === undefined) return null;
  const id = String(extracted?.tag || '').slice('extracted/'.length);
  if (!extracted || extracted.tag !== `extracted/${id}` || !EXTRACTED_ID.test(id) || extracted.file !== `extracted-${id}.sqlite` ||
      !/^[a-f0-9]{64}$/.test(extracted.sha256 || '') || Object.keys(extracted).length !== 3)
    throw new Error('benchmark-data.lock.json extracted needs only tag extracted/<id>, file extracted-<id>.sqlite and sha256');
  return extracted;
}

export function servingUrl(lock) {
  const serving = verifyServing(lock);
  return `https://github.com/${lock.repository}/releases/download/${serving.tag}/${serving.file}`;
}

export async function fileSha256(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Downloads the pinned files (the prepared release file, and the extracted data when pinned) unless verified copies are already there. Returns the prepared file. */
export async function fetchServingData({ root = process.cwd(), fetchImpl = fetch } = {}) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'benchmark-data.lock.json'), 'utf8'));
  const serving = verifyServing(lock);
  const extracted = verifyExtracted(lock);
  const target = await fetchPinned({ directory: path.join(root, SERVING_DIRECTORY), pin: serving, url: servingUrl(lock), others: /^catalogue-.+\.sqlite$/, fetchImpl });
  const directory = path.join(root, EXTRACTED_DIRECTORY);
  if (extracted)
    await fetchPinned({ directory, pin: extracted, url: `https://github.com/${lock.repository}/releases/download/${extracted.tag}/${extracted.file}`, others: /^extracted-.+\.sqlite$/, fetchImpl });
  // A file left from an earlier pin is not published with this checkout.
  else if (fs.existsSync(directory))
    for (const name of fs.readdirSync(directory)) if (/^extracted-.+\.sqlite$/.test(name)) fs.rmSync(path.join(directory, name));
  return target;
}

async function fetchPinned({ directory, pin, url, others, fetchImpl }) {
  const target = path.join(directory, pin.file);
  if (fs.existsSync(target) && await fileSha256(target) === pin.sha256) return target;
  fs.mkdirSync(directory, { recursive: true });
  const staging = `${target}.download-${process.pid}`;
  try {
    const response = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(600_000) });
    if (response.status !== 200 || !response.body) throw new Error(`Prepared release file unavailable (${response.status}): ${url}`);
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    await pipeline(Readable.fromWeb(response.body), async function* (source) {
      for await (const chunk of source) {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) throw new Error('Prepared release file exceeds its size limit');
        hash.update(chunk);
        yield chunk;
      }
    }, fs.createWriteStream(staging, { flags: 'wx' }));
    const digest = hash.digest('hex');
    if (digest !== pin.sha256) throw new Error(`Prepared release file digest ${digest} differs from the lock (${pin.sha256})`);
    fs.renameSync(staging, target);
  } finally { fs.rmSync(staging, { force: true }); }
  // Earlier releases' files are never read by this checkout.
  for (const name of fs.readdirSync(directory))
    if (name !== pin.file && others.test(name)) fs.rmSync(path.join(directory, name));
  return target;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { console.log(`Prepared release file ${await fetchServingData()}`); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
