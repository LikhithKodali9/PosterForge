/*
 * editor.js - The poster editor.
 *
 * How it is organised:
 *   - STATE:     this.doc (the poster JSON), this.selectedId, this.zoom
 *   - RENDERING: two stacked canvases. `canvas` draws the poster,
 *                `overlay` draws editor-only things (selection box, handles,
 *                snap guides, other people's cursors).
 *   - INPUT:     pointer events on the overlay -> move / resize / rotate.
 *   - PANELS:    left (add things, layers) and right (properties of the
 *                selected layer). Inputs use data-bind="prop" so one generic
 *                handler can update any property.
 *   - HISTORY:   every finished change calls commit(), which pushes an undo
 *                snapshot, schedules an autosave and broadcasts to live peers.
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});
  const { model, geo, render, ui } = PF;
  const { icon, esc, $, $$ } = ui;

  const FONTS = ['Space Grotesk', 'Inter', 'Playfair Display', 'DM Serif Display', 'Bebas Neue', 'Archivo Black', 'JetBrains Mono', 'Pacifico', 'Georgia', 'Arial'];
  const SWATCHES = ['#ffffff', '#111111', '#7c5cff', '#ff5c8a', '#ffc85c', '#5ce1ff', '#34d399', '#e63322', '#3b82f6', '#f2efe8'];
  const HANDLE = 9; // handle size in screen pixels

  class Editor {
    constructor(container, poster, user) {
      this.el = container;
      this.poster = poster;
      this.user = user;
      this.doc = model.normalizeDocument(poster.doc);
      this.title = poster.title;
      this.selectedId = null;
      this.hoverId = null;
      this.zoom = 0.5;
      this.guides = [];
      this.peers = [];
      this.cursors = new Map(); // peer id -> { x, y, peer, at }
      this.history = new PF.History();
      this.history.reset(this.doc);
      this.dirty = false;
      this.clipboard = null;
      this.editingTextId = null;
      this.leftTab = 'elements';
      this.renderQueued = false;
      this.bound = []; // listeners to remove on destroy

      this.mountDom();
      this.refreshTextBoxes(); // text heights depend on fonts, so measure them now
      this.fitZoom();
      this.renderPanels();
      this.bindEvents();
      this.scheduleRender();
      this.startLive();
      this.setSaveStatus('saved');
    }

    // =====================================================================
    // DOM
    // =====================================================================
    mountDom() {
      const tpl = document.getElementById('tpl-editor');
      this.el.innerHTML = '';
      this.el.appendChild(tpl.content.cloneNode(true));
      ui.hydrateIcons(this.el);
      this.canvas = $('.poster-canvas', this.el);
      this.overlay = $('.overlay-canvas', this.el);
      this.stage = $('.stage', this.el);
      this.stageInner = $('.stage-inner', this.el);
      this.ctx = this.canvas.getContext('2d');
      this.octx = this.overlay.getContext('2d');
      $('.title-input', this.el).value = this.title;
      $('[data-mode-badge]', this.el).textContent = PF.api.mode === 'server' ? 'Server' : 'Demo';
    }

    /** Add a listener and remember it so destroy() can remove it. */
    on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      this.bound.push(() => target.removeEventListener(type, fn, opts));
    }

    bindEvents() {
      // Top bar
      this.on($('[data-action="undo"]', this.el), 'click', () => this.undo());
      this.on($('[data-action="redo"]', this.el), 'click', () => this.redo());
      this.on($('[data-action="zoom-in"]', this.el), 'click', () => this.setZoom(this.zoom * 1.2));
      this.on($('[data-action="zoom-out"]', this.el), 'click', () => this.setZoom(this.zoom / 1.2));
      this.on($('[data-action="zoom-fit"]', this.el), 'click', () => { this.fitZoom(); this.scheduleRender(); });
      this.on($('[data-action="save"]', this.el), 'click', () => this.save(true));
      this.on($('[data-action="share"]', this.el), 'click', () => this.openShare());
      this.on($('[data-action="shortcuts"]', this.el), 'click', () => this.openShortcuts());
      this.on($('[data-action="export"]', this.el), 'click', (e) => { e.stopPropagation(); $('.export-menu', this.el).classList.toggle('open'); });
      this.on(document, 'click', () => $('.export-menu', this.el)?.classList.remove('open'));
      $$('.export-menu [data-export]', this.el).forEach((b) => this.on(b, 'click', () => this.exportAs(b.dataset.export)));

      const titleInput = $('.title-input', this.el);
      this.on(titleInput, 'input', () => { this.title = titleInput.value.slice(0, 80); this.markDirty(); });
      this.on(titleInput, 'keydown', (e) => { if (e.key === 'Enter') titleInput.blur(); });

      // Left rail tabs
      $$('.rail-tab', this.el).forEach((b) => this.on(b, 'click', () => { this.leftTab = b.dataset.tab; this.renderLeft(); }));

      // Canvas pointer input
      this.on(this.overlay, 'pointerdown', (e) => this.onPointerDown(e));
      this.on(window, 'pointermove', (e) => this.onPointerMove(e));
      this.on(window, 'pointerup', (e) => this.onPointerUp(e));
      this.on(this.overlay, 'dblclick', (e) => this.onDoubleClick(e));
      this.on(this.stage, 'wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return; // normal scroll pans
        e.preventDefault();
        this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      }, { passive: false });
      this.on(this.stage, 'pointerdown', (e) => { if (e.target === this.stage || e.target === this.stageInner) this.select(null); });

      // Drag & drop images onto the canvas
      this.on(this.stage, 'dragover', (e) => { e.preventDefault(); this.stage.classList.add('drop-hover'); });
      this.on(this.stage, 'dragleave', () => this.stage.classList.remove('drop-hover'));
      this.on(this.stage, 'drop', (e) => {
        e.preventDefault(); this.stage.classList.remove('drop-hover');
        const f = e.dataTransfer.files[0];
        if (f) this.addImageFile(f);
      });

      // Paste images from the clipboard
      this.on(window, 'paste', (e) => {
        if (this.isTyping(e)) return;
        const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
        if (item) { e.preventDefault(); this.addImageFile(item.getAsFile()); }
      });

      this.on(window, 'keydown', (e) => this.onKey(e));
      this.on(window, 'resize', ui.debounce(() => this.scheduleRender(), 100));
      this.on(window, 'beforeunload', (e) => { if (this.dirty) { this.save(); e.preventDefault(); e.returnValue = ''; } });

      // Redraw when images or web fonts finish loading.
      this.imgListener = () => { this.refreshTextBoxes(); this.syncPositionInputs(); this.scheduleRender(); };
      render.onImageLoad(this.imgListener);
      if (document.fonts) this.on(document.fonts, 'loadingdone', this.imgListener);

      // Panels use event delegation (one listener for many inputs).
      const right = $('.panel-right', this.el), left = $('.panel-left', this.el);
      this.on(right, 'input', (e) => this.onPanelInput(e));
      this.on(right, 'change', (e) => this.onPanelInput(e, true));
      this.on(right, 'click', (e) => this.onPanelClick(e));
      this.on(left, 'click', (e) => this.onLeftClick(e));
      this.on(left, 'change', (e) => this.onLeftChange(e));
      this.bindLayerDrag(left);

      this.autosave = ui.debounce(() => this.save(), 1500);
    }

    destroy() {
      if (this.dirty) this.save();
      this.bound.forEach((off) => off());
      render.offImageLoad(this.imgListener);
      if (this.live) this.live.close();
    }

    isTyping(e) {
      const t = e.target;
      return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    }

    // =====================================================================
    // Selection, changes, history
    // =====================================================================
    get selected() { return this.selectedId ? model.findLayer(this.doc, this.selectedId) : null; }

    select(id) {
      if (this.editingTextId && id !== this.editingTextId) this.finishTextEdit();
      this.selectedId = id;
      this.el.classList.toggle('has-selection', !!id); // mobile shows properties instead of tools
      this.renderRight();
      this.renderLayers();
      this.scheduleRender();
    }

    /** Call after any finished change. `key` merges rapid edits into one undo step. */
    commit(key = null) {
      this.refreshTextBoxes();
      if (this.history.push(this.doc, key)) {
        this.markDirty();
        if (this.live) this.live.sendDoc(this.doc, this.title);
      }
      this.updateUndoButtons();
    }

    markDirty() {
      this.dirty = true;
      this.setSaveStatus('unsaved');
      this.autosave();
    }

    undo() {
      const state = this.history.undo();
      if (!state) return;
      this.applyDoc(state);
      this.markDirty();
      if (this.live) this.live.sendDoc(this.doc, this.title);
    }

    redo() {
      const state = this.history.redo();
      if (!state) return;
      this.applyDoc(state);
      this.markDirty();
      if (this.live) this.live.sendDoc(this.doc, this.title);
    }

    /** Replace the whole document (undo/redo, template, live update). */
    applyDoc(doc) {
      this.doc = doc;
      this.refreshTextBoxes();
      if (this.selectedId && !model.findLayer(doc, this.selectedId)) this.selectedId = null;
      this.updateUndoButtons();
      this.renderPanels();
      this.scheduleRender();
    }

    updateUndoButtons() {
      $('[data-action="undo"]', this.el).disabled = !this.history.canUndo();
      $('[data-action="redo"]', this.el).disabled = !this.history.canRedo();
    }

    /** Text layers get their height from their content. */
    refreshTextBoxes() {
      this.doc.layers.forEach((l) => { if (l.type === 'text') l.h = render.measureTextHeight(this.ctx, l); });
    }

    addLayer(type, props = {}) {
      const d = this.doc;
      const layer = model.createLayer(type, props);
      // Centre new layers on the poster unless a position was given.
      if (props.x === undefined) { layer.x = (d.width - layer.w) / 2; layer.y = (d.height - layer.h) / 2; }
      if (type === 'text') layer.h = render.measureTextHeight(this.ctx, layer);
      d.layers.push(layer);
      this.commit();
      this.select(layer.id);
      return layer;
    }

    deleteSelected() {
      const l = this.selected;
      if (!l) return;
      model.removeLayer(this.doc, l.id);
      this.selectedId = null;
      this.commit();
      this.renderPanels();
      this.scheduleRender();
      ui.toast(`Deleted “${l.name}”`, 'info', 1800);
    }

    duplicateSelected() {
      const l = this.selected;
      if (!l) return;
      const copy = model.duplicateLayer(this.doc, l.id);
      this.commit();
      this.select(copy.id);
    }

    arrange(dir) {
      const l = this.selected;
      if (!l) return;
      if (dir === 'front') model.reorderLayer(this.doc, l.id, this.doc.layers.length);
      else if (dir === 'back') model.reorderLayer(this.doc, l.id, 0);
      else model.moveLayer(this.doc, l.id, dir);
      this.commit();
      this.renderLayers();
      this.scheduleRender();
    }

    async addImageFile(file) {
      try {
        const { src, width, height } = await ui.fileToDataUrl(file);
        const max = Math.min(this.doc.width, this.doc.height) * 0.6;
        const s = Math.min(1, max / Math.max(width, height));
        this.addLayer('image', { src, w: width * s, h: height * s, name: file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Image' });
        ui.toast('Image added', 'success', 1500);
      } catch (err) { ui.toast(err.message, 'error'); }
    }

    // =====================================================================
    // Rendering
    // =====================================================================
    fitZoom() {
      const r = this.stage.getBoundingClientRect();
      const pad = 80;
      const z = Math.min((r.width - pad) / this.doc.width, (r.height - pad) / this.doc.height);
      this.zoom = Math.max(0.05, Math.min(2, z || 0.5));
      this.updateZoomLabel();
    }

    setZoom(z) {
      this.zoom = Math.max(0.05, Math.min(4, z));
      this.updateZoomLabel();
      this.scheduleRender();
    }

    updateZoomLabel() { $('.zoom-label', this.el).textContent = Math.round(this.zoom * 100) + '%'; }

    scheduleRender() {
      if (this.renderQueued) return;
      this.renderQueued = true;
      requestAnimationFrame(() => { this.renderQueued = false; this.draw(); });
    }

    draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(this.doc.width * this.zoom), h = Math.round(this.doc.height * this.zoom);
      [this.canvas, this.overlay].forEach((c) => {
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
        }
        c.style.width = w + 'px'; c.style.height = h + 'px';
      });
      this.stageInner.style.width = w + 'px';
      this.stageInner.style.height = h + 'px';

      // Hide the text layer being edited (the textarea shows it instead).
      const editing = this.editingTextId && model.findLayer(this.doc, this.editingTextId);
      if (editing) editing.hidden = true;
      render.drawDocument(this.ctx, this.doc, { scale: this.zoom * dpr });
      if (editing) editing.hidden = false;
      this.drawOverlay(dpr);
    }

    drawOverlay(dpr) {
      const o = this.octx, z = this.zoom;
      o.setTransform(dpr, 0, 0, dpr, 0, 0);
      o.clearRect(0, 0, this.overlay.width, this.overlay.height);
      const S = (p) => ({ x: p.x * z, y: p.y * z }); // poster -> screen
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7c5cff';

      const outline = (l, color, width) => {
        const pts = geo.corners(l).map(S);
        o.beginPath(); pts.forEach((p, i) => (i ? o.lineTo(p.x, p.y) : o.moveTo(p.x, p.y))); o.closePath();
        o.strokeStyle = color; o.lineWidth = width; o.stroke();
      };

      const hover = this.hoverId && this.hoverId !== this.selectedId && model.findLayer(this.doc, this.hoverId);
      if (hover && !hover.hidden) outline(hover, accent, 1);

      const sel = this.selected;
      if (sel && !this.editingTextId) {
        outline(sel, accent, 1.5);
        if (!sel.locked) {
          const handles = geo.handlePositions(sel, 28 / z);
          const top = S(geo.rotatePoint({ x: sel.x + sel.w / 2, y: sel.y }, geo.center(sel), sel.rotation));
          const knob = S(handles.find((h) => h.id === 'rotate'));
          o.beginPath(); o.moveTo(top.x, top.y); o.lineTo(knob.x, knob.y); o.strokeStyle = accent; o.lineWidth = 1; o.stroke();
          handles.forEach((h) => {
            if (sel.type === 'text' && h.dy !== 0 && h.dx === 0) return; // text height is automatic
            const p = S(h);
            o.beginPath();
            if (h.id === 'rotate') o.arc(p.x, p.y, HANDLE / 1.6, 0, Math.PI * 2);
            else o.rect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE);
            o.fillStyle = '#ffffff'; o.fill();
            o.strokeStyle = accent; o.lineWidth = 1.5; o.stroke();
          });
        }
        // Size label under the selection
        const b = geo.bounds(sel);
        const label = `${Math.round(sel.w)} × ${Math.round(sel.h)}${sel.rotation ? ` · ${Math.round(sel.rotation)}°` : ''}`;
        o.font = '600 11px Inter, system-ui, sans-serif';
        const tw = o.measureText(label).width + 12;
        const lx = (b.x + b.w / 2) * z - tw / 2, ly = (b.y + b.h) * z + 10;
        o.fillStyle = accent; roundRect(o, lx, ly, tw, 20, 6); o.fill();
        o.fillStyle = '#fff'; o.textBaseline = 'middle'; o.fillText(label, lx + 6, ly + 10);
      }

      // Smart guides (pink lines)
      o.strokeStyle = '#ff3d8b'; o.lineWidth = 1; o.setLineDash([4, 3]);
      this.guides.forEach((g) => {
        o.beginPath();
        if (g.axis === 'x') { o.moveTo(g.at * z, 0); o.lineTo(g.at * z, this.doc.height * z); }
        else { o.moveTo(0, g.at * z); o.lineTo(this.doc.width * z, g.at * z); }
        o.stroke();
      });
      o.setLineDash([]);

      // Other people's cursors
      const now = Date.now();
      this.cursors.forEach((c, id) => {
        if (now - c.at > 5000) { this.cursors.delete(id); return; }
        const x = c.x * z, y = c.y * z;
        o.fillStyle = c.peer.color;
        o.beginPath(); o.moveTo(x, y); o.lineTo(x + 4, y + 16); o.lineTo(x + 8, y + 9); o.lineTo(x + 16, y + 6); o.closePath(); o.fill();
        o.font = '600 11px Inter, system-ui, sans-serif';
        const tw = o.measureText(c.peer.name).width + 10;
        roundRect(o, x + 12, y + 16, tw, 18, 9); o.fill();
        o.fillStyle = '#111'; o.textBaseline = 'middle'; o.fillText(c.peer.name, x + 17, y + 25);
      });
    }

    // =====================================================================
    // Pointer interaction
    // =====================================================================
    toDoc(e) {
      const r = this.overlay.getBoundingClientRect();
      return { x: (e.clientX - r.left) / this.zoom, y: (e.clientY - r.top) / this.zoom };
    }

    /** Top-most visible layer under point p. */
    layerAt(p) {
      for (let i = this.doc.layers.length - 1; i >= 0; i--) {
        const l = this.doc.layers[i];
        if (!l.hidden && geo.hitTest(l, p, 4 / this.zoom)) return l;
      }
      return null;
    }

    handleAt(p) {
      const sel = this.selected;
      if (!sel || sel.locked) return null;
      const r = (HANDLE + 4) / this.zoom;
      return geo.handlePositions(sel, 28 / this.zoom).find((h) =>
        Math.abs(h.x - p.x) <= r && Math.abs(h.y - p.y) <= r && !(sel.type === 'text' && h.dy !== 0 && h.dx === 0)) || null;
    }

    onPointerDown(e) {
      if (e.button !== 0) return;
      const p = this.toDoc(e);
      const handle = this.handleAt(p);
      if (handle) {
        this.drag = { kind: handle.id === 'rotate' ? 'rotate' : 'resize', handle, start: model.clone(this.selected), p0: p };
      } else {
        const hit = this.layerAt(p);
        if (hit !== this.selected) this.select(hit ? hit.id : null);
        if (hit && !hit.locked) this.drag = { kind: 'move', start: model.clone(hit), p0: p, moved: false };
      }
      if (this.drag) this.overlay.setPointerCapture(e.pointerId);
    }

    onPointerMove(e) {
      const p = this.toDoc(e);
      if (this.live && e.target === this.overlay) this.live.sendCursor(p.x, p.y);
      if (!this.drag) {
        if (e.target !== this.overlay) return;
        const handle = this.handleAt(p);
        const hit = handle ? null : this.layerAt(p);
        this.overlay.style.cursor = handle ? handle.cursor : hit ? (hit.locked ? 'not-allowed' : 'move') : 'default';
        const newHover = hit ? hit.id : null;
        if (newHover !== this.hoverId) { this.hoverId = newHover; this.scheduleRender(); }
        return;
      }
      const l = this.selected;
      if (!l) return;
      const { start, p0 } = this.drag;

      if (this.drag.kind === 'move') {
        let nx = start.x + (p.x - p0.x), ny = start.y + (p.y - p0.y);
        this.drag.moved = true;
        this.guides = [];
        if (!e.altKey) { // hold Alt to disable snapping
          const box = geo.bounds(Object.assign({}, start, { x: nx, y: ny }));
          const targets = [{ x: 0, y: 0, w: this.doc.width, h: this.doc.height }]
            .concat(this.doc.layers.filter((o) => o.id !== l.id && !o.hidden).map(geo.bounds));
          const snap = geo.snapMove(box, targets, 6 / this.zoom);
          nx += snap.x - box.x; ny += snap.y - box.y;
          this.guides = snap.guides;
        }
        l.x = Math.round(nx * 10) / 10; l.y = Math.round(ny * 10) / 10;
      } else if (this.drag.kind === 'resize') {
        const keep = e.shiftKey || l.type === 'image';
        Object.assign(l, geo.resizeFromHandle(start, this.drag.handle, p, { keepRatio: keep }));
        if (l.type === 'text') { l.y = start.y; l.h = render.measureTextHeight(this.ctx, l); }
      } else if (this.drag.kind === 'rotate') {
        l.rotation = geo.rotationFromPoint(l, p, e.shiftKey ? 15 : 0);
        this.overlay.style.cursor = 'grabbing';
      }
      this.syncPositionInputs();
      this.scheduleRender();
    }

    onPointerUp() {
      if (!this.drag) return;
      const changed = this.drag.kind !== 'move' || this.drag.moved;
      this.drag = null;
      this.guides = [];
      if (changed) this.commit();
      this.scheduleRender();
    }

    onDoubleClick(e) {
      const hit = this.layerAt(this.toDoc(e));
      if (hit && hit.type === 'text' && !hit.locked) this.startTextEdit(hit);
    }

    // ---------- Inline text editing ----------
    startTextEdit(l) {
      this.select(l.id);
      this.editingTextId = l.id;
      const ta = document.createElement('textarea');
      ta.className = 'inline-text';
      ta.value = l.text;
      const z = this.zoom;
      Object.assign(ta.style, {
        left: l.x * z + 'px', top: l.y * z + 'px', width: l.w * z + 'px', minHeight: l.h * z + 'px',
        font: render.fontString(Object.assign({}, l, { fontSize: l.fontSize * z })),
        lineHeight: l.lineHeight, textAlign: l.align,
        color: typeof l.fill === 'string' ? l.fill : (l.fill.stops?.[0]?.color || '#fff'),
        transform: `rotate(${l.rotation || 0}deg)`, textTransform: l.uppercase ? 'uppercase' : 'none',
        paddingTop: ((l.fontSize * l.lineHeight - l.fontSize) / 2) * z + 'px',
      });
      const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
      ta.addEventListener('input', () => { l.text = ta.value; grow(); this.syncTextarea(); });
      ta.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); this.finishTextEdit(); }
        ev.stopPropagation();
      });
      ta.addEventListener('blur', () => this.finishTextEdit());
      this.stageInner.appendChild(ta);
      this.textarea = ta;
      grow();
      ta.focus(); ta.select();
      this.scheduleRender();
    }

    syncTextarea() {
      const box = $('[data-bind="text"]', this.el);
      if (box && document.activeElement !== box) box.value = this.selected?.text ?? '';
    }

    finishTextEdit() {
      if (!this.editingTextId) return;
      this.editingTextId = null;
      const ta = this.textarea;
      this.textarea = null;
      if (ta) ta.remove();
      this.commit('text');
      this.renderRight();
      this.renderLayers();
      this.scheduleRender();
    }

    // =====================================================================
    // Keyboard shortcuts
    // =====================================================================
    onKey(e) {
      if (this.isTyping(e) || document.querySelector('.modal-backdrop')) {
        // Still allow Ctrl+S while typing.
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.save(true); }
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const l = this.selected;

      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); this.redo(); return; }
      if (mod && k === 's') { e.preventDefault(); this.save(true); return; }
      if (mod && k === 'd') { e.preventDefault(); this.duplicateSelected(); return; }
      if (mod && k === 'c' && l) { this.clipboard = model.clone(l); ui.toast('Copied layer', 'info', 1200); return; }
      if (mod && k === 'v' && this.clipboard) {
        const copy = Object.assign(model.clone(this.clipboard), { id: model.uid(), x: this.clipboard.x + 30, y: this.clipboard.y + 30 });
        this.clipboard = copy;
        this.doc.layers.push(copy); this.commit(); this.select(copy.id); return;
      }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); this.setZoom(this.zoom * 1.2); return; }
      if (mod && k === '-') { e.preventDefault(); this.setZoom(this.zoom / 1.2); return; }
      if (mod && k === '0') { e.preventDefault(); this.fitZoom(); this.scheduleRender(); return; }
      if (mod) return;

      if ((k === 'delete' || k === 'backspace') && l) { e.preventDefault(); this.deleteSelected(); return; }
      if (k === 'escape') { this.select(null); return; }
      if (k === 'enter' && l && l.type === 'text') { e.preventDefault(); this.startTextEdit(l); return; }
      if (k === ']') { this.arrange(1); return; }
      if (k === '[') { this.arrange(-1); return; }
      if (k === '?') { this.openShortcuts(); return; }
      if (k === 't') { this.addLayer('text'); return; }
      if (k === 'r') { this.addLayer('rect'); return; }
      if (k === 'o') { this.addLayer('ellipse'); return; }

      const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
      if (arrows[k] && l && !l.locked) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        l.x += arrows[k][0] * step; l.y += arrows[k][1] * step;
        this.syncPositionInputs();
        this.commit('nudge');
        this.scheduleRender();
      }
    }

    // =====================================================================
    // Panels
    // =====================================================================
    renderPanels() { this.renderLeft(); this.renderRight(); }

    renderLeft() {
      $$('.rail-tab', this.el).forEach((b) => b.classList.toggle('active', b.dataset.tab === this.leftTab));
      const body = $('.panel-left-body', this.el);
      const t = this.leftTab;
      if (t === 'templates') {
        body.innerHTML = `<h3 class="panel-title">Templates</h3><p class="panel-hint">Replaces your current design (you can undo).</p>
          <div class="template-grid">${PF.templates.TEMPLATES.map((tp) => `
            <button class="template-tile" data-template="${tp.id}" title="${esc(tp.name)}">
              <canvas data-thumb="${tp.id}"></canvas><span>${esc(tp.name)}</span></button>`).join('')}</div>`;
        PF.templates.TEMPLATES.forEach((tp) => drawThumb($(`canvas[data-thumb="${tp.id}"]`, body), tp.build(), 150));
      } else if (t === 'elements') {
        body.innerHTML = `<h3 class="panel-title">Shapes</h3>
          <div class="tile-grid">${['rect', 'ellipse', 'triangle', 'star', 'line'].map((s) => `
            <button class="tile" data-add="${s}">${icon(s, 26)}<span>${{ rect: 'Rectangle', ellipse: 'Circle', triangle: 'Triangle', star: 'Star', line: 'Line' }[s]}</span></button>`).join('')}
          </div>
          <h3 class="panel-title">Quick colours</h3>
          <div class="swatch-row">${SWATCHES.map((c) => `<button class="swatch" style="--c:${c}" data-quick-color="${c}" title="${c}"></button>`).join('')}</div>
          <p class="panel-hint">Click a swatch to recolour the selected layer.</p>`;
      } else if (t === 'text') {
        body.innerHTML = `<h3 class="panel-title">Add text</h3>
          <button class="text-preset" data-text-preset="heading" style="font:700 28px 'Space Grotesk'">Add a heading</button>
          <button class="text-preset" data-text-preset="sub" style="font:600 18px Inter">Add a subheading</button>
          <button class="text-preset" data-text-preset="body" style="font:400 14px Inter">Add body text</button>
          <h3 class="panel-title">Font combos</h3>
          <button class="text-preset combo" data-text-preset="display"><b style="font:400 30px 'Bebas Neue'">BIG DISPLAY</b></button>
          <button class="text-preset combo" data-text-preset="serif"><b style="font:italic 700 24px 'Playfair Display'">Elegant serif</b></button>
          <button class="text-preset combo" data-text-preset="mono"><b style="font:700 18px 'JetBrains Mono'">&gt; code_style</b></button>
          <button class="text-preset combo" data-text-preset="script"><b style="font:400 24px 'Pacifico'">Hand script</b></button>`;
      } else if (t === 'uploads') {
        body.innerHTML = `<h3 class="panel-title">Images</h3>
          <label class="dropzone">${icon('upload', 28)}<strong>Upload an image</strong><span>or drag & drop / paste onto the canvas</span>
            <input type="file" accept="image/*" data-upload hidden></label>
          <h3 class="panel-title">Palette from image ${icon('sparkles', 14)}</h3>
          <p class="panel-hint">${PF.api.mode === 'server' ? 'Colours are extracted by the Java service (k-means).' : 'Colours are extracted in your browser with k-means clustering.'}</p>
          <label class="btn btn-ghost btn-block">${icon('palette')} Choose photo<input type="file" accept="image/*" data-palette hidden></label>
          <div class="palette-result"></div>`;
      } else if (t === 'layers') {
        body.innerHTML = `<h3 class="panel-title">Layers <span class="count">${this.doc.layers.length}</span></h3><ul class="layer-list"></ul>
          <p class="panel-hint">Drag to reorder. Top of the list = front.</p>`;
        this.renderLayers();
      }
    }

    renderLayers() {
      const list = $('.layer-list', this.el);
      if (!list) return;
      if (!this.doc.layers.length) {
        list.innerHTML = `<li class="empty-mini">${icon('layers', 28)}<span>No layers yet. Add text or a shape to start.</span></li>`;
        return;
      }
      list.innerHTML = [...this.doc.layers].reverse().map((l) => `
        <li class="layer-item ${l.id === this.selectedId ? 'active' : ''} ${l.hidden ? 'is-hidden' : ''}" data-layer="${l.id}" draggable="true">
          <span class="layer-icon">${icon(l.type, 16)}</span>
          <span class="layer-name">${esc(l.type === 'text' ? l.text.split('\n')[0] || 'Text' : l.name)}</span>
          <button class="icon-btn sm" data-layer-toggle="hidden" title="${l.hidden ? 'Show' : 'Hide'}">${icon(l.hidden ? 'eyeOff' : 'eye', 15)}</button>
          <button class="icon-btn sm" data-layer-toggle="locked" title="${l.locked ? 'Unlock' : 'Lock'}">${icon(l.locked ? 'lock' : 'unlock', 15)}</button>
        </li>`).join('');
      const count = $('.panel-left .count', this.el);
      if (count) count.textContent = this.doc.layers.length;
    }

    bindLayerDrag(left) {
      let dragId = null;
      this.on(left, 'dragstart', (e) => {
        const li = e.target.closest('[data-layer]'); if (!li) return;
        dragId = li.dataset.layer; li.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      this.on(left, 'dragover', (e) => {
        const li = e.target.closest('[data-layer]'); if (!li || !dragId) return;
        e.preventDefault();
        $$('.layer-item', left).forEach((x) => x.classList.remove('drop-above', 'drop-below'));
        const r = li.getBoundingClientRect();
        li.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-above' : 'drop-below');
      });
      this.on(left, 'drop', (e) => {
        const li = e.target.closest('[data-layer]'); if (!li || !dragId) return;
        e.preventDefault();
        const r = li.getBoundingClientRect();
        const above = e.clientY < r.top + r.height / 2;
        const targetIdx = this.doc.layers.findIndex((l) => l.id === li.dataset.layer);
        const fromIdx = this.doc.layers.findIndex((l) => l.id === dragId);
        // The list is shown reversed (front on top), so "above" means a higher index.
        let to = above ? targetIdx + 1 : targetIdx;
        if (fromIdx < to) to -= 1;
        model.reorderLayer(this.doc, dragId, to);
        dragId = null;
        this.commit(); this.renderLayers(); this.scheduleRender();
      });
      this.on(left, 'dragend', () => { dragId = null; $$('.layer-item', left).forEach((x) => x.classList.remove('dragging', 'drop-above', 'drop-below')); });
    }

    onLeftClick(e) {
      const b = e.target.closest('button, [data-layer]');
      if (!b) return;
      if (b.dataset.add) return this.addLayer(b.dataset.add);
      if (b.dataset.quickColor) {
        const l = this.selected;
        if (!l) { this.doc.background = b.dataset.quickColor; }
        else if (l.type !== 'image') l.fill = b.dataset.quickColor;
        this.commit(); this.renderRight(); this.scheduleRender();
        return;
      }
      if (b.dataset.template) {
        const tp = PF.templates.get(b.dataset.template);
        this.applyDoc(tp.build()); this.commit();
        ui.toast(`Applied “${tp.name}”`, 'success', 1600);
        return;
      }
      if (b.dataset.textPreset) {
        const presets = {
          heading: { text: 'Add a heading', fontSize: 110, fontWeight: 700, fontFamily: 'Space Grotesk', w: 800 },
          sub: { text: 'Add a subheading', fontSize: 56, fontWeight: 600, fontFamily: 'Inter', w: 700 },
          body: { text: 'Add a little bit of body text', fontSize: 34, fontWeight: 400, fontFamily: 'Inter', w: 600 },
          display: { text: 'BIG DISPLAY', fontSize: 180, fontWeight: 400, fontFamily: 'Bebas Neue', w: 800, lineHeight: 0.9 },
          serif: { text: 'Elegant serif', fontSize: 110, fontWeight: 700, italic: true, fontFamily: 'Playfair Display', w: 800 },
          mono: { text: '> code_style', fontSize: 64, fontWeight: 700, fontFamily: 'JetBrains Mono', w: 700 },
          script: { text: 'Hand script', fontSize: 110, fontWeight: 400, fontFamily: 'Pacifico', w: 800, lineHeight: 1.4 },
        };
        const p = presets[b.dataset.textPreset];
        // Pick a text colour that is readable on the background.
        const bg = typeof this.doc.background === 'string' ? this.doc.background : this.doc.background.stops[0].color;
        const fill = /^#[0-9a-f]{3,6}$/i.test(bg) ? PF.palette.readableTextColor(bg) : '#ffffff';
        return this.addLayer('text', Object.assign({ fill, align: 'center' }, p));
      }
      if (b.dataset.paletteColor) {
        const l = this.selected;
        if (l && l.type !== 'image') l.fill = b.dataset.paletteColor; else this.doc.background = b.dataset.paletteColor;
        this.commit(); this.renderRight(); this.scheduleRender();
        return;
      }
      if (b.dataset.paletteApply) {
        this.applyPaletteToDesign(JSON.parse(b.dataset.paletteApply));
        return;
      }
      const li = e.target.closest('[data-layer]');
      if (li) {
        const l = model.findLayer(this.doc, li.dataset.layer);
        const toggle = e.target.closest('[data-layer-toggle]');
        if (toggle) {
          const prop = toggle.dataset.layerToggle;
          l[prop] = !l[prop];
          this.commit(); this.renderLayers(); this.scheduleRender();
          return;
        }
        this.select(l.id);
      }
    }

    async onLeftChange(e) {
      const input = e.target;
      const file = input.files && input.files[0];
      if (!file) return;
      if (input.dataset.upload !== undefined) await this.addImageFile(file);
      if (input.dataset.palette !== undefined) {
        const out = $('.palette-result', this.el);
        out.innerHTML = '<div class="skeleton" style="height:44px"></div>';
        try {
          const { canvas } = await ui.fileToDataUrl(file, 200);
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
          const colors = await PF.api.palette(data, canvas.toDataURL('image/jpeg', 0.8));
          out.innerHTML = `<div class="swatch-row big">${colors.map((c) => `<button class="swatch" style="--c:${c}" data-palette-color="${c}" title="${c}"></button>`).join('')}</div>
            <button class="btn btn-primary btn-block" data-palette-apply='${JSON.stringify(colors)}'>${icon('wand')} Apply to design</button>`;
        } catch (err) { out.innerHTML = `<p class="error-text">${esc(err.message)}</p>`; }
      }
      input.value = '';
    }

    /** Recolour the poster with a palette: background gets the darkest, shapes the rest. */
    applyPaletteToDesign(colors) {
      const lum = (h) => { const n = parseInt(h.slice(1), 16); return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11; };
      const sorted = [...colors].sort((a, b) => lum(a) - lum(b));
      this.doc.background = { type: 'linear', angle: 160, stops: [{ offset: 0, color: sorted[0] }, { offset: 1, color: sorted[1] || sorted[0] }] };
      let i = 0;
      this.doc.layers.forEach((l) => {
        if (l.type === 'text') l.fill = PF.palette.readableTextColor(sorted[0]);
        else if (l.type !== 'image') l.fill = sorted[2 + (i++ % Math.max(1, sorted.length - 2))] || sorted[sorted.length - 1];
      });
      this.commit(); this.renderRight(); this.scheduleRender();
      ui.toast('Palette applied', 'success', 1500);
    }

    // ---------- Right panel (properties) ----------
    renderRight() {
      const body = $('.panel-right', this.el);
      const l = this.selected;
      if (!l) { body.innerHTML = this.docPanelHtml(); return; }

      const num = (prop, label, opts = {}) => `
        <label class="field ${opts.cls || ''}"><span>${label}</span>
          <input type="number" data-bind="${prop}" value="${round(l[prop])}" step="${opts.step || 1}" ${opts.min !== undefined ? `min="${opts.min}"` : ''}></label>`;
      const range = (prop, label, min, max, step, scale = 1) => `
        <label class="field field-range"><span>${label} <output>${Math.round((l[prop] ?? 0) * scale)}</output></span>
          <input type="range" data-bind="${prop}" data-scale="${scale}" min="${min}" max="${max}" step="${step}" value="${l[prop] ?? 0}"></label>`;

      let html = `
        <div class="panel-head"><span class="layer-chip">${icon(l.type, 14)} ${esc(l.type)}</span>
          <input class="name-input" data-bind="name" value="${esc(l.name)}" aria-label="Layer name"></div>
        ${l.locked ? `<div class="notice">${icon('lock', 14)} Locked. Unlock it in the Layers tab to move it.</div>` : ''}
        <section class="prop-group"><h4>Position</h4>
          <div class="grid-2">${num('x', 'X')}${num('y', 'Y')}${num('w', 'W', { min: 1 })}${l.type === 'text' ? `<label class="field"><span>H</span><input type="number" value="${round(l.h)}" disabled title="Text height is automatic"></label>` : num('h', 'H', { min: 1 })}</div>
          <div class="grid-2">${num('rotation', 'Rotate °')}
            <div class="field"><span>Align on page</span><div class="seg">
              <button data-align-page="h" title="Centre horizontally">↔</button><button data-align-page="v" title="Centre vertically">↕</button></div></div></div>
        </section>`;

      if (l.type === 'text') {
        html += `<section class="prop-group"><h4>Text</h4>
          <label class="field"><span>Content</span><textarea data-bind="text" rows="3">${esc(l.text)}</textarea></label>
          <label class="field"><span>Font</span><select data-bind="fontFamily">${FONTS.map((f) => `<option ${f === l.fontFamily ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></label>
          <div class="grid-2">${num('fontSize', 'Size', { min: 4 })}
            <label class="field"><span>Weight</span><select data-bind="fontWeight" data-type="number">${[300, 400, 500, 600, 700, 800, 900].map((w) => `<option ${w === l.fontWeight ? 'selected' : ''}>${w}</option>`).join('')}</select></label></div>
          <div class="field"><span>Style</span><div class="seg">
            ${['left', 'center', 'right'].map((a) => `<button data-set="align" data-value="${a}" class="${l.align === a ? 'on' : ''}" title="Align ${a}">${icon('align' + a[0].toUpperCase() + a.slice(1), 16)}</button>`).join('')}
            <button data-toggle="italic" class="${l.italic ? 'on' : ''}" title="Italic"><i style="font-family:Georgia">I</i></button>
            <button data-toggle="uppercase" class="${l.uppercase ? 'on' : ''}" title="Uppercase">Aa</button></div></div>
          ${range('lineHeight', 'Line height', 0.7, 2.5, 0.05, 100)}
        </section>`;
      }

      if (l.type === 'image') {
        html += `<section class="prop-group"><h4>Image</h4>
          <div class="field"><span>Fit</span><div class="seg">
            <button data-set="fit" data-value="cover" class="${l.fit === 'cover' ? 'on' : ''}">Cover</button>
            <button data-set="fit" data-value="contain" class="${l.fit === 'contain' ? 'on' : ''}">Contain</button></div></div>
          ${range('radius', 'Corner radius', 0, Math.round(Math.min(l.w, l.h) / 2), 1)}
        </section>`;
      } else {
        html += `<section class="prop-group"><h4>Fill</h4>${paintEditor('fill', l.fill)}</section>`;
        html += `<section class="prop-group"><h4>Stroke</h4>
          <div class="grid-2"><label class="field"><span>Colour</span><input type="color" data-bind="stroke" value="${toHex6(l.stroke || '#ffffff')}"></label>
          ${num('strokeWidth', 'Width', { min: 0 })}</div></section>`;
        if (l.type === 'rect') html += `<section class="prop-group">${range('radius', 'Corner radius', 0, Math.round(Math.min(l.w, l.h) / 2), 1)}</section>`;
        if (l.type === 'star') html += `<section class="prop-group"><h4>Star</h4>${range('points', 'Points', 3, 24, 1)}${range('innerRatio', 'Inner size', 0.1, 0.95, 0.01, 100)}</section>`;
      }

      html += `<section class="prop-group"><h4>Effects</h4>
        ${range('opacity', 'Opacity', 0, 1, 0.01, 100)}
        <label class="switch"><input type="checkbox" data-shadow ${l.shadow ? 'checked' : ''}><span></span> Drop shadow</label>
        ${l.shadow ? `<div class="grid-2">
          <label class="field"><span>Colour</span><input type="color" data-shadow-prop="color" value="${toHex6(l.shadow.color)}"></label>
          <label class="field"><span>Blur</span><input type="number" data-shadow-prop="blur" value="${l.shadow.blur}" min="0"></label>
          <label class="field"><span>Offset X</span><input type="number" data-shadow-prop="x" value="${l.shadow.x}"></label>
          <label class="field"><span>Offset Y</span><input type="number" data-shadow-prop="y" value="${l.shadow.y}"></label></div>` : ''}
      </section>
      <section class="prop-group"><h4>Arrange</h4>
        <div class="btn-row">
          <button class="btn btn-ghost sm" data-arrange="front" title="Bring to front">${icon('up', 15)} Front</button>
          <button class="btn btn-ghost sm" data-arrange="back" title="Send to back">${icon('down', 15)} Back</button>
          <button class="btn btn-ghost sm" data-cmd="duplicate" title="Duplicate (Ctrl+D)">${icon('copy', 15)}</button>
          <button class="btn btn-ghost sm danger" data-cmd="delete" title="Delete (Del)">${icon('trash', 15)}</button>
        </div></section>`;
      body.innerHTML = html;
    }

    docPanelHtml() {
      const d = this.doc;
      const preset = model.SIZE_PRESETS.find((p) => p.width === d.width && p.height === d.height);
      return `
        <div class="panel-head"><span class="layer-chip">${icon('template', 14)} Poster</span></div>
        <section class="prop-group"><h4>Size</h4>
          <label class="field"><span>Preset</span><select data-doc-size>
            ${model.SIZE_PRESETS.map((p) => `<option value="${p.id}" ${preset && preset.id === p.id ? 'selected' : ''}>${p.label} (${p.width}×${p.height})</option>`).join('')}
            ${preset ? '' : `<option selected>Custom (${d.width}×${d.height})</option>`}</select></label>
        </section>
        <section class="prop-group"><h4>Background</h4>${paintEditor('background', d.background)}</section>
        <section class="prop-group"><h4>Colours in this design</h4>
          <div class="swatch-row">${model.collectColors(d).slice(0, 12).map((c) => `<span class="swatch static" style="--c:${c}" title="${c}"></span>`).join('') || '<span class="muted">None yet</span>'}</div></section>
        <div class="empty-mini tip">${icon('sparkles', 22)}<span>Tip: double-click text to edit it in place. Hold <kbd>Shift</kbd> to keep proportions, <kbd>Alt</kbd> to stop snapping.</span></div>`;
    }

    /** Re-sync number inputs while dragging (without rebuilding the panel). */
    syncPositionInputs() {
      const l = this.selected; if (!l) return;
      ['x', 'y', 'w', 'h', 'rotation'].forEach((p) => {
        if (p === 'h' && l.type === 'text') { const hInput = $('.panel-right input[disabled]', this.el); if (hInput) hInput.value = round(l.h); }
        const input = $(`.panel-right [data-bind="${p}"]`, this.el);
        if (input && document.activeElement !== input) input.value = round(l[p]);
      });
    }

    onPanelInput(e, isChange = false) {
      const t = e.target;
      const l = this.selected;

      if (t.matches('[data-doc-size]')) {
        const p = model.SIZE_PRESETS.find((x) => x.id === t.value);
        if (p) { model.resizeDocument(this.doc, p.width, p.height); this.commit(); this.fitZoom(); this.renderRight(); this.scheduleRender(); }
        return;
      }

      const paintBox = t.closest('[data-paint]');
      if (paintBox) {
        const key = paintBox.dataset.paint;
        const paint = readPaint(paintBox);
        if (key === 'background') this.doc.background = paint; else if (l) l[key] = paint;
        if (t.type === 'range') { const o = t.closest('label')?.querySelector('output'); if (o) o.textContent = t.value + '°'; }
        this.commit('paint-' + key);
        this.scheduleRender();
        return;
      }

      if (!l) return;
      if (t.matches('[data-shadow]')) {
        l.shadow = t.checked ? { color: '#000000', blur: 30, x: 0, y: 12 } : null;
        this.commit(); this.renderRight(); this.scheduleRender();
        return;
      }
      if (t.matches('[data-shadow-prop]')) {
        const k = t.dataset.shadowProp;
        l.shadow[k] = k === 'color' ? t.value : Number(t.value) || 0;
        this.commit('shadow-' + k); this.scheduleRender();
        return;
      }
      const prop = t.dataset.bind;
      if (!prop) return;
      let value = t.value;
      if (t.type === 'number' || t.type === 'range' || t.dataset.type === 'number') {
        value = parseFloat(value);
        if (!isFinite(value)) return;
        if (['w', 'h', 'fontSize'].includes(prop)) value = Math.max(1, value);
      }
      if (t.type === 'range') {
        const o = t.closest('label').querySelector('output');
        if (o) o.textContent = Math.round(value * Number(t.dataset.scale || 1));
      }
      l[prop] = value;
      if (prop === 'stroke' && !l.strokeWidth) { l.strokeWidth = 4; const sw = $('[data-bind="strokeWidth"]', this.el); if (sw) sw.value = 4; }
      this.commit(prop);
      if (prop === 'name' || prop === 'text') this.renderLayers();
      if (isChange && prop === 'fontFamily') this.renderRight();
      this.scheduleRender();
    }

    onPanelClick(e) {
      const b = e.target.closest('button');
      if (!b) return;
      const l = this.selected;
      if (b.dataset.paintMode) {
        const box = b.closest('[data-paint]');
        const key = box.dataset.paint;
        const current = key === 'background' ? this.doc.background : l[key];
        const colors = typeof current === 'string' ? [current, shiftHue(current)] : current.stops.map((s) => s.color);
        const mode = b.dataset.paintMode;
        const next = mode === 'solid' ? colors[0] : { type: mode, angle: current.angle ?? 135, stops: colors.map((c, i) => ({ offset: i / (colors.length - 1), color: c })) };
        if (key === 'background') this.doc.background = next; else l[key] = next;
        this.commit(); this.renderRight(); this.scheduleRender();
        return;
      }
      if (b.dataset.addStop !== undefined || b.dataset.removeStop !== undefined) {
        const box = b.closest('[data-paint]');
        const key = box.dataset.paint;
        const paint = readPaint(box);
        if (b.dataset.addStop !== undefined && paint.stops.length < 5) paint.stops.push({ offset: 1, color: shiftHue(paint.stops[paint.stops.length - 1].color) });
        if (b.dataset.removeStop !== undefined && paint.stops.length > 2) paint.stops.splice(Number(b.dataset.removeStop), 1);
        paint.stops.forEach((s, i) => (s.offset = i / (paint.stops.length - 1)));
        if (key === 'background') this.doc.background = paint; else l[key] = paint;
        this.commit(); this.renderRight(); this.scheduleRender();
        return;
      }
      if (!l) return;
      if (b.dataset.set) { l[b.dataset.set] = b.dataset.value; this.commit(); this.renderRight(); this.scheduleRender(); return; }
      if (b.dataset.toggle) { l[b.dataset.toggle] = !l[b.dataset.toggle]; this.commit(); this.renderRight(); this.scheduleRender(); return; }
      if (b.dataset.alignPage) {
        const box = geo.bounds(l);
        if (b.dataset.alignPage === 'h') l.x += this.doc.width / 2 - (box.x + box.w / 2);
        else l.y += this.doc.height / 2 - (box.y + box.h / 2);
        this.commit(); this.syncPositionInputs(); this.scheduleRender();
        return;
      }
      if (b.dataset.arrange) return this.arrange(b.dataset.arrange);
      if (b.dataset.cmd === 'duplicate') return this.duplicateSelected();
      if (b.dataset.cmd === 'delete') return this.deleteSelected();
    }

    // =====================================================================
    // Saving
    // =====================================================================
    setSaveStatus(s) {
      this.saveStatus = s;
      const el = $('.save-status', this.el);
      if (!el) return;
      const text = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', error: 'Save failed — retry' }[s];
      el.dataset.state = s;
      el.innerHTML = `<span class="dot"></span>${text}`;
    }

    async save(manual = false) {
      if (this.saving) { this.saveAgain = true; return; }
      if (!this.dirty && !manual) return;
      this.saving = true;
      this.dirty = false;
      this.setSaveStatus('saving');
      try {
        const thumbnail = await render.thumbnail(this.doc, 480);
        this.poster = await PF.api.update(this.poster.id, { title: this.title || 'Untitled poster', doc: this.doc, thumbnail });
        this.setSaveStatus(this.dirty ? 'unsaved' : 'saved');
        if (manual) ui.toast('Saved', 'success', 1200);
      } catch (err) {
        this.dirty = true;
        this.setSaveStatus('error');
        ui.toast(err.message, 'error');
      } finally {
        this.saving = false;
        if (this.saveAgain) { this.saveAgain = false; this.save(); }
      }
    }

    // =====================================================================
    // Export
    // =====================================================================
    async exportAs(kind) {
      $('.export-menu', this.el).classList.remove('open');
      const name = ui.slug(this.title);
      try {
        ui.toast('Preparing your file…', 'info', 1200);
        if (kind === 'json') {
          ui.downloadBlob(new Blob([JSON.stringify(this.doc, null, 2)], { type: 'application/json' }), name + '.json');
        } else if (kind === 'png' || kind === 'png2' || kind === 'jpg') {
          const c = await render.renderToCanvas(this.doc, kind === 'png2' ? 2 : 1);
          const type = kind === 'jpg' ? 'image/jpeg' : 'image/png';
          const blob = await new Promise((r) => c.toBlob(r, type, 0.92));
          ui.downloadBlob(blob, `${name}${kind === 'png2' ? '@2x' : ''}.${kind === 'jpg' ? 'jpg' : 'png'}`);
        } else if (kind === 'pdf') {
          const scale = Math.min(2, 3000 / Math.max(this.doc.width, this.doc.height));
          const c = await render.renderToCanvas(this.doc, scale);
          const jpeg = PF.pdf.dataUrlToBytes(c.toDataURL('image/jpeg', 0.92));
          const bytes = PF.pdf.buildPdf(jpeg, c.width, c.height, PF.pdf.pxToPt(this.doc.width), PF.pdf.pxToPt(this.doc.height), { title: this.title });
          ui.downloadBlob(new Blob([bytes], { type: 'application/pdf' }), name + '.pdf');
        } else if (kind === 'server') {
          if (this.dirty) await this.save();
          const blob = await PF.api.renderPng(this.poster.id, 2);
          ui.downloadBlob(blob, name + '@server.png');
        }
        ui.toast('Downloaded!', 'success', 1500);
      } catch (err) {
        ui.toast('Export failed: ' + err.message, 'error');
      }
    }

    // =====================================================================
    // Share & live
    // =====================================================================
    openShare() {
      const base = location.href.split('#')[0];
      const viewUrl = `${base}#/p/${this.poster.id}`;
      ui.modal({
        title: 'Share your poster',
        render: (body) => {
          const draw = () => {
            const isPublic = this.poster.visibility === 'public';
            body.innerHTML = `
              <div class="share-row">
                <div><strong>${icon('globe', 16)} Public in gallery</strong><p class="muted">Anyone can view, like and remix it.</p></div>
                <label class="switch big"><input type="checkbox" data-public ${isPublic ? 'checked' : ''}><span></span></label>
              </div>
              <label class="field"><span>Live view link ${isPublic ? '' : '<em class="muted">(only you can open it while private)</em>'}</span>
                <div class="copy-field"><input readonly value="${esc(viewUrl)}"><button class="btn btn-primary" data-copy>${icon('copy', 15)} Copy</button></div></label>
              <div class="live-explainer">${icon('users', 20)}<p><strong>Watch it being made, live.</strong> People who open the link see every change you make in real time.
              ${PF.api.mode === 'server' ? 'Powered by WebSockets.' : 'In demo mode this works between tabs of this browser (BroadcastChannel). Try opening the link in a new tab!'}</p></div>`;
            body.querySelector('[data-copy]').onclick = async () => {
              try { await navigator.clipboard.writeText(viewUrl); ui.toast('Link copied', 'success', 1500); }
              catch { body.querySelector('.copy-field input').select(); }
            };
            body.querySelector('[data-public]').onchange = async (e) => {
              try {
                this.poster = await PF.api.update(this.poster.id, { visibility: e.target.checked ? 'public' : 'private' });
                ui.toast(e.target.checked ? 'Published to the gallery 🎉' : 'Poster is private now', 'success');
                draw();
              } catch (err) { ui.toast(err.message, 'error'); e.target.checked = !e.target.checked; }
            };
          };
          draw();
        },
      });
    }

    openShortcuts() {
      const rows = [
        ['Undo / Redo', 'Ctrl Z / Ctrl Shift Z'], ['Save', 'Ctrl S'], ['Duplicate', 'Ctrl D'], ['Copy / Paste layer', 'Ctrl C / Ctrl V'],
        ['Delete', 'Del'], ['Nudge (10px with Shift)', 'Arrow keys'], ['Edit text', 'Enter or double-click'],
        ['Forward / Backward', '] / ['], ['Add text / rect / circle', 'T / R / O'], ['Zoom', 'Ctrl + / Ctrl − / Ctrl 0'],
        ['Keep ratio / snap rotation', 'Hold Shift'], ['Disable snapping', 'Hold Alt'], ['Deselect', 'Esc'],
      ];
      ui.modal({
        title: 'Keyboard shortcuts',
        render: (body) => {
          body.innerHTML = `<table class="shortcuts">${rows.map(([a, k]) => `<tr><td>${a}</td><td>${k.split(' / ').map((x) => `<kbd>${x}</kbd>`).join(' / ')}</td></tr>`).join('')}</table>`;
        },
      });
    }

    startLive() {
      try {
        this.live = new PF.LiveSession(this.poster.id, this.user, (msg) => this.onLive(msg));
      } catch (err) { console.warn('Live mode unavailable', err); }
    }

    onLive(msg) {
      const pill = $('.live-pill', this.el);
      if (msg.type === 'status' && pill) {
        pill.dataset.state = msg.status;
        pill.querySelector('.live-text').textContent = { live: 'Live', connecting: 'Connecting', reconnecting: 'Reconnecting', offline: 'Offline' }[msg.status];
      }
      if (msg.type === 'peers') {
        this.peers = msg.peers;
        const box = $('.peers', this.el);
        box.innerHTML = msg.peers.slice(0, 4).map((p) => `<span class="avatar sm" style="--c:${p.color}" title="${esc(p.name)}">${esc(initials(p.name))}</span>`).join('') +
          (msg.peers.length > 4 ? `<span class="avatar sm more">+${msg.peers.length - 4}</span>` : '');
      }
      if (msg.type === 'cursor') { this.cursors.set(msg.peer.id, { x: msg.x, y: msg.y, peer: msg.peer, at: Date.now() }); this.scheduleRender(); }
      if (msg.type === 'doc' && !this.drag && !this.editingTextId) {
        // Another tab/device of the owner changed the poster.
        this.doc = model.normalizeDocument(msg.doc);
        this.history.push(this.doc, 'remote');
        if (msg.title && msg.title !== this.title) { this.title = msg.title; $('.title-input', this.el).value = msg.title; }
        if (this.selectedId && !model.findLayer(this.doc, this.selectedId)) this.selectedId = null;
        this.renderPanels(); this.updateUndoButtons(); this.scheduleRender();
      }
    }
  }

  // ---------- helpers ----------
  const round = (n) => Math.round((n ?? 0) * 10) / 10;
  const initials = (name) => String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /** <input type=color> only accepts #rrggbb. */
  function toHex6(c) {
    if (typeof c !== 'string') return '#ffffff';
    if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map((x) => x + x).join('');
    const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (m) return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
    return '#ffffff';
  }

  /** A pleasant second colour for a new gradient: rotate the hue a bit. */
  function shiftHue(hex) {
    const h = toHex6(hex);
    const n = parseInt(h.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return '#' + [b, r, g].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  /** HTML for the solid / linear / radial colour picker. */
  function paintEditor(key, paint) {
    const mode = typeof paint === 'string' ? 'solid' : paint.type;
    const tabs = ['solid', 'linear', 'radial'].map((m) => `<button data-paint-mode="${m}" class="${m === mode ? 'on' : ''}">${m[0].toUpperCase() + m.slice(1)}</button>`).join('');
    let inner;
    if (mode === 'solid') {
      inner = `<div class="color-field"><input type="color" data-stop="0" value="${toHex6(paint)}"><code>${esc(toHex6(paint))}</code></div>`;
    } else {
      inner = `<div class="gradient-preview" style="background:${cssPaint(paint)}"></div>
        <div class="stops">${paint.stops.map((s, i) => `<span class="stop"><input type="color" data-stop="${i}" value="${toHex6(s.color)}">
          ${paint.stops.length > 2 ? `<button class="x" data-remove-stop="${i}" title="Remove colour">×</button>` : ''}</span>`).join('')}
          ${paint.stops.length < 5 ? `<button class="icon-btn sm" data-add-stop title="Add colour">${icon('plus', 14)}</button>` : ''}</div>
        ${mode === 'linear' ? `<label class="field field-range"><span>Angle <output>${paint.angle ?? 180}°</output></span><input type="range" data-angle min="0" max="360" value="${paint.angle ?? 180}"></label>` : ''}`;
    }
    return `<div class="paint" data-paint="${key}" data-mode="${mode}"><div class="seg seg-sm">${tabs}</div>${inner}</div>`;
  }

  function readPaint(box) {
    const mode = box.dataset.mode;
    const colors = $$('[data-stop]', box).map((i) => i.value);
    if (mode === 'solid') { const code = $('code', box); if (code) code.textContent = colors[0]; return colors[0]; }
    const angleInput = $('[data-angle]', box);
    const paint = { type: mode, angle: angleInput ? Number(angleInput.value) : 0, stops: colors.map((c, i) => ({ offset: i / (colors.length - 1), color: c })) };
    const prev = $('.gradient-preview', box);
    if (prev) prev.style.background = cssPaint(paint);
    return paint;
  }

  function cssPaint(p) {
    if (typeof p === 'string') return p;
    const stops = p.stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ');
    return p.type === 'radial' ? `radial-gradient(circle, ${stops})` : `linear-gradient(${p.angle ?? 180}deg, ${stops})`;
  }

  /** Draw a small preview of a document into a canvas element. */
  function drawThumb(canvas, doc, maxSide = 220) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const s = maxSide / Math.max(doc.width, doc.height);
    canvas.width = Math.round(doc.width * s * dpr); canvas.height = Math.round(doc.height * s * dpr);
    canvas.style.aspectRatio = `${doc.width} / ${doc.height}`;
    const paint = () => render.drawDocument(canvas.getContext('2d'), doc, { scale: s * dpr });
    paint();
    render.preloadImages(doc).then(paint);
    if (document.fonts) document.fonts.ready.then(paint);
  }

  PF.Editor = Editor;
  PF.drawThumb = drawThumb;
  PF.cssPaint = cssPaint;
})(typeof self !== 'undefined' ? self : this);
