import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const WIDTH = 320;
const HEIGHT = 180;
const SPLITS = Object.freeze([
  { name: 'train', fraction: 0.6 },
  { name: 'validation', fraction: 0.2 },
  { name: 'test', fraction: 0.2 },
]);

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function backgroundSvg(random, index) {
  const base = Math.floor(random() * 100) + 70;
  const shapes = Array.from({ length: 9 }, (_, shapeIndex) => {
    const x = Math.floor(random() * WIDTH);
    const y = Math.floor(random() * HEIGHT);
    const radius = Math.floor(random() * 34) + 8;
    const shade = Math.max(0, Math.min(255, base + Math.floor(random() * 100) - 50));
    const opacity = (0.18 + random() * 0.48).toFixed(2);
    return `<circle cx="${x}" cy="${y}" r="${radius}" fill="rgb(${shade},${shade},${shade})" opacity="${opacity}"/>`;
  }).join('');
  const lines = Array.from({ length: 7 }, (_, lineIndex) => {
    const y = Math.floor(random() * HEIGHT);
    const x2 = Math.floor(random() * WIDTH);
    return `<path d="M0 ${y} L${x2} ${(y + index * 7 + 31) % HEIGHT}" stroke="#202a36" stroke-width="${1 + (lineIndex % 3)}" opacity=".35"/>`;
  }).join('');
  return `<rect width="${WIDTH}" height="${HEIGHT}" fill="rgb(${base},${base + 8},${base + 16})"/>${shapes}${lines}`;
}

function overlayGeometry(sampleIndex, random) {
  const x = 18 + Math.floor(random() * 210);
  const y = 24 + Math.floor(random() * 105);
  const scale = 0.75 + random() * 0.8;
  const label = `SYNTH-${String(sampleIndex).padStart(4, '0')}`;
  return {
    label,
    x,
    y,
    transform: `translate(${x} ${y}) scale(${scale.toFixed(3)})`,
    // Repeated geometric emblem and block-like bars avoid external assets or fonts.
    mark: '<circle cx="0" cy="0" r="13" fill="white"/><circle cx="0" cy="0" r="8" fill="#303030"/><path d="M-17 0 H17 M0 -17 V17" stroke="white" stroke-width="3"/>',
    bars: '<rect x="23" y="-8" width="38" height="4" fill="white"/><rect x="23" y="-1" width="29" height="4" fill="white"/><rect x="23" y="6" width="34" height="4" fill="white"/>',
  };
}

function svgDocument(content) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${content}</svg>\n`;
}

export function generateSyntheticWatermarkSample({ index, seed = 20261229, negative = false }) {
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new RangeError('index doit être un entier positif ou nul.');
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('seed doit être un entier non signé sur 32 bits.');
  }
  if (typeof negative !== 'boolean') {
    throw new TypeError('negative doit être un booléen.');
  }

  const random = seededRandom((seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0);
  const background = backgroundSvg(random, index);
  const hasOverlay = !negative;
  const geometry = hasOverlay ? overlayGeometry(index, random) : null;
  const overlay = geometry
    ? `<g transform="${geometry.transform}" opacity=".76">${geometry.mark}${geometry.bars}</g>`
    : '';
  const maskMark = '<circle cx="0" cy="0" r="13" fill="white"/><path d="M-17 0 H17 M0 -17 V17" stroke="white" stroke-width="3"/>';
  const mask = geometry
    ? `<g transform="${geometry.transform}" fill="white" stroke="white" stroke-width="3">${maskMark}${geometry.bars}</g>`
    : '<rect width="100%" height="100%" fill="black"/>';
  const imageSvg = svgDocument(`${background}${overlay}`);
  const maskSvg = svgDocument(`<rect width="100%" height="100%" fill="black"/>${mask}`);
  return Object.freeze({
    id: `synthetic-${String(index).padStart(6, '0')}`,
    imageSvg,
    maskSvg,
    metadata: Object.freeze({
      index,
      seed,
      width: WIDTH,
      height: HEIGHT,
      split: null,
      label: hasOverlay ? 'visible_overlay' : 'no_overlay',
      overlayType: hasOverlay ? 'synthetic_geometric_stamp' : null,
      overlayLabel: geometry?.label ?? null,
      source: 'baye_generated_synthetic',
      externalAssets: false,
      realMedia: false,
      intendedUse: 'detector_training_and_pipeline_tests_only',
    }),
  });
}

export function generateSyntheticWatermarkDataset({ count = 100, seed = 20261229 } = {}) {
  if (!Number.isSafeInteger(count) || count < 5 || count > 10000) {
    throw new RangeError('count doit être compris entre 5 et 10000.');
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('seed doit être un entier non signé sur 32 bits.');
  }

  const random = seededRandom(seed ^ 0xa5a5a5a5);
  const indices = Array.from({ length: count }, (_, index) => index);
  for (let index = indices.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [indices[index], indices[swapIndex]] = [indices[swapIndex], indices[index]];
  }

  const trainEnd = Math.max(1, Math.floor(count * SPLITS[0].fraction));
  const validationEnd = Math.max(trainEnd + 1, Math.floor(count * (SPLITS[0].fraction + SPLITS[1].fraction)));
  const splitByIndex = new Map();
  indices.forEach((sampleIndex, position) => {
    splitByIndex.set(sampleIndex, position < trainEnd
      ? 'train'
      : position < validationEnd ? 'validation' : 'test');
  });

  return Object.freeze(Array.from({ length: count }, (_, index) => {
    const sample = generateSyntheticWatermarkSample({
      index,
      seed,
      negative: index % 5 === 4,
    });
    return Object.freeze({
      ...sample,
      metadata: Object.freeze({ ...sample.metadata, split: splitByIndex.get(index) }),
    });
  }));
}

export async function writeSyntheticWatermarkDataset({ outputDir, count = 100, seed = 20261229 } = {}) {
  if (typeof outputDir !== 'string' || outputDir.trim().length === 0) {
    throw new TypeError('outputDir est obligatoire.');
  }
  const samples = generateSyntheticWatermarkDataset({ count, seed });
  for (const sample of samples) {
    const directory = join(outputDir, sample.metadata.split);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${sample.id}.image.svg`), sample.imageSvg, 'utf8');
    await writeFile(join(directory, `${sample.id}.mask.svg`), sample.maskSvg, 'utf8');
    await writeFile(join(directory, `${sample.id}.json`), `${JSON.stringify(sample.metadata, null, 2)}\n`, 'utf8');
  }
  const manifest = {
    schemaVersion: 1,
    generator: 'BAYE synthetic watermark dataset v1',
    seed,
    count: samples.length,
    dimensions: { width: WIDTH, height: HEIGHT },
    splits: Object.fromEntries(SPLITS.map(({ name }) => [
      name, samples.filter(sample => sample.metadata.split === name).length,
    ])),
    labels: {
      visible_overlay: samples.filter(sample => sample.metadata.label === 'visible_overlay').length,
      no_overlay: samples.filter(sample => sample.metadata.label === 'no_overlay').length,
    },
    limitations: [
      'Synthetic vector samples only; not representative of real-world video distribution.',
      'SVG masks are ground truth for generated geometry only.',
      'No trained detector, model weights, benchmark score, or real-video performance is provided.',
      'Do not use this dataset alone to authorize automatic removal.',
    ],
  };
  await writeFile(join(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return Object.freeze(manifest);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const outputDir = process.argv[2];
  const count = process.argv[3] === undefined ? 100 : Number(process.argv[3]);
  try {
    const manifest = await writeSyntheticWatermarkDataset({ outputDir, count });
    process.stdout.write(`Dataset BAYE généré : ${manifest.count} échantillons.\n`);
    process.stdout.write(`Répartition : train=${manifest.splits.train}, validation=${manifest.splits.validation}, test=${manifest.splits.test}.\n`);
    process.stdout.write(`Manifeste : ${join(outputDir, 'manifest.json')}\n`);
  } catch (error) {
    process.stderr.write(`Échec de génération du dataset : ${error.message}\n`);
    process.exitCode = 1;
  }
}
