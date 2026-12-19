import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const menu = await readFile(new URL('../src/components/BayePlusMenu.jsx', import.meta.url), 'utf8');
const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('BAYE Plus menu opens the image composer without disabling video routes', () => {
  assert.match(menu, /onCreateImage\?\.\(\)/);
  assert.match(menu, /Créer une image/);
  assert.match(conversation, /BayePlusMenu onCreateImage/);
  assert.match(app, /onCreateImage=\{openImageComposer\}/);
  assert.match(app, /setMediaType\('image'\)/);
  assert.match(app, /type:mediaType/);
});
