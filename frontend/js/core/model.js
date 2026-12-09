/*
 * model.js - The poster "document model".
 *
 * A poster is plain JSON, so the SAME data can be:
 *   - drawn in the browser (render.js),
 *   - saved by the Python API,
 *   - rendered to PNG on the server by the Java renderer.
 *
 * Shape of a poster document:
 * {
 *   version: 1,
 *   width: 1080, height: 1350,          // size in poster pixels
 *   background: <paint>,                 // see "paint" below
 *   layers: [ <layer>, ... ]             // drawn first -> last (last is on top)
 * }
 *
 * A "paint" is either a CSS hex colour string ("#ff3366")
 * or a gradient object:
 *   { type: "linear" | "radial", angle: 45, stops: [{ offset: 0, color: "#..." }, ...] }
 *
 * Layers all share x, y, w, h (top-left + size, BEFORE rotation),
 * rotation (degrees, around the centre) and opacity (0..1).
 *
 * This file works in the browser (adds itself to window.PF) and in Node
 * (module.exports) so we can unit test it with `node --test`.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.PF = root.PF || {}; root.PF.model = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LAYER_TYPES = ['text', 'rect', 'ellipse', 'triangle', 'star', 'line', 'image'];

  /** Poster size presets shown in the "New poster" dialog. */
  const SIZE_PRESETS = [
    { id: 'portrait', label: 'Poster 4:5', width: 1080, height: 1350 },
    { id: 'square', label: 'Square post', width: 1080, height: 1080 },
    { id: 'story', label: 'Story 9:16', width: 1080, height: 1920 },
    { id: 'a4', label: 'A4 print', width: 1240, height: 1754 },
    { id: 'banner', label: 'Banner 16:9', width: 1920, height: 1080 },
  ];

  /** Short random id. Good enough for layer ids inside one poster. */
  function uid(prefix = 'l') {
    return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  }

  /** Deep copy using JSON (our documents are plain JSON, so this is safe). */
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function createDocument(width = 1080, height = 1350, background = '#0f0f1a') {
    return { version: 1, width, height, background, layers: [] };
  }

  /** Default properties for each layer type. Anything passed in `props` wins. */
  function createLayer(type, props = {}) {
    if (!LAYER_TYPES.includes(type)) throw new Error('Unknown layer type: ' + type);
    const base = {
      id: uid(), type, name: defaultName(type),
      x: 100, y: 100, w: 300, h: 300, rotation: 0, opacity: 1,
      hidden: false, locked: false, shadow: null,
    };
    const byType = {
      text: {
        w: 700, h: 120, text: 'Your headline', fill: '#ffffff',
        fontFamily: 'Space Grotesk', fontSize: 96, fontWeight: 700, italic: false,
        align: 'left', lineHeight: 1.1, uppercase: false,
      },
      rect: { fill: '#7c5cff', stroke: null, strokeWidth: 0, radius: 24 },
      ellipse: { fill: '#ff5c8a', stroke: null, strokeWidth: 0 },
      triangle: { fill: '#ffc85c', stroke: null, strokeWidth: 0 },
      star: { fill: '#5ce1ff', stroke: null, strokeWidth: 0, points: 5, innerRatio: 0.45 },
      line: { h: 12, fill: '#ffffff', stroke: null, strokeWidth: 0 },
      image: { src: '', fit: 'cover', radius: 0 },
    };
    return Object.assign(base, byType[type], props);
  }

  function defaultName(type) {
    return { text: 'Text', rect: 'Rectangle', ellipse: 'Circle', triangle: 'Triangle', star: 'Star', line: 'Line', image: 'Image' }[type];
  }

  /**
   * Make sure a document loaded from storage / the network is valid.
   * Throws a readable error instead of crashing the editor later.
   */
  function validateDocument(doc) {
    const errors = [];
    if (!doc || typeof doc !== 'object') return ['Document must be an object'];
    if (!(doc.width >= 50 && doc.width <= 8000)) errors.push('width must be between 50 and 8000');
    if (!(doc.height >= 50 && doc.height <= 8000)) errors.push('height must be between 50 and 8000');
    if (!Array.isArray(doc.layers)) errors.push('layers must be an array');
    else doc.layers.forEach((l, i) => {
      if (!LAYER_TYPES.includes(l.type)) errors.push(`layer ${i}: unknown type "${l.type}"`);
      ['x', 'y', 'w', 'h'].forEach((k) => {
        if (typeof l[k] !== 'number' || !isFinite(l[k])) errors.push(`layer ${i}: ${k} must be a number`);
      });
    });
    return errors;
  }

  /** Fill in missing fields so old / hand-written documents still open. */
  function normalizeDocument(doc) {
    const out = clone(doc);
    out.version = 1;
    out.background = out.background || '#ffffff';
    out.layers = (out.layers || []).map((l) => Object.assign(createLayer(l.type), l, { id: l.id || uid() }));
    return out;
  }

  function findLayer(doc, id) {
    return doc.layers.find((l) => l.id === id) || null;
  }

  /** Move a layer up/down the stack. `dir` = +1 (forward) or -1 (backward). */
  function moveLayer(doc, id, dir) {
    const i = doc.layers.findIndex((l) => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= doc.layers.length) return false;
    const [layer] = doc.layers.splice(i, 1);
    doc.layers.splice(j, 0, layer);
    return true;
  }

  /** Move a layer to an exact index (used by drag & drop in the layers panel). */
  function reorderLayer(doc, id, toIndex) {
    const i = doc.layers.findIndex((l) => l.id === id);
    if (i < 0) return false;
    const [layer] = doc.layers.splice(i, 1);
    doc.layers.splice(Math.max(0, Math.min(toIndex, doc.layers.length)), 0, layer);
    return true;
  }

  function duplicateLayer(doc, id, offset = 24) {
    const src = findLayer(doc, id);
    if (!src) return null;
    const copy = Object.assign(clone(src), { id: uid(), name: src.name + ' copy', x: src.x + offset, y: src.y + offset });
    doc.layers.splice(doc.layers.indexOf(src) + 1, 0, copy);
    return copy;
  }

  function removeLayer(doc, id) {
    const i = doc.layers.findIndex((l) => l.id === id);
    if (i < 0) return false;
    doc.layers.splice(i, 1);
    return true;
  }

  /** Resize the poster and scale every layer so the design keeps its look. */
  function resizeDocument(doc, width, height) {
    const sx = width / doc.width, sy = height / doc.height;
    const s = Math.min(sx, sy);
    doc.layers.forEach((l) => {
      const cx = (l.x + l.w / 2) * sx, cy = (l.y + l.h / 2) * sy;
      l.w *= s; l.h *= s;
      l.x = cx - l.w / 2; l.y = cy - l.h / 2;
      if (l.fontSize) l.fontSize = Math.round(l.fontSize * s);
      if (l.strokeWidth) l.strokeWidth *= s;
      if (l.radius) l.radius *= s;
    });
    doc.width = width; doc.height = height;
    return doc;
  }

  /** Every hex colour used in a poster - used for the "document colours" swatches. */
  function collectColors(doc) {
    const set = new Set();
    const addPaint = (p) => {
      if (!p) return;
      if (typeof p === 'string') set.add(p.toLowerCase());
      else (p.stops || []).forEach((s) => set.add(String(s.color).toLowerCase()));
    };
    addPaint(doc.background);
    doc.layers.forEach((l) => { addPaint(l.fill); addPaint(l.stroke); });
    return [...set].filter((c) => /^#[0-9a-f]{3,8}$/.test(c));
  }

  return {
    LAYER_TYPES, SIZE_PRESETS, uid, clone, createDocument, createLayer, validateDocument,
    normalizeDocument, findLayer, moveLayer, reorderLayer, duplicateLayer, removeLayer,
    resizeDocument, collectColors,
  };
});
