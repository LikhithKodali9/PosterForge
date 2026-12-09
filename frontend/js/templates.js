/*
 * templates.js - Starter designs.
 *
 * Each template is a function that returns a fresh poster document, built
 * with the same createLayer() helper the editor uses. Want a new template?
 * Copy one, change the layers, and add it to the TEMPLATES list.
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});
  const { createDocument, createLayer: L } = PF.model;

  const lin = (angle, ...colors) => ({
    type: 'linear', angle,
    stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })),
  });
  const rad = (...colors) => ({
    type: 'radial', angle: 0,
    stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })),
  });
  const T = (text, props) => L('text', Object.assign({ text, name: text.split('\n')[0].slice(0, 18) }, props));

  const TEMPLATES = [
    {
      id: 'neon-nights', name: 'Neon Nights', category: 'Music',
      build() {
        const d = createDocument(1080, 1350, lin(160, '#1a0b3d', '#07060f'));
        d.layers.push(
          L('ellipse', { name: 'Glow', x: 190, y: 170, w: 700, h: 700, fill: rad('#ff3cac', '#784ba0', '#2b86c5'), opacity: 0.9, shadow: { color: '#ff3cac', blur: 120, x: 0, y: 0 } }),
          L('ellipse', { name: 'Ring', x: 290, y: 270, w: 500, h: 500, fill: 'rgba(0,0,0,0)', stroke: '#ffffff', strokeWidth: 4, opacity: 0.6 }),
          L('star', { name: 'Sparkle', x: 820, y: 120, w: 110, h: 110, fill: '#fff6a8', points: 4, innerRatio: 0.25 }),
          L('star', { name: 'Sparkle 2', x: 140, y: 820, w: 70, h: 70, fill: '#a8f0ff', points: 4, innerRatio: 0.25 }),
          T('NEON\nNIGHTS', { x: 80, y: 860, w: 920, fontFamily: 'Bebas Neue', fontSize: 220, fontWeight: 400, lineHeight: 0.85, align: 'center', fill: lin(90, '#ffffff', '#ffd1f0'), h: 374 }),
          T('FRI 14 MAR  ·  WAREHOUSE 9  ·  DOORS 10PM', { x: 80, y: 1250, w: 920, h: 36, fontFamily: 'Space Grotesk', fontSize: 30, fontWeight: 500, align: 'center', fill: '#c9b8ff' }),
        );
        return d;
      },
    },
    {
      id: 'swiss', name: 'Swiss Minimal', category: 'Design',
      build() {
        const d = createDocument(1080, 1350, '#f2efe8');
        d.layers.push(
          L('ellipse', { name: 'Red sun', x: 430, y: 140, w: 560, h: 560, fill: '#e63322' }),
          L('rect', { name: 'Bar', x: 80, y: 760, w: 920, h: 14, fill: '#111111', radius: 0 }),
          T('Form\nfollows\nfunction.', { x: 80, y: 800, w: 900, h: 390, fontFamily: 'Inter', fontSize: 130, fontWeight: 800, lineHeight: 1.0, fill: '#111111' }),
          T('Design Week 2027 — Talks, workshops & exhibitions', { x: 80, y: 1230, w: 700, h: 34, fontFamily: 'Inter', fontSize: 28, fontWeight: 500, fill: '#111111' }),
          T('01', { x: 80, y: 90, w: 200, h: 70, fontFamily: 'Inter', fontSize: 64, fontWeight: 800, fill: '#e63322' }),
        );
        return d;
      },
    },
    {
      id: 'devcon', name: 'Tech Conference', category: 'Tech',
      build() {
        const d = createDocument(1080, 1350, lin(200, '#0b1026', '#111c44'));
        d.layers.push(
          L('ellipse', { name: 'Blob A', x: -160, y: -120, w: 720, h: 720, fill: rad('#3b82f6', 'rgba(59,130,246,0)'), opacity: 0.8 }),
          L('ellipse', { name: 'Blob B', x: 560, y: 520, w: 720, h: 720, fill: rad('#8b5cf6', 'rgba(139,92,246,0)'), opacity: 0.8 }),
          L('rect', { name: 'Card', x: 80, y: 360, w: 920, h: 600, radius: 48, fill: 'rgba(255,255,255,0.06)', stroke: 'rgba(255,255,255,0.18)', strokeWidth: 2 }),
          T('</> DEVCON', { x: 140, y: 420, w: 800, h: 50, fontFamily: 'JetBrains Mono', fontSize: 40, fontWeight: 700, fill: '#7dd3fc' }),
          T('Build the\nfuture, live.', { x: 140, y: 500, w: 820, h: 290, fontFamily: 'Space Grotesk', fontSize: 132, fontWeight: 700, lineHeight: 1.0, fill: lin(90, '#ffffff', '#a5b4fc') }),
          T('3 days · 60 speakers · AI, Cloud & Web', { x: 140, y: 860, w: 800, h: 40, fontFamily: 'Space Grotesk', fontSize: 34, fontWeight: 500, fill: '#cbd5e1' }),
          L('rect', { name: 'Button', x: 80, y: 1080, w: 420, h: 110, radius: 55, fill: lin(90, '#3b82f6', '#8b5cf6') }),
          T('Register now →', { x: 80, y: 1110, w: 420, h: 50, fontFamily: 'Space Grotesk', fontSize: 40, fontWeight: 700, align: 'center', fill: '#ffffff' }),
          T('SEPT 18–20\nBENGALURU', { x: 560, y: 1088, w: 440, h: 100, fontFamily: 'JetBrains Mono', fontSize: 38, fontWeight: 700, align: 'right', fill: '#e2e8f0', lineHeight: 1.25 }),
        );
        return d;
      },
    },
    {
      id: 'summer-sale', name: 'Summer Sale', category: 'Business',
      build() {
        const d = createDocument(1080, 1350, lin(160, '#ff9a5a', '#ff5e62'));
        d.layers.push(
          L('ellipse', { name: 'Sun', x: 640, y: -140, w: 600, h: 600, fill: '#ffd25e' }),
          L('star', { name: 'Burst', x: 240, y: 360, w: 600, h: 600, fill: '#ffffff', points: 16, innerRatio: 0.82, rotation: 8, shadow: { color: 'rgba(120,20,20,0.35)', blur: 40, x: 0, y: 20 } }),
          T('50%', { x: 240, y: 520, w: 600, h: 200, fontFamily: 'Archivo Black', fontSize: 190, fontWeight: 400, align: 'center', fill: '#ff5e62', rotation: 8 }),
          T('OFF', { x: 240, y: 700, w: 600, h: 100, fontFamily: 'Archivo Black', fontSize: 90, fontWeight: 400, align: 'center', fill: '#1f1f1f', rotation: 8 }),
          T('SUMMER\nSALE', { x: 80, y: 80, w: 600, h: 260, fontFamily: 'Archivo Black', fontSize: 120, lineHeight: 1.0, fontWeight: 400, fill: '#1f1f1f' }),
          T('This weekend only. In store & online.', { x: 80, y: 1120, w: 920, h: 50, fontFamily: 'Inter', fontSize: 40, fontWeight: 600, align: 'center', fill: '#1f1f1f' }),
          L('line', { name: 'Underline', x: 390, y: 1200, w: 300, h: 10, fill: '#1f1f1f' }),
        );
        return d;
      },
    },
    {
      id: 'coffee', name: 'Coffee Pop-up', category: 'Food',
      build() {
        const d = createDocument(1080, 1350, '#efe3d3');
        d.layers.push(
          L('rect', { name: 'Arch', x: 190, y: 120, w: 700, h: 820, radius: 350, fill: '#6b3e26' }),
          L('ellipse', { name: 'Cup', x: 390, y: 380, w: 300, h: 300, fill: '#efe3d3' }),
          L('ellipse', { name: 'Coffee', x: 425, y: 415, w: 230, h: 230, fill: lin(135, '#8a5432', '#4a2a17') }),
          L('ellipse', { name: 'Latte art', x: 495, y: 470, w: 90, h: 120, fill: '#f6ead9', opacity: 0.9 }),
          T('Slow Mornings', { x: 80, y: 990, w: 920, h: 120, fontFamily: 'Playfair Display', fontSize: 110, fontWeight: 700, italic: true, align: 'center', fill: '#3b2416' }),
          T('SPECIALTY COFFEE POP-UP · SAT 8–1', { x: 80, y: 1140, w: 920, h: 40, fontFamily: 'Inter', fontSize: 32, fontWeight: 600, align: 'center', fill: '#6b3e26' }),
          T('Free cookie with your first cup ☕', { x: 80, y: 1210, w: 920, h: 40, fontFamily: 'Inter', fontSize: 30, fontWeight: 400, align: 'center', fill: '#8a6a55' }),
        );
        return d;
      },
    },
    {
      id: 'gallery', name: 'Art Exhibition', category: 'Art',
      build() {
        const d = createDocument(1080, 1350, '#fbf7f2');
        d.layers.push(
          L('ellipse', { name: 'Pink', x: 120, y: 160, w: 520, h: 520, fill: '#ffb3c7', opacity: 0.9 }),
          L('rect', { name: 'Blue', x: 430, y: 320, w: 480, h: 480, radius: 0, fill: '#7aa7ff', opacity: 0.85, rotation: 12 }),
          L('triangle', { name: 'Yellow', x: 300, y: 560, w: 440, h: 380, fill: '#ffd84d', opacity: 0.9, rotation: -8 }),
          T('Colour\n& Chance', { x: 80, y: 990, w: 920, h: 240, fontFamily: 'DM Serif Display', fontSize: 120, fontWeight: 400, lineHeight: 0.95, fill: '#1c1c28' }),
          T('NEW WORKS · OPENING NIGHT 06.04', { x: 80, y: 1250, w: 920, h: 34, fontFamily: 'Inter', fontSize: 28, fontWeight: 700, fill: '#1c1c28' }),
        );
        return d;
      },
    },
    {
      id: 'build-weekend', name: 'Hackathon', category: 'Tech',
      build() {
        const d = createDocument(1080, 1350, '#050807');
        for (let i = 0; i < 6; i++) {
          d.layers.push(L('rect', { name: 'Grid ' + (i + 1), x: 0, y: 200 + i * 160, w: 1080, h: 2, radius: 0, fill: 'rgba(52,211,153,0.18)' }));
        }
        d.layers.push(
          T('> build_weekend', { x: 80, y: 100, w: 920, h: 50, fontFamily: 'JetBrains Mono', fontSize: 44, fontWeight: 700, fill: '#34d399' }),
          T('48 HOURS.\nONE IDEA.\nSHIP IT.', { x: 80, y: 360, w: 920, h: 510, fontFamily: 'Space Grotesk', fontSize: 150, fontWeight: 700, lineHeight: 1.05, fill: '#ecfdf5' }),
          L('rect', { name: 'Cursor', x: 660, y: 740, w: 70, h: 130, radius: 4, fill: '#34d399' }),
          T('Prizes · Mentors · Free food\nhack.example.dev', { x: 80, y: 1130, w: 920, h: 110, fontFamily: 'JetBrains Mono', fontSize: 38, fontWeight: 400, lineHeight: 1.35, fill: '#6ee7b7' }),
        );
        return d;
      },
    },
    {
      id: 'quote', name: 'Quote Card', category: 'Social',
      build() {
        const d = createDocument(1080, 1080, lin(135, '#667eea', '#764ba2'));
        d.layers.push(
          T('“', { x: 80, y: 40, w: 300, h: 300, fontFamily: 'DM Serif Display', fontSize: 360, fontWeight: 400, fill: 'rgba(255,255,255,0.35)', lineHeight: 1 }),
          T('Make things people want to look at twice.', { x: 120, y: 330, w: 840, h: 400, fontFamily: 'DM Serif Display', fontSize: 96, fontWeight: 400, lineHeight: 1.1, fill: '#ffffff' }),
          L('line', { name: 'Divider', x: 120, y: 820, w: 140, h: 8, fill: '#ffffff' }),
          T('@your.handle', { x: 120, y: 860, w: 800, h: 44, fontFamily: 'Inter', fontSize: 36, fontWeight: 600, fill: '#e9e4ff' }),
        );
        return d;
      },
    },
  ];

  function blank(width = 1080, height = 1350) {
    const d = createDocument(width, height, '#ffffff');
    return d;
  }

  PF.templates = { TEMPLATES, blank, get: (id) => TEMPLATES.find((t) => t.id === id) };
})(typeof self !== 'undefined' ? self : this);
