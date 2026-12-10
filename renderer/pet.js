/**
 * PixelPaw — 3D Pet Engine (Three.js)
 * Procedural toon-shaded Cat, Dog, and Bird models + optional .glb custom model loader,
 * animation state machine (idle, blink, cursor look-at, sleep, happy, walk, alert),
 * particle bursts, raycast hit-testing, and 30 FPS capped render loop.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const TARGET_FPS = 30;
const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
const SLEEP_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes of inactivity

// Reusable math objects (zero GC churn inside render loop)
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

function detectSoftwareWebGL() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createToonGradientMap() {
  const colors = new Uint8Array([105, 195, 255]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(20, 16, 28, 0.45)');
  grad.addColorStop(0.55, 'rgba(20, 16, 28, 0.16)');
  grad.addColorStop(1, 'rgba(20, 16, 28, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpriteTexture(kind) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  if (kind === 'heart') {
    ctx.fillStyle = '#ff6b8b';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const x = 32;
    const y = 26;
    ctx.moveTo(x, y + 18);
    ctx.bezierCurveTo(x - 24, y + 2, x - 22, y - 16, x, y - 6);
    ctx.bezierCurveTo(x + 22, y - 16, x + 24, y + 2, x, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'zzz') {
    ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeText('Z', 32, 34);
    ctx.fillStyle = '#7c8cff';
    ctx.fillText('Z', 32, 34);
  } else if (kind === 'alert') {
    ctx.fillStyle = '#ffb703';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(32, 32, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 32, 33);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeObjectTree(root) {
  if (!root) return;
  root.traverse((node) => {
    if (node.geometry) node.geometry.dispose();
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Procedural Pet Builders (Composite 3D Groups with Bottom-Center Pivot)
// ---------------------------------------------------------------------------
function makeEyePair(toonMatDark, toonMatLid, xOffset, y, z) {
  const group = new THREE.Group();
  const eyeGeo = new THREE.SphereGeometry(0.068, 14, 12);
  const shineGeo = new THREE.SphereGeometry(0.022, 8, 8);
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lidGeo = new THREE.SphereGeometry(0.074, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);

  const makeOne = (side) => {
    const eyeRoot = new THREE.Group();
    eyeRoot.position.set(side * xOffset, y, z);

    const eyeball = new THREE.Mesh(eyeGeo, toonMatDark);
    eyeball.scale.set(0.92, 1.08, 0.72);
    eyeRoot.add(eyeball);

    const shine = new THREE.Mesh(shineGeo, shineMat);
    shine.position.set(0.02, 0.024, 0.044);
    eyeRoot.add(shine);

    const lid = new THREE.Mesh(lidGeo, toonMatLid);
    lid.scale.set(1.0, 0.05, 0.85);
    lid.position.set(0, 0.015, 0.005);
    eyeRoot.add(lid);

    return { eyeRoot, lid };
  };

  const left = makeOne(-1);
  const right = makeOne(1);
  group.add(left.eyeRoot, right.eyeRoot);

  return { group, eyelids: [left.lid, right.lid] };
}

function buildCatPet(gradientMap) {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const furPrimary = new THREE.MeshToonMaterial({ color: 0xf7b267, gradientMap });
  const furCream = new THREE.MeshToonMaterial({ color: 0xfff3e2, gradientMap });
  const pinkMat = new THREE.MeshToonMaterial({ color: 0xff8fa3, gradientMap });
  const darkMat = new THREE.MeshToonMaterial({ color: 0x2b2220, gradientMap });
  const collarMat = new THREE.MeshToonMaterial({ color: 0xe63946, gradientMap });
  const goldMat = new THREE.MeshToonMaterial({ color: 0xffd166, gradientMap });

  // Torso
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 16), furPrimary);
  torso.scale.set(0.95, 1.06, 1.08);
  torso.position.set(0, 0.44, 0);
  bodyPivot.add(torso);

  // Cream chest bib
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), furCream);
  chest.scale.set(0.9, 1.05, 0.75);
  chest.position.set(0, 0.43, 0.24);
  bodyPivot.add(chest);

  // 4 Articulated Legs & Cream Paws
  const legGeo = new THREE.CapsuleGeometry(0.105, 0.16, 6, 12);
  const pawGeo = new THREE.SphereGeometry(0.11, 12, 10);
  const legSpecs = [
    [-0.2, 0.24, 0.22],
    [0.2, 0.24, 0.22],
    [-0.22, 0.24, -0.22],
    [0.22, 0.24, -0.22],
  ];
  const legs = legSpecs.map(([x, y, z]) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(x, y, z);
    const leg = new THREE.Mesh(legGeo, furPrimary);
    leg.position.set(0, -0.1, 0);
    const paw = new THREE.Mesh(pawGeo, furCream);
    paw.scale.set(1, 0.72, 1.15);
    paw.position.set(0, -0.18, 0.03);
    legPivot.add(leg, paw);
    bodyPivot.add(legPivot);
    return legPivot;
  });

  // Collar + Gold Bell
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.042, 10, 24), collarMat);
  collar.rotation.x = Math.PI / 2 + 0.15;
  collar.position.set(0, 0.74, 0.08);
  bodyPivot.add(collar);

  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), goldMat);
  bell.position.set(0, 0.67, 0.36);
  bodyPivot.add(bell);

  // Head Group (pivoted at neck for cursor look-at)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.86, 0.08);
  bodyPivot.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.39, 22, 18), furPrimary);
  head.scale.set(1.08, 0.96, 0.96);
  head.position.set(0, 0.18, 0);
  headPivot.add(head);

  // Cheeks / Muzzle
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), furCream);
  muzzle.scale.set(1.28, 0.86, 0.85);
  muzzle.position.set(0, 0.1, 0.32);
  headPivot.add(muzzle);

  // Pink Nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 10), pinkMat);
  nose.scale.set(1.2, 0.85, 0.9);
  nose.position.set(0, 0.145, 0.44);
  headPivot.add(nose);

  // Cheek Blush
  const blushGeo = new THREE.SphereGeometry(0.06, 10, 8);
  for (const side of [-1, 1]) {
    const blush = new THREE.Mesh(blushGeo, pinkMat);
    blush.scale.set(1.2, 0.65, 0.5);
    blush.position.set(side * 0.23, 0.11, 0.31);
    headPivot.add(blush);
  }

  // Ears
  const earGeo = new THREE.ConeGeometry(0.14, 0.28, 4);
  const innerEarGeo = new THREE.ConeGeometry(0.085, 0.18, 4);
  const ears = [-1, 1].map((side) => {
    const earPivot = new THREE.Group();
    earPivot.position.set(side * 0.24, 0.48, 0.02);
    earPivot.rotation.z = -side * 0.32;
    earPivot.rotation.y = side * 0.2;

    const outer = new THREE.Mesh(earGeo, furPrimary);
    outer.scale.set(1, 1, 0.55);
    outer.rotation.y = Math.PI / 4;
    const inner = new THREE.Mesh(innerEarGeo, pinkMat);
    inner.scale.set(1, 1, 0.45);
    inner.rotation.y = Math.PI / 4;
    inner.position.set(0, -0.02, 0.045);

    earPivot.add(outer, inner);
    headPivot.add(earPivot);
    return earPivot;
  });

  // Whiskers
  const whiskerGeo = new THREE.CylinderGeometry(0.008, 0.006, 0.24, 6);
  for (const side of [-1, 1]) {
    for (const pitch of [-0.14, 0.08]) {
      const w = new THREE.Mesh(whiskerGeo, darkMat);
      w.rotation.z = Math.PI / 2 + side * pitch;
      w.position.set(side * 0.26, 0.12 + pitch * 0.12, 0.34);
      headPivot.add(w);
    }
  }

  // Eyes + Eyelids
  const { group: eyesGroup, eyelids } = makeEyePair(darkMat, furPrimary, 0.16, 0.22, 0.34);
  headPivot.add(eyesGroup);

  // Articulated Curved Tail
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.36, -0.36);
  bodyPivot.add(tailPivot);

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.16, -0.22),
    new THREE.Vector3(0, 0.45, -0.26),
    new THREE.Vector3(0, 0.62, -0.14),
  ]);
  const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 16, 0.072, 10, false), furPrimary);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), furCream);
  tailTip.position.set(0, 0.62, -0.14);
  tailPivot.add(tailMesh, tailTip);

  return {
    type: 'cat',
    root,
    bodyPivot,
    headPivot,
    eyelids,
    legs,
    ears,
    tailPivot,
    wings: [],
  };
}

function buildDogPet(gradientMap) {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const furGold = new THREE.MeshToonMaterial({ color: 0xf4a261, gradientMap });
  const furCream = new THREE.MeshToonMaterial({ color: 0xfff1d6, gradientMap });
  const earBrown = new THREE.MeshToonMaterial({ color: 0x9c522b, gradientMap });
  const darkMat = new THREE.MeshToonMaterial({ color: 0x231b18, gradientMap });
  const tongueMat = new THREE.MeshToonMaterial({ color: 0xff758f, gradientMap });
  const collarMat = new THREE.MeshToonMaterial({ color: 0x2a9d8f, gradientMap });
  const tagMat = new THREE.MeshToonMaterial({ color: 0xffd166, gradientMap });

  // Torso
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.43, 20, 16), furGold);
  torso.scale.set(0.96, 1.02, 1.14);
  torso.position.set(0, 0.44, 0);
  bodyPivot.add(torso);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.29, 16, 14), furCream);
  belly.scale.set(0.88, 1.0, 0.8);
  belly.position.set(0, 0.41, 0.25);
  bodyPivot.add(belly);

  // 4 Legs
  const legGeo = new THREE.CapsuleGeometry(0.11, 0.16, 6, 12);
  const pawGeo = new THREE.SphereGeometry(0.115, 12, 10);
  const legSpecs = [
    [-0.21, 0.24, 0.24],
    [0.21, 0.24, 0.24],
    [-0.22, 0.24, -0.23],
    [0.22, 0.24, -0.23],
  ];
  const legs = legSpecs.map(([x, y, z]) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(x, y, z);
    const leg = new THREE.Mesh(legGeo, furGold);
    leg.position.set(0, -0.1, 0);
    const paw = new THREE.Mesh(pawGeo, furCream);
    paw.scale.set(1, 0.72, 1.18);
    paw.position.set(0, -0.18, 0.03);
    legPivot.add(leg, paw);
    bodyPivot.add(legPivot);
    return legPivot;
  });

  // Collar + Bone Tag
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.048, 10, 24), collarMat);
  collar.rotation.x = Math.PI / 2 + 0.14;
  collar.position.set(0, 0.72, 0.09);
  bodyPivot.add(collar);

  const tag = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 12), tagMat);
  tag.rotation.x = Math.PI / 2;
  tag.position.set(0, 0.64, 0.37);
  bodyPivot.add(tag);

  // Head Group
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.84, 0.1);
  bodyPivot.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 22, 18), furGold);
  head.scale.set(1.02, 0.98, 1.0);
  head.position.set(0, 0.19, 0);
  headPivot.add(head);

  // Snout
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 14), furCream);
  snout.scale.set(1.12, 0.85, 1.05);
  snout.position.set(0, 0.11, 0.33);
  headPivot.add(snout);

  // Big puppy nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), darkMat);
  nose.scale.set(1.25, 0.85, 0.95);
  nose.position.set(0, 0.17, 0.49);
  headPivot.add(nose);

  // Happy tongue
  const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.06, 6, 8), tongueMat);
  tongue.scale.set(1.1, 1.0, 0.5);
  tongue.position.set(0, 0.02, 0.43);
  tongue.rotation.x = 0.35;
  headPivot.add(tongue);

  // Floppy Ears
  const earGeo = new THREE.CapsuleGeometry(0.11, 0.24, 6, 12);
  const ears = [-1, 1].map((side) => {
    const earPivot = new THREE.Group();
    earPivot.position.set(side * 0.35, 0.34, 0.02);
    earPivot.rotation.z = side * 0.26;
    const earMesh = new THREE.Mesh(earGeo, earBrown);
    earMesh.scale.set(0.85, 1.0, 0.52);
    earMesh.position.set(side * 0.04, -0.17, 0);
    earPivot.add(earMesh);
    headPivot.add(earPivot);
    return earPivot;
  });

  // Eyes + Eyelids
  const { group: eyesGroup, eyelids } = makeEyePair(darkMat, furGold, 0.16, 0.25, 0.34);
  headPivot.add(eyesGroup);

  // Upbeat Wagging Tail
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.42, -0.38);
  bodyPivot.add(tailPivot);

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.18, -0.16),
    new THREE.Vector3(0, 0.38, -0.12),
  ]);
  const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 12, 0.075, 10, false), furGold);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), furCream);
  tailTip.position.set(0, 0.38, -0.12);
  tailPivot.add(tailMesh, tailTip);

  return {
    type: 'dog',
    root,
    bodyPivot,
    headPivot,
    eyelids,
    legs,
    ears,
    tailPivot,
    wings: [],
  };
}

function buildBirdPet(gradientMap) {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const plumBlue = new THREE.MeshToonMaterial({ color: 0x4ea8de, gradientMap });
  const plumDeep = new THREE.MeshToonMaterial({ color: 0x2b6cb0, gradientMap });
  const bellyCream = new THREE.MeshToonMaterial({ color: 0xfff4d6, gradientMap });
  const beakOrange = new THREE.MeshToonMaterial({ color: 0xff9f1c, gradientMap });
  const blushPink = new THREE.MeshToonMaterial({ color: 0xff8fa3, gradientMap });
  const darkMat = new THREE.MeshToonMaterial({ color: 0x1e2430, gradientMap });

  // Plump Body
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.45, 22, 18), plumBlue);
  torso.scale.set(0.98, 1.05, 1.08);
  torso.position.set(0, 0.56, 0);
  bodyPivot.add(torso);

  const breast = new THREE.Mesh(new THREE.SphereGeometry(0.35, 18, 16), bellyCream);
  breast.scale.set(0.92, 0.96, 0.8);
  breast.position.set(0, 0.5, 0.19);
  bodyPivot.add(breast);

  // Cute Feet
  const legGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8);
  const toeGeo = new THREE.CapsuleGeometry(0.026, 0.09, 4, 8);
  const legs = [-1, 1].map((side) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.16, 0.18, 0.04);
    const leg = new THREE.Mesh(legGeo, beakOrange);
    leg.position.set(0, -0.07, 0);
    legPivot.add(leg);
    for (const angle of [-0.35, 0, 0.35]) {
      const toe = new THREE.Mesh(toeGeo, beakOrange);
      toe.rotation.x = Math.PI / 2;
      toe.rotation.z = angle;
      toe.position.set(Math.sin(angle) * 0.04, -0.155, 0.06);
      legPivot.add(toe);
    }
    bodyPivot.add(legPivot);
    return legPivot;
  });

  // Head Group
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.92, 0.06);
  bodyPivot.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 18), plumBlue);
  head.scale.set(1.04, 0.98, 0.98);
  head.position.set(0, 0.14, 0);
  headPivot.add(head);

  // Feather Crest Tuft
  const crestGeo = new THREE.ConeGeometry(0.065, 0.2, 8);
  for (let i = 0; i < 3; i++) {
    const tuft = new THREE.Mesh(crestGeo, plumDeep);
    tuft.position.set((i - 1) * 0.06, 0.48 - i * 0.02, -0.04 * i);
    tuft.rotation.x = -0.25 - i * 0.12;
    tuft.rotation.z = (i - 1) * -0.18;
    headPivot.add(tuft);
  }

  // Upper & Lower Beak
  const upperBeak = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.19, 10), beakOrange);
  upperBeak.rotation.x = Math.PI / 2;
  upperBeak.scale.set(1.1, 1.0, 0.72);
  upperBeak.position.set(0, 0.12, 0.38);
  headPivot.add(upperBeak);

  const lowerBeak = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.13, 10), beakOrange);
  lowerBeak.rotation.x = Math.PI / 2 + 0.16;
  lowerBeak.scale.set(1.0, 1.0, 0.6);
  lowerBeak.position.set(0, 0.075, 0.35);
  headPivot.add(lowerBeak);

  // Cheek Blush
  for (const side of [-1, 1]) {
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), blushPink);
    blush.scale.set(1.15, 0.7, 0.5);
    blush.position.set(side * 0.22, 0.08, 0.26);
    headPivot.add(blush);
  }

  // Eyes + Eyelids
  const { group: eyesGroup, eyelids } = makeEyePair(darkMat, plumBlue, 0.17, 0.19, 0.28);
  headPivot.add(eyesGroup);

  // Articulated Wings
  const wingGeo = new THREE.SphereGeometry(0.24, 14, 12);
  const wings = [-1, 1].map((side) => {
    const wingPivot = new THREE.Group();
    wingPivot.position.set(side * 0.39, 0.66, 0.02);
    const wing = new THREE.Mesh(wingGeo, plumDeep);
    wing.scale.set(0.36, 1.12, 0.85);
    wing.position.set(side * 0.06, -0.12, -0.04);
    wing.rotation.z = side * 0.18;
    wingPivot.add(wing);
    bodyPivot.add(wingPivot);
    return wingPivot;
  });

  // Tail Fan
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.42, -0.42);
  bodyPivot.add(tailPivot);
  const featherGeo = new THREE.ConeGeometry(0.09, 0.34, 8);
  for (const angle of [-0.26, 0, 0.26]) {
    const feather = new THREE.Mesh(featherGeo, plumDeep);
    feather.scale.set(0.9, 1, 0.3);
    feather.rotation.x = -Math.PI / 2 + 0.28;
    feather.rotation.z = angle;
    feather.position.set(Math.sin(angle) * 0.08, 0.04, -0.14);
    tailPivot.add(feather);
  }

  return {
    type: 'bird',
    root,
    bodyPivot,
    headPivot,
    eyelids,
    legs,
    ears: [],
    tailPivot,
    wings,
  };
}

// ---------------------------------------------------------------------------
// Main PetSceneController
// ---------------------------------------------------------------------------
export class PetScene {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.onPetClick = callbacks.onPetClick || (() => {});
    this.onPetDoubleClick = callbacks.onPetDoubleClick || (() => {});
    this.onPetRightClick = callbacks.onPetRightClick || (() => {});
    this.onHoverChange = callbacks.onHoverChange || (() => {});
    this.onDragStart = callbacks.onDragStart || (() => {});
    this.onDragMove = callbacks.onDragMove || (() => {});
    this.onDragEnd = callbacks.onDragEnd || (() => {});
    this.onWalkStep = callbacks.onWalkStep || (() => {});
    this.onSleepChange = callbacks.onSleepChange || (() => {});
    this.onStatusNote = callbacks.onStatusNote || (() => {});

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 30);
    this.camera.position.set(0, 0.85, 3.35);
    this.camera.lookAt(0, 0.62, 0);

    this.gradientMap = createToonGradientMap();
    this.gltfLoader = new GLTFLoader();
    this.envReady = false;

    this.setupLights();
    this.setupShadowDisc();
    this.setupParticles();

    // Interaction & state machine
    this.petScale = 1.0;
    this.petRig = null;
    this.customPets = [];
    this.state = 'idle';
    this.stateStartedAt = performance.now();
    this.lastInteractionAt = performance.now();
    this.nextWalkAt = performance.now() + 20000;
    this.walkTargetX = 0;
    this.walkOriginX = 0;
    this.walkDuration = 3500;
    this.alertTimeoutAt = 0;

    // Blinking
    this.nextBlinkAt = performance.now() + 2200;
    this.blinkPhase = 0;

    // Cursor look-at
    this.pointerLookX = 0;
    this.pointerLookY = 0;
    this.isHoveringPet = false;
    this.isPointerDown = false;
    this.dragMoved = false;
    this.lastScreenX = 0;
    this.lastScreenY = 0;
    this.lastClickAt = 0;

    // Loop pacing
    this.paused = false;
    this.rafId = 0;
    this.lastFrameTime = 0;
    this.lastParticleTime = 0;
    this.lastAlertBurst = 0;

    this.resize();
    this.bindEvents();
    this.loadCustomPetsConfig();
    this.setPetType('cat');
    this.startLoop();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x9ca3af, 0.9);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff4e0, 1.35);
    key.position.set(2.4, 3.6, 2.8);
    this.scene.add(key);

    // Gentle rim light to separate the pet cleanly on light or dark wallpapers
    this.rimLight = new THREE.DirectionalLight(0xffe4f2, 1.05);
    this.rimLight.position.set(-2.4, 2.8, -3.0);
    this.scene.add(this.rimLight);
  }

  setupShadowDisc() {
    const tex = createContactShadowTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    this.shadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.72), mat);
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.set(0, 0.01, 0);
    this.scene.add(this.shadowDisc);
  }

  setupParticles() {
    this.particles = [];
    this.particleTextures = {
      heart: createSpriteTexture('heart'),
      zzz: createSpriteTexture('zzz'),
      alert: createSpriteTexture('alert'),
    };
  }

  spawnParticle(kind, offsetX = 0, offsetY = 1.15) {
    if (this.particles.length >= 16) return;
    const mat = new THREE.SpriteMaterial({
      map: this.particleTextures[kind],
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    const petX = this.petRig ? this.petRig.root.position.x : 0;
    sprite.position.set(
      petX + offsetX + (Math.random() - 0.5) * 0.35,
      offsetY + (Math.random() - 0.5) * 0.1,
      0.25
    );
    const baseScale = kind === 'zzz' ? 0.22 : 0.26;
    sprite.scale.set(baseScale, baseScale, 1);
    this.scene.add(sprite);

    this.particles.push({
      sprite,
      kind,
      bornAt: performance.now(),
      life: kind === 'zzz' ? 1900 : 1200,
      vx: (Math.random() - 0.5) * (kind === 'zzz' ? 0.16 : 0.45),
      vy: kind === 'zzz' ? 0.42 : 0.78 + Math.random() * 0.25,
      baseScale,
    });
  }

  updateParticles(now, dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      const age = now - p.bornAt;
      if (age >= p.life) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const progress = age / p.life;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      if (p.kind === 'zzz') {
        p.sprite.position.x += Math.sin(age * 0.006) * 0.004;
      }
      p.sprite.material.opacity = 1 - Math.pow(progress, 1.5);
      const s = p.baseScale * (1 + progress * 0.35);
      p.sprite.scale.set(s, s, 1);
    }
  }

  async loadCustomPetsConfig() {
    try {
      const res = await fetch('../assets/models/pets.config.json');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.customPets)) {
        this.customPets = data.customPets;
      }
    } catch {
      // Optional config
    }
  }

  ensureRoomEnvironment() {
    if (this.envReady) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.envReady = true;
  }

  async setPetType(petType) {
    const id = String(petType || 'cat').toLowerCase();
    if (this.petRig) {
      this.scene.remove(this.petRig.root);
      disposeObjectTree(this.petRig.root);
      this.petRig = null;
    }

    const custom = this.customPets.find((p) => p.id === id);
    if (custom && custom.glb) {
      try {
        await this.loadCustomGlb(custom);
        return;
      } catch (err) {
        this.onStatusNote(`Could not load ${custom.glb}: ${err.message}. Falling back to Cat.`);
      }
    }

    if (id === 'dog') {
      this.petRig = buildDogPet(this.gradientMap);
    } else if (id === 'bird') {
      this.petRig = buildBirdPet(this.gradientMap);
    } else {
      this.petRig = buildCatPet(this.gradientMap);
    }

    this.petRig.root.scale.setScalar(this.petScale);
    this.scene.add(this.petRig.root);
  }

  loadCustomGlb(custom) {
    this.ensureRoomEnvironment();
    const url = `../assets/models/${custom.glb}`;
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const normScale = (1.15 / maxDim) * (custom.scale || 1);
          model.scale.setScalar(normScale);
          model.position.set(-center.x * normScale, -box.min.y * normScale + (custom.yOffset || 0), -center.z * normScale);

          const root = new THREE.Group();
          const bodyPivot = new THREE.Group();
          bodyPivot.add(model);
          root.add(bodyPivot);
          root.scale.setScalar(this.petScale);
          this.scene.add(root);

          let mixer = null;
          const actions = {};
          if (gltf.animations && gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(model);
            for (const clip of gltf.animations) {
              const lower = clip.name.toLowerCase();
              const act = mixer.clipAction(clip);
              if (lower.includes('idle')) actions.idle = act;
              else if (lower.includes('walk') || lower.includes('run')) actions.walk = act;
              else if (lower.includes('happy') || lower.includes('jump')) actions.happy = act;
              else if (lower.includes('sleep')) actions.sleep = act;
              else if (lower.includes('alert')) actions.alert = act;
            }
            const initial = actions.idle || mixer.clipAction(gltf.animations[0]);
            initial.play();
          }

          this.petRig = {
            type: custom.id,
            root,
            bodyPivot,
            headPivot: null,
            eyelids: [],
            legs: [],
            ears: [],
            tailPivot: null,
            wings: [],
            mixer,
            actions,
          };
          resolve();
        },
        undefined,
        reject
      );
    });
  }

  setScale(scale) {
    this.petScale = Math.max(0.7, Math.min(1.4, Number(scale) || 1.0));
    if (this.petRig) {
      this.petRig.root.scale.setScalar(this.petScale);
    }
    this.shadowDisc.scale.setScalar(this.petScale);
  }

  setPaused(isPaused) {
    const next = Boolean(isPaused);
    if (this.paused === next) return;
    this.paused = next;
    if (this.paused) {
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else {
      this.lastFrameTime = performance.now();
      this.startLoop();
    }
  }

  wakeUp() {
    this.lastInteractionAt = performance.now();
    if (this.state === 'sleep') {
      this.transitionTo('idle');
      this.onSleepChange(false);
    }
  }

  triggerHappy() {
    this.wakeUp();
    this.transitionTo('happy');
    for (let i = 0; i < 5; i++) {
      setTimeout(() => this.spawnParticle('heart', (Math.random() - 0.5) * 0.4, 1.05), i * 85);
    }
  }

  triggerAlert(durationMs = 4500) {
    this.wakeUp();
    this.alertTimeoutAt = performance.now() + durationMs;
    this.transitionTo('alert');
    this.spawnParticle('alert', 0, 1.35);
  }

  triggerSleep() {
    this.transitionTo('sleep');
    this.onSleepChange(true);
  }

  transitionTo(nextState) {
    const prev = this.state;
    this.state = nextState;
    this.stateStartedAt = performance.now();

    if (prev === 'sleep' && nextState !== 'sleep') {
      this.onSleepChange(false);
    }

    if (this.petRig?.mixer && this.petRig.actions) {
      const act = this.petRig.actions[nextState] || this.petRig.actions.idle;
      if (act) {
        Object.values(this.petRig.actions).forEach((a) => {
          if (a !== act) a.fadeOut(0.2);
        });
        act.reset().fadeIn(0.2).play();
      }
    }
  }

  hitTest(clientX, clientY) {
    if (!this.petRig) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, this.camera);
    const hits = _raycaster.intersectObject(this.petRig.root, true);
    return hits.length > 0;
  }

  bindEvents() {
    const onPointerMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointerLookX = THREE.MathUtils.clamp(((e.clientX - rect.left) / (rect.width || 1)) * 2 - 1, -1, 1);
      this.pointerLookY = THREE.MathUtils.clamp(((e.clientY - rect.top) / (rect.height || 1)) * 2 - 1, -1, 1);

      if (this.isPointerDown) {
        const dx = e.screenX - this.lastScreenX;
        const dy = e.screenY - this.lastScreenY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          this.dragMoved = true;
        }
        if (this.dragMoved) {
          this.onDragMove(dx, dy);
        }
        this.lastScreenX = e.screenX;
        this.lastScreenY = e.screenY;
        return;
      }

      const overPet = this.hitTest(e.clientX, e.clientY);
      if (overPet !== this.isHoveringPet) {
        this.isHoveringPet = overPet;
        this.canvas.style.cursor = overPet ? 'grab' : 'default';
        this.onHoverChange(overPet);
      }
    };

    const onPointerDown = (e) => {
      if (e.button === 2) {
        if (this.hitTest(e.clientX, e.clientY)) {
          this.wakeUp();
          this.onPetRightClick(e.clientX, e.clientY);
        }
        return;
      }
      if (e.button !== 0) return;
      if (!this.hitTest(e.clientX, e.clientY)) return;

      this.isPointerDown = true;
      this.dragMoved = false;
      this.lastScreenX = e.screenX;
      this.lastScreenY = e.screenY;
      this.canvas.style.cursor = 'grabbing';
      this.canvas.setPointerCapture?.(e.pointerId);
      this.onDragStart();
    };

    const onPointerUp = (e) => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      this.canvas.style.cursor = this.isHoveringPet ? 'grab' : 'default';
      this.onDragEnd();

      if (!this.dragMoved) {
        const now = performance.now();
        if (now - this.lastClickAt < 320) {
          this.lastClickAt = 0;
          this.wakeUp();
          this.onPetDoubleClick();
        } else {
          this.lastClickAt = now;
          this.triggerHappy();
          this.onPetClick();
        }
      }
    };

    this.canvas.addEventListener('pointermove', onPointerMove);
    this.canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.hitTest(e.clientX, e.clientY)) {
        e.preventDefault();
      }
    });

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.setPaused(document.hidden);
    });
  }

  resize() {
    const w = this.canvas.clientWidth || 300;
    const h = this.canvas.clientHeight || 350;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  startLoop() {
    const tick = (now) => {
      if (this.paused) return;
      this.rafId = requestAnimationFrame(tick);

      const elapsed = now - this.lastFrameTime;
      if (elapsed < FRAME_INTERVAL_MS) return;

      const dt = Math.min((elapsed || FRAME_INTERVAL_MS) / 1000, 0.1);
      this.lastFrameTime = now - (elapsed % FRAME_INTERVAL_MS);

      this.update(now, dt);
      this.renderer.render(this.scene, this.camera);
    };

    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(tick);
  }

  update(now, dt) {
    if (!this.petRig) return;

    const rig = this.petRig;
    const t = now * 0.001;
    const stateElapsed = now - this.stateStartedAt;

    // 1. State Machine Transitions
    if (this.state === 'idle') {
      if (now - this.lastInteractionAt >= SLEEP_TIMEOUT_MS) {
        this.triggerSleep();
      } else if (now >= this.nextWalkAt && !this.isPointerDown && !this.isHoveringPet) {
        this.walkOriginX = rig.root.position.x;
        const dir = rig.root.position.x > 0.12 ? -1 : rig.root.position.x < -0.12 ? 1 : Math.random() > 0.5 ? 1 : -1;
        this.walkTargetX = THREE.MathUtils.clamp(this.walkOriginX + dir * (0.28 + Math.random() * 0.16), -0.4, 0.4);
        this.walkDuration = 2800;
        this.transitionTo('walk');
      }
    } else if (this.state === 'happy' && stateElapsed > 1250) {
      this.transitionTo('idle');
    } else if (this.state === 'walk' && stateElapsed >= this.walkDuration) {
      this.nextWalkAt = now + 22000 + Math.random() * 14000;
      this.transitionTo('idle');
    } else if (this.state === 'alert' && now >= this.alertTimeoutAt) {
      this.transitionTo('idle');
    }

    // 2. Custom GLB Mixer
    if (rig.mixer) {
      rig.mixer.update(dt);
    }

    // 3. Procedural Kinematics
    const body = rig.bodyPivot;
    const head = rig.headPivot;

    // Reset additive offsets smoothly
    let targetBodyY = 0;
    let targetBodyRotZ = 0;
    let targetBodyRotY = 0;
    let breathAmp = 0.025;
    let breathSpeed = 2.6;

    if (this.state === 'sleep') {
      targetBodyY = -0.08;
      breathAmp = 0.038;
      breathSpeed = 1.4;
      if (now - this.lastParticleTime > 1250) {
        this.lastParticleTime = now;
        this.spawnParticle('zzz', 0.18, 1.05);
      }
    } else if (this.state === 'happy') {
      const p = stateElapsed / 1250;
      const bounce = Math.abs(Math.sin(p * Math.PI * 3)) * 0.32 * (1 - p * 0.4);
      targetBodyY = bounce;
      targetBodyRotZ = Math.sin(p * Math.PI * 4) * 0.1;
      breathAmp = 0.05;
      breathSpeed = 8.0;
    } else if (this.state === 'alert') {
      const hop = Math.abs(Math.sin(t * 10)) * 0.18;
      targetBodyY = hop;
      targetBodyRotZ = Math.sin(t * 28) * 0.14;
      this.rimLight.intensity = 1.6 + Math.sin(t * 14) * 0.6;
      if (now - this.lastAlertBurst > 950) {
        this.lastAlertBurst = now;
        this.spawnParticle('alert', 0, 1.32);
      }
    } else if (this.state === 'walk') {
      const p = Math.min(1, stateElapsed / this.walkDuration);
      const smoothP = p * p * (3 - 2 * p);
      const prevX = rig.root.position.x;
      rig.root.position.x = THREE.MathUtils.lerp(this.walkOriginX, this.walkTargetX, smoothP);
      const stepDx = rig.root.position.x - prevX;
      if (Math.abs(stepDx) > 0.0001) {
        this.onWalkStep(stepDx * 45);
      }
      const dirSign = Math.sign(this.walkTargetX - this.walkOriginX) || 1;
      targetBodyRotY = dirSign * 0.35;
      targetBodyY = Math.abs(Math.sin(t * 12)) * 0.08;
    }

    if (this.state !== 'alert') {
      this.rimLight.intensity = THREE.MathUtils.damp(this.rimLight.intensity, 1.05, 8, dt);
    }

    body.position.y = THREE.MathUtils.damp(body.position.y, targetBodyY, 12, dt);
    body.rotation.z = THREE.MathUtils.damp(body.rotation.z, targetBodyRotZ, 12, dt);
    body.rotation.y = THREE.MathUtils.damp(body.rotation.y, targetBodyRotY, 8, dt);

    const breath = 1 + Math.sin(t * breathSpeed) * breathAmp;
    body.scale.set(1 + (1 - breath) * 0.45, breath, 1 + (1 - breath) * 0.45);

    this.shadowDisc.position.x = rig.root.position.x;
    this.shadowDisc.material.opacity = THREE.MathUtils.clamp(0.55 - body.position.y * 0.7, 0.2, 0.55);

    // Head look-at & sleep droop
    if (head) {
      const targetYaw = this.state === 'sleep' ? 0.12 : this.pointerLookX * 0.32;
      const targetPitch = this.state === 'sleep' ? 0.32 : -this.pointerLookY * 0.2;
      head.rotation.y = THREE.MathUtils.damp(head.rotation.y, targetYaw, 8, dt);
      head.rotation.x = THREE.MathUtils.damp(head.rotation.x, targetPitch, 8, dt);
    }

    // Eyelids (blink & sleep)
    if (rig.eyelids.length > 0) {
      let lidTarget = 0.05;
      if (this.state === 'sleep') {
        lidTarget = 1.02;
      } else {
        if (now >= this.nextBlinkAt) {
          this.blinkPhase = 1;
          this.nextBlinkAt = now + 2400 + Math.random() * 2800;
        }
        if (this.blinkPhase > 0) {
          this.blinkPhase = Math.max(0, this.blinkPhase - dt * 6.5);
          lidTarget = this.blinkPhase > 0.5 ? 1.02 : 0.05;
        }
      }
      for (const lid of rig.eyelids) {
        lid.scale.y = THREE.MathUtils.damp(lid.scale.y, lidTarget, 24, dt);
      }
    }

    // Legs walk/hop cycle
    if (rig.legs.length > 0) {
      rig.legs.forEach((leg, idx) => {
        const targetRot =
          this.state === 'walk'
            ? Math.sin(t * 14 + idx * Math.PI * 0.5) * 0.42
            : this.state === 'happy'
            ? -0.18
            : 0;
        leg.rotation.x = THREE.MathUtils.damp(leg.rotation.x, targetRot, 14, dt);
      });
    }

    // Ears twitch / bounce
    if (rig.ears.length > 0) {
      rig.ears.forEach((ear, idx) => {
        const side = idx === 0 ? -1 : 1;
        const baseZ = rig.type === 'dog' ? side * 0.26 : -side * 0.32;
        const twitch =
          this.state === 'happy' || this.state === 'alert'
            ? Math.sin(t * 14 + idx) * 0.16
            : Math.sin(t * 2.1 + idx * 2.5) * 0.04;
        ear.rotation.z = THREE.MathUtils.damp(ear.rotation.z, baseZ + twitch, 10, dt);
      });
    }

    // Tail wag
    if (rig.tailPivot) {
      const wagSpeed = this.state === 'happy' ? 14 : this.state === 'dog' ? 7 : 2.8;
      const wagAmp = this.state === 'sleep' ? 0.05 : this.state === 'happy' ? 0.48 : 0.24;
      rig.tailPivot.rotation.y = Math.sin(t * wagSpeed) * wagAmp;
    }

    // Bird wings flap
    if (rig.wings.length > 0) {
      rig.wings.forEach((wing, idx) => {
        const side = idx === 0 ? -1 : 1;
        let flap = Math.sin(t * 2.4) * 0.06;
        if (this.state === 'happy' || this.state === 'alert') {
          flap = 0.45 + Math.sin(t * 18) * 0.42;
        } else if (this.state === 'walk') {
          flap = 0.22 + Math.sin(t * 12) * 0.22;
        } else if (this.state === 'sleep') {
          flap = 0;
        }
        wing.rotation.z = THREE.MathUtils.damp(wing.rotation.z, side * flap, 14, dt);
      });
    }

    this.updateParticles(now, dt);
  }
}
