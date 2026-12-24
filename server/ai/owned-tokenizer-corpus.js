// G77: bounded deterministic tokenizer and corpus preparation.
// This prepares text for experiments; it does not train or generate language.
import crypto from 'node:crypto';

const MAX_ITEMS = 1000;
const MAX_TEXT = 10000;
const MAX_TOTAL_CHARS = 2_000_000;
const MAX_TOKENS = 2000;
const MAX_VOCAB = 50000;
const TOKEN_PATTERN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu;

export function tokenizeOwnedText(text, options = {}) {
  if (typeof text !== 'string' || text.length > MAX_TEXT) {
    return { status: 'rejected', error: 'Text must be a string of at most 10,000 characters.' };
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return { status: 'rejected', error: 'Tokenizer options must be an object.' };
  }
  const normalized = text.normalize('NFKC').toLowerCase();
  const tokens = normalized.match(TOKEN_PATTERN) || [];
  let filtered = tokens;
  if (options.stopWords !== undefined) {
    const stopWords = options.stopWords;
    if (!(stopWords instanceof Set) || stopWords.size > 1000) {
      return { status: 'rejected', error: 'stopWords must be a Set with at most 1,000 entries.' };
    }
    for (const word of stopWords) {
      if (typeof word !== 'string' || word.length > 64) {
        return { status: 'rejected', error: 'Invalid stop word.' };
      }
    }
    filtered = tokens.filter(token => !stopWords.has(token));
  }
  return { status: 'ok', tokens: filtered.slice(0, MAX_TOKENS) };
}

export function prepareOwnedCorpus(input, options = {}) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_ITEMS) {
    return { status: 'rejected', error: 'Corpus must contain 1–1,000 records.' };
  }
  const records = [];
  const ids = new Set();
  let totalChars = 0;
  for (let index = 0; index < input.length; index += 1) {
    const item = input[index];
    if (
      !item || typeof item !== 'object' || Array.isArray(item) ||
      typeof item.text !== 'string' || !item.text.trim() || item.text.length > MAX_TEXT ||
      (item.label !== undefined && (typeof item.label !== 'string' || item.label.length > 80)) ||
      (item.id !== undefined && (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 128))
    ) return { status: 'rejected', error: 'Invalid corpus record at index ' + index + '.' };

    const id = item.id === undefined ? String(index) : item.id.trim();
    if (ids.has(id)) return { status: 'rejected', error: 'Duplicate corpus record id.' };
    ids.add(id);
    totalChars += item.text.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      return { status: 'rejected', error: 'Corpus exceeds the 2,000,000 character total limit.' };
    }
    const tokenized = tokenizeOwnedText(item.text, options);
    if (tokenized.status !== 'ok') return tokenized;
    records.push({
      id,
      label: item.label === undefined ? null : item.label.trim(),
      text: item.text.normalize('NFKC').trim(),
      tokens: tokenized.tokens
    });
  }

  const vocabulary = [...new Set(records.flatMap(record => record.tokens))].sort();
  if (vocabulary.length === 0 || vocabulary.length > MAX_VOCAB) {
    return { status: 'rejected', error: 'Vocabulary is empty or exceeds 50,000 tokens.' };
  }
  return {
    status: 'ok',
    records,
    vocabulary,
    stats: {
      records: records.length,
      characters: totalChars,
      tokenCount: records.reduce((count, record) => count + record.tokens.length, 0),
      vocabularySize: vocabulary.length
    },
    version: 'g77-0.1.0'
  };
}

export function buildOwnedVocabulary(corpus) {
  if (!corpus || corpus.status !== 'ok' || !Array.isArray(corpus.vocabulary)) {
    return { status: 'rejected', error: 'Valid prepared corpus required.' };
  }
  if (corpus.vocabulary.length < 1 || corpus.vocabulary.length > MAX_VOCAB) {
    return { status: 'rejected', error: 'Vocabulary is empty or exceeds 50,000 tokens.' };
  }
  const vocabulary = [...new Set(corpus.vocabulary)];
  if (vocabulary.length !== corpus.vocabulary.length || vocabulary.some(token => typeof token !== 'string')) {
    return { status: 'rejected', error: 'Vocabulary must contain unique text tokens.' };
  }
  vocabulary.sort();
  const payload = { version: 'g77-0.1.0', vocabulary };
  const checksum = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return { status: 'ok', ...payload, checksum };
}

export function getOwnedTokenizerStatus() {
  return {
    name: 'BAYE Owned Tokenizer and Corpus Preparation',
    version: 'g77-0.1.0',
    state: 'experimental',
    deterministic: true,
    unicodeNormalization: 'NFKC',
    generationEnabled: false,
    limits: { records: MAX_ITEMS, textCharsPerRecord: MAX_TEXT, totalChars: MAX_TOTAL_CHARS, tokensPerRecord: MAX_TOKENS, vocabulary: MAX_VOCAB }
  };
}
