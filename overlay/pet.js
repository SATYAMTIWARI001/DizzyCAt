/**
 * PixelPaw — 3D Pet Viewport
 * Shared by both the full-screen transparent Overlay Window and Settings 3D preview.
 *
 * Rendering guarantee:
 *  1. Checks WebGL support explicitly and wraps WebGLRenderer creation in try/catch.
 *  2. Mounts a procedural low-poly 3D cat immediately and synchronously (zero file dependency).
 *  3. Logs clear startup diagnostics:
 *       - [PixelPaw] renderer created
 *       - [PixelPaw] scene created
 *       - [PixelPaw] model added
 *       - [PixelPaw] first frame drawn
 *  4. Optionally attempts to upgrade to a .glb model from assets/models/pets.json;
 *     if missing or invalid, logs a warning and keeps the procedural pet active.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AnimationController } from './animations.js';
import { OutfitManager } from './outfits.js';
import { buildProceduralPet } from './procedural-cat.js';

function createSoftShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(12, 16, 28, 0.42)');
  g.addColorStop(0.55, 'rgba(12, 16, 28, 0.18)');
  g.addColorStop(1, 'rgba(12, 16, 28, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeartTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ff4d6d';
  ctx.beginPath();
  ctx.moveTo(32, 54);
  ctx.bezierCurveTo(6, 36, 8, 12, 22, 12);
  ctx.bezierCurveTo(28, 12, 32, 18, 32, 21);
  ctx.bezierCurveTo(32, 18, 36, 12, 42, 12);
  ctx.bezierCurveTo(56, 12, 58, 36, 32, 54);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZzzTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#89b4fa';
  ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('z', 32, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function hasRenderableMeshes(root) {
  let meshCount = 0;
  root.traverse((obj) => {
    if (obj.isMesh && obj.geometry) meshCount++;
  });
  if (meshCount === 0) return false;
  const box = new THREE.Box3().setFromObject(root);
  return !box.isEmpty();
}

export class PetViewport {
  constructor(canvas, { mode = 'overlay', assetsBase = '../assets' } = {}) {
    this.canvas = canvas;
    this.mode = mode; // 'overlay' | 'preview'
    this.assetsBase = assetsBase;

    // 1. Check WebGL capability and create renderer safely
    this.renderer = null;
    this.contextLost = false;
    const hasWebGL =
      typeof WebGLRenderingContext !== 'undefined' &&
      Boolean(canvas?.getContext?.('webgl2') || canvas?.getContext?.('webgl') || canvas?.getContext?.('experimental-webgl'));

    if (!hasWebGL) {
      console.error('[PixelPaw] WebGL is not available in this environment.');
    } else {
      try {
        this.renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: 'low-power',
          preserveDrawingBuffer: false,
        });
      } catch (err) {
        console.warn('[PixelPaw] Antialiased WebGLRenderer failed, retrying minimal:', err?.message || err);
        try {
          this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
        } catch (err2) {
          console.error('[PixelPaw] WebGLRenderer creation failed:', err2?.message || err2);
          this.renderer = null;
        }
      }
    }

    if (this.renderer) {
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      console.log(`[PixelPaw] renderer created (${mode})`);
    }

    canvas?.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      console.warn('[PixelPaw] WebGL context lost');
    });
    canvas?.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      console.log('[PixelPaw] WebGL context restored');
    });

    // 2. Scene, Camera & 3-Point Lighting
    this.scene = new THREE.Scene();
    this.scene.background = null;

    this.camera = new THREE.PerspectiveCamera(mode === 'overlay' ? 28 : 34, 1, 0.1, 40);
    if (mode === 'overlay') {
      this.camera.position.set(0, 0.72, 4.4);
      this.camera.lookAt(0, 0.34, 0);
    } else {
      this.camera.position.set(0.32, 0.62, 2.35);
      this.camera.lookAt(0, 0.34, 0);
    }

    this.hemiLight = new THREE.HemisphereLight(0xfffaf2, 0x3b4252, 1.25);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5e8, 1.55);
    this.keyLight.position.set(2.4, 4.2, 3.6);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xc2dcff, 0.9);
    this.rimLight.position.set(-2.6, 2.0, -3.0);
    this.scene.add(this.rimLight);

    // Soft contact ground shadow disc
    this.shadowTex = createSoftShadowTexture();
    this.shadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.005;
    this.scene.add(this.shadowMesh);

    this.petContainer = new THREE.Group();
    this.scene.add(this.petContainer);

    this.particlesGroup = new THREE.Group();
    this.scene.add(this.particlesGroup);
    this.heartTex = createHeartTexture();
    this.zzzTex = createZzzTexture();
    this.particles = [];
    this.zzzTimer = 0;

    console.log(`[PixelPaw] scene created (${mode})`);

    this.loader = new GLTFLoader();
    this.petsConfig = null;
    this.currentPetType = null;
    this.currentModel = null;
    this.currentModelIsGLB = false;
    this.animController = null;
    this.outfitManager = null;

    this.sizePercent = 100;
    this.baseScale = 1.0;
    this.yaw = 0.25;
    this.screenX = 240;
    this.screenY = 240;
    this.viewWidth = 800;
    this.viewHeight = 600;
    this.visible = true;
    this.paused = false;
    this.fpsCap = 30;
    this.onFrame = null;
    this._firstFrameLogged = false;

    this._raycaster = new THREE.Raycaster();
    this._box = new THREE.Box3();
    this._corners = Array.from({ length: 8 }, () => new THREE.Vector3());
    this._lastRenderMs = 0;
    this._lastTickMs = performance.now();
    this._rafId = null;
    this._setPetSeq = 0;
    this._lastAppearance = { furPattern: 'orange_tabby', eyeColor: '#38b000', sizePercent: 100, outfits: {} };

    this.resize();
    // Mount procedural cat immediately so frame 1 NEVER waits for async fetches
    this._mountModel(buildProceduralPet('cat'), { id: 'cat', scale: 1.0 }, false);
  }

  _mountModel(gltf, petCfg, isGLB) {
    if (this.animController) {
      this.animController.dispose();
      this.animController = null;
    }
    if (this.outfitManager) {
      this.outfitManager.clear();
      this.outfitManager = null;
    }
    if (this.currentModel) {
      this.petContainer.remove(this.currentModel);
      this.currentModel = null;
    }

    this.currentModel = gltf.scene;
    this.currentPetType = petCfg.id;
    this.currentModelIsGLB = Boolean(isGLB);
    this.baseScale = Number(petCfg.scale || 1.0);
    this.petContainer.add(this.currentModel);

    this.animController = new AnimationController(this.currentModel, gltf.animations || [], petCfg);
    this.outfitManager = new OutfitManager(this.animController, this.assetsBase);
    this.animController.play('idle', { fade: 0 });

    console.log(`[PixelPaw] model added (${petCfg.id}, ${isGLB ? 'glb' : 'procedural'})`);
  }

  async loadPetsConfig() {
    if (this.petsConfig) return this.petsConfig;
    try {
      const res = await fetch(`${this.assetsBase}/models/pets.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.petsConfig = await res.json();
    } catch (err) {
      console.warn('[PixelPaw] Using built-in pet config (pets.json unavailable):', err?.message || err);
      this.petsConfig = { defaultPet: 'cat', pets: [{ id: 'cat', glb: 'cat.glb', scale: 1.0 }] };
    }
    return this.petsConfig;
  }

  async setPet(petType = 'cat', appearance = {}) {
    const seq = ++this._setPetSeq;
    const targetId = petType || 'cat';
    this._lastAppearance = {
      furPattern: appearance.furPattern ?? this._lastAppearance.furPattern,
      eyeColor: appearance.eyeColor ?? this._lastAppearance.eyeColor,
      sizePercent: appearance.sizePercent ?? this._lastAppearance.sizePercent,
      outfits: appearance.outfits ?? this._lastAppearance.outfits,
    };

    // 1. Synchronously ensure procedural model is active right away
    if (this.currentPetType !== targetId || !this.currentModel) {
      this._mountModel(buildProceduralPet(targetId), { id: targetId, scale: targetId === 'bird' ? 0.95 : 1.0 }, false);
    }

    this.setSizePercent(this._lastAppearance.sizePercent);
    this.animController?.applyAppearance(this._lastAppearance);
    if (this._lastAppearance.outfits) {
      await this.outfitManager?.applyOutfits(this._lastAppearance.outfits);
    }

    // 2. Optional non-blocking .glb upgrade (only replaces procedural pet if valid & loaded cleanly)
    if (this.currentModelIsGLB && this.currentPetType === targetId) return;

    const cfg = await this.loadPetsConfig();
    if (seq !== this._setPetSeq) return;
    const targetCfg =
      cfg.pets?.find((p) => p.id === targetId) ||
      cfg.pets?.find((p) => p.id === cfg.defaultPet) ||
      null;
    if (!targetCfg?.glb) return;

    try {
      const gltf = await this.loader.loadAsync(`${this.assetsBase}/models/${targetCfg.glb}`);
      if (seq !== this._setPetSeq) return;
      if (!gltf?.scene || !hasRenderableMeshes(gltf.scene)) {
        throw new Error('GLB scene contains no renderable meshes');
      }
      this._mountModel(gltf, targetCfg, true);
      this.setSizePercent(this._lastAppearance.sizePercent);
      this.animController?.applyAppearance(this._lastAppearance);
      if (this._lastAppearance.outfits) {
        await this.outfitManager?.applyOutfits(this._lastAppearance.outfits);
      }
    } catch (err) {
      console.warn(`[PixelPaw] Optional GLB upgrade skipped for ${targetId}, keeping procedural cat:`, err?.message || err);
    }
  }

  setSizePercent(pct) {
    const clamped = Math.max(50, Math.min(300, Number(pct) || 100));
    this.sizePercent = clamped;
    const s = this.baseScale * (clamped / 100);
    const finalScale = this.mode === 'preview' ? Math.min(1.45, Math.max(0.68, s)) : s;
    this.petContainer.scale.setScalar(finalScale);
    this.shadowMesh.scale.setScalar(finalScale);
  }

  setScreenPosition(x, y) {
    this.screenX = x;
    this.screenY = y;
    this._syncCameraProjection();
  }

  setYaw(yaw) {
    this.yaw = yaw;
    this.petContainer.rotation.y = yaw;
  }

  setVisible(flag) {
    this.visible = Boolean(flag);
  }

  setPaused(flag) {
    this.paused = Boolean(flag);
  }

  setFpsCap(fps) {
    this.fpsCap = fps === 60 ? 60 : 30;
  }

  resize(width, height) {
    const w = Math.max(1, width || this.canvas?.clientWidth || window.innerWidth || 800);
    const h = Math.max(1, height || this.canvas?.clientHeight || window.innerHeight || 600);
    this.viewWidth = w;
    this.viewHeight = h;
    if (this.renderer) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
    }
    this._syncCameraProjection();
  }

  _syncCameraProjection() {
    const w = this.viewWidth;
    const h = this.viewHeight;
    this.camera.aspect = w / h;
    if (this.mode === 'overlay') {
      const offsetX = w / 2 - this.screenX;
      const offsetY = h / 2 - this.screenY;
      this.camera.setViewOffset(w, h, offsetX, offsetY, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  spawnHearts(count = 4) {
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.heartTex, transparent: true, depthWrite: false })
      );
      const scale = (0.12 + Math.random() * 0.06) * (this.sizePercent / 100);
      sprite.scale.set(scale, scale, 1);
      sprite.position.set(
        (Math.random() - 0.5) * 0.35,
        0.52 + Math.random() * 0.16,
        (Math.random() - 0.5) * 0.2
      );
      this.particlesGroup.add(sprite);
      this.particles.push({
        sprite,
        vx: (Math.random() - 0.5) * 0.22,
        vy: 0.48 + Math.random() * 0.25,
        age: 0,
        life: 0.95 + Math.random() * 0.35,
      });
    }
  }

  spawnZzz() {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.zzzTex, transparent: true, depthWrite: false })
    );
    const scale = (0.14 + Math.random() * 0.05) * (this.sizePercent / 100);
    sprite.scale.set(scale, scale, 1);
    sprite.position.set(0.16, 0.54, 0.12);
    this.particlesGroup.add(sprite);
    this.particles.push({
      sprite,
      vx: 0.14,
      vy: 0.34,
      age: 0,
      life: 1.5,
      drift: true,
    });
  }

  _updateParticles(dt) {
    if (this.animController && (this.animController.currentState === 'sleep' || this.animController.currentState === 'nap')) {
      this.zzzTimer -= dt;
      if (this.zzzTimer <= 0) {
        this.zzzTimer = 0.85;
        this.spawnZzz();
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.particlesGroup.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.sprite.position.x += p.vx * dt + (p.drift ? Math.sin(p.age * 4) * 0.08 * dt : 0);
      p.sprite.position.y += p.vy * dt;
      const alpha = 1 - Math.pow(p.age / p.life, 1.8);
      p.sprite.material.opacity = alpha;
    }
  }

  getScreenRect() {
    if (!this.currentModel) {
      return {
        left: this.screenX - 60,
        top: this.screenY - 120,
        right: this.screenX + 60,
        bottom: this.screenY + 12,
        width: 120,
        height: 132,
        headX: this.screenX,
        headY: this.screenY - 110,
      };
    }
    this.petContainer.updateMatrixWorld(true);
    this._box.setFromObject(this.petContainer);
    if (this._box.isEmpty()) {
      return {
        left: this.screenX - 60,
        top: this.screenY - 120,
        right: this.screenX + 60,
        bottom: this.screenY + 12,
        width: 120,
        height: 132,
        headX: this.screenX,
        headY: this.screenY - 110,
      };
    }

    const min = this._box.min;
    const max = this._box.max;
    const pts = [
      [min.x, min.y, min.z],
      [min.x, min.y, max.z],
      [min.x, max.y, min.z],
      [min.x, max.y, max.z],
      [max.x, min.y, min.z],
      [max.x, min.y, max.z],
      [max.x, max.y, min.z],
      [max.x, max.y, max.z],
    ];

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;

    for (let i = 0; i < 8; i++) {
      const v = this._corners[i];
      v.set(pts[i][0], pts[i][1], pts[i][2]).project(this.camera);
      const sx = ((v.x + 1) * 0.5) * this.viewWidth;
      const sy = ((-v.y + 1) * 0.5) * this.viewHeight;
      if (sx < left) left = sx;
      if (sx > right) right = sx;
      if (sy < top) top = sy;
      if (sy > bottom) bottom = sy;
    }

    return {
      left: Math.round(left - 12),
      top: Math.round(top - 12),
      right: Math.round(right + 12),
      bottom: Math.round(bottom + 10),
      width: Math.max(40, Math.round(right - left + 24)),
      height: Math.max(40, Math.round(bottom - top + 22)),
      headX: Math.round((left + right) * 0.5),
      headY: Math.round(top),
    };
  }

  hitTest(clientX, clientY) {
    if (!this.visible || !this.currentModel) return false;
    const rect = this.getScreenRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return false;
    }
    const ndcX = (clientX / this.viewWidth) * 2 - 1;
    const ndcY = -(clientY / this.viewHeight) * 2 + 1;
    this._raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const hits = this._raycaster.intersectObjects(this.petContainer.children, true);
    if (hits.length > 0) return true;

    const cx = (rect.left + rect.right) * 0.5;
    const cy = (rect.top + rect.bottom) * 0.5;
    const rx = Math.max(28, rect.width * 0.34);
    const ry = Math.max(32, rect.height * 0.36);
    const norm = ((clientX - cx) / rx) ** 2 + ((clientY - cy) / ry) ** 2;
    return norm <= 1.0;
  }

  start() {
    if (this._rafId) return;
    this._lastTickMs = performance.now();
    this._lastRenderMs = 0;

    const tick = (now) => {
      this._rafId = requestAnimationFrame(tick);
      if (!this.visible || document.hidden) return;

      const minInterval = 1000 / this.fpsCap;
      if (now - this._lastRenderMs < minInterval - 1.5) return;
      this._lastRenderMs = now;

      const dt = Math.min(0.1, Math.max(0.001, (now - this._lastTickMs) / 1000));
      this._lastTickMs = now;

      if (!this.paused) {
        this.onFrame?.(dt, now);
        this.animController?.update(dt);
        this._updateParticles(dt);
      }
      if (this.renderer && !this.contextLost) {
        this.renderer.render(this.scene, this.camera);
        if (!this._firstFrameLogged) {
          this._firstFrameLogged = true;
          console.log(`[PixelPaw] first frame drawn (${this.mode})`);
        }
      }
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  dispose() {
    this.stop();
    this.animController?.dispose();
    this.shadowTex.dispose();
    this.heartTex.dispose();
    this.zzzTex.dispose();
    this.renderer?.dispose();
  }
}
