// Copy the built game into the Android application without changing the build.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const project = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(project, '../..');
const built = path.join(root, 'dist');
const assets = path.join(project, 'app/src/main/assets/www');
if (!existsSync(path.join(built, 'index.html'))) throw Error('Build the game first with npm run build.');
mkdirSync(assets, {recursive:true});
cpSync(built, assets, { recursive:true, force:true });
console.log('Copied the complete built game into the Fire project.');
