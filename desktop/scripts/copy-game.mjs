// Skopíruje spoločnú hru z ../game do app/game a doplní číslo verzie.
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, '..', 'game');
const dst = join(root, 'app', 'game');
const version = process.env.APP_VERSION || JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
const index = join(dst, 'index.html');
writeFileSync(index, readFileSync(index, 'utf8').replace('__VERSION__', version));
console.log(`Hra skopírovaná do app/game (verzia ${version})`);
