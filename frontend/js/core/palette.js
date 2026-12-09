/*
 * palette.js - Pull the main colours out of an image (k-means clustering).
 *
 * Used by "Palette from image": upload a photo and PosterForge suggests
 * 5 matching colours. The Java renderer has the same algorithm at
 * POST /palette, which the Python API uses when the server is running.
 *
 * k-means in 4 lines:
 *   1. pick k starting colours,
 *   2. assign every pixel to its nearest colour,
 *   3. move each colour to the average of its pixels,
 *   4. repeat a few times.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.PF = root.PF || {}; root.PF.palette = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  /**
   * @param {Uint8ClampedArray|number[]} data RGBA pixels (like ImageData.data)
   * @param {number} k how many colours
   * @returns {string[]} hex colours, most common first
   */
  function extractPalette(data, k = 5, iterations = 8) {
    const pixels = [];
    const step = Math.max(1, Math.floor(data.length / 4 / 4000)) * 4; // sample ~4000 pixels
    for (let i = 0; i < data.length; i += step) {
      if (data[i + 3] < 128) continue; // skip transparent pixels
      pixels.push([data[i], data[i + 1], data[i + 2]]);
    }
    if (!pixels.length) return [];

    // Deterministic start: spread the initial centres through the sample.
    let centers = [];
    for (let c = 0; c < k; c++) centers.push(pixels[Math.floor(((c + 0.5) * pixels.length) / k)].slice());

    let counts = new Array(k).fill(0);
    for (let it = 0; it < iterations; it++) {
      const sums = centers.map(() => [0, 0, 0]);
      counts = new Array(k).fill(0);
      pixels.forEach((p) => {
        let best = 0, bestD = Infinity;
        centers.forEach((c, ci) => {
          const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
          if (d < bestD) { bestD = d; best = ci; }
        });
        sums[best][0] += p[0]; sums[best][1] += p[1]; sums[best][2] += p[2];
        counts[best]++;
      });
      centers = centers.map((c, ci) => (counts[ci] ? sums[ci].map((s) => s / counts[ci]) : c));
    }

    // Sort by popularity and drop near-duplicates.
    const ranked = centers.map((c, i) => ({ c, n: counts[i] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    const out = [];
    ranked.forEach(({ c }) => {
      const dup = out.some((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) < 24);
      if (!dup) out.push(c);
    });
    return out.map(toHex);
  }

  /** Pick black or white text for a background colour (WCAG luminance). */
  function readableTextColor(hex) {
    const n = hex.replace('#', '');
    const full = n.length === 3 ? n.split('').map((x) => x + x).join('') : n.slice(0, 6);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.4 ? '#111111' : '#ffffff';
  }

  return { extractPalette, readableTextColor, toHex };
});
