// Copies ../frontend into ./www - the folder Capacitor packs inside the app.
// The app gets its own copy of the website, so it starts instantly and works offline.
import { cpSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..', 'frontend');
const out = join(here, '..', 'www');
const skip = new Set(['tests', 'config.docker.js', 'sw.js']); // not needed inside the app

if (existsSync(out)) rmSync(out, { recursive: true });
cpSync(src, out, { recursive: true, filter: (p) => !skip.has(basename(p)) });
console.log('Copied frontend ->', out);
