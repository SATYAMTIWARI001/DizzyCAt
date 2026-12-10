/**
 * Verifies PixelPaw syntax, required files, assets, and importmap CSP hash.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const REQUIRED_FILES = [
  'main.js',
  'preload.js',
  'package.json',
  'LICENSE',
  'README.md',
  '.gitignore',
  'renderer/index.html',
  'renderer/pet.js',
  'renderer/ui.js',
  'renderer/styles.css',
  'assets/icon.png',
  'assets/tray-icon.png',
  'assets/tray-iconTemplate.png',
  'assets/models/pets.config.json',
];

const JS_FILES = [
  'main.js',
  'preload.js',
  'renderer/pet.js',
  'renderer/ui.js',
  'scripts/dev.js',
  'scripts/generate-icons.js',
];

let failed = false;

for (const rel of REQUIRED_FILES) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    console.error(`Missing required file: ${rel}`);
    failed = true;
  }
}

for (const rel of JS_FILES) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  try {
    execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  } catch (err) {
    console.error(`Syntax error in ${rel}:`, err.stderr?.toString() || err.message);
    failed = true;
  }
}

// Verify CSP importmap hash matches renderer/index.html
const htmlPath = path.join(ROOT, 'renderer', 'index.html');
if (fs.existsSync(htmlPath)) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const mapMatch = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  if (mapMatch) {
    const expected = `'sha256-${crypto.createHash('sha256').update(mapMatch[1], 'utf8').digest('base64')}'`;
    if (!html.includes(expected)) {
      console.error(`CSP meta in renderer/index.html does not include importmap hash ${expected}`);
      failed = true;
    }
  }
}

// Verify dependencies are resolvable
try {
  require.resolve('chrono-node', { paths: [ROOT] });
  require.resolve('three', { paths: [ROOT] });
} catch (err) {
  console.error('Dependency resolution failed:', err.message);
  failed = true;
}

if (failed) {
  process.exit(1);
}

console.log('PixelPaw verification passed.');
