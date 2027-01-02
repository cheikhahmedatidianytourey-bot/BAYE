import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./src/components/WatermarkRemovalTool.jsx', import.meta.url), 'utf8');

test('Motion asks the user to describe requested removals', () => {
  assert.match(source, /Que veux-tu que BAYE supprime \?/);
  assert.match(source, /value=\{removalRequest\}/);
  assert.match(source, /maxLength=\{600\}/);
  assert.match(source, /Décris d’abord les éléments que tu souhaites supprimer/);
});

test('Motion requires a description and manual zone confirmation before processing', () => {
  assert.match(source, /!removalRequest\.trim\(\)/);
  assert.match(source, /!selections\.length/);
  assert.match(source, /encadre manuellement chaque zone/);
});

test('Motion discloses that text does not yet trigger automatic object detection', () => {
  assert.match(source, /ne détecte pas encore automatiquement les objets/);
});
