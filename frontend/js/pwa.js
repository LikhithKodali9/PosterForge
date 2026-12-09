/*
 * pwa.js - "Install as an app" support.
 *
 * 1. Registers the service worker (sw.js) so the app works offline.
 * 2. Shows an "Install app" button when the browser allows installing
 *    (Chrome, Edge, Android). On iPhone/iPad, Safari has no install prompt,
 *    so the button explains "Share → Add to Home Screen" instead
 *    (and "File → Add to Dock" in Safari on a Mac).
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});
  let deferredPrompt = null;

  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // Safari on a Mac has no install prompt either, but "File > Add to Dock" works (macOS 14+).
  const isMacSafari = () => !isIOS() && /Macintosh/.test(navigator.userAgent) &&
    /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(navigator.userAgent);

  function button() { return document.getElementById('install-btn'); }

  function show() {
    const b = button();
    if (b && !isStandalone()) b.hidden = false;
  }

  async function onClick() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (outcome === 'accepted') { button().hidden = true; PF.ui.toast('PosterForge installed 🎉', 'success'); }
      return;
    }
    PF.ui.modal({
      title: 'Install PosterForge',
      render(body) {
        body.innerHTML = isMacSafari()
          ? `<p>In Safari on a Mac:</p><ol class="install-steps"><li>Open the <strong>File</strong> menu (top of the screen).</li>
             <li>Choose <strong>Add to Dock…</strong></li><li>Click <strong>Add</strong>. PosterForge now opens from your Dock like any app.</li></ol>`
          : isIOS()
          ? `<p>On iPhone or iPad:</p><ol class="install-steps"><li>Tap the <strong>Share</strong> button in Safari.</li>
             <li>Choose <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>.</li></ol>`
          : `<p>In Chrome or Edge, click the <strong>install icon</strong> at the right end of the address bar,
             or open the browser menu and choose <strong>Install PosterForge</strong> / <strong>Apps → Install this site as an app</strong>.</p>`;
      },
    });
  }

  function init() {
    const b = button();
    // Inside the App Store / Play Store app (Capacitor) it is already installed:
    // no install button and no service worker (the app ships its files itself).
    if (root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform()) {
      document.documentElement.classList.add('native-app');
      return;
    }
    if (b) b.addEventListener('click', onClick);
    if (isStandalone()) return;
    if (isIOS() || isMacSafari()) show();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // we show our own button instead of the mini-infobar
      deferredPrompt = e;
      show();
    });
    window.addEventListener('appinstalled', () => { if (button()) button().hidden = true; });

    // Service workers need https (or localhost) and are not allowed in some sandboxes.
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* not available here: the site still works */ });
    }
  }

  PF.pwa = { init };
  document.addEventListener('DOMContentLoaded', init);
})(typeof self !== 'undefined' ? self : this);
