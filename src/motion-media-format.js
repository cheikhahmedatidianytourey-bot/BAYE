const EXTENSION_FAMILIES = Object.freeze({
  mp4: ['iso-bmff'], m4v: ['iso-bmff'], mov: ['iso-bmff'], '3gp': ['iso-bmff'], '3g2': ['iso-bmff'],
  mkv: ['matroska-ebml'], webm: ['matroska-ebml'], avi: ['avi-riff'], wav: ['wav-riff'],
  mpg: ['mpeg-program-stream'], mpeg: ['mpeg-program-stream'], vob: ['mpeg-program-stream'],
  ts: ['mpeg-transport-stream'], mts: ['mpeg-transport-stream'], m2ts: ['mpeg-transport-stream'],
  flv: ['flv'], gif: ['gif'], ogv: ['ogg'], ogg: ['ogg'], asf: ['asf']
});

function bytesOf(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  throw new TypeError('Le contenu média doit être fourni sous forme de Uint8Array ou ArrayBuffer.');
}
function ascii(bytes, start, length) {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}
function starts(bytes, values) {
  return values.every((value, index) => bytes[index] === value);
}
function detectContainer(bytes) {
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4);
    return { family: 'iso-bmff', brand };
  }
  if (bytes.length >= 4 && starts(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { family: 'matroska-ebml', brand: null };
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF') {
    const form = ascii(bytes, 8, 4);
    if (form === 'AVI ') return { family: 'avi-riff', brand: form };
    if (form === 'WAVE') return { family: 'wav-riff', brand: form };
  }
  if (bytes.length >= 3 && ascii(bytes, 0, 3) === 'FLV') return { family: 'flv', brand: null };
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(bytes, 0, 6))) return { family: 'gif', brand: ascii(bytes, 0, 6) };
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === 'OggS') return { family: 'ogg', brand: null };
  if (bytes.length >= 16 && starts(bytes, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c])) return { family: 'asf', brand: null };
  if (bytes.length >= 4 && starts(bytes, [0, 0, 1, 0xba])) return { family: 'mpeg-program-stream', brand: null };
  if (bytes.length >= 3 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes.length >= 4 && bytes[3] >= 0xb3 && bytes[3] <= 0xbf) return { family: 'mpeg-program-stream', brand: null };
  if (bytes.length >= 3 * 188 && bytes[0] === 0x47 && bytes[188] === 0x47 && bytes[376] === 0x47) return { family: 'mpeg-transport-stream', brand: null };
  if (bytes.length >= 4 && starts(bytes, [0, 0, 1, 0])) return { family: 'mpeg-elementary-stream', brand: null };
  return null;
}

/**
 * Identifies a container from its byte signature, not its filename.
 * This is only a preflight: codec support, full decoding and cleanup are not
 * established until a real media probe and complete decode succeed.
 */
export function inspectMotionMediaFormat(input, options = {}) {
  const bytes = bytesOf(input);
  const filename = typeof options.filename === 'string' ? options.filename : '';
  const extension = filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
  const detected = detectContainer(bytes);
  const expectedFamilies = EXTENSION_FAMILIES[extension] || [];
  const extensionMatches = !extension || expectedFamilies.length === 0 || (detected && expectedFamilies.includes(detected.family));
  const reasons = [];
  if (!detected) reasons.push('container_signature_not_recognized');
  if (detected && !extensionMatches) reasons.push('filename_extension_does_not_match_content');
  if (detected?.family === 'gif') reasons.push('animated_image_requires_separate_pipeline');
  return Object.freeze({
    status: detected && extensionMatches && detected.family !== 'gif' ? 'container_recognized' : 'preflight_blocked',
    detectedContainer: detected?.family ?? null,
    brand: detected?.brand ?? null,
    filenameExtension: extension || null,
    extensionMatches,
    byteLength: bytes.length,
    codecProbeRequired: Boolean(detected && detected.family !== 'gif'),
    fullDecodeVerified: false,
    cleanupReady: false,
    reasons: Object.freeze(reasons),
    note: 'La signature identifie un conteneur potentiel uniquement. Le codec, le décodage intégral, les pistes audio/vidéo et la qualité du nettoyage restent à vérifier séparément.'
  });
}
