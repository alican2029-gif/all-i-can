import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeFromTag, workplaceUrl } from './nfcLogic.ts';

test('nur Ziele innerhalb der App', () => {
  assert.equal(routeFromTag('https://app.example/#/anlagen/M-001'), '/anlagen/M-001');
  assert.equal(routeFromTag(workplaceUrl('https://app.example/', 'Test Presse 1')), '/karten/Test%20Presse%201');
  assert.equal(routeFromTag(' PM-012 '), '/anlagen/PM-012');
  assert.equal(routeFromTag('https://boese.example/seite'), null);
  assert.equal(routeFromTag('https://app.example/#/verwaltung/benutzer'), null);
  assert.equal(routeFromTag('https://app.example/#/karten/../verwaltung'), null);
});
