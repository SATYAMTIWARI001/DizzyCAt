/**
 * PixelPaw — Voice & Laptop Control Safety Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { IntentParser, getAllowedIntentSet } = require('../main/voice/intent-parser');
const {
  DANGER_LEVELS,
  hasUnsafeShellSyntax,
  sanitizeSafeUrl,
  validateIntentAndSlots,
  needsConfirmation,
} = require('../main/voice/safety');

const allowedIntents = getAllowedIntentSet();
const mockAppIndex = {
  findBestMatch(query) {
    const clean = String(query || '').toLowerCase();
    if (clean === 'chrome' || clean === 'google chrome') {
      return { score: 1, app: { id: 'chrome', name: 'Google Chrome', exec: '/usr/bin/google-chrome' } };
    }
    if (clean === 'spotify') {
      return { score: 1, app: { id: 'spotify', name: 'Spotify', exec: '/usr/bin/spotify' } };
    }
    return null;
  },
};

test('blocks shell injection payloads across parser and validator', () => {
  const parser = new IntentParser();
  const malicious = [
    'open chrome; rm -rf /',
    'open $(whoami)',
    'open `id`',
    'open chrome && calc',
    'open spotify | cat /etc/passwd',
    'open chrome > /tmp/out',
    'sudo rm -rf /',
    'open ../../etc/passwd',
    'open chrome\nrm -rf /',
  ];

  for (const payload of malicious) {
    assert.equal(hasUnsafeShellSyntax(payload), true, `Expected unsafe detection on: ${payload}`);
    const parsed = parser.parse(payload);
    assert.equal(parsed.intent, 'blocked', `Parser did not block: ${payload}`);
    const validated = validateIntentAndSlots(parsed, { appIndex: mockAppIndex, allowedIntents });
    assert.equal(validated.ok, false, `Validator allowed: ${payload}`);
  }
});

test('validates URLs strictly to http/https schemes', () => {
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeSafeUrl('file:///etc/passwd'), null);
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeSafeUrl('vbscript:msgbox'), null);
  assert.equal(sanitizeSafeUrl('https://github.com/pixelpaw'), 'https://github.com/pixelpaw');
  assert.equal(sanitizeSafeUrl('github.com'), 'https://github.com/');
});

test('rejects apps not found in AppIndex and intents outside allowlist', () => {
  const unknownApp = validateIntentAndSlots(
    { intent: 'apps.open', slots: { appName: 'totally_fake_malware_binary' }, raw: 'open totally_fake_malware_binary' },
    { appIndex: mockAppIndex, allowedIntents }
  );
  assert.equal(unknownApp.ok, false);
  assert.equal(unknownApp.notFound, true);

  const goodApp = validateIntentAndSlots(
    { intent: 'apps.open', slots: { appName: 'chrome' }, raw: 'open chrome' },
    { appIndex: mockAppIndex, allowedIntents }
  );
  assert.equal(goodApp.ok, true);
  assert.equal(goodApp.slots.app.name, 'Google Chrome');

  const unallowedIntent = validateIntentAndSlots(
    { intent: 'shell.exec', slots: { cmd: 'ls' }, raw: 'ls' },
    { appIndex: mockAppIndex, allowedIntents }
  );
  assert.equal(unallowedIntent.ok, false);
});

test('rejects arbitrary folder paths and clamps out-of-range numeric slots', () => {
  const badFolder = validateIntentAndSlots(
    { intent: 'files.open_folder', slots: { folder: '../../etc' }, raw: 'open ../../etc' },
    { allowedIntents }
  );
  assert.equal(badFolder.ok, false);

  const unlistedFolder = validateIntentAndSlots(
    { intent: 'files.open_folder', slots: { folder: 'system32' }, raw: 'open system32' },
    { allowedIntents }
  );
  assert.equal(unlistedFolder.ok, false);

  const volClamp = validateIntentAndSlots(
    { intent: 'system.volume_set', slots: { level: 999 }, raw: 'volume 999' },
    { allowedIntents }
  );
  assert.equal(volClamp.ok, true);
  assert.equal(volClamp.slots.level, 100);

  const sizeClamp = validateIntentAndSlots(
    { intent: 'pet.size_set', slots: { size: 5 }, raw: 'size 5' },
    { allowedIntents }
  );
  assert.equal(sizeClamp.ok, true);
  assert.equal(sizeClamp.slots.size, 50);
});

test('enforces confirmation invariants so HIGH danger always requires user confirmation', () => {
  assert.equal(needsConfirmation(DANGER_LEVELS.HIGH, 'high'), true);
  assert.equal(needsConfirmation(DANGER_LEVELS.HIGH, 'medium'), true);
  assert.equal(needsConfirmation(DANGER_LEVELS.HIGH, 'all'), true);

  assert.equal(needsConfirmation(DANGER_LEVELS.MEDIUM, 'high'), false);
  assert.equal(needsConfirmation(DANGER_LEVELS.MEDIUM, 'medium'), true);
  assert.equal(needsConfirmation(DANGER_LEVELS.MEDIUM, 'all'), true);

  assert.equal(needsConfirmation(DANGER_LEVELS.LOW, 'high'), false);
  assert.equal(needsConfirmation(DANGER_LEVELS.LOW, 'medium'), false);
  assert.equal(needsConfirmation(DANGER_LEVELS.LOW, 'all'), true);
});
