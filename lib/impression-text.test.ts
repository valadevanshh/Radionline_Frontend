import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripImpressionBullets } from './impression-text';

test('removes a leading bullet marker on each impression line', () => {
  assert.equal(stripImpressionBullets('- First point.\n- Second point.'), 'First point.\nSecond point.');
  assert.equal(stripImpressionBullets('\u2013 En dash.\n\u2014 Em dash.\n\u2022 Bullet.'), 'En dash.\nEm dash.\nBullet.');
  assert.equal(stripImpressionBullets('  - Indented bullet.'), 'Indented bullet.');
  assert.equal(stripImpressionBullets('-\tTab after dash.'), 'Tab after dash.');
});

test('keeps dashes that are not a bullet marker', () => {
  assert.equal(stripImpressionBullets('C5-C6 disc bulge.'), 'C5-C6 disc bulge.');
  assert.equal(stripImpressionBullets('-ve for fracture.'), '-ve for fracture.');
  assert.equal(stripImpressionBullets('-5 mm lesion.'), '-5 mm lesion.');
  assert.equal(stripImpressionBullets('Normal - no acute finding.'), 'Normal - no acute finding.');
  assert.equal(stripImpressionBullets('Mild.\nSecond line - dash inside.'), 'Mild.\nSecond line - dash inside.');
});

test('keeps a line that is only a dash, and the empty-impression placeholder', () => {
  assert.equal(stripImpressionBullets('-'), '-');
  assert.equal(stripImpressionBullets('- '), '- ');
  assert.equal(stripImpressionBullets('\u2014'), '\u2014');
  assert.equal(stripImpressionBullets(''), '');
});
