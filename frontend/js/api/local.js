/*
 * api/local.js - "Backend in the browser" used by the static demo.
 *
 * It has exactly the same methods as api/http.js, so the rest of the app
 * never knows which one it is talking to. Data lives in localStorage.
 *
 * NOTE: this is a demo. Passwords are hashed with SHA-256 + salt using the
 * Web Crypto API, but anything in localStorage can be read by the user,
 * so real security lives in the Python backend (PBKDF2 + JWT).
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});

  const KEYS = { users: 'pf.users', posters: 'pf.posters', session: 'pf.session', likes: 'pf.likes', seeded: 'pf.seeded.v1' };
  const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const write = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { throw new PF.ApiError('Browser storage is full. Delete a few posters or use smaller images.', 507); }
  };
  const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms)); // feels like a network call
  const now = () => new Date().toISOString();

  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function currentUser() {
    const s = read(KEYS.session, null);
    if (!s) return null;
    return read(KEYS.users, []).find((u) => u.id === s.userId) || null;
  }
  const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, createdAt: u.createdAt };

  function requireUser() {
    const u = currentUser();
    if (!u) throw new PF.ApiError('Please log in first.', 401);
    return u;
  }

  /** Add the template designs to the gallery once, so it is never empty. */
  function seed() {
    if (localStorage.getItem(KEYS.seeded)) return;
    const posters = read(KEYS.posters, []);
    const authors = ['Aarav M.', 'Sofia R.', 'Kenji T.', 'Maya L.', 'Noah K.', 'Priya S.', 'Leo B.', 'Zara A.'];
    PF.templates.TEMPLATES.forEach((t, i) => {
      posters.push({
        id: 'seed_' + t.id, ownerId: 'seed', ownerName: authors[i % authors.length], title: t.name,
        doc: t.build(), thumbnailUrl: '', visibility: 'public', tags: [t.category.toLowerCase()],
        likes: 12 + ((i * 37) % 90), createdAt: new Date(Date.now() - i * 86400000 * 2).toISOString(), updatedAt: now(),
      });
    });
    write(KEYS.posters, posters);
    localStorage.setItem(KEYS.seeded, '1');
  }

  function decorate(p, user) {
    const likes = read(KEYS.likes, {});
    return Object.assign({}, p, { likedByMe: !!(user && likes[user.id + ':' + p.id]) });
  }

  // ---------- welcome email (demo mode) ----------
  // A static site can't send email itself, so we call EmailJS's REST API from
  // the browser. Only the PUBLIC key is used here, which is safe to publish.
  function emailConfigured() {
    const c = (window.PF_CONFIG || {}).emailjs || {};
    return !!(c.publicKey && c.serviceId && c.templateId);
  }

  async function sendWelcomeEmail(user) {
    const c = window.PF_CONFIG.emailjs;
    // In the store app (Capacitor) the page lives at https://localhost or
    // capacitor://localhost, which would be a broken link in an email.
    const here = location.href.split('#')[0].split('?')[0];
    const siteUrl = root.Capacitor && window.PF_CONFIG.siteUrl ? window.PF_CONFIG.siteUrl : here;
    try {
      const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: c.serviceId, template_id: c.templateId, user_id: c.publicKey,
          template_params: { to_email: user.email, to_name: user.name.split(' ')[0], site_url: siteUrl },
        }),
      });
      if (!res.ok) throw new Error(await res.text());
    } catch (err) {
      console.warn('Welcome email could not be sent:', err.message);
    }
  }

  const local = {
    mode: 'local',

    // ---------- auth ----------
    async register({ name, email, password }) {
      await delay();
      email = String(email || '').trim().toLowerCase();
      if (!name || name.trim().length < 2) throw new PF.ApiError('Name must be at least 2 characters.', 422);
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new PF.ApiError('Please enter a valid email.', 422);
      if (!password || password.length < 8) throw new PF.ApiError('Password must be at least 8 characters.', 422);
      const users = read(KEYS.users, []);
      if (users.some((u) => u.email === email)) throw new PF.ApiError('An account with this email already exists.', 409);
      const salt = PF.model.uid('s');
      const user = { id: PF.model.uid('u'), name: name.trim(), email, salt, hash: await sha256(salt + password), createdAt: now() };
      users.push(user);
      write(KEYS.users, users);
      write(KEYS.session, { userId: user.id });
      const welcomeEmail = emailConfigured() && !email.endsWith('@demo.local');
      if (welcomeEmail) sendWelcomeEmail(user); // fire and forget: never blocks sign-up
      return { user: publicUser(user), token: 'local', welcomeEmail };
    },

    async login({ email, password }) {
      await delay();
      email = String(email || '').trim().toLowerCase();
      const user = read(KEYS.users, []).find((u) => u.email === email);
      if (!user || (await sha256(user.salt + password)) !== user.hash) throw new PF.ApiError('Wrong email or password.', 401);
      write(KEYS.session, { userId: user.id });
      return { user: publicUser(user), token: 'local' };
    },

    async me() { return publicUser(currentUser()); },
    async logout() { localStorage.removeItem(KEYS.session); },

    // ---------- my posters ----------
    async listMine() {
      await delay(60);
      const u = requireUser();
      return read(KEYS.posters, []).filter((p) => p.ownerId === u.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => decorate(p, u));
    },

    async get(id) {
      await delay(60);
      seed();
      const u = currentUser();
      const p = read(KEYS.posters, []).find((x) => x.id === id);
      if (!p || (p.visibility !== 'public' && (!u || p.ownerId !== u.id))) throw new PF.ApiError('Poster not found.', 404);
      return decorate(p, u);
    },

    async create({ title, doc, thumbnail, visibility = 'private', tags = [] }) {
      await delay();
      const u = requireUser();
      const p = {
        id: PF.model.uid('p'), ownerId: u.id, ownerName: u.name, title: title || 'Untitled poster', doc,
        thumbnailUrl: thumbnail || '', visibility, tags, likes: 0, createdAt: now(), updatedAt: now(),
      };
      const posters = read(KEYS.posters, []);
      posters.push(p);
      write(KEYS.posters, posters);
      return decorate(p, u);
    },

    async update(id, changes) {
      await delay(80);
      const u = requireUser();
      const posters = read(KEYS.posters, []);
      const p = posters.find((x) => x.id === id);
      if (!p) throw new PF.ApiError('Poster not found.', 404);
      if (p.ownerId !== u.id) throw new PF.ApiError('You can only edit your own posters.', 403);
      ['title', 'doc', 'visibility', 'tags'].forEach((k) => { if (changes[k] !== undefined) p[k] = changes[k]; });
      if (changes.thumbnail) p.thumbnailUrl = changes.thumbnail;
      p.updatedAt = now();
      write(KEYS.posters, posters);
      return decorate(p, u);
    },

    async remove(id) {
      await delay();
      const u = requireUser();
      const posters = read(KEYS.posters, []);
      const p = posters.find((x) => x.id === id);
      if (!p) throw new PF.ApiError('Poster not found.', 404);
      if (p.ownerId !== u.id) throw new PF.ApiError('You can only delete your own posters.', 403);
      write(KEYS.posters, posters.filter((x) => x.id !== id));
    },

    // ---------- gallery ----------
    async gallery({ q = '', sort = 'popular', tag = '' } = {}) {
      await delay(150);
      seed();
      const u = currentUser();
      const query = q.trim().toLowerCase();
      let list = read(KEYS.posters, []).filter((p) => p.visibility === 'public');
      if (query) list = list.filter((p) => (p.title + ' ' + p.ownerName + ' ' + (p.tags || []).join(' ')).toLowerCase().includes(query));
      if (tag) list = list.filter((p) => (p.tags || []).includes(tag));
      list.sort((a, b) => (sort === 'new' ? b.createdAt.localeCompare(a.createdAt) : b.likes - a.likes));
      return list.map((p) => decorate(p, u));
    },

    async toggleLike(id) {
      await delay(60);
      const u = requireUser();
      const likes = read(KEYS.likes, {});
      const posters = read(KEYS.posters, []);
      const p = posters.find((x) => x.id === id);
      if (!p) throw new PF.ApiError('Poster not found.', 404);
      const key = u.id + ':' + id;
      if (likes[key]) { delete likes[key]; p.likes = Math.max(0, p.likes - 1); }
      else { likes[key] = true; p.likes += 1; }
      write(KEYS.likes, likes);
      write(KEYS.posters, posters);
      return { liked: !!likes[key], likes: p.likes };
    },

    async remix(id) {
      const src = await this.get(id);
      return this.create({ title: src.title + ' (remix)', doc: src.doc, thumbnail: src.thumbnailUrl, tags: src.tags });
    },

    /** Server mode asks the Java renderer; the demo does it in the browser. */
    async palette(imageData) { return PF.palette.extractPalette(imageData.data, 5); },

    async health() { return { status: 'ok', mode: 'local', renderer: 'browser' }; },
  };

  PF.localApi = local;
})(typeof self !== 'undefined' ? self : this);
