/*
 * ui/ui.js - Small reusable UI helpers: icons, toasts, modals, formatting.
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});

  // ---------- Icons (inline SVG paths, 24x24, stroke based) ----------
  const ICONS = {
    text: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
    rect: '<rect x="4" y="5" width="16" height="14" rx="2"/>',
    ellipse: '<circle cx="12" cy="12" r="8"/>',
    triangle: '<path d="M12 4l9 16H3z"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    line: '<path d="M4 12h16"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.4 0 10 7 10 7a17 17 0 01-3.2 4.2M6.6 6.6A17 17 0 002 12s3.6 7 10 7a9.7 9.7 0 005.4-1.6"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
    unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 017.7-1.5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 011-1h10"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    heart: '<path d="M12 20s-7-4.4-9.3-8.6C1 8.2 3 4.5 6.6 4.5c2.1 0 3.4 1.2 5.4 3.2 2-2 3.3-3.2 5.4-3.2 3.6 0 5.6 3.7 3.9 6.9C19 15.6 12 20 12 20z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0114 0M16 4a4 4 0 010 8M22 21a7 7 0 00-4-6.3"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6M11 8v6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7M8 21v-7h8v7"/>',
    remix: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
    logout: '<path d="M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
    arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1 0 1.5-.8 1.5-1.6 0-1.3-1-1.4-1-2.6 0-.9.7-1.6 1.6-1.6H16a5 5 0 005-5C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
    template: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
    upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    alignLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
    alignCenter: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
    alignRight: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    wand: '<path d="M15 4V2M15 10V8M11 6h2M17 6h2M4 20L14 10"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  };

  function icon(name, size = 18) {
    return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  /** Replace every <i data-icon="name"></i> in `scope` with the SVG. */
  function hydrateIcons(scope = document) {
    scope.querySelectorAll('i[data-icon]').forEach((el) => {
      el.outerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 18);
    });
  }

  // ---------- Safe HTML ----------
  /** ALWAYS escape user text before putting it into innerHTML (prevents XSS). */
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const $ = (sel, scope = document) => scope.querySelector(sel);
  const $$ = (sel, scope = document) => [...scope.querySelectorAll(sel)];

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  function timeAgo(iso) {
    const s = Math.max(1, (Date.now() - new Date(iso).getTime()) / 1000);
    const units = [[31536000, 'year'], [2592000, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']];
    for (const [sec, name] of units) {
      if (s >= sec) { const n = Math.floor(s / sec); return `${n} ${name}${n > 1 ? 's' : ''} ago`; }
    }
    return 'just now';
  }

  // ---------- Toasts ----------
  function toast(message, type = 'info', ms = 3200) {
    const host = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const ic = { success: 'check', error: 'close', info: 'sparkles' }[type] || 'sparkles';
    el.innerHTML = `<span class="toast-icon">${icon(ic, 16)}</span><span>${esc(message)}</span>`;
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
  }

  // ---------- Modal ----------
  /**
   * Open a modal. `render(body, close)` fills it. Returns a promise that
   * resolves with whatever value `close(value)` is called with.
   */
  function modal({ title, render, wide = false }) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <header class="modal-head"><h2>${esc(title)}</h2>
            <button class="icon-btn" data-close aria-label="Close">${icon('close')}</button></header>
          <div class="modal-body"></div>
        </div>`;
      const previousFocus = document.activeElement;
      const close = (value) => {
        backdrop.classList.remove('show');
        document.removeEventListener('keydown', onKey, true);
        setTimeout(() => backdrop.remove(), 200);
        if (previousFocus && previousFocus.focus) previousFocus.focus();
        resolve(value);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
      document.addEventListener('keydown', onKey, true);
      backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(null); });
      backdrop.querySelector('[data-close]').onclick = () => close(null);
      document.body.appendChild(backdrop);
      render(backdrop.querySelector('.modal-body'), close);
      requestAnimationFrame(() => {
        backdrop.classList.add('show');
        const first = backdrop.querySelector('input, button:not([data-close]), select, textarea');
        if (first) first.focus();
      });
    });
  }

  function confirmDialog(message, { okText = 'Delete', danger = true } = {}) {
    return modal({
      title: 'Are you sure?',
      render(body, close) {
        body.innerHTML = `<p class="muted">${esc(message)}</p>
          <div class="modal-actions"><button class="btn btn-ghost" data-no>Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${esc(okText)}</button></div>`;
        body.querySelector('[data-no]').onclick = () => close(false);
        body.querySelector('[data-yes]').onclick = () => close(true);
      },
    });
  }

  /** Download a Blob as a file. */
  function downloadBlob(blob, filename) {
    if (isNativeApp()) return nativeSave(blob, filename);
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- inside the App Store / Play Store app ----------
  // Phone web views ignore <a download>, so the app saves the file to its
  // cache folder and opens the share sheet (Save Image, Files, WhatsApp...).
  function isNativeApp() {
    const C = root.Capacitor;
    return !!(C && C.isNativePlatform && C.isNativePlatform());
  }

  function nativePlugin(name) {
    const C = root.Capacitor;
    return (C.Plugins && C.Plugins[name]) || C.registerPlugin(name);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  async function nativeSave(blob, filename) {
    try {
      const data = await blobToBase64(blob);
      const saved = await nativePlugin('Filesystem').writeFile({ path: filename, data, directory: 'CACHE' });
      await nativePlugin('Share').share({ title: filename, files: [saved.uri] });
    } catch (err) {
      if (!/cancel/i.test(err && err.message)) toast('Could not save the file: ' + (err.message || err), 'error');
    }
  }

  const slug = (s) => String(s || 'poster').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'poster';

  /** Read an uploaded image file, shrink it, return a JPEG/PNG data URL. */
  function fileToDataUrl(file, maxSide = 1600) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) return reject(new Error('Please choose an image file.'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That image could not be opened.'));
        img.onload = () => {
          const s = Math.min(1, maxSide / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          const png = file.type === 'image/png' || file.type === 'image/svg+xml';
          resolve({ src: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86), width: c.width, height: c.height, canvas: c });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  PF.ui = { icon, hydrateIcons, esc, $, $$, debounce, timeAgo, toast, modal, confirmDialog, downloadBlob, isNativeApp, slug, fileToDataUrl };
})(typeof self !== 'undefined' ? self : this);
