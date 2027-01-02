#!/usr/bin/env node
import { loadMicroCheckpoint } from '../ai/owned-micro-checkpoint.js';
import { generateMicroText } from '../ai/owned-micro-rnn.js';

const [checkpointPath, prompt = '', maxBytesText = '80', seedText = '17'] = process.argv.slice(2);
if (!checkpointPath) {
  process.stderr.write('Usage: node server/scripts/generate-owned-micro-model.js <checkpoint.json> [prompt] [max-new-bytes] [seed]\n');
  process.exitCode = 2;
} else {
  try {
    const checkpoint = await loadMicroCheckpoint(checkpointPath);
    const output = generateMicroText(checkpoint.model, {
      prompt,
      maxNewBytes: Number(maxBytesText),
      seed: Number(seedText),
    });
    process.stdout.write(output + '\n');
  } catch (error) {
    process.stderr.write('BAYE micro-model generation failed: ' + error.message + '\n');
    process.exitCode = 1;
  }
}
