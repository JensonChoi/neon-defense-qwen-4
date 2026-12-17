import * as THREE from 'three';
import {
  TOWERS, CRYO_SLOW, TESLA_CHAINS, TESLA_CHAIN_RANGE, TESLA_FALLOFF, MISSILE_SPLASH, SELL_RATIO, SLOTS,
} from './config';
import type { TowerTypeId, TowerInfo } from './types';
import type { Enemy } from './enemies';
import type { ParticleSystem, EffectsManager } from './effects';

let nextTowerId = 1;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export interface TowerCtx {
  particles: ParticleSystem;
  effects: EffectsManager;
  damageEnemy: (e: Enemy, amount: number, ignoreArmor: boolean, source?: Tower) => void;
  splashDamage: (pos: THREE.Vector3, radius: number, amount: number, source?: Tower) => void;
  fireBolt: (from: THREE.Vector3, target: Enemy, damage: number) => void;
  fireMissile: (from: THREE.Vector3, target: Enemy, damage: number, splash: number) => void;
  playSound: (name: string) => void;
}

export class Tower {
  id = nextTowerId++;
  type: TowerTypeId;
  level = 0;
  x: number; z: number;
  pos = new THREE.Vector3();
  group = new THREE.Group();
  head = new THREE.Group();
  pips: THREE.Mesh[] = [];
  cooldown = 0;
  kills = 0;
  disabledT = 0;
  invested: number;
  aimAngle = 0;
  private built = false;

  constructor(type: TowerTypeId, x: number, z: number) {
    this.type = type;
    this.x = x; this.z = z;
    this.pos.set(x, 0, z);
    this.invested = TOWERS[type].levels[0].cost;
  }

  get def() { return TOWERS[this.type]; }
  get stats() { return this.def.levels[this.level]; }
  get maxLevel() { return this.level >= 2; }

  info(): TowerInfo {
    const s = this.stats;
    return {
      id: this.id, type: this.type, level: this.level,
      damage: s.damage, rate: s.rate, range: s.range,
      kills: this.kills,
      upgradeCost: this.maxLevel ? null : this.def.levels[this.level + 1].cost,
      sellValue: Math.round(this.invested * SELL_RATIO),
      special: this.level === 2 ? (s.special ?? null) : null,
    };
  }

  upgrade() {
    if (this.maxLevel) return;
    this.level++;
    this.invested += this.def.levels[this.level].cost;
    const pipMat = new THREE.MeshBasicMaterial({ color: this.def.color });
    const pip = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), pipMat);
    const a = (this.pips.length / 3) * Math.PI * 2 + Math.PI * 0.5;
    pip.position.set(Math.cos(a) * 1.15, 0.55, Math.sin(a) * 1.15);
    this.group.add(pip);
    this.pips.push(pip);
    this.group.scale.setScalar(1 + this.level * 0.07);
  }

  disable(duration: number) {
    this.disabledT = Math.max(this.disabledT, duration);
  }

  muzzlePoint(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.pos);
    out.y += 1.35;
    out.x += Math.sin(this.aimAngle) * 0.7;
    out.z += Math.cos(this.aimAngle) * 0.7;
    return out;
  }

  build(scene: THREE.Scene) {
    if (this.built) return;
    this.built = true;
    const g = this.group;
    g.position.copy(this.pos);
    const color = this.def.color;

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.4, metalness: 0.8 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x0c1220, roughness: 0.35, metalness: 0.7, emissive: color, emissiveIntensity: 0.9,
    });
    const glowMat = new THREE.MeshBasicMaterial({ color });

    // shared platform
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.35, 6), baseMat);
    plat.position.y = 0.3;
    g.add(plat);
    const platRing = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.045, 6, 6), glowMat);
    platRing.rotation.x = -Math.PI / 2;
    platRing.position.y = 0.5;
    g.add(platRing);

    const head = this.head;
    g.add(head);

    if (this.type === 'laser') {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.9, 6), baseMat);
      column.position.y = 0.9;
      head.add(column);
      const turret = new THREE.Group();
      turret.position.y = 1.45;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.7), accentMat);
      turret.add(housing);
      const barrelGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.85, 6);
      barrelGeo.rotateX(Math.PI / 2);
      for (const ox of [-0.16, 0.16]) {
        const barrel = new THREE.Mesh(barrelGeo, glowMat);
        barrel.position.set(ox, 0.02, 0.5);
        turret.add(barrel);
      }
      head.add(turret);
      this.parts.turret = turret;
    } else if (this.type === 'missile') {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 0.8, 6), baseMat);
      column.position.y = 0.85;
      head.add(column);
      const pod = new THREE.Group();
      pod.position.y = 1.4;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.55, 0.9), accentMat);
      box.rotation.x = -0.35;
      pod.add(box);
      const tubeGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.3, 8);
      for (const [ox, oy] of [[-0.2, 0.15], [0.2, 0.15], [-0.2, -0.12], [0.2, -0.12]] as const) {
        const tube = new THREE.Mesh(tubeGeo, glowMat);
        tube.rotation.x = Math.PI / 2 - 0.35;
        tube.position.set(ox, oy + 0.1, 0.42);
        pod.add(tube);
      }
      head.add(pod);
      this.parts.turret = pod;
    } else if (this.type === 'tesla') {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 1.3, 6), baseMat);
      column.position.y = 1.1;
      head.add(column);
      const coilGeo = new THREE.TorusGeometry(0.3, 0.05, 6, 14);
      for (let i = 0; i < 3; i++) {
        const coil = new THREE.Mesh(coilGeo, accentMat);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = 1.0 + i * 0.3;
        coil.scale.setScalar(1 - i * 0.18);
        head.add(coil);
      }
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 12), glowMat);
      orb.position.y = 2.05;
      head.add(orb);
      this.parts.orb = orb;
    } else if (this.type === 'railgun') {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.48, 0.8, 6), baseMat);
      column.position.y = 0.85;
      head.add(column);
      const turret = new THREE.Group();
      turret.position.y = 1.35;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.8), accentMat);
      turret.add(housing);
      const railGeo = new THREE.BoxGeometry(0.09, 0.12, 1.7);
      for (const ox of [-0.14, 0.14]) {
        const rail = new THREE.Mesh(railGeo, glowMat);
        rail.position.set(ox, 0.05, 0.75);
        turret.add(rail);
      }
      const charge = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), glowMat);
      charge.position.set(0, 0.28, 0.1);
      turret.add(charge);
      head.add(turret);
      this.parts.turret = turret;
    } else { // cryo
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.44, 0.9, 6), baseMat);
      column.position.y = 0.95;
      head.add(column);
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0),
        new THREE.MeshStandardMaterial({
          color: 0x123244, roughness: 0.15, metalness: 0.3,
          emissive: color, emissiveIntensity: 1.4, transparent: true, opacity: 0.92,
        }));
      crystal.position.y = 1.85;
      head.add(crystal);
      this.parts.crystal = crystal;
      const shardGeo = new THREE.OctahedronGeometry(0.12, 0);
      this.parts.shards = new THREE.Group();
      this.parts.shards.position.y = 1.85;
      for (let i = 0; i < 3; i++) {
        const shard = new THREE.Mesh(shardGeo, glowMat);
        const a = (i / 3) * Math.PI * 2;
        shard.position.set(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8);
        this.parts.shards.add(shard);
      }
      head.add(this.parts.shards);
    }

    scene.add(g);
  }

  animate(dt: number, t: number) {
    if (this.type === 'tesla') {
      const orb = this.parts.orb as THREE.Mesh;
      if (orb) {
        const m = orb.material as THREE.MeshBasicMaterial;
        m.color.setHex(this.disabledT > 0 ? 0x444455 : this.def.color);
        orb.scale.setScalar(1 + Math.sin(t * 6) * 0.12);
      }
    } else if (this.type === 'cryo') {
      const c = this.parts.crystal as THREE.Mesh;
      if (c) { c.rotation.y += dt * 1.2; c.position.y = 1.85 + Math.sin(t * 2) * 0.08; }
      const s = this.parts.shards as THREE.Group;
      if (s) s.rotation.y -= dt * 1.8;
    } else {
      const turret = this.parts.turret as THREE.Group | undefined;
      if (turret) {
        // smooth aim
        let diff = this.aimAngle - turret.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        turret.rotation.y += diff * Math.min(1, dt * 8);
      }
    }
    for (const pip of this.pips) pip.rotation.y += dt * 2;
  }

  private parts: Record<string, THREE.Object3D> = {};
}

// ---------------------------------------------------------------------------

export class TowerManager {
  towers: Tower[] = [];
  private scene: THREE.Scene;
  private rangePreview: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.rangePreview = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1, 48),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee, transparent: true, opacity: 0.55,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    this.rangePreview.rotation.x = -Math.PI / 2;
    this.rangePreview.position.y = 0.25;
    this.rangePreview.visible = false;
    scene.add(this.rangePreview);
  }

  build(slotIdx: number, type: TowerTypeId): Tower {
    const [x, z] = [x0(slotIdx), z0(slotIdx)];
    const t = new Tower(type, x, z);
    t.build(this.scene);
    this.towers.push(t);
    return t;
  }

  remove(t: Tower) {
    const i = this.towers.indexOf(t);
    if (i >= 0) this.towers.splice(i, 1);
    this.scene.remove(t.group);
    t.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  towerAt(x: number, z: number, r = 1.6): Tower | undefined {
    for (const t of this.towers) {
      if (Math.hypot(t.x - x, t.z - z) < r) return t;
    }
    return undefined;
  }

  showRange(x: number, z: number, range: number, color?: number) {
    this.rangePreview.visible = true;
    this.rangePreview.position.set(x, 0.25, z);
    this.rangePreview.scale.setScalar(range);
    (this.rangePreview.material as THREE.MeshBasicMaterial).color.setHex(color ?? 0x22d3ee);
  }

  hideRange() { this.rangePreview.visible = false; }

  update(dt: number, t: number, enemies: Enemy[], ctx: TowerCtx) {
    for (const tower of this.towers) {
      tower.animate(dt, t);

      if (tower.disabledT > 0) {
        tower.disabledT -= dt;
        if (Math.random() < dt * 8) {
          ctx.particles.spawn(
            tower.x + (Math.random() - 0.5), 1 + Math.random(), tower.z + (Math.random() - 0.5),
            0, 1.5, 0, new THREE.Color(0xffe87a), 0.3, -4, 1,
          );
        }
        continue;
      }

      tower.cooldown -= dt;

      if (tower.type === 'cryo') {
        // aura tick: damage + slow everything in range
        if (tower.cooldown <= 0) {
          tower.cooldown = 1 / tower.stats.rate;
          let hit = 0;
          for (const e of enemies) {
            if (!e.alive) continue;
            const d = Math.hypot(e.position.x - tower.x, e.position.z - tower.z);
            if (d <= tower.stats.range) {
              e.applySlow(CRYO_SLOW[tower.level], 1.1);
              ctx.damageEnemy(e, tower.stats.damage, true, tower);
              hit++;
            }
          }
          if (hit > 0) {
            ctx.effects.ring(new THREE.Vector3(tower.x, 0.3, tower.z), 0x7dd3fc,
              0.6, tower.stats.range * 3.2, 0.45, 0.35);
            ctx.playSound('cryo');
          }
        }
        continue;
      }

      // find target: enemy furthest along its path within range
      let best: Enemy | null = null;
      let bestDist = -1;
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.position.x - tower.x, e.position.z - tower.z);
        if (d <= tower.stats.range && e.dist > bestDist) {
          bestDist = e.dist;
          best = e;
        }
      }
      if (!best) continue;

      tower.aimAngle = Math.atan2(best.position.x - tower.x, best.position.z - tower.z);
      if (tower.cooldown > 0) continue;
      tower.cooldown = 1 / tower.stats.rate;

      const muzzle = tower.muzzlePoint(_v1);
      ctx.effects.flash(muzzle, this.def(tower).color, 0.8, 0.08);

      if (tower.type === 'laser') {
        const shots = tower.level === 2 ? 2 : 1;   // TWIN BARRAGE
        for (let i = 0; i < shots; i++) {
          ctx.fireBolt(muzzle, best, tower.stats.damage);
        }
        ctx.playSound('laser');
      } else if (tower.type === 'missile') {
        ctx.fireMissile(muzzle, best, tower.stats.damage, MISSILE_SPLASH[tower.level]);
        ctx.playSound('missile');
      } else if (tower.type === 'tesla') {
        this.fireTesla(tower, best, enemies, ctx);
      } else if (tower.type === 'railgun') {
        this.fireRail(tower, best, enemies, ctx);
      }
    }
  }

  private fireTesla(tower: Tower, first: Enemy, enemies: Enemy[], ctx: TowerCtx) {
    const chains = TESLA_CHAINS[tower.level];
    const hitSet = new Set<Enemy>();
    let current = first;
    let damage = tower.stats.damage;
    let from = tower.muzzlePoint(_v1.clone());
    from.y += 0.7;
    ctx.playSound('tesla');
    for (let i = 0; i < chains && current; i++) {
      hitSet.add(current);
      const to = current.position.clone();
      to.y += current.height * 0.8;
      ctx.effects.arc(from, to, 0xc4b5fd, 0.15, 8);
      ctx.particles.burst(to, new THREE.Color(0xa78bfa), 5, 3, 0.3, -2, 2);
      ctx.damageEnemy(current, damage, false, tower);
      damage *= TESLA_FALLOFF;
      from = to;
      // next chain target: nearest unhit enemy within chain range
      let next: Enemy | null = null;
      let nd = TESLA_CHAIN_RANGE;
      for (const e of enemies) {
        if (!e.alive || hitSet.has(e)) continue;
        const d = Math.hypot(e.position.x - current.position.x, e.position.z - current.position.z);
        if (d < nd) { nd = d; next = e; }
      }
      current = next as Enemy;
    }
  }

  private fireRail(tower: Tower, target: Enemy, enemies: Enemy[], ctx: TowerCtx) {
    const from = tower.muzzlePoint(_v1.clone());
    from.y += 0.2;
    const dir = _v2.subVectors(target.position, from);
    dir.y = 0;
    dir.normalize();
    const range = tower.stats.range;
    const end = new THREE.Vector3().copy(from).addScaledVector(dir, range);
    end.y = from.y;
    ctx.effects.beam(from, end, 0xe879f9, 0.12 + tower.level * 0.04, 0.22);
    ctx.effects.flash(from, 0xe879f9, 1.6, 0.12);
    ctx.playSound('rail');
    ctx.effects.shake(0.06, 0.15);
    // pierce: damage every enemy near the line
    for (const e of enemies) {
      if (!e.alive) continue;
      _v1.subVectors(e.position, from);
      _v1.y = 0;
      const proj = _v1.dot(dir);
      if (proj < 0 || proj > range) continue;
      const perp = Math.sqrt(Math.max(0, _v1.lengthSq() - proj * proj));
      if (perp < 0.95 + e.def.radius * 0.5) {
        ctx.damageEnemy(e, tower.stats.damage, false, tower);
        ctx.particles.burst(e.position, new THREE.Color(0xe879f9), 8, 4, 0.35, -3, 2);
      }
    }
  }

  private def(t: Tower) { return TOWERS[t.type]; }

  clear() {
    for (const t of [...this.towers]) this.remove(t);
    this.towers = [];
  }
}

function x0(i: number) { return SLOTS[i][0]; }
function z0(i: number) { return SLOTS[i][1]; }