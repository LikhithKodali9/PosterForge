/*
 * geometry.js - Small maths helpers for the editor.
 *
 * Layers can be rotated, so "is the mouse inside this layer?" is not a simple
 * rectangle check. The trick: rotate the mouse point BACKWARDS around the
 * layer's centre, then do a normal rectangle check.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.PF = root.PF || {}; root.PF.geo = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;

  function center(l) {
    return { x: l.x + l.w / 2, y: l.y + l.h / 2 };
  }

  /** Rotate point p around point c by `deg` degrees. */
  function rotatePoint(p, c, deg) {
    const r = toRad(deg), cos = Math.cos(r), sin = Math.sin(r);
    const dx = p.x - c.x, dy = p.y - c.y;
    return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
  }

  /** Point in poster coordinates -> point in the layer's own (unrotated) frame. */
  function toLocal(l, p) {
    return rotatePoint(p, center(l), -(l.rotation || 0));
  }

  /** True if point p (poster coords) is inside layer l. `pad` grows the box. */
  function hitTest(l, p, pad = 0) {
    const q = toLocal(l, p);
    return q.x >= l.x - pad && q.x <= l.x + l.w + pad && q.y >= l.y - pad && q.y <= l.y + l.h + pad;
  }

  /** Four corners after rotation (clockwise from top-left). */
  function corners(l) {
    const c = center(l);
    return [
      { x: l.x, y: l.y }, { x: l.x + l.w, y: l.y },
      { x: l.x + l.w, y: l.y + l.h }, { x: l.x, y: l.y + l.h },
    ].map((p) => rotatePoint(p, c, l.rotation || 0));
  }

  /** Axis-aligned bounding box of a (possibly rotated) layer. */
  function bounds(l) {
    const pts = corners(l);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
  }

  /**
   * Resize handles. Each handle knows which edges it moves:
   * dx = -1 (left edge), 0 (none), 1 (right edge). Same for dy.
   */
  const HANDLES = [
    { id: 'nw', dx: -1, dy: -1, cursor: 'nwse-resize' }, { id: 'n', dx: 0, dy: -1, cursor: 'ns-resize' },
    { id: 'ne', dx: 1, dy: -1, cursor: 'nesw-resize' }, { id: 'e', dx: 1, dy: 0, cursor: 'ew-resize' },
    { id: 'se', dx: 1, dy: 1, cursor: 'nwse-resize' }, { id: 's', dx: 0, dy: 1, cursor: 'ns-resize' },
    { id: 'sw', dx: -1, dy: 1, cursor: 'nesw-resize' }, { id: 'w', dx: -1, dy: 0, cursor: 'ew-resize' },
  ];

  /** Positions of the 8 handles + rotate knob, in poster coordinates. */
  function handlePositions(l, rotateOffset = 40) {
    const c = center(l);
    const list = HANDLES.map((h) => {
      const p = { x: c.x + (h.dx * l.w) / 2, y: c.y + (h.dy * l.h) / 2 };
      return Object.assign({}, h, rotatePoint(p, c, l.rotation || 0));
    });
    const knob = rotatePoint({ x: c.x, y: l.y - rotateOffset }, c, l.rotation || 0);
    list.push({ id: 'rotate', dx: 0, dy: 0, cursor: 'grab', x: knob.x, y: knob.y });
    return list;
  }

  /**
   * Resize a layer by dragging a handle.
   * `start` = layer as it was when the drag began; `p` = mouse (poster coords).
   * Works in the layer's local frame, then moves the box so the OPPOSITE
   * edge stays pinned in place even when rotated.
   */
  function resizeFromHandle(start, handle, p, { keepRatio = false, minSize = 8 } = {}) {
    const c = center(start);
    const q = rotatePoint(p, c, -(start.rotation || 0));
    let left = start.x, top = start.y, right = start.x + start.w, bottom = start.y + start.h;
    if (handle.dx === -1) left = Math.min(q.x, right - minSize);
    if (handle.dx === 1) right = Math.max(q.x, left + minSize);
    if (handle.dy === -1) top = Math.min(q.y, bottom - minSize);
    if (handle.dy === 1) bottom = Math.max(q.y, top + minSize);
    let w = right - left, h = bottom - top;

    if (keepRatio && handle.dx && handle.dy) {
      const ratio = start.w / start.h;
      if (w / h > ratio) w = h * ratio; else h = w / ratio;
      if (handle.dx === -1) left = right - w;
      if (handle.dy === -1) top = bottom - h;
    }

    // New centre in local frame -> rotate back to poster frame.
    const localCenter = { x: left + w / 2, y: top + h / 2 };
    const newCenter = rotatePoint(localCenter, c, start.rotation || 0);
    return { x: newCenter.x - w / 2, y: newCenter.y - h / 2, w, h };
  }

  /** Angle (degrees) from the layer centre to the mouse, 0 = pointing up. */
  function rotationFromPoint(l, p, snapStep = 0) {
    const c = center(l);
    let deg = toDeg(Math.atan2(p.y - c.y, p.x - c.x)) + 90;
    deg = ((deg % 360) + 360) % 360;
    if (snapStep) deg = Math.round(deg / snapStep) * snapStep % 360;
    return Math.round(deg * 10) / 10;
  }

  /**
   * Smart guides: snap a moving box to the poster centre/edges and to other
   * layers' edges and centres. Returns the adjusted position + guide lines.
   */
  function snapMove(box, targets, threshold) {
    const guides = [];
    let { x, y } = box;
    const xsOf = (b) => [b.x, b.x + b.w / 2, b.x + b.w];
    const ysOf = (b) => [b.y, b.y + b.h / 2, b.y + b.h];

    let bestX = null, bestY = null;
    targets.forEach((t) => {
      xsOf(t).forEach((tx) => xsOf(box).forEach((bx, i) => {
        const d = tx - bx;
        if (Math.abs(d) <= threshold && (bestX === null || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, at: tx, i };
      }));
      ysOf(t).forEach((ty) => ysOf(box).forEach((by, i) => {
        const d = ty - by;
        if (Math.abs(d) <= threshold && (bestY === null || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, at: ty, i };
      }));
    });
    if (bestX) { x += bestX.d; guides.push({ axis: 'x', at: bestX.at }); }
    if (bestY) { y += bestY.d; guides.push({ axis: 'y', at: bestY.at }); }
    return { x, y, guides };
  }

  return {
    toRad, toDeg, center, rotatePoint, toLocal, hitTest, corners, bounds,
    HANDLES, handlePositions, resizeFromHandle, rotationFromPoint, snapMove,
  };
});
