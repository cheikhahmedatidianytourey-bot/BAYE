import { Buffer } from 'node:buffer';

export const MICRO_MODEL_FORMAT = 'baye-owned-micro-rnn-v1';
export const BYTE_VOCAB_SIZE = 256;
const MAX_HIDDEN_SIZE = 32;
const MAX_CORPUS_BYTES = 10_000;
const MAX_TRAINING_TOKENS = 20_000;

function assertInteger(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(name + ' must be an integer between ' + min + ' and ' + max);
  }
}

function seededRandom(seed) {
  let state = seed >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomWeight(random, scale) {
  return (random() * 2 - 1) * scale;
}

export function createMicroModel({ hiddenSize = 12, seed = 20261224 } = {}) {
  assertInteger(hiddenSize, 'hiddenSize', 4, MAX_HIDDEN_SIZE);
  assertInteger(seed, 'seed', 0, 0xffffffff);
  const random = seededRandom(seed);
  const scale = Math.sqrt(1 / hiddenSize);
  const inputWeights = new Float64Array(BYTE_VOCAB_SIZE * hiddenSize);
  const recurrentWeights = new Float64Array(hiddenSize * hiddenSize);
  const outputWeights = new Float64Array(hiddenSize * BYTE_VOCAB_SIZE);

  for (let i = 0; i < inputWeights.length; i += 1) inputWeights[i] = randomWeight(random, scale);
  for (let i = 0; i < recurrentWeights.length; i += 1) recurrentWeights[i] = randomWeight(random, scale);
  for (let i = 0; i < outputWeights.length; i += 1) outputWeights[i] = randomWeight(random, scale);

  return {
    format: MICRO_MODEL_FORMAT,
    architecture: 'byte-level-vanilla-rnn',
    vocabSize: BYTE_VOCAB_SIZE,
    hiddenSize,
    seed,
    inputWeights,
    recurrentWeights,
    hiddenBias: new Float64Array(hiddenSize),
    outputWeights,
    outputBias: new Float64Array(BYTE_VOCAB_SIZE),
  };
}

export function validateMicroModel(model) {
  if (!model || typeof model !== 'object' || model.format !== MICRO_MODEL_FORMAT) {
    throw new TypeError('Unsupported or invalid micro-model format');
  }
  if (model.architecture !== 'byte-level-vanilla-rnn' || model.vocabSize !== BYTE_VOCAB_SIZE) {
    throw new TypeError('Unsupported micro-model architecture or vocabulary');
  }
  assertInteger(model.hiddenSize, 'hiddenSize', 4, MAX_HIDDEN_SIZE);
  assertInteger(model.seed, 'seed', 0, 0xffffffff);
  const h = model.hiddenSize;
  const expected = {
    inputWeights: BYTE_VOCAB_SIZE * h,
    recurrentWeights: h * h,
    hiddenBias: h,
    outputWeights: h * BYTE_VOCAB_SIZE,
    outputBias: BYTE_VOCAB_SIZE,
  };
  for (const [key, length] of Object.entries(expected)) {
    const values = model[key];
    if (!(values instanceof Float64Array) || values.length !== length) {
      throw new TypeError('Invalid ' + key + ' tensor shape');
    }
    for (const value of values) {
      if (!Number.isFinite(value) || Math.abs(value) > 1_000_000) {
        throw new TypeError('Invalid numeric value in ' + key);
      }
    }
  }
  return model;
}

function softmax(logits) {
  let max = -Infinity;
  for (const value of logits) if (value > max) max = value;
  const probabilities = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const value = Math.exp(logits[i] - max);
    probabilities[i] = value;
    sum += value;
  }
  if (!Number.isFinite(sum) || sum <= 0) throw new Error('Numerically unstable softmax');
  for (let i = 0; i < probabilities.length; i += 1) probabilities[i] /= sum;
  return probabilities;
}

function forwardStep(model, inputByte, previousHidden) {
  const hSize = model.hiddenSize;
  const hidden = new Float64Array(hSize);
  const inputOffset = inputByte * hSize;
  for (let i = 0; i < hSize; i += 1) {
    let activation = model.hiddenBias[i] + model.inputWeights[inputOffset + i];
    const rowOffset = i * hSize;
    for (let j = 0; j < hSize; j += 1) activation += model.recurrentWeights[rowOffset + j] * previousHidden[j];
    hidden[i] = Math.tanh(activation);
  }
  const logits = new Float64Array(BYTE_VOCAB_SIZE);
  for (let token = 0; token < BYTE_VOCAB_SIZE; token += 1) {
    let value = model.outputBias[token];
    for (let i = 0; i < hSize; i += 1) value += model.outputWeights[i * BYTE_VOCAB_SIZE + token] * hidden[i];
    logits[token] = value;
  }
  return { hidden, probabilities: softmax(logits) };
}

function evaluateBytes(model, bytes, sequenceLength) {
  let totalLoss = 0;
  let tokens = 0;
  for (let start = 0; start < bytes.length - 1; start += sequenceLength) {
    const end = Math.min(start + sequenceLength + 1, bytes.length);
    let previousHidden = new Float64Array(model.hiddenSize);
    for (let position = start; position < end - 1; position += 1) {
      const step = forwardStep(model, bytes[position], previousHidden);
      totalLoss -= Math.log(Math.max(step.probabilities[bytes[position + 1]], 1e-12));
      previousHidden = step.hidden;
      tokens += 1;
    }
  }
  return tokens === 0 ? 0 : totalLoss / tokens;
}

export function evaluateMicroModel(model, text, { sequenceLength = 32 } = {}) {
  validateMicroModel(model);
  if (typeof text !== 'string') throw new TypeError('Evaluation corpus must be a string');
  const corpusBytes = Buffer.byteLength(text, 'utf8');
  if (corpusBytes < 2 || corpusBytes > MAX_CORPUS_BYTES) {
    throw new RangeError('Evaluation corpus must contain 2 to ' + MAX_CORPUS_BYTES + ' UTF-8 bytes');
  }
  assertInteger(sequenceLength, 'sequenceLength', 2, 128);
  const bytes = Buffer.from(text, 'utf8');
  const meanCrossEntropyNatsPerByte = evaluateBytes(model, bytes, sequenceLength);
  return {
    meanCrossEntropyNatsPerByte,
    perplexityPerByte: Math.exp(meanCrossEntropyNatsPerByte),
    bytesEvaluated: bytes.length,
    nextByteTargets: bytes.length - 1,
    sequenceLength,
  };
}

function trainChunk(model, bytes, start, end, learningRate) {
  const hSize = model.hiddenSize;
  const steps = [];
  let previousHidden = new Float64Array(hSize);
  let loss = 0;

  for (let position = start; position < end - 1; position += 1) {
    const inputByte = bytes[position];
    const targetByte = bytes[position + 1];
    const previous = previousHidden;
    const output = forwardStep(model, inputByte, previous);
    loss -= Math.log(Math.max(output.probabilities[targetByte], 1e-12));
    steps.push({ inputByte, targetByte, previous, hidden: output.hidden, probabilities: output.probabilities });
    previousHidden = output.hidden;
  }

  const gradients = {
    inputWeights: new Float64Array(model.inputWeights.length),
    recurrentWeights: new Float64Array(model.recurrentWeights.length),
    hiddenBias: new Float64Array(model.hiddenBias.length),
    outputWeights: new Float64Array(model.outputWeights.length),
    outputBias: new Float64Array(model.outputBias.length),
  };
  let hiddenGradientNext = new Float64Array(hSize);

  for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
    const step = steps[stepIndex];
    const outputGradient = new Float64Array(BYTE_VOCAB_SIZE);
    for (let token = 0; token < BYTE_VOCAB_SIZE; token += 1) {
      const gradient = step.probabilities[token] - (token === step.targetByte ? 1 : 0);
      outputGradient[token] = gradient;
      gradients.outputBias[token] += gradient;
    }

    const hiddenGradient = new Float64Array(hSize);
    for (let i = 0; i < hSize; i += 1) {
      let gradient = hiddenGradientNext[i];
      const outputOffset = i * BYTE_VOCAB_SIZE;
      for (let token = 0; token < BYTE_VOCAB_SIZE; token += 1) {
        const outputIndex = outputOffset + token;
        gradients.outputWeights[outputIndex] += step.hidden[i] * outputGradient[token];
        gradient += model.outputWeights[outputIndex] * outputGradient[token];
      }
      hiddenGradient[i] = gradient * (1 - step.hidden[i] * step.hidden[i]);
      gradients.hiddenBias[i] += hiddenGradient[i];
      gradients.inputWeights[step.inputByte * hSize + i] += hiddenGradient[i];
    }

    const previousGradient = new Float64Array(hSize);
    for (let i = 0; i < hSize; i += 1) {
      const rowOffset = i * hSize;
      for (let j = 0; j < hSize; j += 1) {
        gradients.recurrentWeights[rowOffset + j] += hiddenGradient[i] * step.previous[j];
        previousGradient[j] += model.recurrentWeights[rowOffset + j] * hiddenGradient[i];
      }
    }
    hiddenGradientNext = previousGradient;
  }

  const denominator = Math.max(1, steps.length);
  const allGradients = Object.values(gradients);
  let squaredNorm = 0;
  for (const gradientArray of allGradients) {
    for (let i = 0; i < gradientArray.length; i += 1) {
      gradientArray[i] /= denominator;
      squaredNorm += gradientArray[i] * gradientArray[i];
    }
  }
  const norm = Math.sqrt(squaredNorm);
  const clipScale = norm > 1 ? 1 / norm : 1;
  for (const key of Object.keys(gradients)) {
    const weights = model[key];
    const gradient = gradients[key];
    for (let i = 0; i < weights.length; i += 1) {
      weights[i] -= learningRate * gradient[i] * clipScale;
      if (!Number.isFinite(weights[i])) throw new Error('Training diverged: non-finite model parameter');
    }
  }
  return { loss: loss / denominator, tokens: steps.length };
}

export function trainMicroModel(model, text, {
  epochs = 20,
  learningRate = 0.08,
  sequenceLength = 32,
} = {}) {
  validateMicroModel(model);
  if (typeof text !== 'string') throw new TypeError('Training corpus must be a string');
  const corpusBytes = Buffer.byteLength(text, 'utf8');
  if (corpusBytes < 2 || corpusBytes > MAX_CORPUS_BYTES) {
    throw new RangeError('Training corpus must contain 2 to ' + MAX_CORPUS_BYTES + ' UTF-8 bytes');
  }
  assertInteger(epochs, 'epochs', 1, 100);
  if ((corpusBytes - 1) * epochs > MAX_TRAINING_TOKENS) {
    throw new RangeError('Training run exceeds the ' + MAX_TRAINING_TOKENS + ' token-update budget');
  }
  const bytes = Buffer.from(text, 'utf8');
  assertInteger(sequenceLength, 'sequenceLength', 2, 128);
  if (!Number.isFinite(learningRate) || learningRate < 0.0001 || learningRate > 0.5) {
    throw new RangeError('learningRate must be between 0.0001 and 0.5');
  }

  const initialLoss = evaluateBytes(model, bytes, sequenceLength);
  let tokensProcessed = 0;
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    for (let start = 0; start < bytes.length - 1; start += sequenceLength) {
      const end = Math.min(start + sequenceLength + 1, bytes.length);
      const result = trainChunk(model, bytes, start, end, learningRate);
      tokensProcessed += result.tokens;
    }
  }
  const finalLoss = evaluateBytes(model, bytes, sequenceLength);
  return {
    initialLoss,
    finalLoss,
    tokensProcessed,
    corpusBytes: bytes.length,
    epochs,
    sequenceLength,
    learningRate,
  };
}

export function generateMicroText(model, {
  prompt = '',
  maxNewBytes = 64,
  temperature = 0.8,
  seed = 17,
} = {}) {
  validateMicroModel(model);
  if (typeof prompt !== 'string') throw new TypeError('prompt must be a string');
  assertInteger(maxNewBytes, 'maxNewBytes', 1, 256);
  assertInteger(seed, 'seed', 0, 0xffffffff);
  if (!Number.isFinite(temperature) || temperature < 0.1 || temperature > 2) {
    throw new RangeError('temperature must be between 0.1 and 2');
  }
  const promptBytes = Buffer.from(prompt, 'utf8');
  if (promptBytes.length > 1024) throw new RangeError('prompt is limited to 1024 UTF-8 bytes');
  const random = seededRandom(seed);
  let hidden = new Float64Array(model.hiddenSize);
  let nextByte = 32;
  for (const byte of promptBytes) {
    const step = forwardStep(model, byte, hidden);
    hidden = step.hidden;
    nextByte = samplePrintable(step.probabilities, temperature, random);
  }
  if (promptBytes.length === 0) {
    const step = forwardStep(model, nextByte, hidden);
    hidden = step.hidden;
    nextByte = samplePrintable(step.probabilities, temperature, random);
  }
  const generated = [];
  for (let index = 0; index < maxNewBytes; index += 1) {
    generated.push(nextByte);
    const step = forwardStep(model, nextByte, hidden);
    hidden = step.hidden;
    nextByte = samplePrintable(step.probabilities, temperature, random);
  }
  return Buffer.concat([promptBytes, Buffer.from(generated)]).toString('utf8');
}

function samplePrintable(probabilities, temperature, random) {
  // The first prototype emits printable ASCII only; Unicode tokenization is deferred.
  const minToken = 32;
  const maxToken = 126;
  let best = minToken;
  let sum = 0;
  const adjusted = new Float64Array(maxToken - minToken + 1);
  for (let token = minToken; token <= maxToken; token += 1) {
    const value = Math.pow(Math.max(probabilities[token], 1e-12), 1 / temperature);
    adjusted[token - minToken] = value;
    sum += value;
    if (probabilities[token] > probabilities[best]) best = token;
  }
  if (temperature <= 0.100001) return best;
  let threshold = random() * sum;
  for (let index = 0; index < adjusted.length; index += 1) {
    threshold -= adjusted[index];
    if (threshold <= 0) return index + minToken;
  }
  return maxToken;
}
