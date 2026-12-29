import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const WIDTH = 320;
const HEIGHT = 180;
const PATTERNS = Object.freeze(['fixed', 'moving', 'intermittent', 'negative', 'scene_cut']);

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function splitSequences(count, seed) {
  const order = Array.from({ length: count }, (_, index) => index);
  const random = seededRandom(seed ^ 0x6d2b79f5);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const trainEnd = Math.max(1, Math.floor(count * 0.6));
  const validationEnd = Math.max(trainEnd + 1, Math.floor(count * 0.8));
  const result = new Map();
  order.forEach((index, position) => {
    result.set(index, position < trainEnd ? 'train' : position < validationEnd ? 'validation' : 'test');
  });
  return result;
}

function frameBackground(sequenceIndex, frameIndex, pattern, seed) {
  const sceneIndex = pattern === 'scene_cut' && frameIndex >= 4 ? 1 : 0;
  const random = seededRandom((seed + sequenceIndex * 7919 + sceneIndex * 104729) >>> 0);
  const base = 72 + Math.floor(random() * 95);
  const accent = 35 + Math.floor(random() * 90);
  const shapes = Array.from({ length: 10 }, (_, index) => {
    const x = Math.floor(random() * WIDTH);
    const y = Math.floor(random() * HEIGHT);
    const radius = 5 + Math.floor(random() * 30);
    const opacity = (0.12 + random() * 0.35).toFixed(2);
    return `<circle cx="${x}" cy="${y}" r="${radius}" fill="rgb(${accent},${base},${255 - accent})" opacity="${opacity}"/>`;
  }).join('');
  return { sceneIndex, svg: `<rect width="100%" height="100%" fill="rgb(${base},${base + 7},${base + 14})"/>${shapes}` };
}

function overlayAt(pattern, frameIndex, frameCount) {
  if (pattern === 'negative') return null;
  if (pattern === 'intermittent' && frameIndex % 4 >= 2) return null;
  if (pattern === 'moving') {
    const progress = frameIndex / Math.max(1, frameCount - 1);
    return { x: 26 + Math.round(progress * 188), y: 32 + Math.round(Math.sin(progress * Math.PI * 2) * 22) };
  }
  return { x: 218, y: 132 };
}

function overlaySvg({ x, y }) {
  return `<g transform="translate(${x} ${y})" opacity=".78"><circle cx="0" cy="0" r="13" fill="white"/><circle cx="0" cy="0" r="8" fill="#303030"/><path d="M-17 0 H17 M0 -17 V17" stroke="white" stroke-width="3"/><rect x="23" y="-8" width="38" height="4" fill="white"/><rect x="23" y="-1" width="29" height="4" fill="white"/><rect x="23" y="6" width="34" height="4" fill="white"/></g>`;
}

function maskSvg(position) {
  const content = position
    ? `<g transform="translate(${position.x} ${position.y})" fill="white" stroke="white" stroke-width="3"><circle cx="0" cy="0" r="13"/><path d="M-17 0 H17 M0 -17 V17"/><rect x="23" y="-8" width="38" height="4"/><rect x="23" y="-1" width="29" height="4"/><rect x="23" y="6" width="34" height="4"/></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="black"/>${content}</svg>\n`;
}

function imageSvg(background, position) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${background}${position ? overlaySvg(position) : ''}</svg>\n`;
}

export function generateSyntheticWatermarkSequence({ index, seed = 20261229, frameCount = 8, pattern } = {}) {
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('index doit être un entier positif ou nul.');
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('seed doit être un entier non signé sur 32 bits.');
  if (!Number.isSafeInteger(frameCount) || frameCount < 4 || frameCount > 48) throw new RangeError('frameCount doit être compris entre 4 et 48.');
  const selectedPattern = pattern ?? PATTERNS[index % PATTERNS.length];
  if (!PATTERNS.includes(selectedPattern)) throw new TypeError('pattern inconnu.');
  const frames = Array.from({ length: frameCount }, (_, frameIndex) => {
    const background = frameBackground(index, frameIndex, selectedPattern, seed);
    const position = overlayAt(selectedPattern, frameIndex, frameCount);
    return Object.freeze({
      frameIndex,
      imageSvg: imageSvg(background.svg, position),
      maskSvg: maskSvg(position),
      metadata: Object.freeze({
        frameIndex,
        width: WIDTH,
        height: HEIGHT,
        pattern: selectedPattern,
        sceneIndex: background.sceneIndex,
        overlayPresent: Boolean(position),
        overlayX: position?.x ?? null,
        overlayY: position?.y ?? null,
        source: 'baye_generated_synthetic_sequence',
        externalAssets: false,
        realMedia: false,
      }),
    });
  });
  return Object.freeze({
    id: `sequence-${String(index).padStart(5, '0')}`,
    index,
    seed,
    frameCount,
    pattern: selectedPattern,
    frames: Object.freeze(frames),
    metadata: Object.freeze({
      source: 'baye_generated_synthetic_sequence',
      intendedUse: 'temporal_detector_and_tracking_tests_only',
      splitUnit: 'whole_sequence',
      limitations: [
        'Synthetic SVG frames only; no real-video distribution coverage.',
        'Masks describe only the generated geometric overlay.',
        'No detector training, model weights, accuracy claim, or real-video proof is included.',
        'Do not authorize automatic removal from this dataset alone.',
      ],
    }),
  });
}

export function generateSyntheticWatermarkSequences({ count = 25, seed = 20261229, frameCount = 8 } = {}) {
  if (!Number.isSafeInteger(count) || count < 5 || count > 1000) throw new RangeError('count doit être compris entre 5 et 1000.');
  const splits = splitSequences(count, seed);
  return Object.freeze(Array.from({ length: count }, (_, index) => Object.freeze({
    ...generateSyntheticWatermarkSequence({ index, seed, frameCount }),
    split: splits.get(index),
  })));
}

export async function writeSyntheticWatermarkSequences({ outputDir, count = 25, seed = 20261229, frameCount = 8 } = {}) {
  if (typeof outputDir !== 'string' || outputDir.trim().length === 0) throw new TypeError('outputDir est obligatoire.');
  const sequences = generateSyntheticWatermarkSequences({ count, seed, frameCount });
  for (const sequence of sequences) {
    const directory = join(outputDir, sequence.split, sequence.id);
    await mkdir(directory, { recursive: true });
    for (const frame of sequence.frames) {
      const prefix = `frame-${String(frame.frameIndex).padStart(3, '0')}`;
      await writeFile(join(directory, `${prefix}.image.svg`), frame.imageSvg, 'utf8');
      await writeFile(join(directory, `${prefix}.mask.svg`), frame.maskSvg, 'utf8');
      await writeFile(join(directory, `${prefix}.json`), `${JSON.stringify(frame.metadata, null, 2)}\n`, 'utf8');
    }
    await writeFile(join(directory, 'sequence.json'), `${JSON.stringify({
      id: sequence.id, index: sequence.index, seed: sequence.seed,
      frameCount: sequence.frameCount, pattern: sequence.pattern,
      split: sequence.split, metadata: sequence.metadata,
    }, null, 2)}\n`, 'utf8');
  }
  const manifest = {
    schemaVersion: 1,
    generator: 'BAYE synthetic temporal watermark sequences v1',
    seed, sequenceCount: sequences.length, frameCountPerSequence: frameCount,
    totalFrames: sequences.length * frameCount,
    splits: Object.fromEntries(['train', 'validation', 'test'].map(split => [
      split, sequences.filter(sequence => sequence.split === split).length,
    ])),
    patterns: Object.fromEntries(PATTERNS.map(pattern => [
      pattern, sequences.filter(sequence => sequence.pattern === pattern).length,
    ])),
    splitUnit: 'whole_sequence',
    limitations: [
      'Synthetic SVG frames only; not representative of real-world video distribution.',
      'Sequence-level splits prevent frames from one sequence crossing splits.',
      'Masks cover generated geometric overlays only.',
      'No trained detector, model weights, benchmark score, or real-video performance is provided.',
      'Do not use this dataset alone to authorize automatic removal.',
    ],
  };
  await writeFile(join(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return Object.freeze(manifest);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const outputDir = process.argv[2];
    const count = process.argv[3] === undefined ? 25 : Number(process.argv[3]);
    const frameCount = process.argv[4] === undefined ? 8 : Number(process.argv[4]);
    const manifest = await writeSyntheticWatermarkSequences({ outputDir, count, frameCount });
    process.stdout.write(`Séquences BAYE générées : ${manifest.sequenceCount} / ${manifest.totalFrames} images.\\n`);
    process.stdout.write(`Séparation par séquence : train=${manifest.splits.train}, validation=${manifest.splits.validation}, test=${manifest.splits.test}.\\n`);
  } catch (error) {
    process.stderr.write(`Échec de génération des séquences : ${error.message}\\n`);
    process.exitCode = 1;
  }
}
