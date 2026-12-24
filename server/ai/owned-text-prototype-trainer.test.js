import test from 'node:test';
import assert from 'node:assert/strict';
import { trainOwnedTextPrototype, predictOwnedTextModel, validateOwnedTextModelArtifact, getOwnedTextPrototypeStatus } from './owned-text-prototype-trainer.js';

const train = [
  { text: 'team wins game football', label: 'sports' },
  { text: 'player scores goal', label: 'sports' },
  { text: 'election government vote', label: 'politics' },
  { text: 'minister parliament policy', label: 'politics' }
];

test('classifier trains on bounded samples and evaluates held-out data', () => {
  const result = trainOwnedTextPrototype({
    train,
    test: [
      { text: 'football player wins', label: 'sports' },
      { text: 'government election policy', label: 'politics' }
    ]
  });
  assert.equal(result.status, 'trained');
  assert.equal(result.metrics.accuracy, 1);
  assert.equal(validateOwnedTextModelArtifact(result.modelArtifact), true);
  assert.equal(predictOwnedTextModel(result.modelArtifact, 'football player wins').label, 'sports');
  assert.equal(predictOwnedTextModel(result.modelArtifact, 'government election').label, 'politics');
});

test('classifier rejects malformed splits, unseen labels and oversized text', () => {
  assert.equal(trainOwnedTextPrototype({ train, test: [] }).status, 'rejected');
  assert.equal(trainOwnedTextPrototype({ train, test: [{ text: 'x', label: 'unknown' }] }).status, 'rejected');
  assert.equal(trainOwnedTextPrototype({ train: [{ text: 'x'.repeat(2001), label: 'a' }, ...train.slice(1)], test: [{ text: 'x', label: 'a' }] }).status, 'rejected');
  assert.equal(trainOwnedTextPrototype(null).status, 'rejected');
});

test('inference rejects malformed artifacts and oversized queries', () => {
  const result = trainOwnedTextPrototype({ train, test: [{ text: 'football', label: 'sports' }] });
  assert.equal(predictOwnedTextModel({}, 'x').status, 'rejected');
  assert.equal(predictOwnedTextModel(result.modelArtifact, 'x'.repeat(2001)).status, 'rejected');
  const tampered = { ...result.modelArtifact, totals: { ...result.modelArtifact.totals, sports: 999 } };
  assert.equal(validateOwnedTextModelArtifact(tampered), false);
});

test('status explicitly excludes generative capability', () => {
  const status = getOwnedTextPrototypeStatus();
  assert.equal(status.generationEnabled, false);
  assert.match(status.scope, /not a language model/);
});
