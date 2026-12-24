import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { saveOwnedModel, loadOwnedModel, listOwnedModels } from './owned-model-storage.js';
import { trainOwnedTextPrototype } from './owned-text-prototype-trainer.js';

const training = [
  { text: 'team football match', label: 'sports' },
  { text: 'player goal game', label: 'sports' },
  { text: 'election parliament vote', label: 'politics' },
  { text: 'minister policy government', label: 'politics' }
];
const model = trainOwnedTextPrototype({
  train: training,
  test: [{ text: 'football team', label: 'sports' }, { text: 'government vote', label: 'politics' }]
}).modelArtifact;

test('model artifact is saved, reloaded and listed with checksum validation', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'baye-owned-model-'));
  const previous = process.env.BAYE_OWNED_MODEL_DIR;
  process.env.BAYE_OWNED_MODEL_DIR = directory;
  try {
    const saved = await saveOwnedModel(model);
    assert.equal(saved.status, 'saved');
    assert.deepEqual(await loadOwnedModel(saved.id), model);
    assert.equal((await listOwnedModels()).items.length, 1);
    const file = path.join(directory, saved.id + '.json');
    const record = JSON.parse(await readFile(file, 'utf8'));
    record.model.trainedOn = 999;
    await writeFile(file, JSON.stringify(record), 'utf8');
    assert.equal(await loadOwnedModel(saved.id), null);
  } finally {
    if (previous === undefined) delete process.env.BAYE_OWNED_MODEL_DIR;
    else process.env.BAYE_OWNED_MODEL_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test('storage rejects invalid artifacts and malformed identifiers', async () => {
  assert.equal((await saveOwnedModel({})).status, 'rejected');
  assert.equal(await loadOwnedModel('../escape'), null);
});
