import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectMotionMediaFormat } from '../src/motion-media-format.js';

const ftyp = (...brand) => new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, ...brand.map(c => c.charCodeAt(0)), 0, 0, 0, 0]);

test('reconnaît ISO-BMFF par signature même si le nom est absent', () => {
  const result = inspectMotionMediaFormat(ftyp('i','s','o','m'));
  assert.equal(result.detectedContainer, 'iso-bmff');
  assert.equal(result.status, 'container_recognized');
  assert.equal(result.cleanupReady, false);
  assert.equal(result.fullDecodeVerified, false);
});

test('ne fait pas confiance à une extension qui contredit le contenu', () => {
  const result = inspectMotionMediaFormat(ftyp('q','t',' ',' '), { filename: 'clip.mkv' });
  assert.equal(result.detectedContainer, 'iso-bmff');
  assert.equal(result.extensionMatches, false);
  assert.equal(result.status, 'preflight_blocked');
  assert.ok(result.reasons.includes('filename_extension_does_not_match_content'));
});

test('reconnaît EBML sans prétendre distinguer MKV de WebM par signature seule', () => {
  const result = inspectMotionMediaFormat(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x93]), { filename: 'clip.webm' });
  assert.equal(result.detectedContainer, 'matroska-ebml');
  assert.equal(result.status, 'container_recognized');
});

test('reconnaît AVI et MPEG transport stream', () => {
  const avi = new Uint8Array(12); avi.set([0x52,0x49,0x46,0x46],0); avi.set([0x41,0x56,0x49,0x20],8);
  assert.equal(inspectMotionMediaFormat(avi, { filename: 'clip.avi' }).detectedContainer, 'avi-riff');
  const ts = new Uint8Array(564); ts[0]=0x47; ts[188]=0x47; ts[376]=0x47;
  assert.equal(inspectMotionMediaFormat(ts, { filename: 'clip.ts' }).detectedContainer, 'mpeg-transport-stream');
});

test('bloque un fichier inconnu et les GIF hors pipeline vidéo', () => {
  assert.equal(inspectMotionMediaFormat(new Uint8Array([1,2,3,4])).status, 'preflight_blocked');
  const gif = inspectMotionMediaFormat(new TextEncoder().encode('GIF89a'));
  assert.equal(gif.status, 'preflight_blocked');
  assert.ok(gif.reasons.includes('animated_image_requires_separate_pipeline'));
});

test('rejette les entrées qui ne sont pas des octets', () => {
  assert.throws(() => inspectMotionMediaFormat('not bytes'), TypeError);
});
