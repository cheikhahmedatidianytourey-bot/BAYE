import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, basename } from 'node:path';
import { BYTE_VOCAB_SIZE, MICRO_MODEL_FORMAT, validateMicroModel } from './owned-micro-rnn.js';

const MAX_CHECKPOINT_BYTES = 2 * 1024 * 1024;

function toPlainModel(model) {
  validateMicroModel(model);
  return {
    format: model.format,
    architecture: model.architecture,
    vocabSize: model.vocabSize,
    hiddenSize: model.hiddenSize,
    seed: model.seed,
    inputWeights: Array.from(model.inputWeights),
    recurrentWeights: Array.from(model.recurrentWeights),
    hiddenBias: Array.from(model.hiddenBias),
    outputWeights: Array.from(model.outputWeights),
    outputBias: Array.from(model.outputBias),
  };
}

function canonicalPayload(payload) {
  return JSON.stringify({ format: payload.format, model: payload.model, metadata: payload.metadata });
}

function checksum(payload) {
  return createHash('sha256').update(canonicalPayload(payload), 'utf8').digest('hex');
}

function parseModel(raw) {
  if (!raw || raw.format !== MICRO_MODEL_FORMAT || !raw.model || typeof raw.model !== 'object') {
    throw new TypeError('Invalid checkpoint payload');
  }
  const values = raw.model;
  const h = values.hiddenSize;
  if (!Number.isInteger(h) || h < 4 || h > 32 || values.vocabSize !== BYTE_VOCAB_SIZE) {
    throw new TypeError('Invalid checkpoint dimensions');
  }
  const tensorSizes = {
    inputWeights: BYTE_VOCAB_SIZE * h,
    recurrentWeights: h * h,
    hiddenBias: h,
    outputWeights: h * BYTE_VOCAB_SIZE,
    outputBias: BYTE_VOCAB_SIZE,
  };
  const model = { ...values };
  for (const [key, length] of Object.entries(tensorSizes)) {
    if (!Array.isArray(values[key]) || values[key].length !== length) {
      throw new TypeError('Invalid checkpoint tensor: ' + key);
    }
    model[key] = Float64Array.from(values[key]);
  }
  validateMicroModel(model);
  return model;
}

export async function saveMicroCheckpoint(filePath, model, metadata = {}) {
  if (typeof filePath !== 'string' || filePath.trim() === '') throw new TypeError('filePath is required');
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new TypeError('metadata must be an object');
  const payload = {
    format: MICRO_MODEL_FORMAT,
    model: toPlainModel(model),
    metadata: {
      createdAt: new Date().toISOString(),
      training: metadata.training && typeof metadata.training === 'object' ? metadata.training : {},
    },
  };
  payload.sha256 = checksum(payload);
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_CHECKPOINT_BYTES) throw new RangeError('Checkpoint exceeds size limit');

  const directory = dirname(filePath);
  await mkdir(directory, { recursive: true });
  const temporaryPath = directory + '/.' + basename(filePath) + '.' + randomUUID() + '.tmp';
  let handle;
  try {
    handle = await open(temporaryPath, 'wx', 0o600);
    await handle.writeFile(serialized, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporaryPath, filePath);
    return { path: filePath, sha256: payload.sha256, bytes: Buffer.byteLength(serialized, 'utf8') };
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

export async function loadMicroCheckpoint(filePath) {
  if (typeof filePath !== 'string' || filePath.trim() === '') throw new TypeError('filePath is required');
  const details = await stat(filePath);
  if (!details.isFile() || details.size < 2 || details.size > MAX_CHECKPOINT_BYTES) {
    throw new RangeError('Checkpoint file size is invalid');
  }
  const serialized = await readFile(filePath, 'utf8');
  const payload = JSON.parse(serialized);
  if (typeof payload.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(payload.sha256)) {
    throw new TypeError('Checkpoint checksum is missing or malformed');
  }
  const expected = Buffer.from(checksum(payload), 'hex');
  const actual = Buffer.from(payload.sha256, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error('Checkpoint checksum mismatch');
  }
  const model = parseModel(payload);
  return { model, metadata: payload.metadata ?? {}, sha256: payload.sha256 };
}
