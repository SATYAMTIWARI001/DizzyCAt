/**
 * PixelPaw — Guaranteed Procedural Low-Poly 3D Pet Builder
 * Builds an articulated, multi-part 3D cat (plus dog & bird variants) purely from
 * Three.js primitives and hierarchical Group joints. Zero external files, zero
 * SkinnedMesh/custom-shader driver risks — always renders immediately on frame 1.
 */

import * as THREE from 'three';

function makeJoint(name, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  g.userData.isProceduralJoint = true;
  return g;
}

function addMesh(parent, geo, mat, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], name = '' } = {}) {
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  parent.add(mesh);
  return mesh;
}

export function buildProceduralCat() {
  const group = new THREE.Group();
  group.name = 'ProceduralCatRoot';

  const furMat = new THREE.MeshStandardMaterial({
    name: 'FurMaterial',
    color: 0xf4a259,
    roughness: 0.78,
    metalness: 0.02,
    flatShading: true,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    name: 'StripeMaterial',
    color: 0xc46322,
    roughness: 0.8,
    metalness: 0.02,
    flatShading: true,
  });
  const patchBMat = new THREE.MeshStandardMaterial({
    name: 'PatchBMaterial',
    color: 0xf4a259,
    roughness: 0.8,
    metalness: 0.02,
    flatShading: true,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    name: 'BellyMaterial',
    color: 0xfff3e3,
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    name: 'EyeMaterial',
    color: 0x38b000,
    roughness: 0.14,
    metalness: 0.05,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ name: 'PupilMaterial', color: 0x111218 });
  const lidMat = new THREE.MeshStandardMaterial({
    name: 'EyelidMaterial',
    color: 0xf4a259,
    roughness: 0.78,
    flatShading: true,
  });
  const pinkMat = new THREE.MeshStandardMaterial({
    name: 'AccentPinkMaterial',
    color: 0xff8fa3,
    roughness: 0.52,
    flatShading: true,
  });
  const whiskerMat = new THREE.MeshStandardMaterial({
    name: 'WhiskerMaterial',
    color: 0xfff8f0,
    roughness: 0.35,
  });

  // Hierarchical joint rig
  const root = makeJoint('Root', 0, 0, 0);
  const spine = makeJoint('Spine', 0, 0.34, 0);
  const chest = makeJoint('Chest', 0, 0.04, 0.14);
  const neck = makeJoint('Neck', 0, 0.13, 0.11);
  const head = makeJoint('Head', 0, 0.11, 0.05);
  const jaw = makeJoint('Jaw', 0, -0.05, 0.11);
  const earL = makeJoint('EarL', -0.13, 0.18, -0.01);
  const earR = makeJoint('EarR', 0.13, 0.18, -0.01);
  const eyeL = makeJoint('EyeL', -0.082, 0.036, 0.165);
  const eyeR = makeJoint('EyeR', 0.082, 0.036, 0.165);

  const shoulderL = makeJoint('ShoulderL', -0.11, -0.04, 0.05);
  const shoulderR = makeJoint('ShoulderR', 0.11, -0.04, 0.05);
  const hipL = makeJoint('HipL', -0.12, -0.02, -0.17);
  const hipR = makeJoint('HipR', 0.12, -0.02, -0.17);

  const tail1 = makeJoint('Tail1', 0, 0.07, -0.22);
  const tail2 = makeJoint('Tail2', 0, 0.09, -0.11);
  const tail3 = makeJoint('Tail3', 0, 0.10, -0.09);
  const tail4 = makeJoint('Tail4', 0, 0.09, -0.06);

  // Outfit sockets
  const headSocket = makeJoint('HeadSocket', 0, 0.21, 0.0);
  const faceSocket = makeJoint('FaceSocket', 0, 0.035, 0.185);
  const neckSocket = makeJoint('NeckSocket', 0, 0.02, 0.04);
  const backSocket = makeJoint('BackSocket', 0, 0.17, -0.02);

  group.add(root);
  root.add(spine);
  spine.add(chest, hipL, hipR, tail1, backSocket);
  chest.add(neck, shoulderL, shoulderR);
  neck.add(head, neckSocket);
  head.add(jaw, earL, earR, eyeL, eyeR, headSocket, faceSocket);
  tail1.add(tail2);
  tail2.add(tail3);
  tail3.add(tail4);

  // Body & haunches (low-poly rounded shapes)
  addMesh(spine, new THREE.SphereGeometry(0.185, 12, 10), furMat, {
    pos: [0, 0.015, -0.04],
    scale: [0.95, 0.96, 1.32],
    name: 'CatTorso',
  });
  addMesh(spine, new THREE.SphereGeometry(0.135, 10, 8), bellyMat, {
    pos: [0, -0.045, -0.02],
    scale: [0.85, 0.68, 1.25],
    name: 'CatBelly',
  });
  // Back tabby/calico accents
  addMesh(spine, new THREE.BoxGeometry(0.15, 0.035, 0.055), stripeMat, {
    pos: [0, 0.165, -0.01],
    name: 'CatBackStripe1',
  });
  addMesh(spine, new THREE.BoxGeometry(0.13, 0.032, 0.05), patchBMat, {
    pos: [0.02, 0.158, -0.10],
    rot: [0, 0.15, 0],
    name: 'CatBackStripe2',
  });

  // Chest + cream bib
  addMesh(chest, new THREE.SphereGeometry(0.175, 12, 10), furMat, {
    pos: [0, 0.02, 0.01],
    scale: [0.93, 1.0, 1.12],
    name: 'CatChest',
  });
  addMesh(chest, new THREE.SphereGeometry(0.115, 10, 8), bellyMat, {
    pos: [0, -0.01, 0.10],
    scale: [0.88, 0.92, 0.65],
    name: 'CatChestTuft',
  });

  // Neck
  addMesh(neck, new THREE.CylinderGeometry(0.105, 0.125, 0.14, 10), furMat, {
    pos: [0, 0.03, 0],
    name: 'CatNeck',
  });

  // Head + cheeks + muzzle + chin
  addMesh(head, new THREE.SphereGeometry(0.195, 14, 12), furMat, {
    pos: [0, 0.03, 0],
    scale: [1.08, 0.96, 0.98],
    name: 'CatHead',
  });
  // Forehead markings
  addMesh(head, new THREE.BoxGeometry(0.024, 0.055, 0.04), stripeMat, {
    pos: [0, 0.16, 0.125],
    rot: [-0.35, 0, 0],
    name: 'CatForeheadMarkC',
  });
  addMesh(head, new THREE.BoxGeometry(0.02, 0.045, 0.035), patchBMat, {
    pos: [-0.042, 0.15, 0.12],
    rot: [-0.35, 0, 0.18],
    name: 'CatForeheadMarkL',
  });
  addMesh(head, new THREE.BoxGeometry(0.02, 0.045, 0.035), stripeMat, {
    pos: [0.042, 0.15, 0.12],
    rot: [-0.35, 0, -0.18],
    name: 'CatForeheadMarkR',
  });
  // Muzzle puffs
  addMesh(head, new THREE.SphereGeometry(0.068, 10, 8), bellyMat, {
    pos: [-0.042, -0.02, 0.158],
    scale: [1.05, 0.82, 0.92],
    name: 'CatMuzzleL',
  });
  addMesh(head, new THREE.SphereGeometry(0.068, 10, 8), bellyMat, {
    pos: [0.042, -0.02, 0.158],
    scale: [1.05, 0.82, 0.92],
    name: 'CatMuzzleR',
  });
  // Nose
  addMesh(head, new THREE.ConeGeometry(0.026, 0.024, 3), pinkMat, {
    pos: [0, 0.006, 0.205],
    rot: [Math.PI / 2, 0, Math.PI],
    scale: [1.15, 0.95, 0.9],
    name: 'CatNose',
  });
  // Chin / Jaw
  addMesh(jaw, new THREE.SphereGeometry(0.052, 10, 8), bellyMat, {
    pos: [0, -0.008, 0.035],
    scale: [1.12, 0.65, 1.0],
    name: 'CatJaw',
  });

  // Ears + Pink Inner Ears
  for (const [eb, side, mat] of [
    [earL, -1, furMat],
    [earR, 1, stripeMat],
  ]) {
    addMesh(eb, new THREE.ConeGeometry(0.082, 0.175, 4), mat, {
      pos: [0, 0.055, 0],
      rot: [0.08, Math.PI / 4, -side * 0.3],
      scale: [1.0, 1.0, 0.56],
      name: side < 0 ? 'CatEarL' : 'CatEarR',
    });
    addMesh(eb, new THREE.ConeGeometry(0.048, 0.11, 4), pinkMat, {
      pos: [0, 0.046, 0.024],
      rot: [0.08, Math.PI / 4, -side * 0.3],
      scale: [1.0, 1.0, 0.45],
      name: side < 0 ? 'CatInnerEarL' : 'CatInnerEarR',
    });
  }

  // Expressive Eyes + Vertical Pupils + Catchlights + Blink Eyelids
  for (const [eb, namePrefix] of [
    [eyeL, 'Left'],
    [eyeR, 'Right'],
  ]) {
    addMesh(eb, new THREE.SphereGeometry(0.038, 12, 10), eyeMat, {
      scale: [0.95, 1.05, 0.74],
      name: `${namePrefix}Eyeball`,
    });
    addMesh(eb, new THREE.SphereGeometry(0.021, 10, 8), pupilMat, {
      pos: [0, 0, 0.022],
      scale: [0.58, 1.15, 0.45],
      name: `${namePrefix}Pupil`,
    });
    addMesh(eb, new THREE.SphereGeometry(0.008, 6, 6), whiskerMat, {
      pos: [0.011, 0.014, 0.028],
      name: `${namePrefix}Catchlight`,
    });
    addMesh(eb, new THREE.SphereGeometry(0.042, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), lidMat, {
      pos: [0, 0.008, 0.002],
      scale: [1.0, 0.05, 0.85],
      name: `${namePrefix}Eyelid`,
    });
  }

  // 6 Whiskers (3 per side)
  const wGeo = new THREE.CylinderGeometry(0.003, 0.0018, 0.16, 5);
  for (const side of [-1, 1]) {
    for (const row of [-0.014, 0, 0.014]) {
      addMesh(head, wGeo, whiskerMat, {
        pos: [side * 0.115, -0.022 + row, 0.165],
        rot: [0, -side * 0.18, Math.PI / 2 + side * (row * 5.5)],
        name: 'CatWhisker',
      });
    }
  }

  // 4 Articulated Legs + Cream Paws
  for (const [legJoint, legName] of [
    [shoulderL, 'FL'],
    [shoulderR, 'FR'],
    [hipL, 'BL'],
    [hipR, 'BR'],
  ]) {
    addMesh(legJoint, new THREE.CapsuleGeometry(0.054, 0.15, 4, 8), furMat, {
      pos: [0, -0.13, 0],
      name: `CatLeg_${legName}`,
    });
    addMesh(legJoint, new THREE.SphereGeometry(0.06, 10, 8), bellyMat, {
      pos: [0, -0.245, 0.025],
      scale: [1.0, 0.68, 1.24],
      name: `CatPaw_${legName}`,
    });
  }

  // 4-Segment Curved Tail (tip uses cream accent)
  const tailSegs = [
    [tail1, furMat, 0.046, 0.13, -0.46, 'CatTail1'],
    [tail2, stripeMat, 0.041, 0.12, -0.34, 'CatTail2'],
    [tail3, furMat, 0.036, 0.11, -0.2, 'CatTail3'],
    [tail4, bellyMat, 0.032, 0.09, -0.05, 'CatTailTip'],
  ];
  for (const [tj, mat, rad, len, rx, name] of tailSegs) {
    addMesh(tj, new THREE.CapsuleGeometry(rad, len, 4, 8), mat, {
      pos: [0, 0.04, -0.045],
      rot: [rx, 0, 0],
      name,
    });
  }

  return { scene: group, animations: [] };
}

export function buildProceduralDog() {
  const group = new THREE.Group();
  group.name = 'ProceduralDogRoot';

  const furMat = new THREE.MeshStandardMaterial({ name: 'FurMaterial', color: 0xe6a15c, roughness: 0.8, flatShading: true });
  const stripeMat = new THREE.MeshStandardMaterial({ name: 'StripeMaterial', color: 0xb67238, roughness: 0.82, flatShading: true });
  const bellyMat = new THREE.MeshStandardMaterial({ name: 'BellyMaterial', color: 0xfff3e3, roughness: 0.82, flatShading: true });
  const eyeMat = new THREE.MeshStandardMaterial({ name: 'EyeMaterial', color: 0x3b2618, roughness: 0.15 });
  const lidMat = new THREE.MeshStandardMaterial({ name: 'EyelidMaterial', color: 0xe6a15c, roughness: 0.8, flatShading: true });
  const noseMat = new THREE.MeshStandardMaterial({ name: 'NoseMaterial', color: 0x1d1816, roughness: 0.25 });
  const tongueMat = new THREE.MeshStandardMaterial({ name: 'AccentPinkMaterial', color: 0xff758f, roughness: 0.45 });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const root = makeJoint('Root');
  const spine = makeJoint('Spine', 0, 0.35, 0);
  const chest = makeJoint('Chest', 0, 0.04, 0.15);
  const neck = makeJoint('Neck', 0, 0.12, 0.12);
  const head = makeJoint('Head', 0, 0.11, 0.06);
  const jaw = makeJoint('Jaw', 0, -0.05, 0.12);
  const earL = makeJoint('EarL', -0.17, 0.12, -0.01);
  const earR = makeJoint('EarR', 0.17, 0.12, -0.01);
  const eyeL = makeJoint('EyeL', -0.082, 0.045, 0.17);
  const eyeR = makeJoint('EyeR', 0.082, 0.045, 0.17);
  const shoulderL = makeJoint('ShoulderL', -0.12, -0.04, 0.05);
  const shoulderR = makeJoint('ShoulderR', 0.12, -0.04, 0.05);
  const hipL = makeJoint('HipL', -0.12, -0.02, -0.17);
  const hipR = makeJoint('HipR', 0.12, -0.02, -0.17);
  const tail1 = makeJoint('Tail1', 0, 0.08, -0.23);
  const tail2 = makeJoint('Tail2', 0, 0.09, -0.10);

  const headSocket = makeJoint('HeadSocket', 0, 0.22, 0);
  const faceSocket = makeJoint('FaceSocket', 0, 0.04, 0.20);
  const neckSocket = makeJoint('NeckSocket', 0, 0.02, 0.04);
  const backSocket = makeJoint('BackSocket', 0, 0.18, -0.02);

  group.add(root);
  root.add(spine);
  spine.add(chest, hipL, hipR, tail1, backSocket);
  chest.add(neck, shoulderL, shoulderR);
  neck.add(head, neckSocket);
  head.add(jaw, earL, earR, eyeL, eyeR, headSocket, faceSocket);
  tail1.add(tail2);

  addMesh(spine, new THREE.SphereGeometry(0.195, 12, 10), furMat, { pos: [0, 0.02, -0.02], scale: [0.95, 0.96, 1.32] });
  addMesh(spine, new THREE.SphereGeometry(0.135, 10, 8), bellyMat, { pos: [0, -0.045, -0.01], scale: [0.85, 0.68, 1.2] });
  addMesh(chest, new THREE.SphereGeometry(0.185, 12, 10), furMat, { pos: [0, 0.02, 0], scale: [0.95, 1.0, 1.15] });
  addMesh(neck, new THREE.CylinderGeometry(0.11, 0.13, 0.14, 10), furMat, { pos: [0, 0.03, 0] });
  addMesh(head, new THREE.SphereGeometry(0.20, 14, 12), furMat, { pos: [0, 0.025, 0], scale: [1.02, 0.98, 1.0] });
  addMesh(head, new THREE.SphereGeometry(0.095, 10, 8), bellyMat, { pos: [0, -0.02, 0.17], scale: [1.04, 0.8, 1.1] });
  addMesh(head, new THREE.SphereGeometry(0.038, 10, 8), noseMat, { pos: [0, 0.01, 0.26], scale: [1.2, 0.85, 0.9] });
  addMesh(jaw, new THREE.SphereGeometry(0.056, 10, 8), bellyMat, { pos: [0, -0.01, 0.04], scale: [1.08, 0.65, 1.0] });
  addMesh(jaw, new THREE.CapsuleGeometry(0.024, 0.04, 4, 6), tongueMat, { pos: [0, -0.025, 0.07], rot: [0.45, 0, 0], scale: [1.1, 1, 0.45] });

  addMesh(earL, new THREE.CapsuleGeometry(0.06, 0.14, 4, 8), stripeMat, { pos: [-0.02, -0.07, 0], rot: [0, 0, -0.22], scale: [0.8, 1, 0.5] });
  addMesh(earR, new THREE.CapsuleGeometry(0.06, 0.14, 4, 8), stripeMat, { pos: [0.02, -0.07, 0], rot: [0, 0, 0.22], scale: [0.8, 1, 0.5] });

  for (const [eb, namePrefix] of [[eyeL, 'Left'], [eyeR, 'Right']]) {
    addMesh(eb, new THREE.SphereGeometry(0.036, 10, 8), eyeMat, { name: `${namePrefix}Eyeball` });
    addMesh(eb, new THREE.SphereGeometry(0.01, 6, 6), shineMat, { pos: [0.011, 0.013, 0.029] });
    addMesh(eb, new THREE.SphereGeometry(0.04, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), lidMat, { scale: [1, 0.05, 0.85], name: `${namePrefix}Eyelid` });
  }

  for (const lj of [shoulderL, shoulderR, hipL, hipR]) {
    addMesh(lj, new THREE.CapsuleGeometry(0.058, 0.15, 4, 8), furMat, { pos: [0, -0.13, 0] });
    addMesh(lj, new THREE.SphereGeometry(0.064, 10, 8), bellyMat, { pos: [0, -0.245, 0.025], scale: [1, 0.68, 1.24] });
  }
  addMesh(tail1, new THREE.CapsuleGeometry(0.042, 0.12, 4, 8), furMat, { pos: [0, 0.04, -0.04], rot: [-0.45, 0, 0] });
  addMesh(tail2, new THREE.CapsuleGeometry(0.036, 0.11, 4, 8), bellyMat, { pos: [0, 0.04, -0.02], rot: [-0.25, 0, 0] });

  return { scene: group, animations: [] };
}

export function buildProceduralBird() {
  const group = new THREE.Group();
  group.name = 'ProceduralBirdRoot';

  const furMat = new THREE.MeshStandardMaterial({ name: 'FurMaterial', color: 0x4ea8de, roughness: 0.72, flatShading: true });
  const bellyMat = new THREE.MeshStandardMaterial({ name: 'BellyMaterial', color: 0xf1faee, roughness: 0.78, flatShading: true });
  const eyeMat = new THREE.MeshStandardMaterial({ name: 'EyeMaterial', color: 0x161b26, roughness: 0.12 });
  const lidMat = new THREE.MeshStandardMaterial({ name: 'EyelidMaterial', color: 0x4ea8de, roughness: 0.72, flatShading: true });
  const beakMat = new THREE.MeshStandardMaterial({ name: 'BeakMaterial', color: 0xff9f1c, roughness: 0.45, flatShading: true });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const root = makeJoint('Root');
  const spine = makeJoint('Spine', 0, 0.38, 0);
  const chest = makeJoint('Chest', 0, 0.08, 0.04);
  const neck = makeJoint('Neck', 0, 0.14, 0.03);
  const head = makeJoint('Head', 0, 0.09, 0.02);
  const eyeL = makeJoint('EyeL', -0.095, 0.03, 0.12);
  const eyeR = makeJoint('EyeR', 0.095, 0.03, 0.12);
  const wingL = makeJoint('WingL', -0.21, 0.06, 0);
  const wingR = makeJoint('WingR', 0.21, 0.06, 0);
  const hipL = makeJoint('HipL', -0.09, -0.18, 0.02);
  const hipR = makeJoint('HipR', 0.09, -0.18, 0.02);
  const tail1 = makeJoint('Tail1', 0, -0.06, -0.22);

  const headSocket = makeJoint('HeadSocket', 0, 0.17, 0);
  const faceSocket = makeJoint('FaceSocket', 0, 0.03, 0.16);
  const neckSocket = makeJoint('NeckSocket', 0, 0.01, 0.04);
  const backSocket = makeJoint('BackSocket', 0, 0.14, -0.06);

  group.add(root);
  root.add(spine);
  spine.add(chest, hipL, hipR, tail1, backSocket);
  chest.add(neck, wingL, wingR);
  neck.add(head, neckSocket);
  head.add(eyeL, eyeR, headSocket, faceSocket);

  addMesh(spine, new THREE.SphereGeometry(0.23, 12, 10), furMat, { pos: [0, 0.04, 0], scale: [0.98, 1.08, 1.12] });
  addMesh(spine, new THREE.SphereGeometry(0.17, 10, 8), bellyMat, { pos: [0, 0.02, 0.08], scale: [0.9, 1.0, 0.8] });
  addMesh(head, new THREE.SphereGeometry(0.175, 12, 10), furMat, { pos: [0, 0.02, 0], scale: [1.02, 0.98, 0.98] });
  addMesh(wingL, new THREE.SphereGeometry(0.125, 10, 8), furMat, { pos: [-0.03, -0.08, -0.02], rot: [0, 0, 0.15], scale: [0.34, 1.15, 0.85] });
  addMesh(wingR, new THREE.SphereGeometry(0.125, 10, 8), furMat, { pos: [0.03, -0.08, -0.02], rot: [0, 0, -0.15], scale: [0.34, 1.15, 0.85] });
  addMesh(tail1, new THREE.ConeGeometry(0.08, 0.24, 6), furMat, { pos: [0, 0, -0.1], rot: [-Math.PI / 2 + 0.25, 0, 0], scale: [1, 1, 0.25] });

  for (const [eb, namePrefix] of [[eyeL, 'Left'], [eyeR, 'Right']]) {
    addMesh(eb, new THREE.SphereGeometry(0.035, 10, 8), eyeMat, { name: `${namePrefix}Eyeball` });
    addMesh(eb, new THREE.SphereGeometry(0.009, 6, 6), shineMat, { pos: [0.011, 0.012, 0.028] });
    addMesh(eb, new THREE.SphereGeometry(0.038, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), lidMat, { scale: [1, 0.05, 0.85], name: `${namePrefix}Eyelid` });
  }
  addMesh(head, new THREE.ConeGeometry(0.052, 0.125, 8), beakMat, { pos: [0, 0, 0.2], rot: [Math.PI / 2, 0, 0] });
  for (const hb of [hipL, hipR]) {
    addMesh(hb, new THREE.CylinderGeometry(0.017, 0.017, 0.18, 6), beakMat, { pos: [0, -0.09, 0] });
  }

  return { scene: group, animations: [] };
}

export function buildProceduralPet(petId = 'cat') {
  if (petId === 'dog') return buildProceduralDog();
  if (petId === 'bird') return buildProceduralBird();
  return buildProceduralCat();
}
