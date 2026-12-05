// Logik-Tests Videos (AP 5k) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDuration, roundDuration, videoFileError, videoHint, videoRefError, videoType } from './videoLogic.ts';
import { guideError, guideHashPart, newGuideStep } from './guideLogic.ts';
import type { Bildanleitung } from '../types.ts';

const SHA = 'b'.repeat(64);

test('Dateityp, Größe und Länge wie der Server', () => {
  assert.equal(videoType('', 'Rüsten.MOV'), 'video/quicktime');
  assert.equal(videoType('video/mp4', 'x.bin'), 'video/mp4');
  assert.equal(videoFileError({ type: 'video/mp4', size: 10e6, durationS: 42 }), null);
  assert.match(videoFileError({ type: 'video/avi', size: 10, durationS: 4 })!, /MP4, WebM oder MOV/);
  assert.match(videoFileError({ type: 'video/mp4', size: 60 * 1048576, durationS: 4 })!, /50 MB/);
  assert.match(videoFileError({ type: 'video/mp4', size: 10, durationS: 95 })!, /höchstens 90 s/);
  assert.match(videoFileError({ type: 'video/webm', size: 10, durationS: null })!, /Länge/);
  assert.equal(videoHint(45), '');
  assert.match(videoHint(75), /Richtwert von 60 s/);
  assert.equal(fmtDuration(75), '1:15 min');
  assert.equal(roundDuration(42.37), 42.4);
});

test('Verweis am Schritt und Siegel: nur die Prüfsumme, ohne Video unverändert', () => {
  const v = { key: 'vid:abc', sha256: SHA, name: 'clip.mp4', type: 'video/mp4', size: 1000, durationS: 42.4, title: 'Werkzeug wechseln' };
  assert.equal(videoRefError(v), null);
  assert.match(videoRefError({ ...v, sha256: 'x' })!, /Prüfsumme/);
  assert.match(videoRefError({ ...v, durationS: 120 })!, /90 Sekunden/);
  const g: Bildanleitung = { workplaceId: null, machine: '', article: '', psa: [], tools: [], minutes: null, steps: [newGuideStep('s1', 'Lösen'), { ...newGuideStep('s2', 'Wechseln'), video: v }] };
  const part = guideHashPart(g);
  assert.equal(part.steps[0].length, 8);
  assert.equal(part.steps[1].length, 9);
  assert.equal(part.steps[1][8], SHA);
  assert.equal(guideError(g), null);
  assert.match(guideError({ ...g, steps: [{ ...g.steps[1], video: { ...v, sha256: 'x' } }] })!, /Schritt 1: Video ohne Prüfsumme/);
});
