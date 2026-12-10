/**
 * PixelPaw — Offline Speech Model Downloader (`npm run setup`)
 *
 * Downloads & unpacks small Vosk speech recognition models once into
 * `assets/models/vosk/<modelId>/` (and retains `<modelId>.zip` for fast WASM loading).
 * Exported helpers are also called directly by Electron's VoiceManager when the user
 * clicks "Download voice model" in the Control Panel.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const AdmZip = require('adm-zip');

const ROOT = path.resolve(__dirname, '..');
const VOSK_DIR = path.join(ROOT, 'assets', 'models', 'vosk');

const MODEL_CATALOG = {
  'en-us': {
    id: 'en-us',
    name: 'English (US) — Small (40 MB)',
    archiveName: 'vosk-model-small-en-us-0.15',
    url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
    approxMB: 40,
    license: 'Apache-2.0',
  },
  'en-in': {
    id: 'en-in',
    name: 'English (India) — Small (36 MB)',
    archiveName: 'vosk-model-small-en-in-0.4',
    url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip',
    approxMB: 36,
    license: 'Apache-2.0',
  },
  hi: {
    id: 'hi',
    name: 'Hindi — Small (42 MB)',
    archiveName: 'vosk-model-small-hi-0.22',
    url: 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip',
    approxMB: 42,
    license: 'Apache-2.0',
  },
};

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'alphacephei.com',
  'www.alphacephei.com',
  'objects.githubusercontent.com',
]);

function getModelPaths(modelId) {
  const spec = MODEL_CATALOG[modelId];
  if (!spec) return null;
  const modelDir = path.resolve(VOSK_DIR, spec.id);
  const zipPath = path.resolve(VOSK_DIR, `${spec.id}.zip`);
  if (!modelDir.startsWith(VOSK_DIR + path.sep) || !zipPath.startsWith(VOSK_DIR + path.sep)) {
    return null;
  }
  return { spec, modelDir, zipPath };
}

function isModelInstalled(modelId) {
  const p = getModelPaths(modelId);
  if (!p) return false;
  const hasMdl = fs.existsSync(path.join(p.modelDir, 'am', 'final.mdl'));
  const hasConf = fs.existsSync(path.join(p.modelDir, 'conf', 'mfcc.conf'));
  return hasMdl || hasConf || fs.existsSync(p.zipPath);
}

function getAllModelStatus() {
  return Object.values(MODEL_CATALOG).map((m) => ({
    ...m,
    installed: isModelInstalled(m.id),
  }));
}

function fetchWithRedirects(urlStr, onChunk, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return reject(new Error('Invalid download URL'));
    }
    if (parsed.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname)) {
      return reject(new Error(`Blocked unexpected host: ${parsed.hostname}`));
    }

    const req = https.get(parsed, { timeout: 30000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (maxRedirects <= 0) return reject(new Error('Too many redirects'));
        const nextUrl = new URL(res.headers.location, parsed).toString();
        return resolve(fetchWithRedirects(nextUrl, onChunk, maxRedirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} downloading speech model`));
      }
      const totalBytes = Number(res.headers['content-length'] || 0);
      let received = 0;
      const chunks = [];
      res.on('data', (chunk) => {
        chunks.push(chunk);
        received += chunk.length;
        onChunk?.({ received, totalBytes });
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Download timed out')));
    req.on('error', reject);
  });
}

function extractZipSafely(zipBuffer, targetDir, archiveRootPrefix) {
  fs.mkdirSync(targetDir, { recursive: true });
  const zip = new AdmZip(zipBuffer);
  for (const entry of zip.getEntries()) {
    let rel = entry.entryName.replace(/\\/g, '/');
    if (archiveRootPrefix && rel.startsWith(`${archiveRootPrefix}/`)) {
      rel = rel.slice(archiveRootPrefix.length + 1);
    }
    if (!rel || rel.endsWith('/')) continue;

    const outPath = path.resolve(targetDir, rel);
    if (!outPath.startsWith(targetDir + path.sep)) {
      throw new Error(`Blocked unsafe zip entry path: ${entry.entryName}`);
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, entry.getData());
  }
}

async function downloadModel(modelId = 'en-us', onProgress = () => {}) {
  const paths = getModelPaths(modelId);
  if (!paths) {
    throw new Error(`Unknown Vosk model "${modelId}". Expected: ${Object.keys(MODEL_CATALOG).join(', ')}`);
  }

  fs.mkdirSync(VOSK_DIR, { recursive: true });
  onProgress({ modelId, phase: 'downloading', percent: 0, message: `Downloading ${paths.spec.name}...` });

  const zipBuf = await fetchWithRedirects(paths.spec.url, ({ received, totalBytes }) => {
    const pct = totalBytes > 0 ? Math.min(88, Math.round((received / totalBytes) * 88)) : 25;
    onProgress({
      modelId,
      phase: 'downloading',
      percent: pct,
      receivedMB: (received / (1024 * 1024)).toFixed(1),
      totalMB: totalBytes ? (totalBytes / (1024 * 1024)).toFixed(1) : String(paths.spec.approxMB),
    });
  });

  onProgress({ modelId, phase: 'extracting', percent: 90, message: 'Unpacking speech model...' });

  const tmpZip = `${paths.zipPath}.tmp`;
  fs.writeFileSync(tmpZip, zipBuf);
  fs.renameSync(tmpZip, paths.zipPath);

  extractZipSafely(zipBuf, paths.modelDir, paths.spec.archiveName);

  onProgress({ modelId, phase: 'ready', percent: 100, message: `${paths.spec.name} is ready offline.` });
  return { ok: true, modelId, modelDir: paths.modelDir, zipPath: paths.zipPath };
}

// Build or read a .zip archive buffer (with single top-level folder so vosk-browser ArchiveHelper strips cleanly)
function readModelArchiveBuffer(modelId = 'en-us') {
  const paths = getModelPaths(modelId);
  if (!paths) return null;
  if (fs.existsSync(paths.zipPath)) {
    return fs.readFileSync(paths.zipPath);
  }
  if (!fs.existsSync(paths.modelDir)) return null;

  const zip = new AdmZip();
  zip.addLocalFolder(paths.modelDir, paths.spec.archiveName);
  return zip.toBuffer();
}

// CLI entrypoint (`npm run setup [en-us|en-in|hi|all]`)
if (require.main === module) {
  const arg = (process.argv[2] || 'en-us').toLowerCase();
  const targets = arg === 'all' ? Object.keys(MODEL_CATALOG) : [arg];

  (async () => {
    for (const id of targets) {
      if (isModelInstalled(id) && !process.argv.includes('--force')) {
        console.log(`[PixelPaw] Speech model "${id}" is already installed at ${path.join(VOSK_DIR, id)}`);
        continue;
      }
      let lastPct = -1;
      await downloadModel(id, (p) => {
        if (p.percent !== lastPct && (p.percent % 10 === 0 || p.phase !== 'downloading')) {
          lastPct = p.percent;
          console.log(`[PixelPaw] ${id}: ${p.phase} (${p.percent}%)`);
        }
      });
    }
  })().catch((err) => {
    console.error('[PixelPaw] Model download failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  VOSK_DIR,
  MODEL_CATALOG,
  getModelPaths,
  isModelInstalled,
  getAllModelStatus,
  downloadModel,
  readModelArchiveBuffer,
};
