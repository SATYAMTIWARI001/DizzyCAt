/**
 * PixelPaw — Core Cat, 5-Tap, Store, Timer & Calendar Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Store, DEFAULT_STATE } = require('../main/store');
const { TimerManager } = require('../main/timers');
const { CalendarManager } = require('../main/calendar');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pixelpaw-test-'));
}

test('store defaults keep cat enabled and voice off by default', () => {
  assert.equal(DEFAULT_STATE.petEnabled, true);
  assert.equal(DEFAULT_STATE.petType, 'cat');
  assert.equal(DEFAULT_STATE.voice.enabled, false);

  const dir = makeTempDir();
  try {
    const store = new Store(dir);
    assert.equal(store.get().petType, 'cat');
    assert.equal(store.get().voice.enabled, false);
    store.update({ sizes: { cat: 135 }, behavior: { roaming: false } });

    const reloaded = new Store(dir);
    assert.equal(reloaded.get().sizes.cat, 135);
    assert.equal(reloaded.get().behavior.roaming, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TimerManager adds, pauses, resumes, and completes timers cleanly', () => {
  const dir = makeTempDir();
  try {
    const store = new Store(dir);
    const completed = [];
    const manager = new TimerManager(store, {
      onComplete: (timer) => completed.push(timer.label),
    });

    const timer = manager.addTimer(10, 'Stretch');
    assert.equal(manager.getTimers().length, 1);

    const paused = manager.togglePause(timer.id);
    assert.equal(paused.paused, true);

    const resumed = manager.togglePause(timer.id);
    assert.equal(resumed.paused, false);

    // Force immediate expiration to verify tick completion
    store.get().timers[0].endsAt = Date.now() - 1000;
    manager.tick();
    assert.deepEqual(completed, ['Stretch']);
    assert.equal(manager.getTimers().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CalendarManager parses natural language event and exports local .ics file', async () => {
  const dir = makeTempDir();
  try {
    const store = new Store(dir);
    const cal = new CalendarManager(store, {});
    const res = await cal.addNaturalEvent('Vet appointment tomorrow 3pm', { openInApp: false });
    assert.equal(res.ok, true);
    assert.equal(res.event.title, 'Vet appointment');
    assert.ok(fs.existsSync(res.event.icsPath));
    const ics = fs.readFileSync(res.event.icsPath, 'utf8');
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /SUMMARY:Vet appointment/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TapCounter shows hint on 3rd tap, toggles settings on 5th tap within 2s, and expires stale taps', async () => {
  const { TapCounter } = await import('../overlay/roam.js');
  const counter = new TapCounter(2000);

  assert.deepEqual(counter.recordTap(1000), { count: 1, action: 'tap' });
  assert.deepEqual(counter.recordTap(1200), { count: 2, action: 'tap' });
  assert.deepEqual(counter.recordTap(1400), { count: 3, action: 'hint', hint: '2 more taps...' });
  assert.deepEqual(counter.recordTap(1600), { count: 4, action: 'tap' });
  assert.deepEqual(counter.recordTap(1800), { count: 5, action: 'toggle-settings' });

  // After toggling settings, counter resets
  assert.deepEqual(counter.recordTap(2000), { count: 1, action: 'tap' });

  // Taps outside the 2000ms window prune older taps
  assert.deepEqual(counter.recordTap(5000), { count: 1, action: 'tap' });

  // reset() clears progress (e.g. when dragging)
  counter.recordTap(5200);
  counter.reset();
  assert.deepEqual(counter.recordTap(5400), { count: 1, action: 'tap' });
});

test('buildProceduralCat builds valid non-empty Three.js meshes, joints, and outfit sockets', async () => {
  const THREE = await import('three');
  const { buildProceduralCat, buildProceduralDog, buildProceduralBird } = await import('../overlay/procedural-cat.js');

  const { scene: cat } = buildProceduralCat();
  let meshCount = 0;
  cat.traverse((obj) => {
    if (obj.isMesh) meshCount++;
  });
  assert.ok(meshCount >= 20, `Expected articulated procedural cat meshes, got ${meshCount}`);

  const box = new THREE.Box3().setFromObject(cat);
  const size = new THREE.Vector3();
  box.getSize(size);
  assert.ok(size.x > 0.2 && size.y > 0.3 && size.z > 0.4, 'Cat bounding box should be non-degenerate');

  for (const name of ['Head', 'EarL', 'EarR', 'Tail1', 'Tail4', 'LeftEyelid', 'RightEyelid', 'HeadSocket', 'FaceSocket', 'NeckSocket', 'BackSocket']) {
    assert.ok(cat.getObjectByName(name), `Missing procedural cat node: ${name}`);
  }

  assert.ok(buildProceduralDog().scene.getObjectByName('HeadSocket'));
  assert.ok(buildProceduralBird().scene.getObjectByName('HeadSocket'));
});

test('AnimationController updates procedural cat poses, fur patterns, and one-shot callbacks', async () => {
  const { buildProceduralCat } = await import('../overlay/procedural-cat.js');
  const { AnimationController } = await import('../overlay/animations.js');

  const { scene: cat, animations } = buildProceduralCat();
  const anim = new AnimationController(cat, animations, {});

  anim.applyAppearance({ furPattern: 'black', eyeColor: '#38bdf8' });
  const furMesh = cat.getObjectByName('CatTorso');
  assert.equal(furMesh.material.color.getHex(), 0x262832);

  anim.play('walk');
  anim.update(0.12, {});
  assert.equal(anim.currentState, 'walk');

  let finished = false;
  anim.play('happy', { once: true, onFinished: () => { finished = true; } });
  for (let i = 0; i < 20; i++) {
    anim.update(0.1, {});
  }
  assert.equal(finished, true);
});
