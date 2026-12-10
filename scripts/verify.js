/**
 * Verifies PixelPaw syntax, required files, assets, pets.json, and importmap CSP hashes.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const REQUIRED_FILES = [
  'package.json',
  'LICENSE',
  'README.md',
  'CREDITS.md',
  '.gitignore',
  'main/main.js',
  'main/windows.js',
  'main/ipc.js',
  'main/timers.js',
  'main/calendar.js',
  'main/store.js',
  'main/tray.js',
  'preload/overlay-preload.js',
  'preload/panel-preload.js',
  'overlay/index.html',
  'overlay/styles.css',
  'overlay/procedural-cat.js',
  'overlay/pet.js',
  'overlay/animations.js',
  'overlay/outfits.js',
  'overlay/roam.js',
  'overlay/bubble.js',
  'panel/index.html',
  'panel/panel.css',
  'panel/panel.js',
  'assets/icons/icon.png',
  'assets/icons/tray-icon.png',
  'assets/icons/tray-iconTemplate.png',
  'assets/icons/tray-iconTemplate@2x.png',
  'assets/sounds/meow.wav',
  'assets/sounds/purr.wav',
  'assets/sounds/chime.wav',
  'assets/sounds/alert.wav',
  'assets/models/pets.json',
  'assets/models/cat.glb',
  'assets/models/dog.glb',
  'assets/models/bird.glb',
  'assets/models/vosk/README.md',
  'main/voice/voice-manager.js',
  'main/voice/tts.js',
  'main/voice/app-index.js',
  'main/voice/safety.js',
  'main/voice/intent-parser.js',
  'main/voice/actions/index.js',
  'main/voice/actions/pet.js',
  'main/voice/actions/timers.js',
  'main/voice/actions/calendar.js',
  'main/voice/actions/apps.js',
  'main/voice/actions/system.js',
  'preload/voice-worker-preload.js',
  'preload/test-voice-preload.js',
  'renderer/voice/audio-worklet.js',
  'renderer/voice/mic-capture.js',
  'renderer/voice/recognizer.js',
  'renderer/voice/voice-ui.js',
  'renderer/voice/worker-host.html',
  'renderer/voice/worker-host.js',
  'renderer/voice/test-voice.html',
  'renderer/voice/test-voice.js',
  'scripts/download-models.js',
  'scripts/test-cat.js',
  'scripts/test-voice.js',
  'tests/core.test.js',
  'tests/intent-parser.test.js',
  'tests/safety.test.js',
  'docs/VOICE.md',
];

const JS_FILES = [
  'main/main.js',
  'main/windows.js',
  'main/ipc.js',
  'main/timers.js',
  'main/calendar.js',
  'main/store.js',
  'main/tray.js',
  'main/voice/voice-manager.js',
  'main/voice/tts.js',
  'main/voice/app-index.js',
  'main/voice/safety.js',
  'main/voice/intent-parser.js',
  'main/voice/actions/index.js',
  'main/voice/actions/pet.js',
  'main/voice/actions/timers.js',
  'main/voice/actions/calendar.js',
  'main/voice/actions/apps.js',
  'main/voice/actions/system.js',
  'preload/overlay-preload.js',
  'preload/panel-preload.js',
  'preload/voice-worker-preload.js',
  'preload/test-voice-preload.js',
  'overlay/procedural-cat.js',
  'overlay/pet.js',
  'overlay/animations.js',
  'overlay/outfits.js',
  'overlay/roam.js',
  'overlay/bubble.js',
  'panel/panel.js',
  'renderer/voice/audio-worklet.js',
  'renderer/voice/mic-capture.js',
  'renderer/voice/recognizer.js',
  'renderer/voice/voice-ui.js',
  'renderer/voice/worker-host.js',
  'renderer/voice/test-voice.js',
  'scripts/dev.js',
  'scripts/download-models.js',
  'scripts/test-cat.js',
  'scripts/test-overlay.js',
  'scripts/test-voice.js',
  'scripts/build-assets.mjs',
  'scripts/verify.js',
  'tests/core.test.js',
  'tests/intent-parser.test.js',
  'tests/safety.test.js',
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

// Verify CSP importmap hashes match in both overlay/index.html and panel/index.html
for (const htmlRel of ['overlay/index.html', 'panel/index.html']) {
  const htmlPath = path.join(ROOT, htmlRel);
  if (!fs.existsSync(htmlPath)) continue;
  const html = fs.readFileSync(htmlPath, 'utf8');
  const mapMatch = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  if (mapMatch) {
    const expected = `'sha256-${crypto.createHash('sha256').update(mapMatch[1], 'utf8').digest('base64')}'`;
    if (!html.includes(expected)) {
      console.error(`CSP meta in ${htmlRel} does not include importmap hash ${expected}`);
      failed = true;
    }
  }
}

// Verify pets.json parses and references existing GLB files
try {
  const petsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'models', 'pets.json'), 'utf8'));
  for (const pet of petsJson.pets || []) {
    const glbPath = path.join(ROOT, 'assets', 'models', pet.glb);
    if (!fs.existsSync(glbPath)) {
      console.error(`pets.json references missing model: ${pet.glb}`);
      failed = true;
    }
  }
} catch (err) {
  console.error('Failed to validate assets/models/pets.json:', err.message);
  failed = true;
}

// Verify runtime dependencies are resolvable
try {
  require.resolve('chrono-node', { paths: [ROOT] });
  require.resolve('three', { paths: [ROOT] });
  require.resolve('vosk-browser', { paths: [ROOT] });
  require.resolve('adm-zip', { paths: [ROOT] });
} catch (err) {
  console.error('Dependency resolution failed:', err.message);
  failed = true;
}

// Run all unit & safety tests
try {
  const testDir = path.join(ROOT, 'tests');
  const testFiles = fs
    .readdirSync(testDir)
    .filter((f) => f.endsWith('.test.js'))
    .sort()
    .map((f) => path.join(testDir, f));
  execFileSync(process.execPath, ['--test', ...testFiles], { stdio: 'inherit' });
} catch (err) {
  console.error('Unit tests failed:', err.message);
  failed = true;
}

if (failed) {
  process.exit(1);
}

console.log('PixelPaw verification passed.');
