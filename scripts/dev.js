/**
 * PixelPaw Dev Runner:
 * - On desktop OSes with a GUI (macOS, Windows, Linux with DISPLAY/WAYLAND_DISPLAY),
 *   launches Electron with DevTools enabled (`electron . --dev`).
 * - In headless environments (or with `--web`), serves a combined live browser preview
 *   on port 3000 showing the roaming 3D overlay + Control Panel side-by-side.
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

const PREVIEW_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>PixelPaw — Live Preview</title>
    <style>
      *{box-sizing:border-box}
      html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:linear-gradient(135deg,#1b2234 0%,#283149 48%,#1e2433 100%);color:#eef1f7}
      .desktop{position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:flex-start;padding:24px}
      .overlay-frame{position:fixed;inset:0;width:100%;height:100%;border:0;z-index:20;pointer-events:auto}
      .panel-shell{position:relative;z-index:30;width:390px;height:580px;max-height:calc(100vh - 48px);border-radius:16px;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.14);background:#14161e}
      .panel-frame{width:100%;height:100%;border:0;display:block}
      .dock-hint{position:fixed;right:24px;top:24px;z-index:10;background:rgba(16,18,26,0.72);border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px 16px;max-width:340px;font-size:12.5px;line-height:1.45}
      .dock-hint strong{color:#ff9468}
      @media (max-width:860px){.dock-hint{display:none}.panel-shell{width:340px;height:520px}}
    </style>
  </head>
  <body>
    <div class="dock-hint">
      <strong>PixelPaw Desktop Preview</strong><br/>
      Run <code>npm install &amp;&amp; npm start</code> locally to float the 3D pet directly over all your OS apps &amp; fullscreen windows.
    </div>
    <div class="desktop">
      <div class="panel-shell">
        <iframe class="panel-frame" src="/panel/index.html" title="PixelPaw Control Panel"></iframe>
      </div>
    </div>
    <iframe class="overlay-frame" src="/overlay/index.html" title="PixelPaw Desktop Overlay" allowtransparency="true"></iframe>
  </body>
</html>`;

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
    '.wav': 'audio/wav',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
  };

  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    if (reqUrl === '/' || reqUrl === '/index.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(PREVIEW_HTML);
      return;
    }
    if (reqUrl === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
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
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PixelPaw preview server running on http://0.0.0.0:${PORT}/`);
  });
}
