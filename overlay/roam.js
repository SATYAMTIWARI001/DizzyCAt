/**
 * PixelPaw — Desktop Roaming & Behavior State Machine
 *
 * Manages:
 *  - Bottom-edge / Dock / taskbar walking OR full-screen roaming
 *  - Weighted autonomous state transitions (idle, walk, run, sit, groom, nap, stretch, yawn, eat, meow, jump, chase_cursor, corner_sit, follow_cursor)
 *  - Activity levels (lazy / normal / hyper), stay-in-one-spot, auto-sleep after N minutes
 *  - Multi-monitor screen-edge handoff between overlay windows
 *  - Drag & dangle physics + soft landing
 *  - Click (happy + hearts), Double-click (show time), Right-click (quick menu)
 */

const ACTIVITY_PROFILES = {
  lazy: {
    speedScale: 0.72,
    stateMinSec: 5.5,
    stateMaxSec: 11.0,
    weights: {
      idle: 18,
      sit: 26,
      groom: 18,
      nap: 20,
      yawn: 10,
      stretch: 8,
      walk: 14,
      run: 2,
      corner_sit: 12,
      curious: 8,
      eat: 5,
      chase_cursor: 3,
      follow_cursor: 4,
    },
  },
  normal: {
    speedScale: 1.0,
    stateMinSec: 3.5,
    stateMaxSec: 7.5,
    weights: {
      idle: 16,
      sit: 18,
      groom: 11,
      nap: 7,
      yawn: 6,
      stretch: 7,
      walk: 28,
      run: 9,
      corner_sit: 8,
      curious: 9,
      eat: 6,
      chase_cursor: 7,
      follow_cursor: 7,
    },
  },
  hyper: {
    speedScale: 1.45,
    stateMinSec: 2.2,
    stateMaxSec: 4.8,
    weights: {
      idle: 10,
      sit: 8,
      groom: 5,
      nap: 2,
      yawn: 3,
      stretch: 5,
      walk: 28,
      run: 24,
      corner_sit: 4,
      curious: 10,
      eat: 5,
      chase_cursor: 16,
      follow_cursor: 14,
    },
  },
};

function weightedPick(weights) {
  const entries = Object.entries(weights);
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = Math.random() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r <= 0) return k;
  }
  return entries[0][0];
}

export class TapCounter {
  constructor(windowMs = 2000) {
    this.windowMs = windowMs;
    this.taps = [];
  }

  recordTap(now = Date.now()) {
    this.taps = this.taps.filter((t) => now - t <= this.windowMs);
    this.taps.push(now);
    const count = this.taps.length;
    if (count >= 5) {
      this.taps = [];
      return { count: 5, action: 'toggle-settings' };
    }
    if (count === 3) {
      return { count: 3, action: 'hint', hint: '2 more taps...' };
    }
    return { count, action: 'tap' };
  }

  reset() {
    this.taps = [];
  }
}

export class RoamController {
  constructor(viewport, callbacks = {}) {
    this.vp = viewport;
    this.cb = callbacks;

    this.displayInfo = null;
    this.isActive = true;
    this.behavior = {
      roaming: true,
      stayInOneSpot: false,
      roamArea: 'bottom',
      activityLevel: 'normal',
      sleepMinutes: 2,
      sounds: true,
      personalityLines: true,
      fpsCap: 30,
    };

    // Screen position (feet baseline in CSS pixels)
    this.x = 320;
    this.y = 420;
    this.targetX = 320;
    this.targetY = 420;
    this.facing = 1; // +1 right, -1 left, 0 front
    this.yaw = 0.28;

    this.state = 'idle';
    this.stateTimer = 4.0;
    this.lastInteractionMs = performance.now();
    this.asleep = false;

    this.cursor = { x: -9999, y: -9999, active: false };
    this.dragging = false;
    this.dragOffset = { x: 0, y: 0 };
    this.dragMoved = false;
    this.dragPrev = { x: 0, y: 0 };
    this.dragVx = 0;
    this.clickTimer = null;
    this.tapCounter = new TapCounter(2000);
    this.anchorSaveTimer = 0;

    this.jumpOffset = 0;
    this.jumpVel = 0;
  }

  setDisplayInfo(info) {
    const prevActive = this.isActive;
    this.displayInfo = info;
    this.isActive = Boolean(info?.isActive ?? true);
    this.vp.setVisible(this.isActive);

    if (this.isActive && !prevActive) {
      this.clampToBounds();
    } else if (this.isActive && !this.dragging) {
      this.clampToBounds();
    }
  }

  applyAnchorRatio(xRatio, yRatio) {
    const bounds = this.getMoveBounds();
    this.x = bounds.left + (bounds.right - bounds.left) * Math.max(0, Math.min(1, xRatio ?? 0.8));
    this.y =
      this.behavior.roamArea === 'bottom'
        ? bounds.floorY
        : bounds.top + (bounds.floorY - bounds.top) * Math.max(0, Math.min(1, yRatio ?? 1));
    this.targetX = this.x;
    this.targetY = this.y;
    this.clampToBounds();
    this.vp.setScreenPosition(this.x, this.y);
  }

  receiveHandoff({ normX, normY, facing, roamState }) {
    const bounds = this.getMoveBounds();
    this.x = bounds.left + (bounds.right - bounds.left) * Math.max(0.02, Math.min(0.98, normX));
    this.y =
      this.behavior.roamArea === 'bottom'
        ? bounds.floorY
        : bounds.top + (bounds.floorY - bounds.top) * Math.max(0.1, Math.min(1, normY));
    this.facing = facing || 1;
    this.isActive = true;
    this.vp.setVisible(true);
    this.enterState(roamState || 'walk');
    this.vp.setScreenPosition(this.x, this.y);
  }

  updateBehavior(nextBehavior) {
    this.behavior = { ...this.behavior, ...nextBehavior };
    this.vp.setFpsCap(this.behavior.fpsCap || 30);
    if (this.behavior.roamArea === 'bottom' && !this.dragging) {
      const b = this.getMoveBounds();
      this.y = b.floorY;
      this.targetY = b.floorY;
    }
    if (this.behavior.stayInOneSpot && ['walk', 'run', 'chase_cursor', 'follow_cursor'].includes(this.state)) {
      this.enterState('sit');
    }
    this.clampToBounds();
  }

  getMoveBounds() {
    const w = this.vp.viewWidth || window.innerWidth || 1280;
    const h = this.vp.viewHeight || window.innerHeight || 720;
    const wa = this.displayInfo?.workAreaLocal || { left: 0, top: 0, right: w, bottom: h };
    const scaleFactor = (this.vp.sizePercent || 100) / 100;
    const marginX = Math.round(58 * scaleFactor);
    const marginTop = Math.round(135 * scaleFactor);
    const left = Math.max(marginX, wa.left + marginX);
    const right = Math.max(left, Math.min(w - marginX, wa.right - marginX));
    const top = Math.max(marginTop, wa.top + marginTop);
    const floorY = Math.max(top, Math.max(marginTop + 40, wa.bottom - 14));
    return {
      left,
      right,
      top,
      floorY,
      rawWa: wa,
    };
  }

  clampToBounds() {
    const b = this.getMoveBounds();
    this.x = Math.max(b.left, Math.min(b.right, this.x));
    this.y =
      this.behavior.roamArea === 'bottom' && !this.dragging
        ? b.floorY
        : Math.max(b.top, Math.min(b.floorY, this.y));
  }

  noteInteraction() {
    this.lastInteractionMs = performance.now();
    if (this.asleep || this.state === 'sleep' || this.state === 'nap') {
      this.asleep = false;
      this.enterState('idle');
    }
  }

  onPointerMove(clientX, clientY) {
    this.cursor = { x: clientX, y: clientY, active: true };
    if (this.dragging) {
      const dx = clientX - this.dragPrev.x;
      this.dragVx = dx * 30;
      this.dragPrev.x = clientX;
      this.dragPrev.y = clientY;
      if (Math.hypot(clientX - this.dragDownPos.x, clientY - this.dragDownPos.y) > 4) {
        this.dragMoved = true;
      }
      this.x = clientX - this.dragOffset.x;
      this.y = clientY - this.dragOffset.y;
      this.vp.animController?.setDragging(true, this.dragVx, 0);
      this.vp.setScreenPosition(this.x, this.y);
      return;
    }

    // Wake up if sleeping and cursor comes very close
    if (this.asleep) {
      const dist = Math.hypot(clientX - this.x, clientY - (this.y - 55));
      if (dist < 85) {
        this.wakeUp();
      }
    }
  }

  onPointerDown(e) {
    if (!this.isActive) return;
    if (e.button === 2) {
      this.noteInteraction();
      this.cb.onRightClick?.(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    this.noteInteraction();
    this.dragging = true;
    this.dragMoved = false;
    this.dragDownPos = { x: e.clientX, y: e.clientY };
    this.dragPrev = { x: e.clientX, y: e.clientY };
    this.dragOffset = { x: e.clientX - this.x, y: e.clientY - this.y };
    this.vp.animController?.setDragging(true, 0, 0);
    this.enterState('curious');
  }

  onPointerUp() {
    if (!this.dragging) return;
    this.dragging = false;
    this.vp.animController?.setDragging(false, 0, 0);
    this.clampToBounds();

    if (this.dragMoved) {
      this.tapCounter.reset();
      if (this.behavior.roamArea === 'bottom') {
        // Soft hop down onto the taskbar/Dock floor
        const b = this.getMoveBounds();
        this.y = b.floorY;
      }
      this.saveCurrentAnchor();
      this.enterState('idle');
      return;
    }

    if (this.clickTimer) {
      clearTimeout(this.clickTimer);
      this.clickTimer = null;
    }

    const tap = this.tapCounter.recordTap(performance.now());
    if (tap.action === 'toggle-settings') {
      this.triggerTapHop();
      this.cb.onFiveTap?.();
      return;
    }

    this.triggerTapHop();

    if (tap.action === 'hint') {
      this.cb.onTapHint?.(tap.hint);
      return;
    }

    if (tap.count === 1) {
      this.clickTimer = setTimeout(() => {
        this.clickTimer = null;
        this.cb.onClick?.();
      }, 260);
    } else if (tap.count === 2) {
      this.clickTimer = setTimeout(() => {
        this.clickTimer = null;
        this.cb.onDoubleClick?.();
      }, 260);
    }
  }

  triggerTapHop() {
    this.noteInteraction();
    this.jumpVel = -165;
    this.vp.spawnHearts(3);
    this.vp.animController?.play('happy', {
      fade: 0.12,
      once: true,
      onFinished: () => this.enterState('idle'),
    });
    this.cb.onPlaySound?.('purr');
  }

  triggerHappy() {
    this.noteInteraction();
    this.vp.spawnHearts(5);
    this.vp.animController?.play('happy', {
      fade: 0.14,
      once: true,
      onFinished: () => this.enterState('idle'),
    });
    this.cb.onPlaySound?.('purr');
  }

  triggerMeow() {
    this.noteInteraction();
    this.vp.animController?.play('meow', {
      fade: 0.14,
      once: true,
      onFinished: () => this.enterState('idle'),
    });
    this.cb.onPlaySound?.('meow');
  }

  triggerAlert() {
    this.noteInteraction();
    this.jumpVel = -240;
    this.vp.animController?.play('alert', {
      fade: 0.12,
      once: true,
      onFinished: () => this.enterState('idle'),
    });
  }

  triggerJump() {
    this.noteInteraction();
    this.jumpVel = -290;
    this.vp.animController?.play('jump', {
      fade: 0.12,
      once: true,
      onFinished: () => this.enterState('idle'),
    });
  }

  goToSleep() {
    this.asleep = true;
    this.state = 'sleep';
    this.stateTimer = 9999;
    this.vp.animController?.play('sleep', { fade: 0.4 });
  }

  wakeUp() {
    this.asleep = false;
    this.lastInteractionMs = performance.now();
    this.vp.animController?.play('stretch', {
      fade: 0.25,
      once: true,
      onFinished: () => this.enterState('idle'),
    });
  }

  enterState(nextState) {
    this.state = nextState;
    const prof = ACTIVITY_PROFILES[this.behavior.activityLevel] || ACTIVITY_PROFILES.normal;
    const b = this.getMoveBounds();

    const oneShots = {
      yawn: { anim: 'yawn', dur: 1.7 },
      stretch: { anim: 'stretch', dur: 2.1 },
      eat: { anim: 'eat', dur: 2.2 },
      meow: { anim: 'meow', dur: 1.3 },
      jump: { anim: 'jump', dur: 0.95 },
    };

    if (oneShots[nextState]) {
      const spec = oneShots[nextState];
      this.stateTimer = spec.dur;
      this.vp.animController?.play(spec.anim, {
        fade: 0.2,
        once: true,
        onFinished: () => this.pickNextState(),
      });
      if (nextState === 'meow') this.cb.onPlaySound?.('meow');
      return;
    }

    this.stateTimer = prof.stateMinSec + Math.random() * (prof.stateMaxSec - prof.stateMinSec);

    if (nextState === 'walk' || nextState === 'run') {
      const span = Math.max(120, (b.right - b.left) * 0.48);
      this.targetX = Math.max(b.left, Math.min(b.right, this.x + (Math.random() - 0.5) * span * 2));
      if (this.behavior.roamArea === 'whole') {
        this.targetY = b.top + Math.random() * (b.floorY - b.top);
      } else {
        this.targetY = b.floorY;
      }
      this.vp.animController?.play(nextState, { fade: 0.22 });
      return;
    }

    if (nextState === 'corner_sit') {
      this.targetX = Math.random() < 0.5 ? b.left + 12 : b.right - 12;
      this.targetY = b.floorY;
      this.vp.animController?.play('walk', { fade: 0.22 });
      return;
    }

    if (nextState === 'chase_cursor' || nextState === 'follow_cursor') {
      this.vp.animController?.play(nextState === 'chase_cursor' ? 'run' : 'walk', { fade: 0.2 });
      return;
    }

    if (nextState === 'nap') {
      this.stateTimer = 7 + Math.random() * 6;
      this.vp.animController?.play('sleep', { fade: 0.35 });
      return;
    }

    // Stationary states: idle, sit, groom, curious
    this.vp.animController?.play(nextState, { fade: 0.28 });
  }

  pickNextState() {
    if (this.asleep) return;
    if (!this.behavior.roaming || this.behavior.stayInOneSpot) {
      const stationary = { idle: 30, sit: 30, groom: 16, yawn: 10, stretch: 8, curious: 6 };
      this.enterState(weightedPick(stationary));
      return;
    }
    const prof = ACTIVITY_PROFILES[this.behavior.activityLevel] || ACTIVITY_PROFILES.normal;
    let next = weightedPick(prof.weights);
    if ((next === 'chase_cursor' || next === 'follow_cursor') && !this.cursor.active) {
      next = 'walk';
    }
    this.enterState(next);
  }

  saveCurrentAnchor() {
    const b = this.getMoveBounds();
    const xRatio = (this.x - b.left) / Math.max(1, b.right - b.left);
    const yRatio = (this.y - b.top) / Math.max(1, b.floorY - b.top);
    this.cb.onSaveAnchor?.({
      xRatio: Math.max(0, Math.min(1, xRatio)),
      yRatio: Math.max(0, Math.min(1, yRatio)),
    });
  }

  _tryMultiMonitorTransfer(targetDisplay, normX) {
    this.isActive = false;
    this.vp.setVisible(false);
    const b = this.getMoveBounds();
    const normY = (this.y - b.top) / Math.max(1, b.floorY - b.top);
    this.cb.onTransferDisplay?.({
      targetDisplayId: targetDisplay.id,
      normX,
      normY,
      facing: this.facing,
      roamState: this.state === 'run' ? 'run' : 'walk',
    });
  }

  _checkMultiMonitorEdge(vx) {
    if (!this.displayInfo?.allDisplays || this.displayInfo.allDisplays.length < 2) return false;
    const cur = this.displayInfo.bounds;
    const b = this.getMoveBounds();
    const cy = cur.y + this.y;

    if (vx < 0 && this.x <= b.left + 2) {
      const neighbor = this.displayInfo.allDisplays.find(
        (d) =>
          d.id !== this.displayInfo.displayId &&
          Math.abs(d.bounds.x + d.bounds.width - cur.x) <= 24 &&
          cy >= d.bounds.y - 40 &&
          cy <= d.bounds.y + d.bounds.height + 40
      );
      if (neighbor) {
        this._tryMultiMonitorTransfer(neighbor, 0.96);
        return true;
      }
    } else if (vx > 0 && this.x >= b.right - 2) {
      const neighbor = this.displayInfo.allDisplays.find(
        (d) =>
          d.id !== this.displayInfo.displayId &&
          Math.abs(d.bounds.x - (cur.x + cur.width)) <= 24 &&
          cy >= d.bounds.y - 40 &&
          cy <= d.bounds.y + d.bounds.height + 40
      );
      if (neighbor) {
        this._tryMultiMonitorTransfer(neighbor, 0.04);
        return true;
      }
    }
    return false;
  }

  update(dt, now) {
    if (!this.isActive || this.dragging) return;

    // Auto-sleep after configured inactivity minutes
    const sleepMs = Math.max(1, this.behavior.sleepMinutes || 2) * 60 * 1000;
    if (!this.asleep && now - this.lastInteractionMs > sleepMs) {
      this.goToSleep();
      return;
    }

    // Look toward cursor
    if (this.cursor.active) {
      const dx = (this.cursor.x - this.x) / 360;
      const dy = -(this.cursor.y - (this.y - 60)) / 260;
      this.vp.animController?.setLookTarget(dx, dy);
    }

    // Vertical hop impulse (taskbar jump / alert)
    if (this.jumpVel !== 0 || this.jumpOffset !== 0) {
      this.jumpVel += 780 * dt;
      this.jumpOffset += this.jumpVel * dt;
      if (this.jumpOffset >= 0) {
        this.jumpOffset = 0;
        this.jumpVel = 0;
      }
    }

    const prof = ACTIVITY_PROFILES[this.behavior.activityLevel] || ACTIVITY_PROFILES.normal;
    const b = this.getMoveBounds();

    // Movement states
    const isMovingState =
      !this.asleep &&
      !this.behavior.stayInOneSpot &&
      this.behavior.roaming &&
      ['walk', 'run', 'chase_cursor', 'follow_cursor', 'corner_sit'].includes(this.state);

    if (isMovingState) {
      if (this.state === 'chase_cursor' || this.state === 'follow_cursor') {
        this.targetX = Math.max(b.left, Math.min(b.right, this.cursor.x));
        this.targetY =
          this.behavior.roamArea === 'whole'
            ? Math.max(b.top, Math.min(b.floorY, this.cursor.y + 24))
            : b.floorY;
      }

      const dx = this.targetX - this.x;
      const dy = this.targetY - this.y;
      const dist = Math.hypot(dx, dy);
      const stopDist = this.state === 'follow_cursor' || this.state === 'chase_cursor' ? 68 : 6;

      if (dist > stopDist) {
        const baseSpeed = this.state === 'run' || this.state === 'chase_cursor' ? 175 : 74;
        const speed = baseSpeed * prof.speedScale;
        const step = Math.min(dist, speed * dt);
        const vx = (dx / dist) * step;
        const vy = (dy / dist) * step;
        this.x += vx;
        this.y += vy;
        this.facing = vx >= 0 ? 1 : -1;

        if (this.state === 'corner_sit' && this.vp.animController?.currentState !== 'walk') {
          this.vp.animController?.play('walk', { fade: 0.2 });
        }

        // Occasional playful taskbar/Dock jump while walking
        if (this.jumpOffset === 0 && Math.random() < dt * 0.08) {
          this.jumpVel = -210;
        }

        if (this._checkMultiMonitorEdge(vx)) return;
      } else {
        if (this.state === 'corner_sit') {
          this.facing = 0;
          if (this.vp.animController?.currentState !== 'sit') {
            this.vp.animController?.play('sit', { fade: 0.25 });
          }
        } else if (this.state === 'walk' || this.state === 'run') {
          this.pickNextState();
        }
      }
    } else {
      // Face slightly toward viewer/cursor when resting
      if (this.state === 'sit' || this.state === 'idle' || this.state === 'curious') {
        if (this.cursor.active && Math.abs(this.cursor.x - this.x) > 35) {
          this.facing = this.cursor.x > this.x ? 0.45 : -0.45;
        } else {
          this.facing = 0.15;
        }
      }
    }

    // Smoothly turn yaw toward facing direction (+Z is forward in glTF; +PI/2 faces right, -PI/2 faces left)
    const targetYaw =
      this.facing === 1 ? Math.PI * 0.42 : this.facing === -1 ? -Math.PI * 0.42 : this.facing * 0.6;
    const yawDiff = targetYaw - this.yaw;
    this.yaw += yawDiff * Math.min(1, dt * 8);
    this.vp.setYaw(this.yaw);
    this.vp.setScreenPosition(this.x, this.y + this.jumpOffset);

    // Periodic state transition
    this.stateTimer -= dt;
    if (this.stateTimer <= 0 && !this.asleep) {
      this.pickNextState();
    }

    // Save anchor every few seconds
    this.anchorSaveTimer += dt;
    if (this.anchorSaveTimer >= 6) {
      this.anchorSaveTimer = 0;
      this.saveCurrentAnchor();
    }
  }
}
