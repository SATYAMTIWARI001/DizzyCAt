/**
 * PixelPaw — 3D Animation, Procedural Joint Rig & Fur/Eye Appearance
 *
 * Supports BOTH:
 *  - Procedural Three.js joint rigs (guaranteed, zero-dependency, smooth keyframe-free motion)
 *  - Optional GLTF skinned models with AnimationMixer clips
 *
 * Layers real-time secondary motion on top:
 *  - Smooth cursor look-at (Head + Neck)
 *  - Natural blinking & sleep/yawn eyelid closure
 *  - Secondary tail spring sway & occasional ear twitch
 *  - Drag dangle kinematics when lifted by the user
 *  - Voice assistant reactions (listening, thinking, talking, confused)
 */

import * as THREE from 'three';

export const FUR_PALETTES = {
  orange_tabby: {
    base: 0xf4a259,
    stripe: 0xc46322,
    belly: 0xfff3e3,
    patchB: 0xd97530,
  },
  black: {
    base: 0x262832,
    stripe: 0x181a22,
    belly: 0xf4f4f6,
    patchB: 0x1d1f28,
  },
  white: {
    base: 0xf7f5f0,
    stripe: 0xe6dfd3,
    belly: 0xffffff,
    patchB: 0xebe5da,
  },
  grey: {
    base: 0x8f97a5,
    stripe: 0x575f6d,
    belly: 0xdbe0e8,
    patchB: 0x6c7484,
  },
  calico: {
    base: 0xfaf5ed,
    stripe: 0xe77f3c,
    belly: 0xfffaf4,
    patchB: 0x2d2727,
  },
};

const _tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _tmpQuat = new THREE.Quaternion();

function rotateBoneEuler(bone, rx, ry, rz) {
  if (!bone) return;
  _tmpEuler.set(rx, ry, rz);
  _tmpQuat.setFromEuler(_tmpEuler);
  bone.quaternion.multiply(_tmpQuat);
}

export class AnimationController {
  constructor(modelRoot, clips = [], petConfig = {}) {
    this.root = modelRoot;
    this.config = petConfig;
    this.mixer = new THREE.AnimationMixer(modelRoot);
    this.actions = new Map();
    this.clipNamesByState = petConfig.animations || {};
    this.currentState = 'idle';
    this.currentAction = null;
    this.oneShotCallback = null;
    this.oneShotRemaining = -1;

    this.bones = {};
    this.allJoints = [];
    this.eyelids = [];
    this.furMaterials = [];
    this.stripeMaterials = [];
    this.patchBMaterials = [];
    this.bellyMaterials = [];
    this.eyelidMaterials = [];
    this.eyeMaterials = [];

    // Procedural animation & secondary motion state
    this.time = 0;
    this.stateElapsed = 0;
    this.blinkTimer = 2.4;
    this.blinkProgress = -1;
    this.earTimer = 3.8;
    this.earSide = 0;
    this.earProgress = -1;
    this.lookTarget = { x: 0, y: 0 };
    this.lookSmoothed = { x: 0, y: 0 };
    this.dragVelocity = { x: 0, y: 0 };
    this.isDragging = false;
    this.forceSleepEyes = false;
    this.voiceReaction = 'idle';

    this._indexScene(clips);

    this.mixer.addEventListener('finished', () => {
      if (this.oneShotCallback) {
        const cb = this.oneShotCallback;
        this.oneShotCallback = null;
        this.oneShotRemaining = -1;
        cb();
      }
    });
  }

  _indexScene(clips) {
    const boneNames = new Map();
    this.root.traverse((obj) => {
      if (obj.isBone || obj.userData?.isProceduralJoint) {
        boneNames.set(obj.name, obj);
        obj.userData.restPos = obj.position.clone();
        obj.userData.restQuat = obj.quaternion.clone();
        this.allJoints.push(obj);
      }
      if (obj.name === 'LeftEyelid' || obj.name === 'RightEyelid') {
        this.eyelids.push(obj);
      }
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat.name === 'FurMaterial' || obj.name.includes('FurBody') || obj.name.includes('Plumage')) {
            if (!this.furMaterials.includes(mat)) this.furMaterials.push(mat);
          } else if (mat.name === 'StripeMaterial') {
            if (!this.stripeMaterials.includes(mat)) this.stripeMaterials.push(mat);
          } else if (mat.name === 'PatchBMaterial') {
            if (!this.patchBMaterials.includes(mat)) this.patchBMaterials.push(mat);
          } else if (mat.name === 'BellyMaterial') {
            if (!this.bellyMaterials.includes(mat)) this.bellyMaterials.push(mat);
          } else if (mat.name === 'EyelidMaterial') {
            if (!this.eyelidMaterials.includes(mat)) this.eyelidMaterials.push(mat);
          } else if (mat.name === 'EyeMaterial') {
            if (!this.eyeMaterials.includes(mat)) this.eyeMaterials.push(mat);
          }
        }
      }
    });

    const bCfg = this.config.bones || {};
    const findBone = (name) => (name ? boneNames.get(name) || null : null);

    this.bones.root = findBone('Root');
    this.bones.head = findBone(bCfg.head || 'Head');
    this.bones.neck = findBone(bCfg.neck || 'Neck');
    this.bones.chest = findBone(bCfg.chest || 'Chest');
    this.bones.spine = findBone(bCfg.spine || 'Spine');
    this.bones.jaw = findBone(bCfg.jaw || 'Jaw');
    this.bones.earL = findBone(bCfg.earL || 'EarL');
    this.bones.earR = findBone(bCfg.earR || 'EarR');
    this.bones.wingL = findBone(bCfg.wingL || 'WingL');
    this.bones.wingR = findBone(bCfg.wingR || 'WingR');
    this.bones.shoulderL = findBone('ShoulderL');
    this.bones.shoulderR = findBone('ShoulderR');
    this.bones.hipL = findBone('HipL');
    this.bones.hipR = findBone('HipR');
    this.bones.tail = (bCfg.tail || ['Tail1', 'Tail2', 'Tail3', 'Tail4'])
      .map((n) => findBone(n))
      .filter(Boolean);

    this.bones.sockets = {
      head: findBone(bCfg.sockets?.head || 'HeadSocket') || this.bones.head,
      face: findBone(bCfg.sockets?.face || 'FaceSocket') || this.bones.head,
      neck: findBone(bCfg.sockets?.neck || 'NeckSocket') || this.bones.neck || this.bones.chest,
      back: findBone(bCfg.sockets?.back || 'BackSocket') || this.bones.spine,
    };

    for (const clip of clips) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
  }

  getSocketBone(slot) {
    return this.bones.sockets?.[slot] || this.root;
  }

  applyAppearance({ furPattern = 'orange_tabby', eyeColor = '#38b000' } = {}) {
    let pal = FUR_PALETTES[furPattern];
    if (!pal && typeof furPattern === 'string' && /^#[0-9a-fA-F]{6}$/.test(furPattern)) {
      const c = new THREE.Color(furPattern);
      const darker = c.clone().multiplyScalar(0.75);
      pal = {
        base: c.getHex(),
        stripe: darker.getHex(),
        belly: 0xfff5e8,
        patchB: darker.getHex(),
      };
    }
    if (!pal) pal = FUR_PALETTES.orange_tabby;

    for (const mat of this.furMaterials) mat.color.setHex(pal.base);
    for (const mat of this.stripeMaterials) mat.color.setHex(pal.stripe);
    for (const mat of this.patchBMaterials) mat.color.setHex(pal.patchB);
    for (const mat of this.bellyMaterials) mat.color.setHex(pal.belly);
    for (const mat of this.eyelidMaterials) mat.color.setHex(pal.base);
    for (const mat of this.eyeMaterials) mat.color.set(eyeColor);
  }

  setLookTarget(nx, ny) {
    this.lookTarget.x = Math.max(-1, Math.min(1, nx));
    this.lookTarget.y = Math.max(-1, Math.min(1, ny));
  }

  setDragging(dragging, vx = 0, vy = 0) {
    this.isDragging = Boolean(dragging);
    this.dragVelocity.x = vx;
    this.dragVelocity.y = vy;
  }

  setVoiceReaction(state = 'idle') {
    this.voiceReaction = ['listening', 'thinking', 'talking', 'confused'].includes(state) ? state : 'idle';
  }

  resolveClipName(state) {
    const mapped = this.clipNamesByState[state] || state;
    if (this.actions.has(mapped)) return mapped;
    const fallbacks = {
      nap: 'sleep',
      lie: 'sit',
      curious: 'idle',
      groom: 'sit',
      stretch: 'idle',
      yawn: 'idle',
      eat: 'idle',
      meow: 'happy',
      jump: 'happy',
      chase_cursor: 'run',
      follow_cursor: 'walk',
      corner_sit: 'sit',
      sit: 'idle',
    };
    const fb = fallbacks[state];
    if (fb && this.actions.has(fb)) return fb;
    if (this.actions.has('idle')) return 'idle';
    return this.actions.keys().next().value || null;
  }

  play(state, { fade = 0.24, once = false, timeScale = 1.0, onFinished = null } = {}) {
    this.currentState = state;
    this.stateElapsed = 0;
    this.forceSleepEyes = state === 'sleep' || state === 'nap';

    const clipName = this.resolveClipName(state);
    if (!clipName) {
      // Procedural rig mode: handle one-shot completion timer directly
      if (once && onFinished) {
        const durations = { happy: 0.95, meow: 0.85, jump: 0.85, alert: 0.65, yawn: 1.5, stretch: 1.9, eat: 1.4 };
        this.oneShotRemaining = (durations[state] || 1.0) / Math.max(0.25, timeScale);
        this.oneShotCallback = onFinished;
      } else {
        this.oneShotRemaining = -1;
        this.oneShotCallback = null;
      }
      return;
    }

    const next = this.actions.get(clipName);
    if (!next) return;

    this.oneShotCallback = once ? onFinished : null;

    if (this.currentAction === next && !once) {
      next.timeScale = timeScale;
      return;
    }

    next.reset();
    next.enabled = true;
    next.timeScale = timeScale;
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;

    if (this.currentAction && this.currentAction !== next) {
      next.crossFadeFrom(this.currentAction, fade, true);
    }
    next.play();
    this.currentAction = next;
  }

  triggerBlink() {
    if (this.blinkProgress < 0) {
      this.blinkProgress = 0;
    }
  }

  _resetJointsToRest() {
    for (const j of this.allJoints) {
      if (j.userData.restPos) j.position.copy(j.userData.restPos);
      if (j.userData.restQuat) j.quaternion.copy(j.userData.restQuat);
    }
  }

  _applyProceduralPose() {
    const t = this.time;
    const st = this.currentState;
    const { spine, chest, neck, head, jaw, earL, earR, wingL, wingR, shoulderL, shoulderR, hipL, hipR, tail } =
      this.bones;

    if (st === 'walk' || st === 'follow_cursor') {
      const p = t * 7.8;
      const swing = Math.sin(p) * 0.42;
      if (spine) spine.position.y += Math.abs(Math.sin(p)) * 0.022;
      rotateBoneEuler(shoulderL, swing, 0, 0);
      rotateBoneEuler(shoulderR, -swing, 0, 0);
      rotateBoneEuler(hipL, -swing * 0.9, 0, 0);
      rotateBoneEuler(hipR, swing * 0.9, 0, 0);
      rotateBoneEuler(wingL, 0, 0, -0.25 - Math.sin(p * 2) * 0.16);
      rotateBoneEuler(wingR, 0, 0, 0.25 + Math.sin(p * 2) * 0.16);
      if (tail[0]) rotateBoneEuler(tail[0], 0.16, Math.sin(p * 0.5) * 0.2, 0);
    } else if (st === 'run' || st === 'chase_cursor') {
      const p = t * 12.2;
      const s = Math.sin(p);
      if (spine) spine.position.y += Math.max(0, s) * 0.065;
      rotateBoneEuler(spine, -s * 0.12, 0, 0);
      rotateBoneEuler(shoulderL, s * 0.62, 0, 0);
      rotateBoneEuler(shoulderR, s * 0.54, 0, 0);
      rotateBoneEuler(hipL, -s * 0.58, 0, 0);
      rotateBoneEuler(hipR, -s * 0.5, 0, 0);
      rotateBoneEuler(wingL, 0, 0, -0.45 - Math.sin(p) * 0.35);
      rotateBoneEuler(wingR, 0, 0, 0.45 + Math.sin(p) * 0.35);
    } else if (st === 'sit' || st === 'corner_sit') {
      if (spine) spine.position.y -= 0.095;
      rotateBoneEuler(spine, -0.42, 0, 0);
      rotateBoneEuler(chest, 0.32, 0, 0);
      rotateBoneEuler(hipL, -0.62, 0, 0);
      rotateBoneEuler(hipR, -0.62, 0, 0);
      rotateBoneEuler(shoulderL, 0.12, 0, 0);
      rotateBoneEuler(shoulderR, 0.12, 0, 0);
      if (tail[0]) rotateBoneEuler(tail[0], -0.2, 0.32 + Math.sin(t * 1.8) * 0.15, 0);
    } else if (st === 'groom') {
      if (spine) spine.position.y -= 0.09;
      rotateBoneEuler(spine, -0.38, 0, 0);
      rotateBoneEuler(chest, 0.28, 0, 0);
      rotateBoneEuler(hipL, -0.6, 0, 0);
      rotateBoneEuler(hipR, -0.6, 0, 0);
      const lick = Math.sin(t * 7.5);
      rotateBoneEuler(shoulderR, -0.95 + lick * 0.16, 0, -0.24);
      rotateBoneEuler(head, 0.32 + lick * 0.1, -0.24, 0);
    } else if (st === 'sleep' || st === 'nap' || st === 'lie') {
      const breath = Math.sin(t * 2.1) * 0.012;
      if (spine) spine.position.y -= 0.165 - breath;
      rotateBoneEuler(spine, 0, 0.18, 0.14);
      rotateBoneEuler(neck, 0.3, 0.22, 0);
      rotateBoneEuler(head, 0.24, 0.16, 0);
      rotateBoneEuler(shoulderL, 1.05, 0, 0);
      rotateBoneEuler(shoulderR, 1.05, 0, 0);
      rotateBoneEuler(hipL, -0.95, 0, 0);
      rotateBoneEuler(hipR, -0.95, 0, 0);
      if (tail[0]) rotateBoneEuler(tail[0], -0.22, 0.6, 0);
    } else if (st === 'happy' || st === 'jump' || st === 'alert') {
      const hop = Math.abs(Math.sin(this.stateElapsed * 6.5));
      if (spine) spine.position.y += hop * 0.16;
      rotateBoneEuler(head, 0, 0, Math.sin(this.stateElapsed * 12) * 0.14);
      rotateBoneEuler(shoulderL, -hop * 0.35, 0, 0);
      rotateBoneEuler(shoulderR, -hop * 0.35, 0, 0);
      rotateBoneEuler(wingL, 0, 0, -0.2 - hop * 0.65);
      rotateBoneEuler(wingR, 0, 0, 0.2 + hop * 0.65);
      if (tail[0]) rotateBoneEuler(tail[0], 0.35, Math.sin(this.stateElapsed * 12) * 0.38, 0);
    } else if (st === 'meow') {
      const m = Math.sin(Math.min(1, this.stateElapsed / 0.85) * Math.PI);
      rotateBoneEuler(head, -0.14 * m, 0, 0);
      rotateBoneEuler(jaw, 0.45 * m, 0, 0);
      rotateBoneEuler(earL, -0.1 * m, 0, 0);
      rotateBoneEuler(earR, -0.1 * m, 0, 0);
    } else if (st === 'yawn') {
      const y = Math.sin(Math.min(1, this.stateElapsed / 1.5) * Math.PI);
      rotateBoneEuler(head, -0.22 * y, 0, 0);
      rotateBoneEuler(jaw, 0.62 * y, 0, 0);
      rotateBoneEuler(earL, 0, 0, 0.22 * y);
      rotateBoneEuler(earR, 0, 0, -0.22 * y);
    } else if (st === 'stretch') {
      const s = Math.sin(Math.min(1, this.stateElapsed / 1.9) * Math.PI);
      if (spine) spine.position.z -= 0.04 * s;
      rotateBoneEuler(spine, 0.3 * s, 0, 0);
      rotateBoneEuler(shoulderL, -0.82 * s, 0, 0);
      rotateBoneEuler(shoulderR, -0.82 * s, 0, 0);
      if (tail[0]) rotateBoneEuler(tail[0], 0.5 * s, 0, 0);
    } else if (st === 'eat') {
      const peck = Math.abs(Math.sin(t * 5.2));
      rotateBoneEuler(neck, 0.5 + peck * 0.12, 0, 0);
      rotateBoneEuler(head, 0.32 + peck * 0.14, 0, 0);
      rotateBoneEuler(jaw, 0.08 + peck * 0.28, 0, 0);
    } else if (st === 'curious') {
      rotateBoneEuler(neck, 0.12, 0, 0);
      rotateBoneEuler(head, 0, 0, 0.24 + Math.sin(t * 2.4) * 0.04);
      if (tail[0]) rotateBoneEuler(tail[0], 0.38, Math.sin(t * 2.8) * 0.14, 0);
    } else {
      // Idle: gentle breathing + subtle chest sway
      const breath = Math.sin(t * 2.4);
      if (spine) spine.position.y += breath * 0.008;
      rotateBoneEuler(chest, breath * 0.03, 0, 0);
      rotateBoneEuler(wingL, 0, 0, -0.05 - breath * 0.04);
      rotateBoneEuler(wingR, 0, 0, 0.05 + breath * 0.04);
    }
  }

  update(dt) {
    const step = Math.min(dt, 0.1);
    this.time += step;
    this.stateElapsed += step;

    if (this.actions.size > 0) {
      this.mixer.update(step);
    } else {
      this._resetJointsToRest();
      this._applyProceduralPose();
      if (this.oneShotRemaining > 0) {
        this.oneShotRemaining -= step;
        if (this.oneShotRemaining <= 0) {
          this.oneShotRemaining = -1;
          const cb = this.oneShotCallback;
          this.oneShotCallback = null;
          cb?.();
        }
      }
    }

    // 1. Smooth look-at cursor on Head + Neck (disabled while sleeping/grooming)
    const allowLook = !this.forceSleepEyes && this.currentState !== 'groom';
    const targetX = allowLook ? this.lookTarget.x * 0.48 : 0;
    const targetY = allowLook ? this.lookTarget.y * 0.28 : 0;
    const k = 1 - Math.exp(-8 * step);
    this.lookSmoothed.x += (targetX - this.lookSmoothed.x) * k;
    this.lookSmoothed.y += (targetY - this.lookSmoothed.y) * k;

    let voicePitch = 0;
    let voiceRoll = 0;
    if (this.voiceReaction === 'listening') {
      voicePitch = -0.08;
      voiceRoll = 0.14;
    } else if (this.voiceReaction === 'thinking') {
      voicePitch = -0.14;
      voiceRoll = -0.18;
    } else if (this.voiceReaction === 'talking') {
      voicePitch = Math.sin(this.time * 9.5) * 0.06;
    } else if (this.voiceReaction === 'confused') {
      voicePitch = -0.05;
      voiceRoll = 0.28;
    }

    if (this.bones.head) {
      rotateBoneEuler(this.bones.head, -this.lookSmoothed.y * 0.72 + voicePitch, this.lookSmoothed.x * 0.72, voiceRoll);
    }
    if (this.bones.neck) {
      rotateBoneEuler(
        this.bones.neck,
        -this.lookSmoothed.y * 0.28 + voicePitch * 0.4,
        this.lookSmoothed.x * 0.28,
        voiceRoll * 0.35
      );
    }

    // 1b. Mouth/jaw oscillation while speaking + perked/tilted ears
    if (this.bones.jaw && this.voiceReaction === 'talking') {
      rotateBoneEuler(this.bones.jaw, Math.abs(Math.sin(this.time * 16.0)) * 0.24, 0, 0);
    }
    if (!this.forceSleepEyes && this.voiceReaction === 'listening') {
      for (const ear of [this.bones.earL, this.bones.earR]) {
        if (ear) rotateBoneEuler(ear, -0.14, 0, 0);
      }
    } else if (!this.forceSleepEyes && this.voiceReaction === 'confused') {
      if (this.bones.earL) rotateBoneEuler(this.bones.earL, 0, 0, 0.2);
      if (this.bones.earR) rotateBoneEuler(this.bones.earR, 0, 0, -0.18);
    }

    // 2. Eyelids (blink + sleepy closure)
    let lidScale = 0.05;
    if (this.forceSleepEyes) {
      lidScale = 1.05;
    } else if (this.currentState === 'yawn') {
      lidScale = 0.78;
    } else {
      this.blinkTimer -= step;
      if (this.blinkTimer <= 0) {
        this.blinkTimer = 2.6 + Math.random() * 3.8;
        this.blinkProgress = 0;
      }
      if (this.blinkProgress >= 0) {
        this.blinkProgress += step * 5.8;
        if (this.blinkProgress >= 1) {
          this.blinkProgress = -1;
        } else {
          const wave = Math.sin(this.blinkProgress * Math.PI);
          lidScale = 0.05 + wave * 1.0;
        }
      }
    }
    for (const lid of this.eyelids) {
      lid.scale.y = lidScale;
    }

    // 3. Secondary tail spring wave
    const tailAmp =
      this.currentState === 'happy' || this.currentState === 'alert'
        ? 0.22
        : this.voiceReaction === 'talking' || this.voiceReaction === 'listening'
          ? 0.16
          : 0.11;
    const tailSpeed = this.currentState === 'happy' ? 8.5 : this.voiceReaction === 'talking' ? 5.8 : 2.8;
    this.bones.tail.forEach((bone, idx) => {
      const phase = this.time * tailSpeed - idx * 0.75;
      rotateBoneEuler(bone, 0, Math.sin(phase) * tailAmp, 0);
    });

    // 4. Periodic ear twitch when awake
    if (!this.forceSleepEyes && (this.bones.earL || this.bones.earR)) {
      this.earTimer -= step;
      if (this.earTimer <= 0) {
        this.earTimer = 4.0 + Math.random() * 6.0;
        this.earSide = Math.random() < 0.5 ? 0 : 1;
        this.earProgress = 0;
      }
      if (this.earProgress >= 0) {
        this.earProgress += step * 5.5;
        if (this.earProgress >= 1) {
          this.earProgress = -1;
        } else {
          const twitch = Math.sin(this.earProgress * Math.PI * 2) * 0.18;
          const targetEar = this.earSide === 0 ? this.bones.earL : this.bones.earR;
          if (targetEar) rotateBoneEuler(targetEar, 0, 0, twitch);
        }
      }
    }

    // 5. Drag dangle physics (legs droop + subtle swing)
    if (this.isDragging) {
      const swing = Math.max(-0.45, Math.min(0.45, -this.dragVelocity.x * 0.002));
      for (const leg of [this.bones.shoulderL, this.bones.shoulderR, this.bones.hipL, this.bones.hipR]) {
        if (leg) rotateBoneEuler(leg, 0.35, 0, swing);
      }
    }
  }

  dispose() {
    this.mixer.stopAllAction();
  }
}
