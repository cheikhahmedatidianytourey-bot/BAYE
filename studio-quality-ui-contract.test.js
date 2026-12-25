import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('quality findings are read using the API response contract', () => {
  for (const path of ['src/Conversation.jsx', 'src/Academy.jsx', 'src/Agent.jsx']) {
    const source = read(path);
    assert.match(source, /qualityEvaluation\.findings/);
    assert.doesNotMatch(source, /qualityEvaluation\.issues/);
  }
});

test('main conversation preserves and displays the quality findings', () => {
  const source = read('src/Conversation.jsx');
  assert.match(source, /qualityEvaluation:data\.qualityEvaluation\|\|null/);
  assert.match(source, /message\.qualityEvaluation\.findings/);
});
