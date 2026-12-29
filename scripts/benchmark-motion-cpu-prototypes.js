import { performance } from 'node:perf_hooks';
import { reconstructTemporalBackgroundPrototype } from '../src/motion-temporal-background-prototype.js';
import { reconstructWithGlobalTranslationPrototype } from '../src/motion-global-translation-prototype.js';

const width = Number(process.env.BAYE_BENCH_WIDTH ?? 320);
const height = Number(process.env.BAYE_BENCH_HEIGHT ?? 180);
const frameCount = Number(process.env.BAYE_BENCH_FRAMES ?? 6);

if (!Number.isSafeInteger(width) || width < 16 || width > 640
  || !Number.isSafeInteger(height) || height < 16 || height > 360
  || !Number.isSafeInteger(frameCount) || frameCount < 2 || frameCount > 24
  || width * height > 230400) {
  throw new RangeError('Configuration benchmark hors limites (16..640 × 16..360, 2..24 images).');
}

function pixel(x, y) {
  let value = Math.imul(x + 71, 73856093) ^ Math.imul(y + 19, 19349663);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, 255];
}

function makeFrame(shiftX = 0, shiftY = 0) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(pixel(x - shiftX, y - shiftY), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function measure(name, run, inputBytes) {
  if (globalThis.gc) globalThis.gc();
  const before = process.memoryUsage();
  const started = performance.now();
  const result = run();
  const elapsedMs = performance.now() - started;
  const after = process.memoryUsage();
  const outputBytes = result.frames.reduce((sum, frame) => sum + frame.byteLength, 0);
  return {
    name,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    inputBytes,
    outputBytes,
    heapUsedDeltaBytes: after.heapUsed - before.heapUsed,
    rssDeltaBytes: after.rss - before.rss,
    maskedPixels: result.maskedPixels,
    reconstructedPixels: result.reconstructedPixels,
    unresolvedPixels: result.unresolvedPixels,
    complete: result.complete,
  };
}

const box = { x: 0.42, y: 0.38, width: 0.12, height: 0.12 };
const translatedInput = [makeFrame(), makeFrame(2, 1)];
const translatedMask = [[box], []];
const temporalInput = Array.from({ length: frameCount }, () => makeFrame());
const temporalMasks = temporalInput.map((_, index) => index === Math.floor(frameCount / 2) ? [box] : []);

const results = [
  measure(
    'global_translation_cpu_prototype',
    () => reconstructWithGlobalTranslationPrototype(translatedInput, translatedMask, { maximumShift: 4 }),
    translatedInput.reduce((sum, frame) => sum + frame.data.byteLength, 0),
  ),
  measure(
    'temporal_median_fixed_camera_prototype',
    () => reconstructTemporalBackgroundPrototype(temporalInput, temporalMasks),
    temporalInput.reduce((sum, frame) => sum + frame.data.byteLength, 0),
  ),
];

process.stdout.write(`${JSON.stringify({
  benchmark: 'BAYE MOTION synthetic CPU prototypes',
  runtime: process.version,
  platform: process.platform,
  architecture: process.arch,
  dimensions: { width, height },
  temporalFrameCount: frameCount,
  note: 'Synthetic RGBA frames only. Measurements are environment-specific and do not prove real-video quality or Android performance.',
  results,
}, null, 2)}\n`);
