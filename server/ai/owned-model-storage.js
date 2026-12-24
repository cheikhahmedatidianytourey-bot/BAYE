// G77: bounded local filesystem storage for experimental classifier artifacts.
// A persistent Render disk must be configured separately for restart durability.
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateOwnedTextModelArtifact } from './owned-text-prototype-trainer.js';

const MAX_RECORD_BYTES = 2_000_000;
const MAX_LIST_ITEMS = 100;
const idIsValid = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const storageRoot = () => path.resolve(process.env.BAYE_OWNED_MODEL_DIR || path.join(process.cwd(), 'data', 'owned-models'));
const canonicalBody = record => JSON.stringify({ id: record.id, createdAt: record.createdAt, model: record.model });

function checksumMatches(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string' || expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'));
}

export async function saveOwnedModel(model) {
  if (!validateOwnedTextModelArtifact(model)) return { status: 'rejected', error: 'Invalid owned classifier artifact.' };
  const id = crypto.randomBytes(16).toString('hex');
  const createdAt = new Date().toISOString();
  const body = { id, createdAt, model };
  const checksum = crypto.createHash('sha256').update(canonicalBody(body)).digest('hex');
  const serialized = JSON.stringify({ ...body, checksum });
  if (Buffer.byteLength(serialized, 'utf8') > MAX_RECORD_BYTES) {
    return { status: 'rejected', error: 'Model artifact exceeds the 2 MB storage limit.' };
  }

  const directory = storageRoot();
  const target = path.join(directory, id + '.json');
  const temporary = path.join(directory, id + '.' + crypto.randomBytes(8).toString('hex') + '.tmp');
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, serialized, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await rename(temporary, target);
    return { status: 'saved', id, checksum, createdAt };
  } catch {
    try { await unlink(temporary); } catch {}
    throw new Error('Owned model storage is unavailable.');
  }
}

export async function loadOwnedModel(id) {
  if (!idIsValid(id)) return null;
  try {
    const raw = await readFile(path.join(storageRoot(), id + '.json'), 'utf8');
    if (Buffer.byteLength(raw, 'utf8') > MAX_RECORD_BYTES) return null;
    const record = JSON.parse(raw);
    if (
      !record || typeof record !== 'object' || record.id !== id ||
      typeof record.createdAt !== 'string' || !Number.isFinite(Date.parse(record.createdAt)) ||
      !validateOwnedTextModelArtifact(record.model)
    ) return null;
    const actual = crypto.createHash('sha256').update(canonicalBody(record)).digest('hex');
    if (!checksumMatches(record.checksum, actual)) return null;
    return record.model;
  } catch {
    return null;
  }
}

export async function listOwnedModels() {
  try {
    const files = (await readdir(storageRoot())).filter(file => /^[a-f0-9]{32}\.json$/.test(file)).slice(0, MAX_LIST_ITEMS);
    const items = [];
    for (const file of files) {
      const id = file.slice(0, -5);
      const model = await loadOwnedModel(id);
      if (model) items.push({ id, algorithm: model.algorithm, labels: model.labels, version: model.version });
    }
    return { items };
  } catch {
    return { items: [] };
  }
}

export function ownedModelStorageStatus() {
  return {
    enabled: true,
    storage: 'local-json-files',
    directoryConfigured: Boolean(process.env.BAYE_OWNED_MODEL_DIR),
    persistentDiskVerified: false,
    restartDurability: 'not_verified; depends on host persistent-disk configuration',
    checksum: 'sha256',
    maxRecordBytes: MAX_RECORD_BYTES,
    scope: 'experimental classifier artifacts only'
  };
}
