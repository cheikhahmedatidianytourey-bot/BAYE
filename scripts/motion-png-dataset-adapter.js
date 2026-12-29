import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PNG_BYTES = 64 * 1024 * 1024;
const MAX_PIXELS = 16 * 1024 * 1024;
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodeBinaryRgbaPng(png, label = 'PNG') {
  if (!Buffer.isBuffer(png) || png.length < 57 || png.length > MAX_PNG_BYTES) {
    throw new RangeError(`${label} : taille PNG invalide ou excessive.`);
  }
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new TypeError(`${label} : signature PNG invalide.`);

  let offset = 8;
  let header = null;
  let ended = false;
  const compressed = [];
  let sawIdat = false;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    if (length > MAX_PNG_BYTES || offset + 12 + length > png.length) throw new RangeError(`${label} : chunk PNG tronqué ou excessif.`);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = png.readUInt32BE(offset + 8 + length);
    const actualCrc = crc32(png.subarray(offset + 4, offset + 8 + length));
    if (actualCrc !== expectedCrc) throw new TypeError(`${label} : CRC invalide dans le chunk ${type}.`);
    offset += 12 + length;

    if (type === 'IHDR') {
      if (header || length !== 13 || sawIdat) throw new TypeError(`${label} : IHDR invalide.`);
      header = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4),
        bitDepth: data[8], colorType: data[9], compression: data[10], filter: data[11], interlace: data[12],
      };
      if (!Number.isSafeInteger(header.width * header.height) || header.width < 1 || header.height < 1
        || header.width * header.height > MAX_PIXELS || header.bitDepth !== 8 || header.colorType !== 6
        || header.compression !== 0 || header.filter !== 0 || header.interlace !== 0) {
        throw new TypeError(`${label} : format attendu PNG RGBA 8 bits non entrelacé, dimensions dans les limites.`);
      }
    } else if (type === 'IDAT') {
      if (!header || ended) throw new TypeError(`${label} : ordre IDAT invalide.`);
      sawIdat = true;
      compressed.push(data);
    } else if (type === 'IEND') {
      if (length !== 0 || !sawIdat) throw new TypeError(`${label} : IEND invalide.`);
      ended = true;
      break;
    } else if ((type.charCodeAt(0) & 32) === 0) {
      throw new TypeError(`${label} : chunk critique non pris en charge (${type}).`);
    }
  }
  if (!header || !sawIdat || !ended || offset !== png.length) throw new TypeError(`${label} : PNG incomplet ou contenant des données après IEND.`);

  const stride = header.width * 4;
  const expectedLength = header.height * (stride + 1);
  const raw = inflateSync(Buffer.concat(compressed), { maxOutputLength: expectedLength });
  if (raw.length !== expectedLength) throw new RangeError(`${label} : longueur décompressée incompatible.`);
  const pixels = Buffer.alloc(header.height * stride);
  for (let y = 0; y < header.height; y += 1) {
    const sourceRow = y * (stride + 1);
    const filter = raw[sourceRow];
    if (filter > 4) throw new TypeError(`${label} : filtre PNG inconnu.`);
    const targetRow = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[sourceRow + 1 + x];
      const left = x >= 4 ? pixels[targetRow + x - 4] : 0;
      const up = y > 0 ? pixels[targetRow - stride + x] : 0;
      const upperLeft = y > 0 && x >= 4 ? pixels[targetRow - stride + x - 4] : 0;
      const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up
        : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, upperLeft);
      pixels[targetRow + x] = (value + predictor) & 0xff;
    }
  }

  const mask = new Uint8Array(header.width * header.height);
  for (let i = 0; i < mask.length; i += 1) {
    const offsetPixel = i * 4;
    const red = pixels[offsetPixel], green = pixels[offsetPixel + 1], blue = pixels[offsetPixel + 2], alpha = pixels[offsetPixel + 3];
    if (alpha !== 255 || red !== green || green !== blue || (red !== 0 && red !== 255)) {
      throw new TypeError(`${label} : masque attendu en niveaux binaires noir/blanc, opaque et RGBA.`);
    }
    mask[i] = red;
  }
  return { width: header.width, height: header.height, mask };
}

async function readJson(path, label) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label} : lecture JSON impossible (${error.message}).`);
  }
}

async function readMask(path, label) {
  const info = await stat(path).catch(error => {
    throw new Error(`${label} : fichier absent ou inaccessible (${error.message}).`);
  });
  if (!info.isFile() || info.size > MAX_PNG_BYTES) throw new RangeError(`${label} : fichier non régulier ou trop volumineux.`);
  return decodeBinaryRgbaPng(await readFile(path), label);
}

export async function loadSyntheticPngEvaluationDataset({ corpusRoot, predictionRoot, split = 'test' } = {}) {
  if (typeof corpusRoot !== 'string' || !corpusRoot.trim()) throw new TypeError('corpusRoot obligatoire.');
  if (typeof predictionRoot !== 'string' || !predictionRoot.trim()) throw new TypeError('predictionRoot obligatoire : aucune prédiction ne sera inventée.');
  if (!['train', 'validation', 'test'].includes(split)) throw new TypeError('split doit être train, validation ou test.');

  const corpus = resolve(corpusRoot);
  const predictions = resolve(predictionRoot);
  const manifest = await readJson(join(corpus, 'manifest.json'), 'manifest');
  if (manifest.schemaVersion !== 1 || manifest.splitUnit !== 'whole_sequence') {
    throw new TypeError('Manifest corpus incompatible : schemaVersion=1 et splitUnit=whole_sequence requis.');
  }
  const splitDir = join(corpus, split);
  const entries = (await readdir(splitDir, { withFileTypes: true })).filter(entry => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  if (entries.length === 0) throw new Error(`Aucune séquence dans la partition ${split}.`);

  const frames = [];
  for (const entry of entries) {
    if (!/^sequence-\d{5}$/.test(entry.name)) throw new TypeError(`Identifiant de séquence invalide : ${entry.name}.`);
    const sourceDir = join(splitDir, entry.name);
    const predictionDir = join(predictions, split, entry.name);
    const sequence = await readJson(join(sourceDir, 'sequence.json'), `${entry.name}/sequence.json`);
    if (sequence.id !== entry.name || sequence.split !== split || !Number.isSafeInteger(sequence.frameCount)
      || sequence.frameCount < 1 || !['fixed', 'moving', 'intermittent', 'negative', 'scene_cut'].includes(sequence.pattern)) {
      throw new TypeError(`${entry.name} : métadonnées de séquence incohérentes.`);
    }
    for (let frameIndex = 0; frameIndex < sequence.frameCount; frameIndex += 1) {
      const prefix = `frame-${String(frameIndex).padStart(3, '0')}`;
      const metadata = await readJson(join(sourceDir, `${prefix}.json`), `${entry.name}/${prefix}.json`);
      if (metadata.frameIndex !== frameIndex || metadata.pattern !== sequence.pattern
        || metadata.source !== 'baye_generated_synthetic_sequence' || metadata.realMedia !== false) {
        throw new TypeError(`${entry.name}/${prefix} : métadonnées de frame incohérentes.`);
      }
      const truth = await readMask(join(sourceDir, `${prefix}.mask.png`), `${entry.name}/${prefix}.mask.png`);
      const predicted = await readMask(join(predictionDir, `${prefix}.prediction.png`), `${entry.name}/${prefix}.prediction.png`);
      if (truth.width !== metadata.width || truth.height !== metadata.height
        || predicted.width !== truth.width || predicted.height !== truth.height) {
        throw new RangeError(`${entry.name}/${prefix} : dimensions PNG différentes des métadonnées ou entre masques.`);
      }
      frames.push({
        clipId: entry.name,
        category: sequence.pattern,
        width: truth.width,
        height: truth.height,
        truthMask: truth.mask,
        predictedMask: predicted.mask,
      });
    }
  }
  return {
    frames,
    metadata: {
      source: 'BAYE synthetic PNG corpus plus separately supplied predictions',
      split,
      sequences: entries.length,
      frames: frames.length,
      predictionRoot: predictions,
      limitations: [
        'Le corpus est synthétique et ne représente pas la distribution des vidéos réelles.',
        'Les masques de prédiction sont fournis séparément ; aucun détecteur n’est exécuté par cet adaptateur.',
        'Une partition entière est chargée afin de préserver la séparation au niveau séquence.',
      ],
    },
  };
}

async function main() {
  const [corpusRoot, predictionRoot, split = 'test', outputPath] = process.argv.slice(2);
  if (!corpusRoot || !predictionRoot) {
    throw new Error('Usage : npm run motion:evaluate-png -- <corpus-dir> <predictions-dir> [train|validation|test] [rapport.json]');
  }
  const dataset = await loadSyntheticPngEvaluationDataset({ corpusRoot, predictionRoot, split });
  const { evaluateWatermarkMasks } = await import('./motion-mask-evaluator.js');
  const report = evaluateWatermarkMasks(dataset);
  report.dataset = dataset.metadata;
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (outputPath) {
    const target = resolve(outputPath);
    const { writeFile } = await import('node:fs/promises');
    await writeFile(target, serialized, 'utf8');
  } else process.stdout.write(serialized);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write(`Adaptateur PNG BAYE MOTION : ${error.message}\n`);
    process.exitCode = 1;
  });
}
