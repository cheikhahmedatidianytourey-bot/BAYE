import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const menu = await readFile(new URL('../src/components/BayePlusMenu.jsx', import.meta.url), 'utf8');
const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('BAYE Plus keeps the image-generation shortcut and adds local image/video import', () => {
  assert.match(menu, /onCreateImage\?\.\(\)/);
  assert.match(menu, /Créer une image/);
  assert.match(menu, /onPickMedia\?\.\(files\)/);
  assert.match(menu, /image\/jpeg,image\/png,image\/webp,video\/mp4,video\/webm,video\/quicktime/);
  assert.match(conversation, /BayePlusMenu disabled=\\{busy\\|\\|historyOperationBusy\\} onCreateImage=\{\(\)=>onCreateImage\?\.\(draft\.trim\(\)\)\}/);
  assert.match(conversation, /onPickMedia=\{pickMedia\}/);
  assert.match(conversation, /prepareChatMediaFile/);
  assert.match(app, /onCreateImage=\{openImageComposer\}/);
  assert.match(app, /setMediaType\('image'\)/);
  assert.match(app, /type:mediaType/);
});

test('BAYE Plus closes and disables every menu action while a conversation is sending', () => {
  assert.match(menu, /if\(disabled\)\{setOpen\(false\);return;\}/);
  const menuItems = menu.match(/role="menuitem" disabled=\{disabled\}/g) || [];
  assert.equal(menuItems.length, 2, 'image creation and media import must both be disabled');
});
