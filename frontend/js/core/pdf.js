/*
 * pdf.js - A tiny PDF writer (no libraries!).
 *
 * A PDF is just a text-ish file made of numbered "objects" plus a table
 * (xref) saying at which byte each object starts. To put our poster in a
 * PDF we:
 *   1. render the poster to a JPEG,
 *   2. embed the JPEG bytes as an image object (PDF readers decode JPEG
 *      natively with the DCTDecode filter),
 *   3. write a one-line drawing command that paints the image over the page.
 *
 * buildPdf() is pure (bytes in -> bytes out) so it is unit tested in Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.PF = root.PF || {}; root.PF.pdf = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const enc = (s) => new TextEncoder().encode(s);

  /**
   * @param {Uint8Array} jpeg   JPEG file bytes
   * @param {number} imgW, imgH  JPEG size in pixels
   * @param {number} pageW, pageH  page size in PDF points (1/72 inch)
   * @param {object} meta  { title }
   * @returns {Uint8Array} the PDF file
   */
  function buildPdf(jpeg, imgW, imgH, pageW, pageH, meta = {}) {
    const chunks = [];
    const offsets = [];
    let length = 0;
    const push = (part) => {
      const bytes = typeof part === 'string' ? enc(part) : part;
      chunks.push(bytes);
      length += bytes.length;
    };
    const startObj = (n) => { offsets[n] = length; push(`${n} 0 obj\n`); };

    const title = String(meta.title || 'Poster').replace(/[()\\]/g, '');
    const W = pageW.toFixed(2), H = pageH.toFixed(2);
    const content = `q\n${W} 0 0 ${H} 0 0 cm\n/Im0 Do\nQ\n`;

    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    startObj(1); push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    startObj(2); push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    startObj(3); push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
    startObj(4);
    push(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
    push(jpeg);
    push('\nendstream\nendobj\n');
    startObj(5); push(`<< /Length ${enc(content).length} >>\nstream\n${content}endstream\nendobj\n`);
    startObj(6); push(`<< /Title (${title}) /Producer (PosterForge) >>\nendobj\n`);

    const xrefAt = length;
    let xref = `xref\n0 7\n0000000000 65535 f \n`;
    for (let i = 1; i <= 6; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    push(xref);
    push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let pos = 0;
    chunks.forEach((c) => { out.set(c, pos); pos += c.length; });
    return out;
  }

  /** Convert a data: URL (base64) into raw bytes. */
  function dataUrlToBytes(dataUrl) {
    const b64 = dataUrl.split(',')[1];
    const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  /** 96 CSS pixels = 72 PDF points. */
  const pxToPt = (px) => (px * 72) / 96;

  return { buildPdf, dataUrlToBytes, pxToPt };
});
