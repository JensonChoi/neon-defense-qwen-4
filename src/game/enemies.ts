import * as THREE from 'three';
import { ENEMIES, enemyHpFor, enemyShieldFor } from './config';
import type { EnemyTypeId } from './types';
import { PATH_DATA, pointAtPath } from './pathfinding';
import type { ParticleSystem, EffectsManager } from './effects';

let nextEnemyId = 1;

const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _tmp = new THREE.Vector3();

interface BarRefs {
  group: THREE.Group;
  fill: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  shieldFill?: THREE.Mesh;
  shieldMat?: THREE.MeshBasicMaterial;
}

export interface EnemyCtx {
  particles: ParticleSystem;
  effects: EffectsManager;
  camera: THREE.Camera;
  onReactorHit: (dmg: number, pos: THREE.Vector3) => void;
  onKilled: (type: EnemyTypeId, pos: THREE.Vector3, reward: number) => void;
  onShieldBreak: (pos: THREE.Vector3) => void;
  onEmp: (pos: THREE.Vector3, radius: number) => void;
}

export class Enemy {
  id = nextEnemyId++;
  type: EnemyTypeId = 'scout';
  def = ENEMIES.scout;
  hp = 1; maxHp = 1;
  shield = 0; maxShield = 0;
  pathIdx = 0;
  dist = 0;
  lane = 0;
  slowT = 0;
  slowMult = 1;
  alive = false;
  pooled = false;
  built = false;
  group = new THREE.Group();
  private parts: Record<string, THREE.Object3D> = {};
  private bar!: BarRefs;
  private frostSprite: THREE.Sprite | null = null;
  private empTimer = 0;
  private animT = Math.random() * 10;
  private pos = new THREE.Vector3();

  constructor() {
    this.group.visible = false;
  }

  spawn(type: EnemyTypeId, pathIdx: number, wave: number) {
    this.type = type;
    this.def = ENEMIES[type];
    this.maxHp = enemyHpFor(type, wave);
    this.hp = this.maxHp;
    this.maxShield = enemyShieldFor(type, wave);
    this.shield = this.maxShield;
    this.pathIdx = pathIdx;
    this.dist = -Math.random() * 2;   // slight stagger before the road
    this.lane = type === 'boss' ? 0 : (Math.random() * 2 - 1) * 1.0;
    this.slowT = 0;
    this.slowMult = 1;
    this.alive = true;
    this.empTimer = 6 + Math.random() * 3;
    this.group.visible = true;
    this.pooled = false;
    if (!this.built) {
      this.buildVisual();
      this.built = true;
    }
  }

  private buildVisual() {
    const g = this.group;

    const bodyMat = (color: number, emissive = 0x000000, ei = 0) => new THREE.MeshStandardMaterial({
      color, roughness: 0.45, metalness: 0.75, emissive, emissiveIntensity: ei,
    });

    if (this.type === 'scout') {
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), bodyMat(0x155e75, 0x22d3ee, 1.6));
      body.position.y = 1.15;
      g.add(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
      ring.position.y = 1.15;
      g.add(ring);
      this.parts.ring = ring;
      this.parts.body = body;
      const glow = makeGlowSprite(0x22d3ee, 1.6);
      glow.position.y = 1.15;
      g.add(glow);
    } else if (this.type === 'assault') {
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.42), bodyMat(0x3f3a2a, 0xfbbf24, 0.35));
      torso.position.y = 1.05;
      g.add(torso);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), bodyMat(0x2a2620, 0xfbbf24, 0.8));
      head.position.y = 1.6;
      g.add(head);
      const legGeo = new THREE.BoxGeometry(0.18, 0.7, 0.22);
      legGeo.translate(0, -0.35, 0);
      const legL = new THREE.Mesh(legGeo, bodyMat(0x33302a));
      legL.position.set(-0.18, 0.72, 0);
      const legR = new THREE.Mesh(legGeo, bodyMat(0x33302a));
      legR.position.set(0.18, 0.72, 0);
      g.add(legL, legR);
      this.parts.legL = legL; this.parts.legR = legR;
      const armGeo = new THREE.BoxGeometry(0.14, 0.55, 0.16);
      armGeo.translate(0, -0.27, 0);
      const armL = new THREE.Mesh(armGeo, bodyMat(0x33302a));
      armL.position.set(-0.42, 1.32, 0);
      const armR = new THREE.Mesh(armGeo, bodyMat(0x33302a));
      armR.position.set(0.42, 1.32, 0);
      g.add(armL, armR);
      this.parts.armL = armL; this.parts.armR = armR;
    } else if (this.type === 'heavy') {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 1.9), bodyMat(0x4a1f24, 0xf87171, 0.3));
      hull.position.y = 1.15;
      g.add(hull);
      const treadGeo = new THREE.BoxGeometry(0.42, 0.55, 2.15);
      const treadL = new THREE.Mesh(treadGeo, bodyMat(0x1c1c22));
      treadL.position.set(-0.85, 0.42, 0);
      const treadR = new THREE.Mesh(treadGeo, bodyMat(0x1c1c22));
      treadR.position.set(0.85, 0.42, 0);
      g.add(treadL, treadR);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.3, 8), bodyMat(0x2a2a32, 0xf87171, 0.6));
      cannon.rotation.x = Math.PI / 2;
      cannon.position.set(0, 1.35, 1.1);
      g.add(cannon);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4455 }));
      eye.position.set(0, 1.75, 0.6);
      g.add(eye);
      this.parts.hull = hull;
    } else if (this.type === 'shield') {
      const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), bodyMat(0x1e3a5f, 0x93c5fd, 1.4));
      body.position.y = 1.2;
      g.add(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.045, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0x93c5fd }));
      ring.position.y = 1.2;
      g.add(ring);
      this.parts.ring = ring; this.parts.body = body;
      const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1),
        new THREE.MeshBasicMaterial({
          color: 0x60a5fa, transparent: true, opacity: 0.35, wireframe: true,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }));
      shell.position.y = 1.2;
      g.add(shell);
      this.parts.shell = shell;
      const glow = makeGlowSprite(0x93c5fd, 1.8);
      glow.position.y = 1.2;
      g.add(glow);
    } else { // boss
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.5, 1.7), bodyMat(0x3b1f4e, 0xf0abfc, 0.4));
      hull.position.y = 2.5;
      g.add(hull);
      const shoulderGeo = new THREE.BoxGeometry(0.7, 0.9, 1.2);
      const shL = new THREE.Mesh(shoulderGeo, bodyMat(0x2a1638, 0xe879f9, 0.5));
      shL.position.set(-1.5, 2.7, 0);
      const shR = new THREE.Mesh(shoulderGeo, bodyMat(0x2a1638, 0xe879f9, 0.5));
      shR.position.set(1.5, 2.7, 0);
      g.add(shL, shR);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.7), bodyMat(0x1c0f26, 0xf0abfc, 0.9));
      head.position.y = 3.6;
      g.add(head);
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.1),
        new THREE.MeshBasicMaterial({ color: 0xff22cc }));
      eye.position.set(0, 3.62, 0.36);
      g.add(eye);
      const legGeo = new THREE.CylinderGeometry(0.28, 0.36, 1.9, 8);
      legGeo.translate(0, -0.95, 0);
      const legL = new THREE.Mesh(legGeo, bodyMat(0x241430));
      legL.position.set(-0.7, 1.85, 0);
      const legR = new THREE.Mesh(legGeo, bodyMat(0x241430));
      legR.position.set(0.7, 1.85, 0);
      g.add(legL, legR);
      this.parts.legL = legL; this.parts.legR = legR;
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xff44dd }));
      core.position.set(0, 2.5, 0.9);
      g.add(core);
      this.parts.core = core;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.06, 6, 32),
        new THREE.MeshBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.8 }));
      ring.position.y = 2.5;
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      this.parts.ring = ring;
      const glow = makeGlowSprite(0xf0abfc, 5);
      glow.position.y = 2.5;
      g.add(glow);
    }

    // health bar
    const barGroup = new THREE.Group();
    const width = this.type === 'boss' ? 2.6 : 1.15;
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(width, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x060a12, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }),
    );
    barGroup.add(bg);
    const fillGeo = new THREE.PlaneGeometry(width, 0.1);
    fillGeo.translate(width / 2, 0, 0);
    const fillMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, depthTest: false, transparent: true, depthWrite: false });
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.position.x = -width / 2;
    fill.position.z = 0.01;
    barGroup.add(fill);
    let shieldFill: THREE.Mesh | undefined;
    let shieldMat: THREE.MeshBasicMaterial | undefined;
    if (this.maxShield > 0) {
      const sGeo = new THREE.PlaneGeometry(width, 0.07);
      sGeo.translate(width / 2, 0, 0);
      shieldMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, depthTest: false, transparent: true, depthWrite: false });
      shieldFill = new THREE.Mesh(sGeo, shieldMat);
      shieldFill.position.set(-width / 2, 0.13, 0.01);
      barGroup.add(shieldFill);
    }
    barGroup.renderOrder = 20;
    const barY = this.type === 'boss' ? 4.6 : this.type === 'heavy' ? 2.5 : this.type === 'scout' ? 1.9 : 2.1;
    barGroup.position.y = barY;
    g.add(barGroup);
    this.bar = { group: barGroup, fill, fillMat, shieldFill, shieldMat };

    // frost overlay for cryo slow
    if (this.frostSprite) { this.frostSprite.removeFromParent(); this.frostSprite = null; }
    const frost = makeGlowSprite(0x9be8ff, this.type === 'boss' ? 3.4 : 1.6);
    frost.position.y = this.type === 'boss' ? 2.5 : 1.1;
    frost.visible = false;
    g.add(frost);
    this.frostSprite = frost;
  }

  get position() { return this.pos; }
  get height() { return this.type === 'boss' ? 2.5 : 1.1; }

  /** Returns true if this hit killed the enemy. */
  damage(amount: number, ignoreArmor = false): boolean {
    if (!this.alive) return false;
    let dmg = amount;
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      dmg -= absorbed;
      if (this.shield <= 0 && this.bar.shieldFill) this.bar.shieldFill.visible = false;
    }
    if (dmg > 0) {
      const reduced = ignoreArmor ? dmg : Math.max(dmg * 0.25, dmg - this.def.armor);
      this.hp -= reduced;
    }
    if (this.hp <= 0) { this.alive = false; return true; }
    return false;
  }

  applySlow(mult: number, duration: number) {
    this.slowMult = Math.min(this.slowMult === 1 ? mult : Math.min(this.slowMult, mult), mult);
    this.slowT = Math.max(this.slowT, duration);
  }

  update(dt: number, _t: number, ctx: EnemyCtx): 'none' | 'reached' | 'killed' {
    if (!this.alive) return 'killed';
    this.animT += dt;

    // slow decay
    if (this.slowT > 0) {
      this.slowT -= dt;
      if (this.slowT <= 0) this.slowMult = 1;
    }
    if (this.frostSprite) this.frostSprite.visible = this.slowT > 0;

    // move along path
    const speed = this.def.speed * this.slowMult;
    this.dist += speed * dt;

    if (this.dist >= PATH_DATA[this.pathIdx].travel) {
      ctx.onReactorHit(this.def.dmgToReactor, this.pos);
      return 'reached';
    }

    pointAtPath(this.pathIdx, Math.max(0, this.dist), _pos, _dir);
    // lateral lane offset
    _tmp.set(-_dir.z, 0, _dir.x).multiplyScalar(this.lane);
    _pos.add(_tmp);
    this.pos.copy(_pos);
    this.group.position.copy(_pos);
    this.group.rotation.y = Math.atan2(_dir.x, _dir.z);

    // per-type animation
    const at = this.animT;
    if (this.type === 'scout' || this.type === 'shield') {
      this.group.position.y = Math.sin(at * 3.2) * 0.14;
      const ring = this.parts.ring;
      if (ring) { ring.rotation.x = at * 2.4; ring.rotation.y = at * 1.7; }
      const body = this.parts.body;
      if (body) body.rotation.y = at * 3;
      if (this.parts.shell) {
        this.parts.shell.rotation.y = -at * 1.4;
        const s = 1 + Math.sin(at * 5) * 0.05;
        this.parts.shell.scale.setScalar(s);
        const m = (this.parts.shell as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = 0.18 + 0.25 * (this.maxShield > 0 ? this.shield / this.maxShield : 0);
      }
    } else if (this.type === 'assault') {
      const sw = Math.sin(at * 7) * 0.6;
      if (this.parts.legL) this.parts.legL.rotation.x = sw;
      if (this.parts.legR) this.parts.legR.rotation.x = -sw;
      if (this.parts.armL) this.parts.armL.rotation.x = -sw * 0.7;
      if (this.parts.armR) this.parts.armR.rotation.x = sw * 0.7;
      this.group.position.y = Math.abs(Math.sin(at * 7)) * 0.06;
    } else if (this.type === 'heavy') {
      this.group.position.y = Math.sin(at * 4) * 0.03;
      if (this.parts.hull) this.parts.hull.rotation.z = Math.sin(at * 4) * 0.02;
    } else if (this.type === 'boss') {
      const sw = Math.sin(at * 2.6) * 0.35;
      if (this.parts.legL) this.parts.legL.rotation.x = sw;
      if (this.parts.legR) this.parts.legR.rotation.x = -sw;
      this.group.position.y = Math.abs(Math.sin(at * 2.6)) * 0.1;
      if (this.parts.ring) this.parts.ring.rotation.z = at * 1.5;
      if (this.parts.core) {
        const pulse = 1 + Math.sin(at * 6) * 0.15;
        this.parts.core.scale.setScalar(pulse);
      }
      // EMP pulse
      this.empTimer -= dt;
      if (this.empTimer <= 0) {
        this.empTimer = 9;
        ctx.onEmp(this.pos, 7);
      }
    }

    // health bar
    const ratio = Math.max(0, this.hp / this.maxHp);
    this.bar.group.quaternion.copy(ctx.camera.quaternion);
    this.bar.fill.scale.x = ratio;
    this.bar.fillMat.color.setHSL(0.33 * ratio, 0.9, 0.55);
    if (this.bar.shieldFill && this.bar.shieldMat) {
      this.bar.shieldFill.visible = this.shield > 0;
      this.bar.shieldFill.scale.x = Math.max(0, this.shield / this.maxShield);
    }

    return 'none';
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = (m as any).material;
      if (mat && mat.dispose && !(mat as any).__shared) mat.dispose();
    });
  }
}

function makeGlowSprite(color: number, scale: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({
    map: tex, color, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(scale);
  return s;
}

// ---------------------------------------------------------------------------
// Manager with pooling
// ---------------------------------------------------------------------------
export class EnemyManager {
  list: Enemy[] = [];
  private pool = new Map<EnemyTypeId, Enemy[]>();
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  spawn(type: EnemyTypeId, pathIdx: number, wave: number): Enemy {
    let pool = this.pool.get(type);
    if (!pool) { pool = []; this.pool.set(type, pool); }
    let e = pool.pop();
    if (!e) {
      e = new Enemy();
      this.scene.add(e.group);
    }
    e.spawn(type, pathIdx, wave);
    this.list.push(e);
    return e;
  }

  remove(e: Enemy) {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    e.alive = false;
    e.group.visible = false;
    if (e.pooled) return;
    e.pooled = true;
    const pool = this.pool.get(e.type) ?? [];
    pool.push(e);
    this.pool.set(e.type, pool);
  }

  update(dt: number, t: number, ctx: EnemyCtx) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      const status = e.update(dt, t, ctx);
      if (status === 'reached') {
        this.list.splice(i, 1);
        this.remove(e);
      } else if (status === 'killed') {
        // safety net: killed elsewhere this frame (already pooled by killEnemy)
        this.list.splice(i, 1);
        if (!e.pooled) this.remove(e);
      }
    }
  }

  clear() {
    for (const e of [...this.list]) this.remove(e);
  }

  get count() { return this.list.length; }
}

