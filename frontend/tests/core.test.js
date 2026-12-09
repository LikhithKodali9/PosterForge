/*
 * Unit tests for the pure frontend modules. No browser needed:
 *   node --test frontend/tests/*.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../js/core/model.js');
const { History } = require('../js/core/history.js');
const geo = require('../js/core/geometry.js');
const pdf = require('../js/core/pdf.js');
const palette = require('../js/core/palette.js');

test('createLayer applies defaults and overrides', () => {
  const l = model.createLayer('rect', { fill: '#000000', w: 10 });
  assert.equal(l.type, 'rect');
  assert.equal(l.fill, '#000000');
  assert.equal(l.w, 10);
  assert.equal(l.opacity, 1);
  assert.throws(() => model.createLayer('blob'));
});

test('validateDocument reports problems', () => {
  assert.deepEqual(model.validateDocument(model.createDocument()), []);
  const errors = model.validateDocument({ width: 10, height: 100, layers: [{ type: 'nope', x: 0, y: 0, w: 1, h: 'x' }] });
  assert.ok(errors.some((e) => e.includes('width')));
  assert.ok(errors.some((e) => e.includes('unknown type')));
  assert.ok(errors.some((e) => e.includes('h must be a number')));
});

test('layer ordering helpers', () => {
  const d = model.createDocument();
  const [a, b, c] = ['rect', 'ellipse', 'star'].map((t) => { const l = model.createLayer(t); d.layers.push(l); return l; });
  model.moveLayer(d, a.id, 1);
  assert.deepEqual(d.layers.map((l) => l.id), [b.id, a.id, c.id]);
  model.reorderLayer(d, c.id, 0);
  assert.deepEqual(d.layers.map((l) => l.id), [c.id, b.id, a.id]);
  const copy = model.duplicateLayer(d, b.id);
  assert.equal(d.layers[2].id, copy.id);
  assert.equal(copy.x, b.x + 24);
  assert.ok(model.removeLayer(d, copy.id));
  assert.equal(d.layers.length, 3);
});

test('resizeDocument keeps layers centred', () => {
  const d = model.createDocument(1000, 1000);
  d.layers.push(model.createLayer('rect', { x: 450, y: 450, w: 100, h: 100 }));
  model.resizeDocument(d, 500, 500);
  assert.deepEqual([d.layers[0].x, d.layers[0].y, d.layers[0].w], [225, 225, 50]);
});

test('collectColors finds solid and gradient colours', () => {
  const d = model.createDocument(100, 100, { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#AA0000' }, { offset: 1, color: '#00aa00' }] });
  d.layers.push(model.createLayer('rect', { fill: '#123456' }));
  assert.deepEqual(model.collectColors(d).sort(), ['#00aa00', '#123456', '#aa0000']);
});

test('history: undo, redo and merging rapid edits', () => {
  let t = 0;
  const h = new History({ now: () => t });
  h.reset({ v: 0 });
  h.push({ v: 1 });
  t = 100; h.push({ v: 2 }, 'slider');
  t = 200; h.push({ v: 3 }, 'slider'); // merged with previous
  assert.deepEqual(h.undo(), { v: 1 });
  assert.deepEqual(h.redo(), { v: 3 });
  assert.equal(h.canRedo(), false);
  assert.equal(h.push({ v: 3 }), false); // no change -> no entry
  h.undo(); h.push({ v: 9 });
  assert.equal(h.canRedo(), false);      // new change clears the redo stack
});

test('history respects its size limit', () => {
  const h = new History({ limit: 3 });
  h.reset({ v: 0 });
  for (let i = 1; i <= 5; i++) h.push({ v: i });
  assert.equal(h.stack.length, 3);
  assert.deepEqual(h.undo(), { v: 4 });
});

test('geometry: hit testing rotated layers', () => {
  const l = { x: 0, y: 45, w: 100, h: 10, rotation: 90 };
  assert.ok(geo.hitTest(l, { x: 50, y: 5 }));    // rotated bar is vertical now
  assert.ok(!geo.hitTest(l, { x: 5, y: 50 }));
  const b = geo.bounds(l);
  assert.ok(Math.abs(b.w - 10) < 1e-6 && Math.abs(b.h - 100) < 1e-6);
});

test('geometry: resizing from the left handle pins the right edge', () => {
  const start = { x: 100, y: 100, w: 200, h: 100, rotation: 0 };
  const west = geo.HANDLES.find((h) => h.id === 'w');
  const r = geo.resizeFromHandle(start, west, { x: 50, y: 150 });
  assert.deepEqual(r, { x: 50, y: 100, w: 250, h: 100 });
  const se = geo.HANDLES.find((h) => h.id === 'se');
  const k = geo.resizeFromHandle(start, se, { x: 500, y: 150 }, { keepRatio: true });
  assert.equal(k.w / k.h, 2);
});

test('geometry: rotation snapping and smart guides', () => {
  const l = { x: 0, y: 0, w: 100, h: 100 };
  assert.equal(geo.rotationFromPoint(l, { x: 150, y: 50 }), 90);
  assert.equal(geo.rotationFromPoint(l, { x: 150, y: 60 }, 15), 90);
  const snap = geo.snapMove({ x: 47, y: 10, w: 10, h: 10 }, [{ x: 0, y: 0, w: 100, h: 100 }], 4);
  assert.equal(snap.x, 45); // centre (52) snapped to poster centre (50)
  assert.equal(snap.guides[0].at, 50);
});

test('pdf: builds a valid single page PDF around a JPEG', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const bytes = pdf.buildPdf(jpeg, 10, 20, 100, 200, { title: 'Hi (there)' });
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/MediaBox \[0 0 100\.00 200\.00\]/);
  assert.match(text, /\/Title \(Hi there\)/);
  // Every xref offset must point at "<n> 0 obj".
  const xrefAt = text.indexOf('\nxref\n') + 1;
  const offsets = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 6);
  offsets.forEach((off, i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, off), `object ${i + 1} offset`));
  assert.equal(Number(text.match(/startxref\n(\d+)/)[1]), xrefAt);
});

test('palette: finds main colours and readable text colour', () => {
  const data = [];
  for (let i = 0; i < 1000; i++) data.push(...(i < 700 ? [30, 144, 255, 255] : [255, 215, 0, 255]));
  const colors = palette.extractPalette(data, 4);
  assert.equal(colors[0], '#1e90ff');
  assert.ok(colors.includes('#ffd700'));
  assert.equal(palette.readableTextColor('#ffffff'), '#111111');
  assert.equal(palette.readableTextColor('#101030'), '#ffffff');
});
