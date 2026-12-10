/**
 * PixelPaw — 3D Outfits & Accessories System
 * Builds 15 handcrafted low-poly accessories across 4 bone sockets (head, face, neck, back),
 * supports custom per-item color pickers, seasonal one-click presets, and optional .glb drops
 * inside assets/outfits/<id>.glb.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const OUTFIT_CATALOG = [
  // Head slot
  { id: 'top_hat', slot: 'head', label: 'Top Hat', defaultColor: '#252730' },
  { id: 'party_hat', slot: 'head', label: 'Party Hat', defaultColor: '#ff5d8f' },
  { id: 'wizard_hat', slot: 'head', label: 'Wizard Hat', defaultColor: '#4c3591' },
  { id: 'beanie', slot: 'head', label: 'Cozy Beanie', defaultColor: '#e63946' },
  { id: 'crown', slot: 'head', label: 'Royal Crown', defaultColor: '#f4b41a' },
  { id: 'santa_hat', slot: 'head', label: 'Santa Hat', defaultColor: '#d92b3a' },
  { id: 'headphones', slot: 'head', label: 'Headphones', defaultColor: '#3a86ff' },

  // Face slot
  { id: 'glasses', slot: 'face', label: 'Round Glasses', defaultColor: '#2b2d42' },
  { id: 'sunglasses', slot: 'face', label: 'Cool Shades', defaultColor: '#1a1b22' },

  // Neck slot
  { id: 'bow_tie', slot: 'neck', label: 'Bow Tie', defaultColor: '#e63946' },
  { id: 'bandana', slot: 'neck', label: 'Bandana', defaultColor: '#ff6b35' },
  { id: 'scarf', slot: 'neck', label: 'Warm Scarf', defaultColor: '#2a9d8f' },
  { id: 'collar_bell', slot: 'neck', label: 'Collar + Bell', defaultColor: '#e63946' },

  // Back slot
  { id: 'cape', slot: 'back', label: 'Hero Cape', defaultColor: '#c1121f' },
  { id: 'backpack', slot: 'back', label: 'Mini Backpack', defaultColor: '#457b9d' },
];

export const SEASONAL_PRESETS = {
  winter: {
    label: 'Winter Cozy',
    outfits: {
      head: { id: 'beanie', color: '#457b9d' },
      face: null,
      neck: { id: 'scarf', color: '#e63946' },
      back: null,
    },
  },
  birthday: {
    label: 'Birthday Party',
    outfits: {
      head: { id: 'party_hat', color: '#ff5d8f' },
      face: { id: 'glasses', color: '#2b2d42' },
      neck: { id: 'bow_tie', color: '#8338ec' },
      back: null,
    },
  },
  halloween: {
    label: 'Spooky Wizard',
    outfits: {
      head: { id: 'wizard_hat', color: '#4c3591' },
      face: null,
      neck: null,
      back: { id: 'cape', color: '#2b193d' },
    },
  },
  santa: {
    label: 'Festive Santa',
    outfits: {
      head: { id: 'santa_hat', color: '#d92b3a' },
      face: null,
      neck: { id: 'collar_bell', color: '#2a9d8f' },
      back: null,
    },
  },
};

function stdMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.55,
    metalness: opts.metalness ?? 0.08,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
  });
}

function buildAccessoryMesh(id, colorHex) {
  const group = new THREE.Group();
  group.name = `Outfit_${id}`;
  const mainMat = stdMat(colorHex, { roughness: 0.5 });
  const accentGold = stdMat(0xf4c430, { roughness: 0.28, metalness: 0.65 });
  const whiteTrim = stdMat(0xfaf8f5, { roughness: 0.85 });
  const darkMetal = stdMat(0x22252e, { roughness: 0.35, metalness: 0.4 });

  switch (id) {
    case 'top_hat': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.016, 20), mainMat);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.10, 0.15, 20), mainMat);
      crown.position.y = 0.08;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.107, 0.106, 0.025, 20), stdMat(0xc1121f));
      band.position.y = 0.022;
      group.add(brim, crown, band);
      group.position.set(0, 0.01, -0.01);
      break;
    }

    case 'party_hat': {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.21, 16), mainMat);
      cone.position.y = 0.10;
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.014, 8, 20), accentGold);
      trim.rotation.x = Math.PI / 2;
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), whiteTrim);
      pom.position.y = 0.205;
      group.add(cone, trim, pom);
      group.position.set(0, 0.0, 0.0);
      group.rotation.z = -0.14;
      break;
    }

    case 'wizard_hat': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.195, 0.014, 20), mainMat);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 16), mainMat);
      cone.position.set(0, 0.12, -0.02);
      cone.rotation.x = -0.22;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.112, 0.024, 18), accentGold);
      band.position.y = 0.018;
      group.add(brim, cone, band);
      group.position.set(0, 0.01, -0.01);
      break;
    }

    case 'beanie': {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.132, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
        mainMat
      );
      dome.scale.set(1.05, 0.88, 1.0);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.026, 10, 22), mainMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = 0.008;
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), whiteTrim);
      pom.position.set(0, 0.128, -0.01);
      group.add(dome, cuff, pom);
      group.position.set(0, -0.03, -0.01);
      break;
    }

    case 'crown': {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.078, 0.048, 16), mainMat);
      ring.material.metalness = 0.65;
      ring.material.roughness = 0.26;
      ring.position.y = 0.024;
      group.add(ring);
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.048, 6), mainMat);
        spike.position.set(Math.cos(angle) * 0.078, 0.068, Math.sin(angle) * 0.078);
        const gem = new THREE.Mesh(
          new THREE.SphereGeometry(0.011, 8, 8),
          stdMat(i % 2 === 0 ? 0xe63946 : 0x3a86ff, { roughness: 0.15 })
        );
        gem.position.set(Math.cos(angle) * 0.086, 0.025, Math.sin(angle) * 0.086);
        group.add(spike, gem);
      }
      group.position.set(0, 0.0, 0.01);
      break;
    }

    case 'santa_hat': {
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.025, 10, 22), whiteTrim);
      trim.rotation.x = Math.PI / 2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.21, 16), mainMat);
      cone.position.set(-0.02, 0.10, -0.02);
      cone.rotation.z = 0.28;
      cone.rotation.x = -0.18;
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 10), whiteTrim);
      pom.position.set(-0.075, 0.19, -0.05);
      group.add(trim, cone, pom);
      group.position.set(0, -0.01, -0.01);
      break;
    }

    case 'headphones': {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 10, 24, Math.PI), mainMat);
      band.position.y = -0.14;
      for (const side of [-1, 1]) {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.038, 16), mainMat);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.195, -0.14, 0.0);
        const pad = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.016, 8, 16), darkMetal);
        pad.rotation.y = Math.PI / 2;
        pad.position.set(side * 0.175, -0.14, 0.0);
        group.add(cup, pad);
      }
      group.add(band);
      group.position.set(0, -0.02, 0.01);
      break;
    }

    case 'glasses': {
      const frameMat = stdMat(colorHex, { roughness: 0.3, metalness: 0.45 });
      const glassMat = stdMat(0xcaf0f8, { transparent: true, opacity: 0.28, roughness: 0.05 });
      for (const side of [-1, 1]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.007, 8, 22), frameMat);
        rim.position.set(side * 0.082, 0, 0.02);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.051, 18), glassMat);
        lens.position.set(side * 0.082, 0, 0.02);
        group.add(rim, lens);
      }
      const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.056, 8), frameMat);
      bridge.rotation.z = Math.PI / 2;
      bridge.position.set(0, 0.006, 0.02);
      group.add(bridge);
      break;
    }

    case 'sunglasses': {
      const frameMat = stdMat(colorHex, { roughness: 0.25, metalness: 0.3 });
      const lensMat = stdMat(0x101218, { roughness: 0.08, metalness: 0.7 });
      for (const side of [-1, 1]) {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.068, 0.014), frameMat);
        frame.position.set(side * 0.082, 0, 0.022);
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.052, 0.017), lensMat);
        lens.position.set(side * 0.082, -0.002, 0.024);
        group.add(frame, lens);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.014, 0.014), frameMat);
      bridge.position.set(0, 0.014, 0.022);
      group.add(bridge);
      break;
    }

    case 'bow_tie': {
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), mainMat);
      knot.position.set(0, -0.04, 0.115);
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.075, 4), mainMat);
        wing.scale.set(1.0, 1.0, 0.42);
        wing.rotation.z = side * (Math.PI / 2);
        wing.position.set(side * 0.042, -0.04, 0.115);
        group.add(wing);
      }
      group.add(knot);
      break;
    }

    case 'bandana': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.022, 10, 20), mainMat);
      ring.rotation.x = Math.PI / 2 - 0.35;
      ring.position.set(0, -0.02, 0.01);
      const tri = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.15, 4), mainMat);
      tri.scale.set(1.15, 1.0, 0.25);
      tri.rotation.x = Math.PI + 0.38;
      tri.position.set(0, -0.085, 0.105);
      group.add(ring, tri);
      break;
    }

    case 'scarf': {
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.036, 12, 22), mainMat);
      wrap.rotation.x = Math.PI / 2 - 0.28;
      wrap.position.set(0, -0.01, 0.01);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.18, 0.024), mainMat);
      tail.position.set(0.055, -0.10, 0.115);
      tail.rotation.z = -0.18;
      tail.rotation.x = -0.15;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.071, 0.028, 0.026), whiteTrim);
      stripe.position.set(0.055, -0.155, 0.122);
      stripe.rotation.copy(tail.rotation);
      group.add(wrap, tail, stripe);
      break;
    }

    case 'collar_bell': {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.019, 10, 22), mainMat);
      strap.rotation.x = Math.PI / 2 - 0.32;
      strap.position.set(0, -0.02, 0.01);
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), accentGold);
      bell.position.set(0, -0.068, 0.12);
      group.add(strap, bell);
      break;
    }

    case 'cape': {
      const capeGeo = new THREE.CylinderGeometry(0.14, 0.23, 0.38, 12, 1, true, Math.PI * 0.68, Math.PI * 0.64);
      const capeMat = stdMat(colorHex, { side: THREE.DoubleSide, roughness: 0.65 });
      const capeMesh = new THREE.Mesh(capeGeo, capeMat);
      capeMesh.rotation.x = 1.24;
      capeMesh.position.set(0, 0.03, -0.16);
      const clasp = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.014, 8, 18, Math.PI), accentGold);
      clasp.rotation.x = Math.PI / 2 + 0.3;
      clasp.position.set(0, 0.035, 0.05);
      group.add(capeMesh, clasp);
      break;
    }

    case 'backpack': {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.16, 0.11), mainMat);
      pack.position.set(0, 0.06, -0.04);
      pack.rotation.x = 1.45;
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.04), whiteTrim);
      pocket.position.set(0, 0.09, -0.09);
      pocket.rotation.x = 1.45;
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.194, 0.045, 0.115), accentGold);
      flap.position.set(0, 0.085, 0.02);
      flap.rotation.x = 1.45;
      group.add(pack, pocket, flap);
      break;
    }

    default:
      break;
  }

  return group;
}

export class OutfitManager {
  constructor(animController, assetsBase = '../assets') {
    this.anim = animController;
    this.assetsBase = assetsBase;
    this.loader = new GLTFLoader();
    this.equipped = new Map(); // slot -> { key, node }
    this.currentSignature = '';
    this._applySeq = 0;
  }

  async applyOutfits(outfitsState = {}) {
    const seq = ++this._applySeq;
    const slots = ['head', 'face', 'neck', 'back'];
    const sig = JSON.stringify(
      slots.map((s) => (outfitsState[s] ? `${outfitsState[s].id}:${outfitsState[s].color}` : null))
    );
    if (sig === this.currentSignature) return;
    this.currentSignature = sig;

    for (const slot of slots) {
      if (seq !== this._applySeq) return;
      const item = outfitsState[slot] || null;
      const existing = this.equipped.get(slot);
      const nextKey = item ? `${item.id}:${item.color}` : '';

      if (existing && existing.key === nextKey) continue;

      if (existing) {
        existing.node.parent?.remove(existing.node);
        this.equipped.delete(slot);
      }

      if (!item || !item.id) continue;

      const socket = this.anim.getSocketBone(slot);
      let node = await this._tryLoadCustomGLB(item.id, item.color);
      if (seq !== this._applySeq) return;
      if (!node) {
        node = buildAccessoryMesh(item.id, item.color || '#e63946');
      }

      // Bird & dog proportion fine-tuning
      const petId = this.anim.config?.id;
      if (petId === 'bird') {
        if (slot === 'head') node.scale.setScalar(0.86);
        if (slot === 'face') node.position.z += 0.015;
      } else if (petId === 'dog') {
        if (slot === 'head') node.position.y += 0.01;
      }

      socket.add(node);
      this.equipped.set(slot, { key: nextKey, node });
    }
  }

  async _tryLoadCustomGLB(id, colorHex) {
    try {
      const url = `${this.assetsBase}/outfits/${id}.glb`;
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) return null;
      const gltf = await this.loader.loadAsync(url);
      const scene = gltf.scene;
      scene.traverse((obj) => {
        if (obj.isMesh && obj.material && colorHex) {
          obj.material = obj.material.clone();
          obj.material.color.set(colorHex);
        }
      });
      return scene;
    } catch {
      return null;
    }
  }

  clear() {
    for (const entry of this.equipped.values()) {
      entry.node.parent?.remove(entry.node);
    }
    this.equipped.clear();
    this.currentSignature = '';
  }
}
