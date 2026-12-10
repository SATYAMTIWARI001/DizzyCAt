/**
 * Generates crisp RGBA PNG paw icons for PixelPaw (app icon & cross-platform tray icons)
 * using only Node.js built-in zlib/fs modules (zero external dependencies).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  }
  return (c ^ -1) >>> 0;
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sdEllipse(px, py, cx, cy, rx, ry, angle = 0) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  const x = dx * cos + dy * sin;
  const y = -dx * sin + dy * cos;
  return Math.hypot(x / rx, y / ry) - 1;
}

function renderPawIcon(size, { monochrome = false, withBadgeBg = false }) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 2.0 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      // Main paw pad (rounded heart-bean shape via two overlapping ellipses)
      const padBase = sdEllipse(nx, ny, 0.5, 0.65, 0.21, 0.16, 0);
      const padLeft = sdEllipse(nx, ny, 0.41, 0.68, 0.12, 0.12, -0.2);
      const padRight = sdEllipse(nx, ny, 0.59, 0.68, 0.12, 0.12, 0.2);
      const mainPad = Math.min(padBase, padLeft, padRight);

      // Four toe beans
      const t1 = sdEllipse(nx, ny, 0.25, 0.45, 0.085, 0.105, -0.35);
      const t2 = sdEllipse(nx, ny, 0.41, 0.33, 0.085, 0.11, -0.12);
      const t3 = sdEllipse(nx, ny, 0.59, 0.33, 0.085, 0.11, 0.12);
      const t4 = sdEllipse(nx, ny, 0.75, 0.45, 0.085, 0.105, 0.35);

      const pawDist = Math.min(mainPad, t1, t2, t3, t4);
      const pawAlpha = 1 - smoothstep(-aa * 1.4, aa * 1.4, pawDist);

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (withBadgeBg) {
        // Rounded squircle warm apricot/coral background for app icon
        const bx = Math.abs(nx - 0.5) * 2;
        const by = Math.abs(ny - 0.5) * 2;
        const roundDist = Math.pow(Math.pow(bx, 4.5) + Math.pow(by, 4.5), 1 / 4.5) - 0.88;
        const bgAlpha = 1 - smoothstep(-aa * 1.6, aa * 1.6, roundDist);

        // Soft warm gradient
        const grad = ny * 0.7 + nx * 0.3;
        const bgR = Math.round(255 - grad * 12);
        const bgG = Math.round(148 - grad * 32);
        const bgB = Math.round(108 - grad * 18);

        // Cream paw on coral badge
        const pawR = 255;
        const pawG = 249;
        const pawB = 242;

        const outA = bgAlpha;
        if (outA > 0) {
          r = Math.round(bgR * (1 - pawAlpha) + pawR * pawAlpha);
          g = Math.round(bgG * (1 - pawAlpha) + pawG * pawAlpha);
          b = Math.round(bgB * (1 - pawAlpha) + pawB * pawAlpha);
          a = Math.round(outA * 255);
        }
      } else if (monochrome) {
        // macOS Template icon: solid black with alpha channel
        r = 0;
        g = 0;
        b = 0;
        a = Math.round(pawAlpha * 255);
      } else {
        // Colored tray icon for Windows/Linux
        r = 255;
        g = 132;
        b = 96;
        a = Math.round(pawAlpha * 255);
      }

      const idx = (y * size + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }

  return encodePNG(size, size, buf);
}

const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

fs.writeFileSync(
  path.join(assetsDir, 'icon.png'),
  renderPawIcon(256, { withBadgeBg: true })
);
fs.writeFileSync(
  path.join(assetsDir, 'tray-icon.png'),
  renderPawIcon(32, { monochrome: false })
);
fs.writeFileSync(
  path.join(assetsDir, 'tray-iconTemplate.png'),
  renderPawIcon(16, { monochrome: true })
);
fs.writeFileSync(
  path.join(assetsDir, 'tray-iconTemplate@2x.png'),
  renderPawIcon(32, { monochrome: true })
);

console.log('Generated PixelPaw PNG assets in assets/');
