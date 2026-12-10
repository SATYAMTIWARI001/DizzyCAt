import { MicCapture } from './mic-capture.js';
import { OfflineRecognizer } from './recognizer.js';

const api = window.pixelpawVoiceDebug;
const statusEl = document.getElementById('status-line');
const modelSelect = document.getElementById('model-select');
const btnMic = document.getElementById('btn-mic');
const levelFill = document.getElementById('level-fill');
const partialEl = document.getElementById('partial-line');
const testInput = document.getElementById('test-input');
const outputEl = document.getElementById('output-json');

let mic = null;
let recognizer = null;
let running = false;

async function inspectText(text, conf = 1.0) {
  const res = await api.parseAndValidate(text, conf);
  outputEl.textContent = JSON.stringify(res, null, 2);
}

async function refreshStatus() {
  const models = await api.getModelStatus();
  const ready = models.filter((m) => m.installed).map((m) => m.id);
  statusEl.textContent = ready.length
    ? `Installed offline models: ${ready.join(', ')}`
    : 'No Vosk model installed yet (run `npm run setup`). Text parser debug still works below!';
}

document.getElementById('test-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const txt = testInput.value.trim();
  if (!txt) return;
  await inspectText(txt, 1.0);
});

btnMic.addEventListener('click', async () => {
  if (running) {
    running = false;
    await mic?.stop();
    await recognizer?.unloadModel();
    btnMic.textContent = 'Start Live Mic';
    levelFill.style.width = '0%';
    return;
  }

  const modelId = modelSelect.value;
  if (running) return;
  recognizer = new OfflineRecognizer({
    onStatus: (st) => {
      statusEl.textContent = st.message || 'Status updated';
    },
    onPartial: (txt) => {
      partialEl.textContent = `Partial: ${txt || '—'}`;
    },
    onTranscript: async ({ text, confidence }) => {
      testInput.value = text;
      await inspectText(text, confidence);
    },
  });

  const archive = await api.getModelArchiveBuffer(modelId);
  if (!archive) {
    statusEl.textContent = `Model "${modelId}" not installed. Run "npm run setup ${modelId}" first.`;
    return;
  }

  await recognizer.loadModelFromBuffer(archive);
  recognizer.setMode('always');

  mic = new MicCapture({
    workletUrl: './audio-worklet.js',
    onLevel: (rms) => {
      levelFill.style.width = `${Math.min(100, Math.round(rms * 450))}%`;
    },
    onAudio: (pcm, sr) => recognizer.feedAudio(pcm, sr),
  });

  try {
    await mic.start('default');
    running = true;
    btnMic.textContent = 'Stop Live Mic';
  } catch (err) {
    statusEl.textContent = `Mic error: ${err.message}`;
  }
});

refreshStatus();
