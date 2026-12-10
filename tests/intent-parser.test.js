/**
 * PixelPaw — Intent Parser Unit Tests (100+ offline voice/text phrases)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { IntentParser } = require('../main/voice/intent-parser');
const { DANGER_LEVELS } = require('../main/voice/safety');

const TEST_BOOKMARKS = {
  youtube: 'https://www.youtube.com',
  github: 'https://github.com',
  docs: 'https://electronjs.org',
};

const TEST_MACROS = [
  { id: 'm1', trigger: 'start work', steps: ['start a 25 minute pomodoro', 'open chrome'] },
  { id: 'm2', trigger: 'movie night', steps: ['volume 60', 'open youtube'] },
];

const CASES = [
  // Time & Date (12)
  ['what time is it', 'time.now'],
  ["what's the time", 'time.now'],
  ['tell me the time', 'time.now'],
  ['time', 'time.now'],
  ['clock', 'time.now'],
  ['current time please', 'time.now'],
  ['hey pixel could you tell me what time is it right now', 'time.now'],
  ["what is today's date", 'time.date'],
  ['what is the date', 'time.date'],
  ['what day is it', 'time.date'],
  ['what day is today', 'time.date'],
  ['date', 'time.date'],

  // Timers (15)
  ['set a timer for 10 minutes', 'timer.add', { seconds: 600 }],
  ['set timer for 5 minutes', 'timer.add', { seconds: 300 }],
  ['timer 45s', 'timer.add', { seconds: 45 }],
  ['timer 10m Tea', 'timer.add', { seconds: 600 }],
  ['set a timer for twenty five minutes', 'timer.add', { seconds: 1500 }],
  ['set a timer for an hour and a half', 'timer.add', { seconds: 5400 }],
  ['timer 30 seconds', 'timer.add', { seconds: 30 }],
  ['start a 25 minute pomodoro', 'timer.pomodoro', { seconds: 1500 }],
  ['start pomodoro', 'timer.pomodoro', { seconds: 1500 }],
  ['start pomadoro', 'timer.pomodoro', { seconds: 1500 }],
  ['how much time is left', 'timer.status'],
  ['check timers', 'timer.status'],
  ['add 5 more minutes', 'timer.extend', { seconds: 300 }],
  ['pause the timer', 'timer.pause', { action: 'pause' }],
  ['resume the timer', 'timer.pause', { action: 'resume' }],
  ['cancel the timer', 'timer.cancel'],

  // Calendar (6)
  ['add dentist tomorrow at 3 pm to my calendar', 'calendar.add'],
  ['schedule team sync next friday at 10am', 'calendar.add'],
  ['remind me to call mom in 30 minutes', 'calendar.remind'],
  ['what is on my schedule today', 'calendar.agenda'],
  ['show my agenda', 'calendar.agenda'],
  ['delete the last event', 'calendar.delete_last'],

  // Pet Control & Fun (34)
  ['be quiet', 'pet.stop_talking'],
  ['stop talking', 'pet.stop_talking'],
  ['shush', 'pet.stop_talking'],
  ['repeat that', 'voice.repeat'],
  ['say that again', 'voice.repeat'],
  ['help', 'voice.help'],
  ['what can you do', 'voice.help'],
  ['make yourself bigger', 'pet.size_set', { delta: 25 }],
  ['make it smaller', 'pet.size_set', { delta: -25 }],
  ['set size to 150', 'pet.size_set', { size: 150 }],
  ['set size to one hundred fifty', 'pet.size_set', { size: 150 }],
  ['wear a top hat', 'pet.outfit_wear'],
  ['put on sunglasses', 'pet.outfit_wear'],
  ['wear a bow tie', 'pet.outfit_wear'],
  ['wear scarf', 'pet.outfit_wear'],
  ['equip cape', 'pet.outfit_wear'],
  ['outfit winter', 'pet.outfit_wear', { preset: 'winter' }],
  ['take off the hat', 'pet.outfit_remove', { slot: 'head' }],
  ['remove glasses', 'pet.outfit_remove', { slot: 'face' }],
  ['clear outfits', 'pet.outfit_remove', { clearAll: true }],
  ['change fur to black', 'pet.fur', { furPattern: 'black' }],
  ['make fur calico', 'pet.fur', { furPattern: 'calico' }],
  ['change fur to white', 'pet.fur', { furPattern: 'white' }],
  ['switch to the dog', 'pet.switch', { petType: 'dog' }],
  ['pet bird', 'pet.switch', { petType: 'bird' }],
  ['change pet to cat', 'pet.switch', { petType: 'cat' }],
  ['go to sleep', 'pet.state', { action: 'sleep' }],
  ['wake up', 'pet.state', { action: 'wake' }],
  ['stop walking', 'pet.state', { action: 'stay' }],
  ['roam around', 'pet.state', { action: 'roam' }],
  ['come to the corner', 'pet.state', { action: 'corner' }],
  ['hide yourself', 'pet.state', { action: 'hide' }],
  ['show yourself', 'pet.state', { action: 'show' }],
  ['jump', 'pet.state', { action: 'jump' }],
  ['open settings', 'pet.state', { action: 'panel' }],
  ['tell me a joke', 'pet.fun', { kind: 'joke' }],
  ['purr', 'pet.fun', { kind: 'purr' }],
  ['meow', 'pet.fun', { kind: 'meow' }],
  ['do a trick', 'pet.fun', { kind: 'trick' }],

  // Apps, Mishearings & Web (17)
  ['open chrome', 'apps.open', { appName: 'chrome' }],
  ['open crome', 'apps.open', { appName: 'chrome' }],
  ['launch vscode', 'apps.open', { appName: 'vscode' }],
  ['open visual studio', 'apps.open', { appName: 'vscode' }],
  ['open spot if i', 'apps.open', { appName: 'spotify' }],
  ['open calculator', 'apps.open', { appName: 'calculator' }],
  ['close chrome', 'apps.close', { appName: 'chrome', force: false }],
  ['quit spotify', 'apps.close', { appName: 'spotify', force: false }],
  ['force quit chrome', 'apps.close', { appName: 'chrome', force: true }],
  ['close this window', 'apps.close', { currentWindow: true }],
  ['refresh apps', 'apps.refresh'],
  ['open youtube', 'web.open', { target: 'youtube' }],
  ['open you tube', 'web.open', { target: 'youtube' }],
  ['open github.com', 'web.open', { target: 'github.com' }],
  ['open docs', 'web.open', { target: 'docs' }],
  ['search for cute cats on google', 'web.search'],
  ['google electron docs', 'web.search'],

  // Files, Sound, Display, Media, Windows, Info, Power (28)
  ['open downloads folder', 'files.open_folder', { folder: 'downloads' }],
  ['open desktop', 'files.open_folder', { folder: 'desktop' }],
  ['open documents', 'files.open_folder', { folder: 'documents' }],
  ['open my last screenshot', 'files.open_last_screenshot'],
  ['set volume to 40', 'system.volume_set', { level: 40 }],
  ['volume sixty percent', 'system.volume_set', { level: 60 }],
  ['volume up', 'system.volume_step', { action: 'up' }],
  ['volume down', 'system.volume_step', { action: 'down' }],
  ['mute', 'system.volume_step', { action: 'mute' }],
  ['unmute', 'system.volume_step', { action: 'unmute' }],
  ['brightness up', 'system.brightness_step', { action: 'up' }],
  ['dimmer', 'system.brightness_step', { action: 'down' }],
  ['turn on do not disturb', 'system.dnd', { enable: true }],
  ['turn off do not disturb', 'system.dnd', { enable: false }],
  ['play pause', 'system.media', { action: 'play_pause' }],
  ['next track', 'system.media', { action: 'next' }],
  ['previous song', 'system.media', { action: 'prev' }],
  ['take a screenshot', 'system.screenshot'],
  ['take a screen shot', 'system.screenshot'],
  ['show desktop', 'system.window', { action: 'desktop' }],
  ['switch window', 'system.window', { action: 'switch' }],
  ['minimize window', 'system.window', { action: 'minimize' }],
  ['maximize window', 'system.window', { action: 'maximize' }],
  ['what is my battery level', 'system.info', { metric: 'battery' }],
  ['how much storage is left', 'system.info', { metric: 'storage' }],
  ['what is my ip', 'system.info', { metric: 'network' }],
  ['what is my wifi name', 'system.info', { metric: 'network' }],
  ['lock the screen', 'system.lock'],
  ['sleep the computer', 'system.power_sleep'],
  ['restart the computer', 'system.power_restart'],
  ['shut down the computer', 'system.power_shutdown'],
  ['yes', 'voice.confirm_yes'],
  ['go ahead', 'voice.confirm_yes'],
  ['no', 'voice.confirm_no'],
  ['cancel', 'voice.confirm_no'],
  ['dictate meeting notes for tomorrow', 'system.dictate'],
  ['start work', 'macro.run'],
  ['movie night', 'macro.run'],
];

test(`parses all ${CASES.length} voice & command phrases accurately`, () => {
  assert.ok(CASES.length >= 100, `Expected >= 100 test cases, got ${CASES.length}`);
  const parser = new IntentParser();

  for (const [phrase, expectedIntent, expectedSlots] of CASES) {
    const res = parser.parse(phrase, {
      asrConfidence: 0.95,
      macros: TEST_MACROS,
      bookmarks: TEST_BOOKMARKS,
    });
    assert.equal(
      res.intent,
      expectedIntent,
      `Phrase "${phrase}" parsed as "${res.intent}" instead of "${expectedIntent}"`
    );
    if (expectedSlots) {
      for (const [k, v] of Object.entries(expectedSlots)) {
        assert.equal(res.slots[k], v, `Phrase "${phrase}" slot "${k}" mismatch`);
      }
    }
  }
});

test('supports multi-turn conversational context ("open chrome" -> "close it", "size" -> "bigger")', () => {
  const parser = new IntentParser();
  const r1 = parser.parse('open chrome');
  assert.equal(r1.intent, 'apps.open');
  assert.equal(r1.slots.appName, 'chrome');

  const r2 = parser.parse('close it');
  assert.equal(r2.intent, 'apps.close');
  assert.equal(r2.slots.appName, 'chrome');

  const r3 = parser.parse('set size to 120');
  assert.equal(r3.intent, 'pet.size_set');

  const r4 = parser.parse('bigger');
  assert.equal(r4.intent, 'pet.size_set');
  assert.equal(r4.slots.delta, 25);

  const r5 = parser.parse('smaller');
  assert.equal(r5.intent, 'pet.size_set');
  assert.equal(r5.slots.delta, -25);
});

test('flags high-danger commands as HIGH and rejects unrecognized gibberish gracefully', () => {
  const parser = new IntentParser();
  assert.equal(parser.parse('shut down the computer').dangerLevel, DANGER_LEVELS.HIGH);
  assert.equal(parser.parse('restart the computer').dangerLevel, DANGER_LEVELS.HIGH);
  assert.equal(parser.parse('sleep the computer').dangerLevel, DANGER_LEVELS.HIGH);
  assert.equal(parser.parse('force quit chrome').dangerLevel, DANGER_LEVELS.HIGH);

  const unknown = parser.parse('xyzzy blarg florp');
  assert.equal(unknown.intent, 'unknown');
  assert.ok(unknown.confidence < 0.35);
});
