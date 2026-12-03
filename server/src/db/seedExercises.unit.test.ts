import { test } from 'vitest';
import assert from 'node:assert/strict';
import { importStatus } from './seedExercises.js';

test('importStatus : « brouillon » importe en brouillon, quel que soit le type', () => {
  assert.equal(importStatus({ type: 'qcm', statut: 'brouillon' }), 'draft');
  assert.equal(importStatus({ type: 'sortie', statut: 'brouillon' }), 'draft');
});
test('importStatus : sans statut ou « publie », publié (sauf type code, toujours en brouillon)', () => {
  assert.equal(importStatus({ type: 'qcm' }), 'published');
  assert.equal(importStatus({ type: 'completer', statut: 'publie' }), 'published');
  assert.equal(importStatus({ type: 'code', statut: 'publie' }), 'draft');
});
