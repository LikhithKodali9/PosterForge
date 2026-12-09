/*
 * config.js - Where is the backend?
 *
 * - apiBase empty  -> "Local demo mode": everything is stored in your
 *   browser (localStorage). This is what runs on GitHub Pages.
 * - apiBase set    -> "Server mode": talks to the Python FastAPI backend.
 *
 * You can switch without editing this file:
 *   https://your-site/?api=http://localhost:8000   (remembered in localStorage)
 *   https://your-site/?api=local                   (back to demo mode)
 *
 * docker-compose mounts its own copy of this file with apiBase filled in,
 * and the AWS deploy script writes one with your API Gateway URL.
 */
window.PF_CONFIG = {
  apiBase: '',
};

(function () {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get('api');
  if (fromUrl === 'local') localStorage.removeItem('pf.apiBase');
  else if (fromUrl) localStorage.setItem('pf.apiBase', fromUrl.replace(/\/$/, ''));
  const saved = localStorage.getItem('pf.apiBase');
  if (saved) window.PF_CONFIG.apiBase = saved;
})();
