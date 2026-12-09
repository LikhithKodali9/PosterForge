/*
 * api/http.js - Talks to the Python FastAPI backend (backend/ folder).
 *
 * Same method names as api/local.js. Every request sends the JWT we got at
 * login in the "Authorization: Bearer <token>" header.
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});
  const TOKEN_KEY = 'pf.token';

  function base() { return window.PF_CONFIG.apiBase; }

  async function request(method, path, body) {
    const headers = { Accept: 'application/json' };
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res;
    try {
      res = await fetch(base() + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new PF.ApiError('Cannot reach the server at ' + base() + '. Is the backend running?', 0);
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // FastAPI puts errors in "detail" (a string, or a list for validation errors).
      const detail = Array.isArray(data.detail) ? data.detail.map((d) => d.msg).join(', ') : data.detail;
      if (res.status === 401) localStorage.removeItem(TOKEN_KEY);
      throw new PF.ApiError(detail || `Request failed (${res.status})`, res.status);
    }
    return data;
  }

  const http = {
    mode: 'server',

    async register(payload) {
      const r = await request('POST', '/api/auth/register', payload);
      localStorage.setItem(TOKEN_KEY, r.token);
      return r;
    },
    async login(payload) {
      const r = await request('POST', '/api/auth/login', payload);
      localStorage.setItem(TOKEN_KEY, r.token);
      return r;
    },
    async me() {
      if (!localStorage.getItem(TOKEN_KEY)) return null;
      try { return await request('GET', '/api/auth/me'); } catch { return null; }
    },
    async logout() { localStorage.removeItem(TOKEN_KEY); },

    listMine: () => request('GET', '/api/posters'),
    get: (id) => request('GET', '/api/posters/' + encodeURIComponent(id)),
    create: (p) => request('POST', '/api/posters', p),
    update: (id, p) => request('PATCH', '/api/posters/' + encodeURIComponent(id), p),
    remove: (id) => request('DELETE', '/api/posters/' + encodeURIComponent(id)),

    gallery({ q = '', sort = 'popular', tag = '' } = {}) {
      const qs = new URLSearchParams({ q, sort, tag });
      return request('GET', '/api/gallery?' + qs);
    },
    toggleLike: (id) => request('POST', `/api/posters/${encodeURIComponent(id)}/like`),
    remix: (id) => request('POST', `/api/posters/${encodeURIComponent(id)}/remix`),

    /** Sends a small JPEG to the backend, which asks the Java renderer for a palette. */
    async palette(imageData, dataUrl) {
      try { return (await request('POST', '/api/palette', { image: dataUrl })).colors; }
      catch { return PF.palette.extractPalette(imageData.data, 5); } // graceful fallback
    },

    /** Full-resolution PNG rendered on the server by the Java service. */
    renderUrl: (id, scale = 1) => `${base()}/api/posters/${encodeURIComponent(id)}/render.png?scale=${scale}`,

    /** Download the Java-rendered PNG (needs the auth header, so we use fetch). */
    async renderPng(id, scale = 2) {
      const res = await fetch(http.renderUrl(id, scale), { headers: { Authorization: 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || '') } });
      if (!res.ok) throw new PF.ApiError('Server render failed. Is the Java renderer running?', res.status);
      return res.blob();
    },

    health: () => request('GET', '/api/health'),

    wsUrl(id) {
      const u = new URL(base() || location.origin);
      u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
      u.pathname = '/ws/posters/' + encodeURIComponent(id);
      u.search = '?token=' + encodeURIComponent(localStorage.getItem(TOKEN_KEY) || '');
      return u.toString();
    },
  };

  PF.httpApi = http;
})(typeof self !== 'undefined' ? self : this);
