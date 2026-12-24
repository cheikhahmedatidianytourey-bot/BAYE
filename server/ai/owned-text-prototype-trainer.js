// G77: bounded CPU text-classification baseline.
// This is NOT a language model and cannot generate free-form responses.
import { tokenizeOwnedText } from './owned-tokenizer-corpus.js';

const MAX_SAMPLES = 600;
const MAX_TEXT = 2000;
const MAX_LABELS = 8;
const MAX_VOCAB = 12000;
const MAX_TOKENS_PER_SAMPLE = 300;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateSplit(split, name) {
  if (!Array.isArray(split) || split.length < 1 || split.length > MAX_SAMPLES) {
    return { error: name + ' split must contain 1–600 samples.' };
  }
  const clean = [];
  for (const [index, item] of split.entries()) {
    if (
      !isPlainObject(item) || typeof item.text !== 'string' ||
      !item.text.trim() || item.text.length > MAX_TEXT ||
      typeof item.label !== 'string' || !item.label.trim() || item.label.length > 80
    ) return { error: name + ' sample ' + index + ' is invalid or exceeds limits.' };
    clean.push({ text: item.text.trim(), label: item.label.trim() });
  }
  return { clean };
}

function tokensFor(text) {
  const result = tokenizeOwnedText(text);
  return result.status === 'ok' ? result.tokens.slice(0, MAX_TOKENS_PER_SAMPLE) : [];
}

export function validateOwnedTextModelArtifact(model) {
  if (
    !isPlainObject(model) || model.algorithm !== 'multinomial-naive-bayes' ||
    !Array.isArray(model.labels) || model.labels.length < 2 || model.labels.length > MAX_LABELS ||
    !Array.isArray(model.vocabulary) || model.vocabulary.length < 1 || model.vocabulary.length > MAX_VOCAB ||
    !isPlainObject(model.counts) || !isPlainObject(model.totals) || !isPlainObject(model.documents) ||
    !Number.isSafeInteger(model.trainedOn) || model.trainedOn < 2 || model.trainedOn > MAX_SAMPLES
  ) return false;

  const labels = model.labels;
  if (
    labels.some(label => typeof label !== 'string' || !label.trim() || label.length > 80) ||
    new Set(labels).size !== labels.length ||
    model.vocabulary.some(token => typeof token !== 'string' || !token || token.length > 64) ||
    new Set(model.vocabulary).size !== model.vocabulary.length
  ) return false;

  const vocabulary = new Set(model.vocabulary);
  let documentTotal = 0;
  for (const label of labels) {
    const labelCounts = model.counts[label];
    const total = model.totals[label];
    const documents = model.documents[label];
    if (!isPlainObject(labelCounts) || !Number.isSafeInteger(total) || total < 0 ||
        !Number.isSafeInteger(documents) || documents < 1) return false;
    let observedTotal = 0;
    for (const [token, count] of Object.entries(labelCounts)) {
      if (!vocabulary.has(token) || !Number.isSafeInteger(count) || count < 1 || count > 100000000) return false;
      observedTotal += count;
      if (!Number.isSafeInteger(observedTotal)) return false;
    }
    if (observedTotal !== total) return false;
    documentTotal += documents;
  }
  return documentTotal === model.trainedOn;
}

export function trainOwnedTextPrototype(input) {
  if (!isPlainObject(input)) return { status: 'rejected', error: 'Training request object required.' };
  const train = validateSplit(input.train, 'train');
  const test = validateSplit(input.test, 'test');
  if (train.error || test.error) return { status: 'rejected', error: train.error || test.error };

  const labels = [...new Set(train.clean.map(item => item.label))].sort();
  if (labels.length < 2 || labels.length > MAX_LABELS) {
    return { status: 'rejected', error: 'Training split must contain 2–8 distinct labels.' };
  }
  if (test.clean.some(item => !labels.includes(item.label))) {
    return { status: 'rejected', error: 'Test split contains a label not seen in training.' };
  }

  const vocabulary = new Set();
  const documentCounts = new Map(labels.map(label => [label, 0]));
  const tokenCounts = new Map(labels.map(label => [label, new Map()]));
  const totalTokens = new Map(labels.map(label => [label, 0]));
  for (const item of train.clean) {
    documentCounts.set(item.label, documentCounts.get(item.label) + 1);
    for (const token of tokensFor(item.text)) {
      vocabulary.add(token);
      const counts = tokenCounts.get(item.label);
      counts.set(token, (counts.get(token) || 0) + 1);
      totalTokens.set(item.label, totalTokens.get(item.label) + 1);
    }
  }
  if (vocabulary.size === 0 || vocabulary.size > MAX_VOCAB) {
    return { status: 'rejected', error: 'Vocabulary is empty or exceeds prototype limit.' };
  }

  const sortedVocabulary = [...vocabulary].sort();
  const prior = labels.map(label => Math.log(documentCounts.get(label) / train.clean.length));
  function predictLabel(text) {
    const tokens = tokensFor(text);
    const scores = labels.map((label, index) => {
      let score = prior[index];
      const counts = tokenCounts.get(label);
      const denominator = totalTokens.get(label) + vocabulary.size;
      for (const token of tokens) score += Math.log((counts.get(token) || 0) + 1) - Math.log(denominator);
      return score;
    });
    let best = 0;
    for (let index = 1; index < scores.length; index += 1) if (scores[index] > scores[best]) best = index;
    return labels[best];
  }

  const confusion = Object.create(null);
  for (const expected of labels) {
    confusion[expected] = Object.create(null);
    for (const predicted of labels) confusion[expected][predicted] = 0;
  }
  let correct = 0;
  const predictions = test.clean.map(item => {
    const predicted = predictLabel(item.text);
    confusion[item.label][predicted] += 1;
    const isCorrect = item.label === predicted;
    if (isCorrect) correct += 1;
    return { expected: item.label, predicted, correct: isCorrect };
  });

  const modelArtifact = {
    algorithm: 'multinomial-naive-bayes',
    version: 'g77-0.1.0',
    labels,
    vocabulary: sortedVocabulary,
    counts: Object.fromEntries(labels.map(label => [label, Object.fromEntries(tokenCounts.get(label))])),
    totals: Object.fromEntries(labels.map(label => [label, totalTokens.get(label)])),
    documents: Object.fromEntries(labels.map(label => [label, documentCounts.get(label)])),
    trainedOn: train.clean.length
  };

  return {
    status: 'trained',
    modelArtifact,
    prototype: 'BAYE-OWNED-TEXT-NB-0.1',
    algorithm: 'multinomial-naive-bayes',
    execution: 'bounded CPU synchronous classification',
    trainedOn: train.clean.length,
    testSamples: test.clean.length,
    labels,
    vocabularySize: vocabulary.size,
    metrics: { accuracy: correct / test.clean.length, correct, total: test.clean.length, confusion },
    predictions,
    limitations: [
      'Classification only; not a language model or generative AI.',
      'The model does not compose free-form answers.',
      'The benchmark is caller-supplied and needs independent review.',
      'No external provider, network access, or arbitrary code execution is used.'
    ]
  };
}

export function predictOwnedTextModel(model, text) {
  if (typeof text !== 'string' || text.length > MAX_TEXT || !validateOwnedTextModelArtifact(model)) {
    return { status: 'rejected', error: 'Invalid model or input; bounds or artifact validation failed.' };
  }
  const vocabulary = new Set(model.vocabulary);
  const tokens = tokensFor(text);
  const scores = model.labels.map(label => {
    let score = Math.log(model.documents[label] / model.trainedOn);
    const denominator = model.totals[label] + vocabulary.size;
    for (const token of tokens) score += Math.log((model.counts[label][token] || 0) + 1) - Math.log(denominator);
    return score;
  });
  let best = 0;
  for (let index = 1; index < scores.length; index += 1) if (scores[index] > scores[best]) best = index;
  return {
    status: 'predicted',
    label: model.labels[best],
    scores: Object.fromEntries(model.labels.map((label, index) => [label, scores[index]])),
    scope: 'classification_only_not_generation'
  };
}

export function getOwnedTextPrototypeStatus() {
  return {
    name: 'BAYE Owned Text Prototype',
    version: 'g77-0.1.0',
    state: 'experimental',
    algorithm: 'multinomial-naive-bayes',
    trainingEnabled: true,
    inferenceEnabled: true,
    persistenceEnabled: true,
    generationEnabled: false,
    externalProvider: false,
    limits: { samplesPerSplit: MAX_SAMPLES, textCharsPerSample: MAX_TEXT, labels: MAX_LABELS, vocabulary: MAX_VOCAB },
    scope: 'bounded CPU text classification only; not a language model'
  };
}
