/*
 * render.js - Draws a poster document onto a <canvas> 2D context.
 *
 * Used everywhere a poster is drawn: the editor, gallery thumbnails,
 * PNG/PDF export. The Java renderer (renderer/ folder) implements the same
 * rules with Java2D so server-side thumbnails look the same.
 *
 * Usage:
 *   PF.render.drawDocument(ctx, doc, { scale: 0.5 });
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});

  // ---------- Images ----------
  // Images load asynchronously. We cache them by src and call listeners
  // when one finishes so the editor can redraw.
  const imageCache = new Map();
  const imageListeners = new Set();

  function getImage(src) {
    if (!src) return null;
    let entry = imageCache.get(src);
    if (!entry) {
      const img = new Image();
      img.crossOrigin = 'anonymous'; // lets us export the canvas later
      entry = { img, ready: false, failed: false };
      img.onload = () => { entry.ready = true; imageListeners.forEach((fn) => fn(src)); };
      img.onerror = () => { entry.failed = true; imageListeners.forEach((fn) => fn(src)); };
      img.src = src;
      imageCache.set(src, entry);
    }
    return entry;
  }

  /** Wait until every image in the document has loaded (used before export). */
  function preloadImages(doc) {
    const srcs = doc.layers.filter((l) => l.type === 'image' && l.src).map((l) => l.src);
    return Promise.all(srcs.map((src) => new Promise((resolve) => {
      const e = getImage(src);
      if (e.ready || e.failed) return resolve();
      e.img.addEventListener('load', resolve, { once: true });
      e.img.addEventListener('error', resolve, { once: true });
    })));
  }

  // ---------- Paint (colour or gradient) ----------
  /**
   * Turn a "paint" into something ctx.fillStyle accepts.
   * Gradients are defined relative to the box (x, y, w, h).
   * Linear: `angle` 0 = bottom->top, 90 = left->right (same as CSS).
   */
  function makePaint(ctx, paint, x, y, w, h) {
    if (!paint) return 'transparent';
    if (typeof paint === 'string') return paint;
    const cx = x + w / 2, cy = y + h / 2;
    let g;
    if (paint.type === 'radial') {
      g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) / 2);
    } else {
      const a = ((paint.angle ?? 180) * Math.PI) / 180;
      const dx = Math.sin(a), dy = -Math.cos(a);
      const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
      g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    }
    (paint.stops || []).forEach((s) => g.addColorStop(Math.min(1, Math.max(0, s.offset)), s.color));
    return g;
  }

  // ---------- Text ----------
  function fontString(l) {
    return `${l.italic ? 'italic ' : ''}${l.fontWeight || 400} ${l.fontSize}px "${l.fontFamily}", system-ui, sans-serif`;
  }

  /** Word-wrap text to fit `maxWidth`. Respects manual line breaks. */
  function wrapText(ctx, text, maxWidth) {
    const lines = [];
    String(text).split('\n').forEach((para) => {
      const words = para.split(' ');
      let line = '';
      words.forEach((word) => {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
        else line = test;
      });
      lines.push(line);
    });
    return lines;
  }

  /** Measure how tall a text layer is with its current width. */
  function measureTextHeight(ctx, l) {
    ctx.save();
    ctx.font = fontString(l);
    const text = l.uppercase ? String(l.text).toUpperCase() : l.text;
    const lines = wrapText(ctx, text, l.w);
    ctx.restore();
    return Math.max(l.fontSize * l.lineHeight * lines.length, l.fontSize * 0.5);
  }

  function drawText(ctx, l) {
    ctx.font = fontString(l);
    ctx.textBaseline = 'top';
    ctx.textAlign = l.align || 'left';
    ctx.fillStyle = makePaint(ctx, l.fill, l.x, l.y, l.w, l.h);
    const text = l.uppercase ? String(l.text).toUpperCase() : l.text;
    const lines = wrapText(ctx, text, l.w);
    const lh = l.fontSize * l.lineHeight;
    const ax = l.align === 'center' ? l.x + l.w / 2 : l.align === 'right' ? l.x + l.w : l.x;
    // Small top offset so the glyphs sit nicely inside the line box.
    const pad = (lh - l.fontSize) / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, ax, l.y + pad + i * lh);
      if (l.stroke && l.strokeWidth) {
        ctx.strokeStyle = l.stroke; ctx.lineWidth = l.strokeWidth;
        ctx.strokeText(line, ax, l.y + pad + i * lh);
      }
    });
  }

  // ---------- Shapes ----------
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r || 0, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** Points of a star inside box (x,y,w,h). Shared logic with Java renderer. */
  function starPoints(l) {
    const n = Math.max(3, l.points || 5), cx = l.x + l.w / 2, cy = l.y + l.h / 2;
    const pts = [];
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 === 0 ? 1 : l.innerRatio || 0.45;
      const a = (Math.PI * i) / n - Math.PI / 2;
      pts.push({ x: cx + Math.cos(a) * (l.w / 2) * r, y: cy + Math.sin(a) * (l.h / 2) * r });
    }
    return pts;
  }

  function shapePath(ctx, l) {
    const { x, y, w, h } = l;
    switch (l.type) {
      case 'rect': case 'line': roundRectPath(ctx, x, y, w, h, l.type === 'line' ? h / 2 : l.radius); break;
      case 'ellipse': ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
      case 'triangle': ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath(); break;
      case 'star': {
        ctx.beginPath();
        starPoints(l).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        break;
      }
      default: break;
    }
  }

  function drawImageLayer(ctx, l) {
    const entry = getImage(l.src);
    roundRectPath(ctx, l.x, l.y, l.w, l.h, l.radius);
    if (!entry || !entry.ready) {
      // Placeholder while loading (or if the image failed).
      ctx.fillStyle = 'rgba(127,127,127,0.25)';
      ctx.fill();
      return;
    }
    ctx.save();
    ctx.clip();
    const iw = entry.img.naturalWidth, ih = entry.img.naturalHeight;
    // "cover" fills the box and crops; "contain" fits inside it.
    const s = l.fit === 'contain' ? Math.min(l.w / iw, l.h / ih) : Math.max(l.w / iw, l.h / ih);
    const dw = iw * s, dh = ih * s;
    ctx.drawImage(entry.img, l.x + (l.w - dw) / 2, l.y + (l.h - dh) / 2, dw, dh);
    ctx.restore();
  }

  function drawLayer(ctx, l) {
    if (l.hidden) return;
    ctx.save();
    ctx.globalAlpha = l.opacity ?? 1;
    // Rotate around the layer centre.
    if (l.rotation) {
      const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
      ctx.translate(cx, cy);
      ctx.rotate((l.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    if (l.shadow) {
      ctx.shadowColor = l.shadow.color; ctx.shadowBlur = l.shadow.blur;
      ctx.shadowOffsetX = l.shadow.x; ctx.shadowOffsetY = l.shadow.y;
    }
    if (l.type === 'text') drawText(ctx, l);
    else if (l.type === 'image') drawImageLayer(ctx, l);
    else {
      shapePath(ctx, l);
      ctx.fillStyle = makePaint(ctx, l.fill, l.x, l.y, l.w, l.h);
      ctx.fill();
      if (l.stroke && l.strokeWidth) {
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = l.stroke; ctx.lineWidth = l.strokeWidth;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Draw the whole poster. `scale` 1 = full resolution. */
  function drawDocument(ctx, doc, { scale = 1 } = {}) {
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, doc.width, doc.height);
    ctx.fillStyle = makePaint(ctx, doc.background, 0, 0, doc.width, doc.height);
    ctx.fillRect(0, 0, doc.width, doc.height);
    doc.layers.forEach((l) => drawLayer(ctx, l));
    ctx.restore();
  }

  /** Render to a brand new canvas element (export, thumbnails). */
  async function renderToCanvas(doc, scale = 1) {
    await preloadImages(doc);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(doc.width * scale);
    canvas.height = Math.round(doc.height * scale);
    drawDocument(canvas.getContext('2d'), doc, { scale });
    return canvas;
  }

  /** Small JPEG data URL used for gallery cards in local/demo mode. */
  async function thumbnail(doc, maxSide = 480) {
    const scale = maxSide / Math.max(doc.width, doc.height);
    const c = await renderToCanvas(doc, scale);
    try { return c.toDataURL('image/jpeg', 0.82); } catch { return ''; }
  }

  PF.render = {
    getImage, preloadImages, makePaint, wrapText, measureTextHeight, fontString,
    drawLayer, drawDocument, renderToCanvas, thumbnail, starPoints,
    onImageLoad: (fn) => imageListeners.add(fn),
    offImageLoad: (fn) => imageListeners.delete(fn),
  };
})(typeof self !== 'undefined' ? self : this);
