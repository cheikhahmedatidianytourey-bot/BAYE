import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeOwnedText, prepareOwnedCorpus, buildOwnedVocabulary, getOwnedTokenizerStatus } from './owned-tokenizer-corpus.js';

test('tokenizer normalizes Unicode text and preserves letter tokens', () => {
  const result = tokenizeOwnedText('ÉCOLE café 42 L’amour');
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.tokens, ['école', 'café', '42', 'l’amour']);
});

test('tokenizer rejects invalid, oversized text and invalid options', () => {
  assert.equal(tokenizeOwnedText(null).status, 'rejected');
  assert.equal(tokenizeOwnedText('x'.repeat(10001)).status, 'rejected');
  assert.equal(tokenizeOwnedText('valid', { stopWords: ['valid'] }).status, 'rejected');
});

test('corpus preparation validates records, duplicate ids and stable vocabulary', () => {
  const corpus = prepareOwnedCorpus([
    { id: 'one', text: 'Banana apple', label: 'food' },
    { id: 'two', text: 'Apple pear', label: 'fruit' }
  ]);
  assert.equal(corpus.status, 'ok');
  assert.deepEqual(corpus.vocabulary, ['apple', 'banana', 'pear']);
  assert.equal(corpus.stats.records, 2);
  assert.equal(prepareOwnedCorpus([{ id: 'same', text: 'one' }, { id: 'same', text: 'two' }]).status, 'rejected');
  assert.equal(prepareOwnedCorpus([{ text: '' }]).status, 'rejected');
});

test('vocabulary package has a deterministic checksum', () => {
  const corpus = prepareOwnedCorpus([{ text: 'zeta alpha' }]);
  const first = buildOwnedVocabulary(corpus);
  const second = buildOwnedVocabulary(corpus);
  assert.deepEqual(first, second);
  assert.equal(first.checksum.length, 64);
  assert.equal(getOwnedTokenizerStatus().generationEnabled, false);
});
