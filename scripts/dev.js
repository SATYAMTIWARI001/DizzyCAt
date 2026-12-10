/**
 * PixelPaw dev runner:
 * - On desktop OSes with a GUI (macOS, Windows, Linux with DISPLAY/WAYLAND_DISPLAY),
 *   launches Electron with DevTools enabled (`electron . --dev`).
 * - In headless environments (or with `--web`), serves the renderer preview on port 3000.
 */

const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FORCE_WEB = process.argv.includes('--web');
const HAS_DISPLAY =
  process.platform === 'darwin' ||
  process.platform === 'win32' ||
  Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);

if (!FORCE_WEB && HAS_DISPLAY) {
  const electronBin = require('electron');
  const child = spawn(electronBin, [ROOT, '--dev'], {
    stdio: 'inherit',
    env: { ...process.env, PIXELPAW_DEV: '1' },
  });
  child.on('exit', (code) => process.exit(code ?? 0));
} else {
  const PORT = Number(process.env.PORT || 3000);
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
  };

  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    if (reqUrl === '/' || reqUrl === '/index.html') {
      res.writeHead(302, { Location: '/renderer/index.html' });
      res.end();
      return;
    }

    const safeRel = path.normalize(reqUrl).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(ROOT, safeRel);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PixelPaw web preview listening on http://0.0.0.0:${PORT}/renderer/index.html`);
  });
}
