// Optional asset authoring only. With playwright-core and its Chromium installed,
// run node scripts/bake-moons.cjs . public/space/textures from the repo root.
// The browser never leaves the intercepted local source tree. WebGL readback
// starts at the bottom row; the runtime must not flip it or premultiply height.
const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  zlib = require('node:zlib'),
  crypto = require('node:crypto');
(async () => {
  const root = path.resolve(process.argv[2] || '.'),
    out = path.resolve(process.argv[3] || 'public/space/textures');
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launchPersistentContext('', { headless: true, args: ['--enable-gpu'] });
  try {
    const p = b.pages()[0];
    p.on('pageerror', console.error);
    await p.route('**/*', (r) => {
      const name = new URL(r.request().url()).pathname;
      if (name === '/')
        return r.fulfill({
          contentType: 'text/html',
          body: '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>',
        });
      const file = path.resolve(root, '.' + name);
      if (!file.startsWith(root + path.sep) || !file.endsWith('.js')) return r.abort();
      return r.fulfill({ path: file, contentType: 'text/javascript' });
    });
    await p.goto('http://127.0.0.1:18273/');
    const ids = await p.evaluate(async () => {
      window.THREE = await import('three');
      window.renderer = new THREE.WebGLRenderer();
      const mod = await import('/src/space/moons.js');
      window.maps = mod.bakeMoonMaps(renderer);
      return Object.keys(maps);
    });
    for (const id of ids) {
      const size = await p.evaluate((id) => {
        const t = maps[id];
        window.px = new Uint8Array(t.width * t.height * 4);
        renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, px);
        return px.length;
      }, id);
      const raw = Buffer.alloc(size);
      for (let i = 0; i < size; i += 1048576) {
        const chunk = await p.evaluate((i) => {
          let s = '';
          for (let j = i; j < i + 1048576; j += 16384)
            s += String.fromCharCode(...px.subarray(j, j + 16384));
          return btoa(s);
        }, i);
        Buffer.from(chunk, 'base64').copy(raw, i);
      }
      if (!raw.some((v) => v)) throw Error('Empty bake for ' + id);
      const file = path.join(out, id + '-rgba-v1.bin'),
        gz = zlib.gzipSync(raw, { level: 6 });
      fs.writeFileSync(file, gz);
      console.log(id, size, gz.length, crypto.createHash('sha256').update(raw).digest('hex'));
      await p.evaluate((id) => {
        maps[id].dispose();
        window.px = null;
      }, id);
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
