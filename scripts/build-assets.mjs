/**
 * PixelPaw — Offline Asset Builder
 * Generates:
 *  1. App & tray PNG icons in assets/icons/
 *  2. Soft synthesized PCM WAV sound effects in assets/sounds/
 *  3. Rigged & skinned 3D glTF binary models (.glb) with embedded Skeletons &
 *     AnimationClips in assets/models/ (cat.glb, dog.glb, bird.glb) + pets.json
 *
 * Run with: node scripts/build-assets.mjs
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Polyfill FileReader in Node.js so Three.js GLTFExporter can serialize binary .glb
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onloadend?.({ target: this });
          this.onload?.({ target: this });
        })
        .catch((err) => {
          this.error = err;
          this.onerror?.(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          this.onloadend?.({ target: this });
          this.onload?.({ target: this });
        })
        .catch((err) => {
          this.error = err;
          this.onerror?.(err);
        });
    }
  };
}

// ---------------------------------------------------------------------------
// 1. PNG Icon Generator
// ---------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function sdEllipse(px, py, cx, cy, rx, ry, angle = 0) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  return Math.hypot((dx * cos + dy * sin) / rx, (-dx * sin + dy * cos) / ry) - 1;
}

function renderPawIcon(size, { monochrome = false, withBadgeBg = false }) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 2.0 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const pad = Math.min(
        sdEllipse(nx, ny, 0.5, 0.65, 0.21, 0.16, 0),
        sdEllipse(nx, ny, 0.41, 0.68, 0.12, 0.12, -0.2),
        sdEllipse(nx, ny, 0.59, 0.68, 0.12, 0.12, 0.2)
      );
      const t1 = sdEllipse(nx, ny, 0.25, 0.45, 0.085, 0.105, -0.35);
      const t2 = sdEllipse(nx, ny, 0.41, 0.33, 0.085, 0.11, -0.12);
      const t3 = sdEllipse(nx, ny, 0.59, 0.33, 0.085, 0.11, 0.12);
      const t4 = sdEllipse(nx, ny, 0.75, 0.45, 0.085, 0.105, 0.35);
      const pawAlpha = 1 - smoothstep(-aa * 1.4, aa * 1.4, Math.min(pad, t1, t2, t3, t4));

      let r = 0, g = 0, b = 0, a = 0;
      if (withBadgeBg) {
        const bx = Math.abs(nx - 0.5) * 2;
        const by = Math.abs(ny - 0.5) * 2;
        const bgAlpha = 1 - smoothstep(-aa * 1.6, aa * 1.6, Math.pow(bx ** 4.5 + by ** 4.5, 1 / 4.5) - 0.88);
        const grad = ny * 0.7 + nx * 0.3;
        const bgR = 255 - grad * 12;
        const bgG = 148 - grad * 32;
        const bgB = 108 - grad * 18;
        if (bgAlpha > 0) {
          r = Math.round(bgR * (1 - pawAlpha) + 255 * pawAlpha);
          g = Math.round(bgG * (1 - pawAlpha) + 249 * pawAlpha);
          b = Math.round(bgB * (1 - pawAlpha) + 242 * pawAlpha);
          a = Math.round(bgAlpha * 255);
        }
      } else if (monochrome) {
        a = Math.round(pawAlpha * 255);
      } else {
        r = 255; g = 132; b = 96; a = Math.round(pawAlpha * 255);
      }
      const idx = (y * size + x) * 4;
      buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = a;
    }
  }
  return encodePNG(size, size, buf);
}

function generateIcons() {
  const dir = path.join(ROOT, 'assets', 'icons');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'icon.png'), renderPawIcon(256, { withBadgeBg: true }));
  fs.writeFileSync(path.join(dir, 'tray-icon.png'), renderPawIcon(32, { monochrome: false }));
  fs.writeFileSync(path.join(dir, 'tray-iconTemplate.png'), renderPawIcon(16, { monochrome: true }));
  fs.writeFileSync(path.join(dir, 'tray-iconTemplate@2x.png'), renderPawIcon(32, { monochrome: true }));
}

// ---------------------------------------------------------------------------
// 2. Synthesized Local WAV Audio Files
// ---------------------------------------------------------------------------
function writeWav(filePath, durationSec, sampleFn) {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const v = Math.max(-1, Math.min(1, sampleFn(t, durationSec)));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

function generateSounds() {
  const dir = path.join(ROOT, 'assets', 'sounds');
  fs.mkdirSync(dir, { recursive: true });

  // Soft rising/falling cat meow formant-like chirp
  writeWav(path.join(dir, 'meow.wav'), 0.42, (t, dur) => {
    const p = t / dur;
    const env = Math.sin(Math.PI * p) ** 1.3 * 0.28;
    const freq = 520 + Math.sin(Math.PI * p) * 260 - p * 90;
    const f1 = Math.sin(2 * Math.PI * freq * t);
    const f2 = 0.35 * Math.sin(2 * Math.PI * freq * 2 * t);
    return (f1 + f2) * env;
  });

  // Gentle warm purr rumble
  writeWav(path.join(dir, 'purr.wav'), 0.85, (t, dur) => {
    const p = t / dur;
    const env = Math.sin(Math.PI * p) * 0.2;
    const mod = 0.5 + 0.5 * Math.sin(2 * Math.PI * 25 * t);
    return (Math.sin(2 * Math.PI * 105 * t) * 0.7 + Math.sin(2 * Math.PI * 210 * t) * 0.25) * mod * env;
  });

  // Pleasant two-note hourly chime
  writeWav(path.join(dir, 'chime.wav'), 0.75, (t) => {
    const n1 = t < 0.4 ? Math.sin(2 * Math.PI * 523.25 * t) * Math.exp(-t * 6) * 0.3 : 0;
    const n2 = t >= 0.22 ? Math.sin(2 * Math.PI * 659.25 * (t - 0.22)) * Math.exp(-(t - 0.22) * 5) * 0.3 : 0;
    return n1 + n2;
  });

  // Bright three-note timer/reminder bell
  writeWav(path.join(dir, 'alert.wav'), 0.85, (t) => {
    let s = 0;
    const notes = [
      [0.0, 659.25],
      [0.14, 783.99],
      [0.28, 1046.5],
    ];
    for (const [start, freq] of notes) {
      if (t >= start) {
        const dt = t - start;
        s += (Math.sin(2 * Math.PI * freq * dt) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * dt)) * Math.exp(-dt * 5.5) * 0.24;
      }
    }
    return s;
  });
}

// ---------------------------------------------------------------------------
// 3. Skinned Mesh & AnimationClip Builders -> Real .glb Models
// ---------------------------------------------------------------------------
function assignSkinWeights(geometry, boneIndexA, weightA = 1, boneIndexB = 0, weightB = 0) {
  const count = geometry.attributes.position.count;
  const indices = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    indices[i * 4] = boneIndexA;
    indices[i * 4 + 1] = boneIndexB;
    weights[i * 4] = weightA;
    weights[i * 4 + 1] = weightB;
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  return geometry;
}

function makePart(geo, { scale = [1, 1, 1], rot = [0, 0, 0], pos = [0, 0, 0], boneA = 0, weightA = 1, boneB = 0, weightB = 0 }) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv'); // Keep attributes uniform across merged parts
  g.scale(scale[0], scale[1], scale[2]);
  if (rot[0]) g.rotateX(rot[0]);
  if (rot[1]) g.rotateY(rot[1]);
  if (rot[2]) g.rotateZ(rot[2]);
  g.translate(pos[0], pos[1], pos[2]);
  return assignSkinWeights(g, boneA, weightA, boneB, weightB);
}

function quatTrack(boneName, times, eulerFrames) {
  const values = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  for (const [rx, ry, rz] of eulerFrames) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function posTrack(boneName, times, positions) {
  const values = [];
  for (const p of positions) values.push(p[0], p[1], p[2]);
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
}

function buildRiggedCat() {
  const scene = new THREE.Scene();

  // Skeleton Bone Hierarchy (matches pets.json)
  const root = new THREE.Bone(); root.name = 'Root';
  const spine = new THREE.Bone(); spine.name = 'Spine'; spine.position.set(0, 0.34, 0);
  const chest = new THREE.Bone(); chest.name = 'Chest'; chest.position.set(0, 0.04, 0.16);
  const neck = new THREE.Bone(); neck.name = 'Neck'; neck.position.set(0, 0.14, 0.12);
  const head = new THREE.Bone(); head.name = 'Head'; head.position.set(0, 0.11, 0.06);
  const jaw = new THREE.Bone(); jaw.name = 'Jaw'; jaw.position.set(0, -0.05, 0.11);
  const earL = new THREE.Bone(); earL.name = 'EarL'; earL.position.set(-0.14, 0.19, -0.01);
  const earR = new THREE.Bone(); earR.name = 'EarR'; earR.position.set(0.14, 0.19, -0.01);
  const eyeL = new THREE.Bone(); eyeL.name = 'EyeL'; eyeL.position.set(-0.088, 0.045, 0.17);
  const eyeR = new THREE.Bone(); eyeR.name = 'EyeR'; eyeR.position.set(0.088, 0.045, 0.17);

  const shoulderL = new THREE.Bone(); shoulderL.name = 'ShoulderL'; shoulderL.position.set(-0.11, -0.04, 0.06);
  const shoulderR = new THREE.Bone(); shoulderR.name = 'ShoulderR'; shoulderR.position.set(0.11, -0.04, 0.06);
  const hipL = new THREE.Bone(); hipL.name = 'HipL'; hipL.position.set(-0.12, -0.02, -0.18);
  const hipR = new THREE.Bone(); hipR.name = 'HipR'; hipR.position.set(0.12, -0.02, -0.18);

  const tail1 = new THREE.Bone(); tail1.name = 'Tail1'; tail1.position.set(0, 0.06, -0.24);
  const tail2 = new THREE.Bone(); tail2.name = 'Tail2'; tail2.position.set(0, 0.09, -0.13);
  const tail3 = new THREE.Bone(); tail3.name = 'Tail3'; tail3.position.set(0, 0.11, -0.11);
  const tail4 = new THREE.Bone(); tail4.name = 'Tail4'; tail4.position.set(0, 0.11, -0.07);

  // Accessory sockets
  const headSocket = new THREE.Bone(); headSocket.name = 'HeadSocket'; headSocket.position.set(0, 0.22, 0.0);
  const faceSocket = new THREE.Bone(); faceSocket.name = 'FaceSocket'; faceSocket.position.set(0, 0.04, 0.19);
  const neckSocket = new THREE.Bone(); neckSocket.name = 'NeckSocket'; neckSocket.position.set(0, 0.02, 0.04);
  const backSocket = new THREE.Bone(); backSocket.name = 'BackSocket'; backSocket.position.set(0, 0.17, -0.02);

  root.add(spine);
  spine.add(chest, hipL, hipR, tail1, backSocket);
  chest.add(neck, shoulderL, shoulderR);
  neck.add(head, neckSocket);
  head.add(jaw, earL, earR, eyeL, eyeR, headSocket, faceSocket);
  tail1.add(tail2);
  tail2.add(tail3);
  tail3.add(tail4);

  const bones = [
    root, spine, chest, neck, head, jaw, earL, earR, eyeL, eyeR,
    shoulderL, shoulderR, hipL, hipR, tail1, tail2, tail3, tail4,
    headSocket, faceSocket, neckSocket, backSocket,
  ];
  const B = Object.fromEntries(bones.map((b, idx) => [b.name, idx]));

  // Bind-pose world positions for sculpting merged SkinnedMesh geometry
  scene.add(root);
  root.updateMatrixWorld(true);
  const wp = (bone) => bone.getWorldPosition(new THREE.Vector3());

  const parts = [];
  const pSpine = wp(spine);
  const pChest = wp(chest);
  const pNeck = wp(neck);
  const pHead = wp(head);
  const pJaw = wp(jaw);
  const pEarL = wp(earL);
  const pEarR = wp(earR);
  const pShL = wp(shoulderL);
  const pShR = wp(shoulderR);
  const pHipL = wp(hipL);
  const pHipR = wp(hipR);
  const pT1 = wp(tail1);
  const pT2 = wp(tail2);
  const pT3 = wp(tail3);
  const pT4 = wp(tail4);

  // Sculpted organic feline torso & haunches
  parts.push(makePart(new THREE.SphereGeometry(0.19, 18, 14), {
    scale: [0.94, 0.96, 1.35],
    pos: [pSpine.x, pSpine.y + 0.02, pSpine.z - 0.03],
    boneA: B.Spine, weightA: 0.78, boneB: B.Chest, weightB: 0.22,
  }));
  parts.push(makePart(new THREE.SphereGeometry(0.185, 18, 14), {
    scale: [0.92, 1.0, 1.18],
    pos: [pChest.x, pChest.y + 0.02, pChest.z],
    boneA: B.Chest, weightA: 0.85, boneB: B.Spine, weightB: 0.15,
  }));
  // Neck ruff
  parts.push(makePart(new THREE.SphereGeometry(0.12, 14, 12), {
    scale: [0.95, 1.15, 0.98],
    pos: [pNeck.x, pNeck.y + 0.01, pNeck.z],
    boneA: B.Neck, weightA: 0.7, boneB: B.Chest, weightB: 0.3,
  }));
  // Sculpted feline head + soft cheek puffs + muzzle bridge
  parts.push(makePart(new THREE.SphereGeometry(0.205, 22, 18), {
    scale: [1.08, 0.96, 0.98],
    pos: [pHead.x, pHead.y + 0.03, pHead.z],
    boneA: B.Head, weightA: 1,
  }));
  parts.push(makePart(new THREE.SphereGeometry(0.082, 14, 12), {
    scale: [1.18, 0.78, 0.95],
    pos: [pHead.x, pHead.y - 0.02, pHead.z + 0.16],
    boneA: B.Head, weightA: 1,
  }));
  // Jaw / chin
  parts.push(makePart(new THREE.SphereGeometry(0.056, 12, 10), {
    scale: [1.15, 0.65, 1.0],
    pos: [pJaw.x, pJaw.y - 0.01, pJaw.z + 0.03],
    boneA: B.Jaw, weightA: 1,
  }));
  // Ears (flattened tapered cones)
  parts.push(makePart(new THREE.ConeGeometry(0.085, 0.18, 4), {
    scale: [1.0, 1.0, 0.56],
    rot: [0.1, Math.PI / 4, 0.34],
    pos: [pEarL.x, pEarL.y + 0.06, pEarL.z],
    boneA: B.EarL, weightA: 1,
  }));
  parts.push(makePart(new THREE.ConeGeometry(0.085, 0.18, 4), {
    scale: [1.0, 1.0, 0.56],
    rot: [0.1, Math.PI / 4, -0.34],
    pos: [pEarR.x, pEarR.y + 0.06, pEarR.z],
    boneA: B.EarR, weightA: 1,
  }));

  // 4 Articulated Legs & Paws
  const legSpecs = [
    [pShL, B.ShoulderL],
    [pShR, B.ShoulderR],
    [pHipL, B.HipL],
    [pHipR, B.HipR],
  ];
  for (const [lp, bIdx] of legSpecs) {
    parts.push(makePart(new THREE.CapsuleGeometry(0.058, 0.16, 6, 12), {
      pos: [lp.x, lp.y - 0.13, lp.z],
      boneA: bIdx, weightA: 1,
    }));
    parts.push(makePart(new THREE.SphereGeometry(0.064, 12, 10), {
      scale: [1.0, 0.68, 1.22],
      pos: [lp.x, lp.y - 0.25, lp.z + 0.025],
      boneA: bIdx, weightA: 1,
    }));
  }

  // 4-Bone Smooth Segmented Tail
  const tailSegs = [
    [pT1, B.Tail1, B.Spine, 0.048, 0.16, -0.45],
    [pT2, B.Tail2, B.Tail1, 0.044, 0.15, -0.35],
    [pT3, B.Tail3, B.Tail2, 0.039, 0.14, -0.22],
    [pT4, B.Tail4, B.Tail3, 0.034, 0.11, -0.05],
  ];
  for (const [tp, bA, bB, rad, len, rx] of tailSegs) {
    parts.push(makePart(new THREE.CapsuleGeometry(rad, len, 6, 10), {
      rot: [rx, 0, 0],
      pos: [tp.x, tp.y + 0.04, tp.z - 0.05],
      boneA: bA, weightA: 0.72, boneB: bB, weightB: 0.28,
    }));
  }

  const furGeo = mergeGeometries(parts, false);
  const furMat = new THREE.MeshStandardMaterial({
    name: 'FurMaterial',
    color: 0xf4a259,
    roughness: 0.78,
    metalness: 0.02,
  });
  const furMesh = new THREE.SkinnedMesh(furGeo, furMat);
  furMesh.name = 'CatFurBody';
  furMesh.add(root);
  const skeleton = new THREE.Skeleton(bones);
  furMesh.bind(skeleton);
  scene.add(furMesh);

  // Separate crisp detail meshes parented to bones (eyes, eyelids, nose, inner ears, whiskers)
  const eyeMat = new THREE.MeshStandardMaterial({ name: 'EyeMaterial', color: 0x38b000, roughness: 0.12, metalness: 0.05 });
  const pupilMat = new THREE.MeshBasicMaterial({ name: 'PupilMaterial', color: 0x111115 });
  const lidMat = new THREE.MeshStandardMaterial({ name: 'EyelidMaterial', color: 0xf4a259, roughness: 0.78 });
  const pinkMat = new THREE.MeshStandardMaterial({ name: 'AccentPinkMaterial', color: 0xff8fa3, roughness: 0.55 });
  const whiskerMat = new THREE.MeshStandardMaterial({ name: 'WhiskerMaterial', color: 0xfff8f0, roughness: 0.4 });

  for (const [eb, namePrefix] of [[eyeL, 'Left'], [eyeR, 'Right']]) {
    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 12), eyeMat);
    eyeball.scale.set(0.95, 1.05, 0.72);
    eyeball.name = `${namePrefix}Eyeball`;
    eb.add(eyeball);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), pupilMat);
    pupil.scale.set(0.65, 1.15, 0.45);
    pupil.position.set(0, 0, 0.021);
    pupil.name = `${namePrefix}Pupil`;
    eb.add(pupil);

    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), whiskerMat);
    shine.position.set(0.012, 0.014, 0.028);
    eb.add(shine);

    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.041, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.54), lidMat);
    lid.scale.set(1.0, 0.05, 0.82);
    lid.position.set(0, 0.008, 0.002);
    lid.name = `${namePrefix}Eyelid`;
    eb.add(lid);
  }

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), pinkMat);
  nose.scale.set(1.25, 0.85, 0.85);
  nose.position.set(0, 0.008, 0.215);
  nose.name = 'Nose';
  head.add(nose);

  // Inner ears
  const innerEarGeo = new THREE.ConeGeometry(0.052, 0.115, 4);
  for (const [eb, side] of [[earL, -1], [earR, 1]]) {
    const inner = new THREE.Mesh(innerEarGeo, pinkMat);
    inner.scale.set(1.0, 1.0, 0.45);
    inner.rotation.set(0.1, Math.PI / 4, -side * 0.34);
    inner.position.set(0, 0.048, 0.024);
    eb.add(inner);
  }

  // Whiskers (3 per side)
  const wGeo = new THREE.CylinderGeometry(0.0028, 0.0018, 0.15, 6);
  for (const side of [-1, 1]) {
    for (const row of [-0.012, 0, 0.012]) {
      const w = new THREE.Mesh(wGeo, whiskerMat);
      w.rotation.z = Math.PI / 2 + side * (row * 6);
      w.rotation.y = -side * 0.18;
      w.position.set(side * 0.12, -0.022 + row, 0.18);
      head.add(w);
    }
  }

  // Embedded Animation Clips (15 clips mapped by pets.json)
  const baseSpine = [0, 0.34, 0];
  const animations = [
    new THREE.AnimationClip('idle', 2.4, [
      posTrack('Spine', [0, 1.2, 2.4], [baseSpine, [0, 0.348, 0], baseSpine]),
      quatTrack('Chest', [0, 1.2, 2.4], [[0, 0, 0], [0.03, 0, 0], [0, 0, 0]]),
      quatTrack('Tail1', [0, 0.6, 1.2, 1.8, 2.4], [[0, 0, 0], [0, 0.22, 0], [0, 0, 0], [0, -0.22, 0], [0, 0, 0]]),
      quatTrack('Tail2', [0, 0.6, 1.2, 1.8, 2.4], [[0, 0, 0], [0, 0.18, 0], [0, 0, 0], [0, -0.18, 0], [0, 0, 0]]),
    ]),
    new THREE.AnimationClip('walk', 0.8, [
      posTrack('Spine', [0, 0.2, 0.4, 0.6, 0.8], [baseSpine, [0, 0.36, 0], baseSpine, [0, 0.36, 0], baseSpine]),
      quatTrack('ShoulderL', [0, 0.2, 0.4, 0.6, 0.8], [[0.42, 0, 0], [0, 0, 0], [-0.42, 0, 0], [0, 0, 0], [0.42, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.2, 0.4, 0.6, 0.8], [[-0.42, 0, 0], [0, 0, 0], [0.42, 0, 0], [0, 0, 0], [-0.42, 0, 0]]),
      quatTrack('HipL', [0, 0.2, 0.4, 0.6, 0.8], [[-0.38, 0, 0], [0, 0, 0], [0.38, 0, 0], [0, 0, 0], [-0.38, 0, 0]]),
      quatTrack('HipR', [0, 0.2, 0.4, 0.6, 0.8], [[0.38, 0, 0], [0, 0, 0], [-0.38, 0, 0], [0, 0, 0], [0.38, 0, 0]]),
      quatTrack('Tail1', [0, 0.4, 0.8], [[0.15, 0.18, 0], [0.15, -0.18, 0], [0.15, 0.18, 0]]),
    ]),
    new THREE.AnimationClip('run', 0.5, [
      posTrack('Spine', [0, 0.125, 0.25, 0.375, 0.5], [baseSpine, [0, 0.41, 0], [0, 0.33, 0], [0, 0.40, 0], baseSpine]),
      quatTrack('Spine', [0, 0.25, 0.5], [[-0.12, 0, 0], [0.12, 0, 0], [-0.12, 0, 0]]),
      quatTrack('ShoulderL', [0, 0.25, 0.5], [[0.65, 0, 0], [-0.55, 0, 0], [0.65, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.25, 0.5], [[0.55, 0, 0], [-0.65, 0, 0], [0.55, 0, 0]]),
      quatTrack('HipL', [0, 0.25, 0.5], [[-0.6, 0, 0], [0.55, 0, 0], [-0.6, 0, 0]]),
      quatTrack('HipR', [0, 0.25, 0.5], [[-0.5, 0, 0], [0.65, 0, 0], [-0.5, 0, 0]]),
    ]),
    new THREE.AnimationClip('sit', 2.0, [
      posTrack('Spine', [0, 1.0, 2.0], [[0, 0.24, 0], [0, 0.246, 0], [0, 0.24, 0]]),
      quatTrack('Spine', [0, 2.0], [[-0.45, 0, 0], [-0.45, 0, 0]]),
      quatTrack('Chest', [0, 2.0], [[0.35, 0, 0], [0.35, 0, 0]]),
      quatTrack('HipL', [0, 2.0], [[-0.65, 0, 0], [-0.65, 0, 0]]),
      quatTrack('HipR', [0, 2.0], [[-0.65, 0, 0], [-0.65, 0, 0]]),
      quatTrack('Tail1', [0, 1.0, 2.0], [[-0.2, 0.3, 0], [-0.2, 0.5, 0], [-0.2, 0.3, 0]]),
    ]),
    new THREE.AnimationClip('lie', 2.4, [
      posTrack('Spine', [0, 1.2, 2.4], [[0, 0.18, 0], [0, 0.188, 0], [0, 0.18, 0]]),
      quatTrack('ShoulderL', [0, 2.4], [[0.9, 0, 0], [0.9, 0, 0]]),
      quatTrack('ShoulderR', [0, 2.4], [[0.9, 0, 0], [0.9, 0, 0]]),
      quatTrack('HipL', [0, 2.4], [[-0.9, 0, 0], [-0.9, 0, 0]]),
      quatTrack('HipR', [0, 2.4], [[-0.9, 0, 0], [-0.9, 0, 0]]),
    ]),
    new THREE.AnimationClip('sleep', 3.0, [
      posTrack('Spine', [0, 1.5, 3.0], [[0, 0.17, 0], [0, 0.185, 0], [0, 0.17, 0]]),
      quatTrack('Spine', [0, 3.0], [[0, 0.2, 0.18], [0, 0.2, 0.18]]),
      quatTrack('Neck', [0, 3.0], [[0.32, 0.25, 0], [0.32, 0.25, 0]]),
      quatTrack('Head', [0, 3.0], [[0.25, 0.2, 0], [0.25, 0.2, 0]]),
      quatTrack('ShoulderL', [0, 3.0], [[1.05, 0, 0], [1.05, 0, 0]]),
      quatTrack('ShoulderR', [0, 3.0], [[1.05, 0, 0], [1.05, 0, 0]]),
      quatTrack('HipL', [0, 3.0], [[-0.95, 0, 0], [-0.95, 0, 0]]),
      quatTrack('HipR', [0, 3.0], [[-0.95, 0, 0], [-0.95, 0, 0]]),
      quatTrack('Tail1', [0, 3.0], [[-0.25, 0.65, 0], [-0.25, 0.65, 0]]),
    ]),
    new THREE.AnimationClip('stretch', 2.0, [
      posTrack('Spine', [0, 0.5, 1.5, 2.0], [baseSpine, [0, 0.36, -0.04], [0, 0.36, -0.04], baseSpine]),
      quatTrack('Spine', [0, 0.5, 1.5, 2.0], [[0, 0, 0], [0.32, 0, 0], [0.32, 0, 0], [0, 0, 0]]),
      quatTrack('ShoulderL', [0, 0.5, 1.5, 2.0], [[0, 0, 0], [-0.85, 0, 0], [-0.85, 0, 0], [0, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.5, 1.5, 2.0], [[0, 0, 0], [-0.85, 0, 0], [-0.85, 0, 0], [0, 0, 0]]),
      quatTrack('Tail1', [0, 0.5, 1.5, 2.0], [[0, 0, 0], [0.55, 0, 0], [0.55, 0, 0], [0, 0, 0]]),
    ]),
    new THREE.AnimationClip('yawn', 1.6, [
      quatTrack('Head', [0, 0.4, 1.1, 1.6], [[0, 0, 0], [-0.22, 0, 0], [-0.22, 0, 0], [0, 0, 0]]),
      quatTrack('Jaw', [0, 0.4, 1.1, 1.6], [[0, 0, 0], [0.68, 0, 0], [0.68, 0, 0], [0, 0, 0]]),
      quatTrack('EarL', [0, 0.4, 1.1, 1.6], [[0, 0, 0], [0, 0, 0.25], [0, 0, 0.25], [0, 0, 0]]),
      quatTrack('EarR', [0, 0.4, 1.1, 1.6], [[0, 0, 0], [0, 0, -0.25], [0, 0, -0.25], [0, 0, 0]]),
    ]),
    new THREE.AnimationClip('groom', 1.6, [
      posTrack('Spine', [0, 1.6], [[0, 0.25, 0], [0, 0.25, 0]]),
      quatTrack('Spine', [0, 1.6], [[-0.4, 0, 0], [-0.4, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.4, 0.8, 1.2, 1.6], [[-1.1, 0, -0.25], [-0.85, 0, -0.25], [-1.15, 0, -0.25], [-0.85, 0, -0.25], [-1.1, 0, -0.25]]),
      quatTrack('Head', [0, 0.4, 0.8, 1.2, 1.6], [[0.25, -0.25, 0], [0.42, -0.25, 0], [0.25, -0.25, 0], [0.42, -0.25, 0], [0.25, -0.25, 0]]),
    ]),
    new THREE.AnimationClip('jump', 0.9, [
      posTrack('Spine', [0, 0.2, 0.45, 0.72, 0.9], [baseSpine, [0, 0.24, 0], [0, 0.72, 0], [0, 0.26, 0], baseSpine]),
      quatTrack('Spine', [0, 0.2, 0.45, 0.72, 0.9], [[0, 0, 0], [0.2, 0, 0], [-0.18, 0, 0], [0.15, 0, 0], [0, 0, 0]]),
      quatTrack('ShoulderL', [0, 0.45, 0.9], [[0, 0, 0], [-0.55, 0, 0], [0, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.45, 0.9], [[0, 0, 0], [-0.55, 0, 0], [0, 0, 0]]),
    ]),
    new THREE.AnimationClip('happy', 1.0, [
      posTrack('Spine', [0, 0.25, 0.5, 0.75, 1.0], [baseSpine, [0, 0.52, 0], baseSpine, [0, 0.48, 0], baseSpine]),
      quatTrack('Tail1', [0, 0.25, 0.5, 0.75, 1.0], [[0.35, 0.4, 0], [0.35, -0.4, 0], [0.35, 0.4, 0], [0.35, -0.4, 0], [0.35, 0.4, 0]]),
      quatTrack('Head', [0, 0.25, 0.5, 0.75, 1.0], [[0, 0, 0.14], [0, 0, -0.14], [0, 0, 0.14], [0, 0, -0.14], [0, 0, 0.14]]),
    ]),
    new THREE.AnimationClip('curious', 1.6, [
      quatTrack('Neck', [0, 0.8, 1.6], [[0.14, 0, 0], [0.18, 0, 0], [0.14, 0, 0]]),
      quatTrack('Head', [0, 0.8, 1.6], [[0, 0, 0.24], [0, 0, 0.28], [0, 0, 0.24]]),
      quatTrack('Tail1', [0, 0.8, 1.6], [[0.45, 0.12, 0], [0.45, -0.12, 0], [0.45, 0.12, 0]]),
    ]),
    new THREE.AnimationClip('alert', 0.6, [
      posTrack('Spine', [0, 0.15, 0.3, 0.45, 0.6], [baseSpine, [0, 0.48, 0], baseSpine, [0, 0.44, 0], baseSpine]),
      quatTrack('Head', [0, 0.15, 0.3, 0.45, 0.6], [[0, 0, 0.16], [0, 0, -0.16], [0, 0, 0.16], [0, 0, -0.16], [0, 0, 0]]),
      quatTrack('Tail1', [0, 0.6], [[0.7, 0, 0], [0.7, 0, 0]]),
    ]),
    new THREE.AnimationClip('eat', 1.2, [
      quatTrack('Neck', [0, 0.6, 1.2], [[0.55, 0, 0], [0.62, 0, 0], [0.55, 0, 0]]),
      quatTrack('Head', [0, 0.3, 0.6, 0.9, 1.2], [[0.35, 0, 0], [0.45, 0, 0], [0.35, 0, 0], [0.45, 0, 0], [0.35, 0, 0]]),
      quatTrack('Jaw', [0, 0.3, 0.6, 0.9, 1.2], [[0.05, 0, 0], [0.35, 0, 0], [0.05, 0, 0], [0.35, 0, 0], [0.05, 0, 0]]),
    ]),
    new THREE.AnimationClip('meow', 0.8, [
      quatTrack('Head', [0, 0.25, 0.55, 0.8], [[0, 0, 0], [-0.14, 0, 0], [-0.12, 0, 0], [0, 0, 0]]),
      quatTrack('Jaw', [0, 0.2, 0.55, 0.8], [[0, 0, 0], [0.48, 0, 0], [0.42, 0, 0], [0, 0, 0]]),
    ]),
  ];

  return { scene, animations };
}

function buildRiggedDog() {
  const scene = new THREE.Scene();
  const root = new THREE.Bone(); root.name = 'Root';
  const spine = new THREE.Bone(); spine.name = 'Spine'; spine.position.set(0, 0.35, 0);
  const chest = new THREE.Bone(); chest.name = 'Chest'; chest.position.set(0, 0.04, 0.17);
  const neck = new THREE.Bone(); neck.name = 'Neck'; neck.position.set(0, 0.13, 0.13);
  const head = new THREE.Bone(); head.name = 'Head'; head.position.set(0, 0.11, 0.07);
  const jaw = new THREE.Bone(); jaw.name = 'Jaw'; jaw.position.set(0, -0.05, 0.13);
  const earL = new THREE.Bone(); earL.name = 'EarL'; earL.position.set(-0.18, 0.12, -0.01);
  const earR = new THREE.Bone(); earR.name = 'EarR'; earR.position.set(0.18, 0.12, -0.01);
  const eyeL = new THREE.Bone(); eyeL.name = 'EyeL'; eyeL.position.set(-0.085, 0.05, 0.175);
  const eyeR = new THREE.Bone(); eyeR.name = 'EyeR'; eyeR.position.set(0.085, 0.05, 0.175);
  const shoulderL = new THREE.Bone(); shoulderL.name = 'ShoulderL'; shoulderL.position.set(-0.12, -0.04, 0.06);
  const shoulderR = new THREE.Bone(); shoulderR.name = 'ShoulderR'; shoulderR.position.set(0.12, -0.04, 0.06);
  const hipL = new THREE.Bone(); hipL.name = 'HipL'; hipL.position.set(-0.12, -0.02, -0.18);
  const hipR = new THREE.Bone(); hipR.name = 'HipR'; hipR.position.set(0.12, -0.02, -0.18);
  const tail1 = new THREE.Bone(); tail1.name = 'Tail1'; tail1.position.set(0, 0.08, -0.25);
  const tail2 = new THREE.Bone(); tail2.name = 'Tail2'; tail2.position.set(0, 0.10, -0.11);
  const headSocket = new THREE.Bone(); headSocket.name = 'HeadSocket'; headSocket.position.set(0, 0.22, 0);
  const faceSocket = new THREE.Bone(); faceSocket.name = 'FaceSocket'; faceSocket.position.set(0, 0.04, 0.2);
  const neckSocket = new THREE.Bone(); neckSocket.name = 'NeckSocket'; neckSocket.position.set(0, 0.02, 0.04);
  const backSocket = new THREE.Bone(); backSocket.name = 'BackSocket'; backSocket.position.set(0, 0.18, -0.02);

  root.add(spine);
  spine.add(chest, hipL, hipR, tail1, backSocket);
  chest.add(neck, shoulderL, shoulderR);
  neck.add(head, neckSocket);
  head.add(jaw, earL, earR, eyeL, eyeR, headSocket, faceSocket);
  tail1.add(tail2);

  const bones = [
    root, spine, chest, neck, head, jaw, earL, earR, eyeL, eyeR,
    shoulderL, shoulderR, hipL, hipR, tail1, tail2,
    headSocket, faceSocket, neckSocket, backSocket,
  ];
  const B = Object.fromEntries(bones.map((b, idx) => [b.name, idx]));
  scene.add(root);
  root.updateMatrixWorld(true);
  const wp = (b) => b.getWorldPosition(new THREE.Vector3());

  const parts = [];
  const pSp = wp(spine), pCh = wp(chest), pNk = wp(neck), pHd = wp(head), pJw = wp(jaw);
  const pEL = wp(earL), pER = wp(earR), pSL = wp(shoulderL), pSR = wp(shoulderR);
  const pHL = wp(hipL), pHR = wp(hipR), pT1 = wp(tail1), pT2 = wp(tail2);

  parts.push(makePart(new THREE.SphereGeometry(0.2, 18, 14), { scale: [0.95, 0.96, 1.35], pos: [pSp.x, pSp.y + 0.02, pSp.z - 0.02], boneA: B.Spine, weightA: 0.78, boneB: B.Chest, weightB: 0.22 }));
  parts.push(makePart(new THREE.SphereGeometry(0.195, 18, 14), { scale: [0.95, 1.0, 1.18], pos: [pCh.x, pCh.y + 0.02, pCh.z], boneA: B.Chest, weightA: 0.85, boneB: B.Spine, weightB: 0.15 }));
  parts.push(makePart(new THREE.SphereGeometry(0.13, 14, 12), { scale: [0.95, 1.1, 1.0], pos: [pNk.x, pNk.y + 0.01, pNk.z], boneA: B.Neck, weightA: 0.7, boneB: B.Chest, weightB: 0.3 }));
  parts.push(makePart(new THREE.SphereGeometry(0.21, 20, 16), { scale: [1.02, 0.98, 1.0], pos: [pHd.x, pHd.y + 0.02, pHd.z], boneA: B.Head, weightA: 1 }));
  parts.push(makePart(new THREE.SphereGeometry(0.1, 14, 12), { scale: [1.06, 0.82, 1.12], pos: [pHd.x, pHd.y - 0.02, pHd.z + 0.18], boneA: B.Head, weightA: 1 }));
  parts.push(makePart(new THREE.SphereGeometry(0.06, 12, 10), { scale: [1.1, 0.65, 1.0], pos: [pJw.x, pJw.y - 0.01, pJw.z + 0.04], boneA: B.Jaw, weightA: 1 }));

  // Floppy ears
  parts.push(makePart(new THREE.CapsuleGeometry(0.065, 0.14, 6, 10), { scale: [0.8, 1, 0.52], rot: [0, 0, -0.24], pos: [pEL.x - 0.02, pEL.y - 0.08, pEL.z], boneA: B.EarL, weightA: 1 }));
  parts.push(makePart(new THREE.CapsuleGeometry(0.065, 0.14, 6, 10), { scale: [0.8, 1, 0.52], rot: [0, 0, 0.24], pos: [pER.x + 0.02, pER.y - 0.08, pER.z], boneA: B.EarR, weightA: 1 }));

  for (const [lp, bIdx] of [[pSL, B.ShoulderL], [pSR, B.ShoulderR], [pHL, B.HipL], [pHR, B.HipR]]) {
    parts.push(makePart(new THREE.CapsuleGeometry(0.062, 0.16, 6, 12), { pos: [lp.x, lp.y - 0.13, lp.z], boneA: bIdx, weightA: 1 }));
    parts.push(makePart(new THREE.SphereGeometry(0.068, 12, 10), { scale: [1, 0.68, 1.24], pos: [lp.x, lp.y - 0.25, lp.z + 0.03], boneA: bIdx, weightA: 1 }));
  }
  parts.push(makePart(new THREE.CapsuleGeometry(0.045, 0.13, 6, 10), { rot: [-0.45, 0, 0], pos: [pT1.x, pT1.y + 0.04, pT1.z - 0.04], boneA: B.Tail1, weightA: 0.75, boneB: B.Spine, weightB: 0.25 }));
  parts.push(makePart(new THREE.CapsuleGeometry(0.038, 0.12, 6, 10), { rot: [-0.25, 0, 0], pos: [pT2.x, pT2.y + 0.04, pT2.z - 0.02], boneA: B.Tail2, weightA: 0.75, boneB: B.Tail1, weightB: 0.25 }));

  const furGeo = mergeGeometries(parts, false);
  const furMesh = new THREE.SkinnedMesh(furGeo, new THREE.MeshStandardMaterial({ name: 'FurMaterial', color: 0xe6a15c, roughness: 0.8 }));
  furMesh.name = 'DogFurBody';
  furMesh.add(root);
  furMesh.bind(new THREE.Skeleton(bones));
  scene.add(furMesh);

  const eyeMat = new THREE.MeshStandardMaterial({ name: 'EyeMaterial', color: 0x3b2618, roughness: 0.12 });
  const lidMat = new THREE.MeshStandardMaterial({ name: 'EyelidMaterial', color: 0xe6a15c, roughness: 0.8 });
  const noseMat = new THREE.MeshStandardMaterial({ name: 'NoseMaterial', color: 0x1d1816, roughness: 0.25 });
  const tongueMat = new THREE.MeshStandardMaterial({ name: 'AccentPinkMaterial', color: 0xff758f, roughness: 0.4 });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  for (const [eb, namePrefix] of [[eyeL, 'Left'], [eyeR, 'Right']]) {
    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), eyeMat);
    eyeball.name = `${namePrefix}Eyeball`;
    eb.add(eyeball);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 8), shineMat);
    shine.position.set(0.012, 0.014, 0.03);
    eb.add(shine);
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.041, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.54), lidMat);
    lid.scale.set(1, 0.05, 0.85);
    lid.name = `${namePrefix}Eyelid`;
    eb.add(lid);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), noseMat);
  nose.scale.set(1.25, 0.85, 0.9);
  nose.position.set(0, 0.01, 0.27);
  head.add(nose);
  const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.04, 6, 8), tongueMat);
  tongue.scale.set(1.1, 1, 0.45);
  tongue.rotation.x = 0.45;
  tongue.position.set(0, -0.025, 0.07);
  jaw.add(tongue);

  const baseSpine = [0, 0.35, 0];
  const animations = [
    new THREE.AnimationClip('idle', 1.6, [
      posTrack('Spine', [0, 0.8, 1.6], [baseSpine, [0, 0.36, 0], baseSpine]),
      quatTrack('Tail1', [0, 0.4, 0.8, 1.2, 1.6], [[0.2, 0.45, 0], [0.2, -0.45, 0], [0.2, 0.45, 0], [0.2, -0.45, 0], [0.2, 0.45, 0]]),
    ]),
    new THREE.AnimationClip('walk', 0.7, [
      posTrack('Spine', [0, 0.175, 0.35, 0.525, 0.7], [baseSpine, [0, 0.37, 0], baseSpine, [0, 0.37, 0], baseSpine]),
      quatTrack('ShoulderL', [0, 0.35, 0.7], [[0.45, 0, 0], [-0.45, 0, 0], [0.45, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.35, 0.7], [[-0.45, 0, 0], [0.45, 0, 0], [-0.45, 0, 0]]),
      quatTrack('HipL', [0, 0.35, 0.7], [[-0.4, 0, 0], [0.4, 0, 0], [-0.4, 0, 0]]),
      quatTrack('HipR', [0, 0.35, 0.7], [[0.4, 0, 0], [-0.4, 0, 0], [0.4, 0, 0]]),
      quatTrack('Tail1', [0, 0.35, 0.7], [[0.3, 0.45, 0], [0.3, -0.45, 0], [0.3, 0.45, 0]]),
    ]),
    new THREE.AnimationClip('run', 0.48, [
      posTrack('Spine', [0, 0.24, 0.48], [baseSpine, [0, 0.43, 0], baseSpine]),
      quatTrack('ShoulderL', [0, 0.24, 0.48], [[0.65, 0, 0], [-0.6, 0, 0], [0.65, 0, 0]]),
      quatTrack('ShoulderR', [0, 0.24, 0.48], [[0.55, 0, 0], [-0.65, 0, 0], [0.55, 0, 0]]),
      quatTrack('HipL', [0, 0.24, 0.48], [[-0.6, 0, 0], [0.6, 0, 0], [-0.6, 0, 0]]),
      quatTrack('HipR', [0, 0.24, 0.48], [[-0.5, 0, 0], [0.65, 0, 0], [-0.5, 0, 0]]),
    ]),
    new THREE.AnimationClip('sit', 2.0, [
      posTrack('Spine', [0, 2.0], [[0, 0.25, 0], [0, 0.25, 0]]),
      quatTrack('Spine', [0, 2.0], [[-0.42, 0, 0], [-0.42, 0, 0]]),
      quatTrack('Chest', [0, 2.0], [[0.32, 0, 0], [0.32, 0, 0]]),
    ]),
    new THREE.AnimationClip('sleep', 2.6, [
      posTrack('Spine', [0, 1.3, 2.6], [[0, 0.18, 0], [0, 0.195, 0], [0, 0.18, 0]]),
      quatTrack('Head', [0, 2.6], [[0.28, 0.15, 0], [0.28, 0.15, 0]]),
    ]),
    new THREE.AnimationClip('happy', 0.9, [
      posTrack('Spine', [0, 0.22, 0.45, 0.68, 0.9], [baseSpine, [0, 0.54, 0], baseSpine, [0, 0.50, 0], baseSpine]),
      quatTrack('Tail1', [0, 0.22, 0.45, 0.68, 0.9], [[0.4, 0.6, 0], [0.4, -0.6, 0], [0.4, 0.6, 0], [0.4, -0.6, 0], [0.4, 0.6, 0]]),
    ]),
    new THREE.AnimationClip('alert', 0.6, [
      posTrack('Spine', [0, 0.15, 0.3, 0.45, 0.6], [baseSpine, [0, 0.48, 0], baseSpine, [0, 0.46, 0], baseSpine]),
      quatTrack('EarL', [0, 0.3, 0.6], [[0, 0, -0.28], [0, 0, 0.1], [0, 0, -0.28]]),
      quatTrack('EarR', [0, 0.3, 0.6], [[0, 0, 0.28], [0, 0, -0.1], [0, 0, 0.28]]),
    ]),
  ];

  return { scene, animations };
}

function buildRiggedBird() {
  const scene = new THREE.Scene();
  const root = new THREE.Bone(); root.name = 'Root';
  const spine = new THREE.Bone(); spine.name = 'Spine'; spine.position.set(0, 0.38, 0);
  const chest = new THREE.Bone(); chest.name = 'Chest'; chest.position.set(0, 0.08, 0.04);
  const neck = new THREE.Bone(); neck.name = 'Neck'; neck.position.set(0, 0.14, 0.03);
  const head = new THREE.Bone(); head.name = 'Head'; head.position.set(0, 0.09, 0.02);
  const eyeL = new THREE.Bone(); eyeL.name = 'EyeL'; eyeL.position.set(-0.095, 0.03, 0.12);
  const eyeR = new THREE.Bone(); eyeR.name = 'EyeR'; eyeR.position.set(0.095, 0.03, 0.12);
  const wingL = new THREE.Bone(); wingL.name = 'WingL'; wingL.position.set(-0.21, 0.06, 0);
  const wingR = new THREE.Bone(); wingR.name = 'WingR'; wingR.position.set(0.21, 0.06, 0);
  const hipL = new THREE.Bone(); hipL.name = 'HipL'; hipL.position.set(-0.09, -0.18, 0.02);
  const hipR = new THREE.Bone(); hipR.name = 'HipR'; hipR.position.set(0.09, -0.18, 0.02);
  const tail1 = new THREE.Bone(); tail1.name = 'Tail1'; tail1.position.set(0, -0.06, -0.22);
  const headSocket = new THREE.Bone(); headSocket.name = 'HeadSocket'; headSocket.position.set(0, 0.17, 0);
  const faceSocket = new THREE.Bone(); faceSocket.name = 'FaceSocket'; faceSocket.position.set(0, 0.03, 0.16);
  const neckSocket = new THREE.Bone(); neckSocket.name = 'NeckSocket'; neckSocket.position.set(0, 0.01, 0.04);
  const backSocket = new THREE.Bone(); backSocket.name = 'BackSocket'; backSocket.position.set(0, 0.14, -0.06);

  root.add(spine);
  spine.add(chest, hipL, hipR, tail1, backSocket);
  chest.add(neck, wingL, wingR);
  neck.add(head, neckSocket);
  head.add(eyeL, eyeR, headSocket, faceSocket);

  const bones = [root, spine, chest, neck, head, eyeL, eyeR, wingL, wingR, hipL, hipR, tail1, headSocket, faceSocket, neckSocket, backSocket];
  const B = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  scene.add(root);
  root.updateMatrixWorld(true);
  const wp = (b) => b.getWorldPosition(new THREE.Vector3());

  const parts = [];
  const pSp = wp(spine), pHd = wp(head), pWL = wp(wingL), pWR = wp(wingR), pT1 = wp(tail1);
  parts.push(makePart(new THREE.SphereGeometry(0.24, 18, 16), { scale: [0.98, 1.08, 1.12], pos: [pSp.x, pSp.y + 0.04, pSp.z], boneA: B.Spine, weightA: 0.7, boneB: B.Chest, weightB: 0.3 }));
  parts.push(makePart(new THREE.SphereGeometry(0.18, 18, 16), { scale: [1.02, 0.98, 0.98], pos: [pHd.x, pHd.y + 0.02, pHd.z], boneA: B.Head, weightA: 1 }));
  parts.push(makePart(new THREE.SphereGeometry(0.13, 14, 12), { scale: [0.34, 1.15, 0.85], rot: [0, 0, 0.15], pos: [pWL.x - 0.03, pWL.y - 0.08, pWL.z - 0.02], boneA: B.WingL, weightA: 1 }));
  parts.push(makePart(new THREE.SphereGeometry(0.13, 14, 12), { scale: [0.34, 1.15, 0.85], rot: [0, 0, -0.15], pos: [pWR.x + 0.03, pWR.y - 0.08, pWR.z - 0.02], boneA: B.WingR, weightA: 1 }));
  parts.push(makePart(new THREE.ConeGeometry(0.08, 0.24, 8), { scale: [1.0, 1.0, 0.25], rot: [-Math.PI / 2 + 0.25, 0, 0], pos: [pT1.x, pT1.y, pT1.z - 0.1], boneA: B.Tail1, weightA: 1 }));

  const furGeo = mergeGeometries(parts, false);
  const furMesh = new THREE.SkinnedMesh(furGeo, new THREE.MeshStandardMaterial({ name: 'FurMaterial', color: 0x4ea8de, roughness: 0.72 }));
  furMesh.name = 'BirdPlumage';
  furMesh.add(root);
  furMesh.bind(new THREE.Skeleton(bones));
  scene.add(furMesh);

  const eyeMat = new THREE.MeshStandardMaterial({ name: 'EyeMaterial', color: 0x161b26, roughness: 0.1 });
  const lidMat = new THREE.MeshStandardMaterial({ name: 'EyelidMaterial', color: 0x4ea8de, roughness: 0.72 });
  const beakMat = new THREE.MeshStandardMaterial({ name: 'BeakMaterial', color: 0xff9f1c, roughness: 0.45 });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  for (const [eb, namePrefix] of [[eyeL, 'Left'], [eyeR, 'Right']]) {
    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), eyeMat);
    eyeball.name = `${namePrefix}Eyeball`;
    eb.add(eyeball);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 8), shineMat);
    shine.position.set(0.012, 0.012, 0.028);
    eb.add(shine);
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.039, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.54), lidMat);
    lid.scale.set(1, 0.05, 0.85);
    lid.name = `${namePrefix}Eyelid`;
    eb.add(lid);
  }
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.13, 10), beakMat);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.0, 0.21);
  head.add(beak);

  for (const hb of [hipL, hipR]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8), beakMat);
    leg.position.set(0, -0.09, 0);
    hb.add(leg);
  }

  const baseSpine = [0, 0.38, 0];
  const animations = [
    new THREE.AnimationClip('idle', 1.8, [
      posTrack('Spine', [0, 0.9, 1.8], [baseSpine, [0, 0.395, 0], baseSpine]),
      quatTrack('WingL', [0, 0.9, 1.8], [[0, 0, 0], [0, 0, -0.08], [0, 0, 0]]),
      quatTrack('WingR', [0, 0.9, 1.8], [[0, 0, 0], [0, 0, 0.08], [0, 0, 0]]),
    ]),
    new THREE.AnimationClip('walk', 0.45, [
      posTrack('Spine', [0, 0.225, 0.45], [baseSpine, [0, 0.47, 0], baseSpine]),
      quatTrack('WingL', [0, 0.225, 0.45], [[0, 0, -0.1], [0, 0, -0.45], [0, 0, -0.1]]),
      quatTrack('WingR', [0, 0.225, 0.45], [[0, 0, 0.1], [0, 0, 0.45], [0, 0, 0.1]]),
    ]),
    new THREE.AnimationClip('run', 0.32, [
      posTrack('Spine', [0, 0.16, 0.32], [baseSpine, [0, 0.54, 0], baseSpine]),
      quatTrack('WingL', [0, 0.16, 0.32], [[0, 0, -0.15], [0, 0, -0.85], [0, 0, -0.15]]),
      quatTrack('WingR', [0, 0.16, 0.32], [[0, 0, 0.15], [0, 0, 0.85], [0, 0, 0.15]]),
    ]),
    new THREE.AnimationClip('sleep', 2.4, [
      posTrack('Spine', [0, 1.2, 2.4], [[0, 0.32, 0], [0, 0.335, 0], [0, 0.32, 0]]),
      quatTrack('Head', [0, 2.4], [[0.26, 0.2, 0], [0.26, 0.2, 0]]),
    ]),
    new THREE.AnimationClip('happy', 0.7, [
      posTrack('Spine', [0, 0.175, 0.35, 0.525, 0.7], [baseSpine, [0, 0.56, 0], baseSpine, [0, 0.52, 0], baseSpine]),
      quatTrack('WingL', [0, 0.175, 0.35, 0.525, 0.7], [[0, 0, -0.2], [0, 0, -0.9], [0, 0, -0.2], [0, 0, -0.9], [0, 0, -0.2]]),
      quatTrack('WingR', [0, 0.175, 0.35, 0.525, 0.7], [[0, 0, 0.2], [0, 0, 0.9], [0, 0, 0.2], [0, 0, 0.9], [0, 0, 0.2]]),
    ]),
    new THREE.AnimationClip('alert', 0.5, [
      posTrack('Spine', [0, 0.125, 0.25, 0.375, 0.5], [baseSpine, [0, 0.52, 0], baseSpine, [0, 0.49, 0], baseSpine]),
      quatTrack('WingL', [0, 0.25, 0.5], [[0, 0, -0.2], [0, 0, -0.95], [0, 0, -0.2]]),
      quatTrack('WingR', [0, 0.25, 0.5], [[0, 0, 0.2], [0, 0, 0.95], [0, 0, 0.2]]),
    ]),
  ];
  return { scene, animations };
}

async function exportGLB(builderFn, outPath) {
  const exporter = new GLTFExporter();
  const { scene, animations } = builderFn();
  const arrayBuffer = await exporter.parseAsync(scene, {
    binary: true,
    animations,
  });
  fs.writeFileSync(outPath, Buffer.from(arrayBuffer));
}

async function main() {
  generateIcons();
  generateSounds();

  const modelsDir = path.join(ROOT, 'assets', 'models');
  fs.mkdirSync(modelsDir, { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'assets', 'outfits'), { recursive: true });

  await exportGLB(buildRiggedCat, path.join(modelsDir, 'cat.glb'));
  await exportGLB(buildRiggedDog, path.join(modelsDir, 'dog.glb'));
  await exportGLB(buildRiggedBird, path.join(modelsDir, 'bird.glb'));

  console.log('Built PixelPaw icons, sounds, and rigged .glb models cleanly.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
