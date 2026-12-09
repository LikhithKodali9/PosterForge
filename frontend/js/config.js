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

  // The public website. Used for links in emails, because inside the
  // App Store / Play Store app the page address is not a real website.
  siteUrl: 'https://likhithkodali9.github.io/PosterForge/frontend/',

  // Welcome email in DEMO mode (GitHub Pages has no server to send mail).
  // Uses EmailJS (free plan: 200 emails/month). Fill in the 3 values from
  // your EmailJS dashboard - see docs/EMAIL_SETUP.md. Leave empty to turn off.
  // (In server mode the Python backend sends the email instead.)
  emailjs: {
    publicKey: 'qNDoYLcDDuYkMBcf1', // Account -> General -> Public Key
    serviceId: 'service_gjgho2q', // Email Services -> your service -> Service ID
    templateId: 'template_i2lvmdk', // Email Templates -> your template -> Template ID
  },
};

(function () {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get('api');
  if (fromUrl === 'local') localStorage.removeItem('pf.apiBase');
  else if (fromUrl) localStorage.setItem('pf.apiBase', fromUrl.replace(/\/$/, ''));
  const saved = localStorage.getItem('pf.apiBase');
  if (saved) window.PF_CONFIG.apiBase = saved;
})();
