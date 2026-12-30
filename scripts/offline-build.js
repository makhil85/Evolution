import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const digest = data => createHash('sha256').update(data).digest('hex');
export function offlineBuild() {
  let output;
  return {
    name: 'evolution-offline',
    apply: 'build',
    configResolved(config) { output = config.build.outDir; },
    closeBundle() {
      const inventory = [];
      function visit(dir) {
        for (const entry of readdirSync(join(output,dir), {withFileTypes:true})) {
          const path = dir + entry.name;
          if (entry.isDirectory()) visit(path + '/');
          else if (path !== 'sw.js') inventory.push([path, digest(readFileSync(join(output,path)))]);
        }
      }
      visit('');
      const template = readFileSync('scripts/offline-worker.js','utf8');
      const list = JSON.stringify(inventory.sort());
      writeFileSync(join(output,'sw.js'), template.replace('__REVISION__',JSON.stringify(digest(template + list).slice(0,16))).replace('__INVENTORY__',list));
    },
  };
}

