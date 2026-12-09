/*
 * history.js - Undo / redo using snapshots.
 *
 * Every time the user finishes a change we push a JSON snapshot of the
 * whole document. Undo moves back one snapshot, redo moves forward.
 *
 * "Coalescing": dragging a slider fires dozens of change events. We don't
 * want 50 undo steps for one slider drag, so pushes that share the same
 * `key` within `mergeMs` milliseconds replace the previous entry instead.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.PF = root.PF || {}; root.PF.History = api.History; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class History {
    constructor({ limit = 100, mergeMs = 600, now = () => Date.now() } = {}) {
      this.limit = limit;
      this.mergeMs = mergeMs;
      this.now = now;
      this.reset(null);
    }

    /** Forget everything and start from `state`. */
    reset(state) {
      this.stack = state == null ? [] : [JSON.stringify(state)];
      this.index = this.stack.length - 1;
      this.lastKey = null;
      this.lastTime = 0;
    }

    /** Record a new state. `key` lets rapid edits of the same thing merge. */
    push(state, key = null) {
      const snap = JSON.stringify(state);
      if (snap === this.stack[this.index]) return false; // nothing changed

      const t = this.now();
      const merge = key && key === this.lastKey && t - this.lastTime < this.mergeMs && this.index > 0;

      // Any "future" (redo) states are thrown away once we make a new change.
      this.stack = this.stack.slice(0, this.index + 1);
      if (merge) this.stack[this.index] = snap;
      else this.stack.push(snap);

      if (this.stack.length > this.limit) this.stack.shift();
      this.index = this.stack.length - 1;
      this.lastKey = key;
      this.lastTime = t;
      return true;
    }

    canUndo() { return this.index > 0; }
    canRedo() { return this.index < this.stack.length - 1; }

    undo() {
      if (!this.canUndo()) return null;
      this.index -= 1;
      this.lastKey = null;
      return JSON.parse(this.stack[this.index]);
    }

    redo() {
      if (!this.canRedo()) return null;
      this.index += 1;
      this.lastKey = null;
      return JSON.parse(this.stack[this.index]);
    }
  }

  return { History };
});
