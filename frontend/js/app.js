/*
 * app.js - The app shell: routing, auth, and the non-editor pages.
 *
 * Routes (hash based, so it works on GitHub Pages without server config):
 *   #/              landing page
 *   #/gallery       public gallery
 *   #/posters       my posters (needs login)
 *   #/new?t=id      create a poster (optionally from template id)
 *   #/edit/:id      editor
 *   #/p/:id         view a poster (updates live while the owner edits)
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});
  const { ui } = PF;
  const { icon, esc, $, $$ } = ui;

  const state = { user: null, editor: null, viewLive: null };
  const view = () => $('#view');

  // =====================================================================
  // Theme
  // =====================================================================
  function initTheme() {
    const saved = localStorage.getItem('pf.theme');
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    setTheme(saved || (prefersLight ? 'light' : 'dark'));
    $('#theme-toggle').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    localStorage.setItem('pf.theme', t);
    $('#theme-toggle').innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
    $('#theme-toggle').setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    if (state.editor) state.editor.scheduleRender();
  }

  // =====================================================================
  // Auth
  // =====================================================================
  function renderAuthArea() {
    const box = $('#auth-area');
    if (state.user) {
      box.innerHTML = `
        <div class="menu">
          <button class="avatar-btn" aria-haspopup="true" aria-label="Account menu"><span class="avatar" style="--c:var(--accent)">${esc(initials(state.user.name))}</span></button>
          <div class="menu-pop" role="menu">
            <div class="menu-user"><strong>${esc(state.user.name)}</strong><span>${esc(state.user.email)}</span></div>
            <a href="#/posters" role="menuitem">${icon('grid', 16)} My posters</a>
            <button data-logout role="menuitem">${icon('logout', 16)} Log out</button>
          </div></div>`;
      const menu = $('.menu', box);
      $('.avatar-btn', box).onclick = (e) => { e.stopPropagation(); menu.classList.toggle('open'); };
      document.addEventListener('click', () => menu.classList.remove('open'));
      $('[data-logout]', box).onclick = async () => {
        await PF.api.logout(); state.user = null; renderAuthArea(); ui.toast('Logged out', 'info'); location.hash = '#/';
      };
    } else {
      box.innerHTML = `<button class="btn btn-ghost" data-login>Log in</button><button class="btn btn-primary hide-sm" data-signup>Sign up free</button>`;
      $('[data-login]', box).onclick = () => openAuth('login');
      $('[data-signup]', box).onclick = () => openAuth('signup');
    }
  }

  /** Opens the login/sign-up modal. Resolves with the user (or null). */
  function openAuth(tab = 'login', reason = '') {
    return ui.modal({
      title: tab === 'login' ? 'Welcome back' : 'Create your account',
      render(body, close) {
        const draw = (mode) => {
          body.innerHTML = `
            ${reason ? `<p class="notice">${esc(reason)}</p>` : ''}
            <div class="seg seg-full" role="tablist">
              <button data-tab="login" class="${mode === 'login' ? 'on' : ''}">Log in</button>
              <button data-tab="signup" class="${mode === 'signup' ? 'on' : ''}">Sign up</button></div>
            <form class="auth-form" novalidate>
              ${mode === 'signup' ? '<label class="field"><span>Name</span><input name="name" autocomplete="name" required minlength="2" placeholder="Ada Lovelace"></label>' : ''}
              <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required placeholder="you@example.com"></label>
              <label class="field"><span>Password</span><input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required minlength="8" placeholder="At least 8 characters"></label>
              <p class="error-text" aria-live="polite"></p>
              <button class="btn btn-primary btn-block btn-lg" type="submit">${mode === 'login' ? 'Log in' : 'Create account'}</button>
            </form>
            ${PF.api.mode === 'local' ? `<div class="divider"><span>or</span></div>
              <button class="btn btn-ghost btn-block" data-guest>${icon('sparkles', 16)} Continue as guest (demo)</button>
              <p class="muted small center">Demo mode keeps everything in this browser. Run the Python backend for real accounts.</p>` : ''}`;
          $$('[data-tab]', body).forEach((b) => (b.onclick = () => draw(b.dataset.tab)));
          const form = $('form', body);
          form.onsubmit = async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(form));
            const btn = $('button[type=submit]', form);
            const err = $('.error-text', form);
            btn.disabled = true; btn.classList.add('loading'); err.textContent = '';
            try {
              const r = mode === 'login' ? await PF.api.login(data) : await PF.api.register(data);
              state.user = r.user;
              renderAuthArea();
              ui.toast(`Hi ${r.user.name.split(' ')[0]}! 👋`, 'success');
              if (mode === 'signup' && r.welcomeEmail) {
                setTimeout(() => ui.toast(`Welcome email on its way to ${r.user.email}. Check your inbox (and spam).`, 'info', 5000), 900);
              }
              close(r.user);
            } catch (ex) {
              err.textContent = ex.message;
              form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
            } finally { btn.disabled = false; btn.classList.remove('loading'); }
          };
          const guest = $('[data-guest]', body);
          if (guest) guest.onclick = async () => {
            const id = Math.random().toString(36).slice(2, 7);
            const r = await PF.api.register({ name: 'Guest ' + id.toUpperCase().slice(0, 3), email: `guest-${id}@demo.local`, password: 'guest-' + id + '-pass' });
            state.user = r.user; renderAuthArea(); ui.toast('You are in! Your work is saved in this browser.', 'success'); close(r.user);
          };
        };
        draw(tab);
      },
    });
  }

  async function requireLogin(reason) {
    if (state.user) return state.user;
    return openAuth('signup', reason);
  }

  // =====================================================================
  // Router
  // =====================================================================
  async function route() {
    const hash = location.hash.replace(/^#/, '') || '/';
    const [path, query] = hash.split('?');
    const params = new URLSearchParams(query || '');
    const parts = path.split('/').filter(Boolean);

    // Clean up the previous page.
    if (state.editor) { state.editor.destroy(); state.editor = null; }
    if (state.viewLive) { state.viewLive.close(); state.viewLive = null; }
    document.body.classList.toggle('in-editor', parts[0] === 'edit');
    $$('.nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#/' + (parts[0] || '')));
    window.scrollTo(0, 0);

    try {
      // `await` matters: without it, errors from async pages skip this try/catch
      // and the page would be stuck on its loading spinner.
      if (!parts.length) return renderLanding();
      if (parts[0] === 'gallery') return await renderGallery(params);
      if (parts[0] === 'posters') return await renderDashboard();
      if (parts[0] === 'new') return await createPoster(params.get('t'), params.get('size'));
      if (parts[0] === 'edit' && parts[1]) return await openEditor(parts[1]);
      if (parts[0] === 'p' && parts[1]) return await renderPosterPage(parts[1]);
      renderError('Page not found', "We couldn't find that page.", 404);
    } catch (err) {
      renderError(err.status === 404 ? 'Not found' : 'Something went wrong', err.message, err.status);
    }
  }

  function renderError(title, message, status) {
    view().innerHTML = `<section class="state-page">
      <div class="state-art">${status === 404 ? '404' : '!'}</div>
      <h1>${esc(title)}</h1><p class="muted">${esc(message)}</p>
      <div class="btn-row center"><a class="btn btn-primary" href="#/">Go home</a><button class="btn btn-ghost" data-retry>Try again</button></div></section>`;
    $('[data-retry]').onclick = route;
  }

  // =====================================================================
  // Landing page
  // =====================================================================
  function renderLanding() {
    const T = PF.templates.TEMPLATES;
    view().innerHTML = `
      <section class="hero">
        <div class="hero-glow" aria-hidden="true"></div>
        <div class="hero-copy reveal">
          <span class="eyebrow">${icon('sparkles', 14)} Live poster studio</span>
          <h1>Design posters <span class="grad-text">live</span>.<br>Share them in seconds.</h1>
          <p class="lead">PosterForge is a browser-based design studio. Drag, type, recolour and watch your audience see every change in real time. Export print-ready PNG or PDF.</p>
          <div class="btn-row">
            <a class="btn btn-primary btn-lg" href="#/new">${icon('plus')} Start designing</a>
            <a class="btn btn-ghost btn-lg" href="#/gallery">${icon('grid')} Explore gallery</a>
          </div>
          <ul class="hero-stats"><li><strong>${T.length}</strong> templates</li><li><strong>7</strong> layer types</li><li><strong>0</strong> installs</li></ul>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="float-card c1"><canvas data-hero="0"></canvas></div>
          <div class="float-card c2"><canvas data-hero="1"></canvas></div>
          <div class="float-card c3"><canvas data-hero="2"></canvas></div>
          <div class="cursor-chip" style="--c:#ff5c8a">Maya</div>
          <div class="cursor-chip two" style="--c:#5ce1ff">Leo</div>
        </div>
      </section>

      <section class="section">
        <div class="section-head reveal"><h2>Everything you need to make it pop</h2><p class="muted">A real design tool, built from scratch with the Canvas API. No frameworks.</p></div>
        <div class="feature-grid">
          ${[
            ['layers', 'Layers & smart guides', 'Move, resize and rotate with snapping to edges and centres. Reorder by drag and drop.'],
            ['palette', 'Gradients & palettes', 'Solid, linear and radial fills. Pull a colour palette out of any photo with k-means.'],
            ['users', 'Live collaboration', 'See cursors and changes instantly over WebSockets. Share a link to let people watch.'],
            ['undo', 'Undo everything', 'Snapshot history with smart merging, plus autosave so you never lose work.'],
            ['download', 'PNG, JPG & PDF export', 'Hi-res exports in the browser, plus server-side rendering by a Java service.'],
            ['globe', 'Gallery & remix', 'Publish to the public gallery, collect likes, and remix anyone’s design.'],
          ].map(([ic, t, d], i) => `<article class="feature reveal" style="--d:${i * 60}ms"><span class="feature-icon">${icon(ic, 22)}</span><h3>${t}</h3><p>${d}</p></article>`).join('')}
        </div>
      </section>

      <section class="section">
        <div class="section-head reveal"><h2>Start from a template</h2><p class="muted">Pick one and make it yours.</p></div>
        <div class="template-strip">
          ${T.map((t) => `<a class="template-card reveal" href="#/new?t=${t.id}"><canvas data-tpl="${t.id}"></canvas>
            <span class="template-meta"><strong>${esc(t.name)}</strong><em>${esc(t.category)}</em></span></a>`).join('')}
        </div>
      </section>

      <section class="section">
        <div class="section-head reveal"><h2>How it’s built</h2><p class="muted">A full-stack project across four languages and the cloud.</p></div>
        <div class="stack-grid">
          ${[
            ['HTML · CSS · JS', 'Canvas editor, design system with dark/light themes, offline demo mode.', '#f7c948'],
            ['Python · FastAPI', 'REST API for auth (JWT), posters, gallery, likes and WebSocket live rooms.', '#4b8bbe'],
            ['Java 17', 'Rendering service: draws posters to PNG with Java2D and extracts palettes.', '#e76f00'],
            ['AWS · Terraform', 'Lambda, API Gateway, DynamoDB, S3 and CloudFront as infrastructure-as-code.', '#ff9900'],
          ].map(([t, d, c], i) => `<article class="stack-card reveal" style="--c:${c};--d:${i * 80}ms"><span class="stack-dot"></span><h3>${t}</h3><p>${d}</p></article>`).join('')}
        </div>
      </section>

      <section class="cta reveal">
        <h2>Your next poster is one click away.</h2>
        <a class="btn btn-light btn-lg" href="#/new">${icon('sparkles')} Open the studio</a>
      </section>`;

    [T[0], T[2], T[3]].forEach((t, i) => PF.drawThumb($(`canvas[data-hero="${i}"]`), t.build(), 320));
    T.forEach((t) => PF.drawThumb($(`canvas[data-tpl="${t.id}"]`), t.build(), 260));
    observeReveal();
  }

  /** Fade elements in as they scroll into view. */
  function observeReveal() {
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $$('.reveal').forEach((el) => el.classList.add('in')); return;
    }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { threshold: 0.12 });
    $$('.reveal').forEach((el) => io.observe(el));
  }

  // =====================================================================
  // Poster cards (gallery + dashboard)
  // =====================================================================
  function posterCard(p, { mine = false } = {}) {
    return `
      <article class="poster-card" data-id="${esc(p.id)}">
        <a class="poster-thumb" href="#/${mine ? 'edit' : 'p'}/${encodeURIComponent(p.id)}" aria-label="Open ${esc(p.title)}">
          ${p.thumbnailUrl ? `<img src="${esc(p.thumbnailUrl)}" alt="" loading="lazy">` : '<canvas data-card-thumb></canvas>'}
          ${mine ? `<span class="badge ${p.visibility === 'public' ? 'badge-public' : ''}">${p.visibility === 'public' ? icon('globe', 12) + ' Public' : icon('lock', 12) + ' Private'}</span>` : ''}
        </a>
        <div class="poster-info">
          <div><h3>${esc(p.title)}</h3><p class="muted small">${mine ? 'Edited ' + ui.timeAgo(p.updatedAt) : 'by ' + esc(p.ownerName)}</p></div>
          <div class="card-actions">
            ${mine ? `<button class="icon-btn sm" data-delete title="Delete">${icon('trash', 16)}</button>` : `
              <button class="like-btn ${p.likedByMe ? 'on' : ''}" data-like aria-pressed="${!!p.likedByMe}">${icon('heart', 16)}<span>${p.likes}</span></button>
              <button class="icon-btn sm" data-remix title="Remix this design">${icon('remix', 16)}</button>`}
          </div>
        </div>
      </article>`;
  }

  /** Cards without a thumbnail image render their document instead. */
  function hydrateCards(scope, posters) {
    $$('.poster-card', scope).forEach((card) => {
      const p = posters.find((x) => x.id === card.dataset.id);
      const c = $('canvas[data-card-thumb]', card);
      if (c && p && p.doc) PF.drawThumb(c, p.doc, 360);
    });
  }

  function bindCardActions(scope, posters, refresh) {
    scope.onclick = async (e) => {
      const card = e.target.closest('.poster-card');
      if (!card) return;
      const p = posters.find((x) => x.id === card.dataset.id);
      if (e.target.closest('[data-like]')) {
        if (!(await requireLogin('Log in to like posters.'))) return;
        const btn = e.target.closest('[data-like]');
        btn.classList.add('pop');
        try {
          const r = await PF.api.toggleLike(p.id);
          btn.classList.toggle('on', r.liked); btn.setAttribute('aria-pressed', r.liked);
          $('span', btn).textContent = r.likes;
        } catch (err) { ui.toast(err.message, 'error'); }
        setTimeout(() => btn.classList.remove('pop'), 400);
      }
      if (e.target.closest('[data-remix]')) {
        if (!(await requireLogin('Log in to remix posters.'))) return;
        try { const copy = await PF.api.remix(p.id); ui.toast('Remixed! It’s yours to edit.', 'success'); location.hash = '#/edit/' + copy.id; }
        catch (err) { ui.toast(err.message, 'error'); }
      }
      if (e.target.closest('[data-delete]')) {
        if (!(await ui.confirmDialog(`Delete “${p.title}”? This can’t be undone.`))) return;
        try { await PF.api.remove(p.id); card.classList.add('removing'); setTimeout(refresh, 250); ui.toast('Poster deleted', 'info'); }
        catch (err) { ui.toast(err.message, 'error'); }
      }
    };
  }

  const skeletonCards = (n = 8) => Array.from({ length: n }, () => '<div class="poster-card skeleton-card"><div class="skeleton thumb"></div><div class="skeleton line"></div><div class="skeleton line short"></div></div>').join('');

  // =====================================================================
  // Gallery
  // =====================================================================
  async function renderGallery(params) {
    const q = params.get('q') || '', sort = params.get('sort') || 'popular', tag = params.get('tag') || '';
    const tags = ['music', 'design', 'tech', 'business', 'food', 'art', 'social'];
    view().innerHTML = `
      <section class="page-head">
        <div><h1>Community gallery</h1><p class="muted">Posters people published. Like your favourites or remix them.</p></div>
        <form class="search" role="search"><span>${icon('search')}</span><input name="q" value="${esc(q)}" placeholder="Search posters, people, tags…" aria-label="Search gallery"></form>
      </section>
      <div class="toolbar">
        <div class="seg">${['popular', 'new'].map((s) => `<button data-sort="${s}" class="${s === sort ? 'on' : ''}">${s === 'popular' ? 'Popular' : 'Newest'}</button>`).join('')}</div>
        <div class="chips">${['', ...tags].map((t) => `<button class="chip ${t === tag ? 'on' : ''}" data-tag="${t}">${t ? '#' + t : 'All'}</button>`).join('')}</div>
      </div>
      <div class="poster-grid" aria-busy="true">${skeletonCards()}</div>`;

    const go = (next) => {
      const p = new URLSearchParams({ q, sort, tag, ...next });
      [...p.keys()].forEach((k) => { if (!p.get(k)) p.delete(k); });
      location.hash = '#/gallery' + (p.toString() ? '?' + p : '');
    };
    $('form.search').onsubmit = (e) => { e.preventDefault(); go({ q: e.target.q.value.trim() }); };
    $('form.search input').oninput = ui.debounce((e) => go({ q: e.target.value.trim() }), 450);
    $$('[data-sort]').forEach((b) => (b.onclick = () => go({ sort: b.dataset.sort })));
    $$('[data-tag]').forEach((b) => (b.onclick = () => go({ tag: b.dataset.tag })));
    if (q) { const i = $('form.search input'); i.focus(); i.setSelectionRange(q.length, q.length); }

    const grid = $('.poster-grid');
    try {
      const posters = await PF.api.gallery({ q, sort, tag });
      grid.setAttribute('aria-busy', 'false');
      if (!posters.length) {
        grid.outerHTML = `<div class="empty-state">${icon('search', 40)}<h3>No posters found</h3><p class="muted">Try a different search, or be the first to publish one.</p><a class="btn btn-primary" href="#/new">Create a poster</a></div>`;
        return;
      }
      grid.innerHTML = posters.map((p) => posterCard(p)).join('');
      hydrateCards(grid, posters);
      bindCardActions(grid, posters, () => route());
    } catch (err) {
      grid.outerHTML = `<div class="empty-state error">${icon('close', 40)}<h3>Couldn’t load the gallery</h3><p class="muted">${esc(err.message)}</p><button class="btn btn-ghost" onclick="location.reload()">Retry</button></div>`;
    }
  }

  // =====================================================================
  // My posters
  // =====================================================================
  async function renderDashboard() {
    if (!(await requireLogin('Log in to see your posters.'))) { location.hash = '#/'; return; }
    view().innerHTML = `
      <section class="page-head"><div><h1>My posters</h1><p class="muted">Everything you’ve made. Autosaved.</p></div>
        <button class="btn btn-primary" data-new>${icon('plus')} New poster</button></section>
      <div class="poster-grid">${skeletonCards(4)}</div>`;
    $('[data-new]').onclick = () => openNewDialog();
    const grid = $('.poster-grid');
    try {
      const posters = await PF.api.listMine();
      if (!posters.length) {
        grid.outerHTML = `<div class="empty-state">${icon('sparkles', 40)}<h3>No posters yet</h3><p class="muted">Start from a template or a blank canvas. It only takes a minute.</p><button class="btn btn-primary" data-new2>${icon('plus')} Create your first poster</button></div>`;
        $('[data-new2]').onclick = () => openNewDialog();
        return;
      }
      grid.innerHTML = `<button class="new-card" data-new3>${icon('plus', 32)}<span>New poster</span></button>` + posters.map((p) => posterCard(p, { mine: true })).join('');
      $('[data-new3]').onclick = () => openNewDialog();
      hydrateCards(grid, posters);
      bindCardActions(grid, posters, renderDashboard);
    } catch (err) {
      grid.outerHTML = `<div class="empty-state error">${icon('close', 40)}<h3>Couldn’t load your posters</h3><p class="muted">${esc(err.message)}</p></div>`;
    }
  }

  function openNewDialog() {
    ui.modal({
      title: 'New poster', wide: true,
      render(body, close) {
        body.innerHTML = `
          <h4 class="label">Start blank</h4>
          <div class="size-grid">${PF.model.SIZE_PRESETS.map((s) => `
            <button class="size-tile" data-size="${s.id}"><span class="size-shape" style="aspect-ratio:${s.width}/${s.height}"></span>
            <strong>${s.label}</strong><em>${s.width}×${s.height}</em></button>`).join('')}</div>
          <h4 class="label">Or pick a template</h4>
          <div class="template-grid wide">${PF.templates.TEMPLATES.map((t) => `
            <button class="template-tile" data-t="${t.id}"><canvas data-nt="${t.id}"></canvas><span>${esc(t.name)}</span></button>`).join('')}</div>`;
        PF.templates.TEMPLATES.forEach((t) => PF.drawThumb($(`canvas[data-nt="${t.id}"]`, body), t.build(), 170));
        body.onclick = (e) => {
          const b = e.target.closest('[data-size],[data-t]');
          if (!b) return;
          close(true);
          location.hash = b.dataset.t ? `#/new?t=${b.dataset.t}` : `#/new?size=${b.dataset.size}`;
        };
      },
    });
  }

  async function createPoster(templateId, sizeId) {
    if (!(await requireLogin('Create a free account (or continue as a guest) to save your poster.'))) { location.hash = '#/'; return; }
    if (!templateId && !sizeId) { location.hash = '#/posters'; setTimeout(openNewDialog, 50); return; }
    view().innerHTML = `<div class="state-page"><div class="spinner"></div><p class="muted">Setting up your canvas…</p></div>`;
    const tpl = templateId && PF.templates.get(templateId);
    const size = PF.model.SIZE_PRESETS.find((s) => s.id === sizeId) || PF.model.SIZE_PRESETS[0];
    const doc = tpl ? tpl.build() : PF.templates.blank(size.width, size.height);
    const poster = await PF.api.create({ title: tpl ? tpl.name : 'Untitled poster', doc, thumbnail: await PF.render.thumbnail(doc), tags: tpl ? [tpl.category.toLowerCase()] : [] });
    location.replace('#/edit/' + poster.id);
  }

  // =====================================================================
  // Editor
  // =====================================================================
  async function openEditor(id) {
    if (!(await requireLogin('Log in to edit posters.'))) { location.hash = '#/'; return; }
    view().innerHTML = `<div class="state-page"><div class="spinner"></div><p class="muted">Loading editor…</p></div>`;
    const poster = await PF.api.get(id);
    if (poster.ownerId !== state.user.id) { location.replace('#/p/' + id); return; }
    view().innerHTML = '<div class="editor-host"></div>';
    state.editor = new PF.Editor($('.editor-host'), poster, state.user);
    if (PF.api.mode !== 'server') $('[data-export="server"]')?.remove();
  }

  // =====================================================================
  // Poster page (with live updates)
  // =====================================================================
  async function renderPosterPage(id) {
    view().innerHTML = `<div class="state-page"><div class="spinner"></div></div>`;
    const p = await PF.api.get(id);
    const mine = state.user && p.ownerId === state.user.id;
    view().innerHTML = `
      <section class="poster-page">
        <div class="poster-stage"><canvas class="poster-big"></canvas>
          <span class="live-badge" hidden><span class="dot"></span> LIVE · being edited now</span></div>
        <aside class="poster-side">
          <a class="back-link" href="#/gallery">${icon('arrowLeft', 16)} Gallery</a>
          <h1>${esc(p.title)}</h1>
          <p class="muted">by <strong>${esc(p.ownerName)}</strong> · ${ui.timeAgo(p.createdAt)}</p>
          <div class="tag-row">${(p.tags || []).map((t) => `<a class="chip" href="#/gallery?tag=${esc(t)}">#${esc(t)}</a>`).join('')}</div>
          <div class="btn-col">
            ${mine ? `<a class="btn btn-primary btn-lg" href="#/edit/${encodeURIComponent(p.id)}">${icon('wand')} Edit poster</a>` : `<button class="btn btn-primary btn-lg" data-remix>${icon('remix')} Remix this design</button>`}
            <button class="like-btn big ${p.likedByMe ? 'on' : ''}" data-like>${icon('heart', 18)}<span>${p.likes}</span> likes</button>
            <button class="btn btn-ghost" data-download>${icon('download')} Download PNG</button>
            <button class="btn btn-ghost" data-copy>${icon('share')} Copy link</button>
          </div>
          <div class="watchers muted small" hidden>${icon('users', 14)} <span></span></div>
        </aside>
      </section>`;
    let doc = p.doc;
    const canvas = $('.poster-big');
    const draw = () => PF.drawThumb(canvas, doc, Math.min(900, window.innerHeight * 1.1));
    draw();

    $('[data-download]').onclick = async () => {
      const c = await PF.render.renderToCanvas(doc, 1);
      c.toBlob((b) => ui.downloadBlob(b, ui.slug(p.title) + '.png'));
    };
    $('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(location.href); ui.toast('Link copied', 'success'); } catch { ui.toast(location.href, 'info'); } };
    const likeBtn = $('[data-like]');
    likeBtn.onclick = async () => {
      if (!(await requireLogin('Log in to like posters.'))) return;
      try { const r = await PF.api.toggleLike(p.id); likeBtn.classList.toggle('on', r.liked); $('span', likeBtn).textContent = r.likes; }
      catch (err) { ui.toast(err.message, 'error'); }
    };
    const remix = $('[data-remix]');
    if (remix) remix.onclick = async () => {
      if (!(await requireLogin('Log in to remix posters.'))) return;
      const copy = await PF.api.remix(p.id); location.hash = '#/edit/' + copy.id;
    };

    // Live: re-draw whenever the owner changes the poster.
    let liveTimer;
    state.viewLive = new PF.LiveSession(p.id, state.user, (msg) => {
      if (msg.type === 'doc') {
        doc = msg.doc; draw();
        const badge = $('.live-badge'); if (!badge) return;
        badge.hidden = false; clearTimeout(liveTimer);
        liveTimer = setTimeout(() => { badge.hidden = true; }, 8000);
      }
      if (msg.type === 'peers') {
        const w = $('.watchers'); if (!w) return;
        w.hidden = !msg.peers.length;
        $('span', w).textContent = `${msg.peers.length} other ${msg.peers.length === 1 ? 'person' : 'people'} here now`;
      }
    });
  }

  // =====================================================================
  // Boot
  // =====================================================================
  const initials = (name) => String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  async function boot() {
    PF.useApi();
    ui.hydrateIcons();
    initTheme();
    const badge = $('#mode-badge');
    badge.innerHTML = PF.api.mode === 'server' ? `${icon('server', 13)} Server` : `${icon('sparkles', 13)} Demo mode`;
    badge.title = PF.api.mode === 'server' ? 'Connected to ' + window.PF_CONFIG.apiBase : 'Data is stored in this browser. Add ?api=http://localhost:8000 to use the backend.';
    state.user = await PF.api.me();
    renderAuthArea();
    window.addEventListener('hashchange', route);
    route();
  }

  PF.app = { openAuth, state };
  document.addEventListener('DOMContentLoaded', boot);
})(typeof self !== 'undefined' ? self : this);
