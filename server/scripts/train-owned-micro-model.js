#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createMicroModel, trainMicroModel } from '../ai/owned-micro-rnn.js';
import { saveMicroCheckpoint } from '../ai/owned-micro-checkpoint.js';

const [corpusPath, checkpointPath, epochsText = '20', seedText = '20261224'] = process.argv.slice(2);
if (!corpusPath || !checkpointPath) {
  process.stderr.write('Usage: node server/scripts/train-owned-micro-model.js <corpus.txt> <checkpoint.json> [epochs] [seed]\n');
  process.exitCode = 2;
} else {
  try {
    const corpus = await readFile(corpusPath, 'utf8');
    const epochs = Number(epochsText);
    const seed = Number(seedText);
    const model = createMicroModel({ hiddenSize: 12, seed });
    const training = trainMicroModel(model, corpus, { epochs });
    const saved = await saveMicroCheckpoint(checkpointPath, model, { training });
    process.stdout.write(JSON.stringify({ training, checkpoint: saved }, null, 2) + '\n');
  } catch (error) {
    process.stderr.write('BAYE micro-model training failed: ' + error.message + '\n');
    process.exitCode = 1;
  }
}
