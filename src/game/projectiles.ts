import * as THREE from 'three';
import type { Enemy } from './enemies';
import type { ParticleSystem, EffectsManager } from './effects';

export interface ProjectileHitCtx {
  particles: ParticleSystem;
  effects: EffectsManager;
  damageEnemy: (e: Enemy, amount: number, ignoreArmor?: boolean) => void;
  splashDamage: (pos: THREE.Vector3, radius: number, amount: number) => void;
}

type ProjKind = 'bolt' | 'missile';

interface Projectile {
  active: boolean;
  kind: ProjKind;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  speed: number;
  targetId: number;
  damage: number;
  splash: number;
  life: number;
  smokeT: number;
  mesh: THREE.Group;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export class ProjectileManager {
  private scene: THREE.Scene;
  private pool: Projectile[] = [];
  private boltGeo = new THREE.CapsuleGeometry(0.07, 0.55, 2, 6);
  private missileGeo = new THREE.ConeGeometry(0.14, 0.6, 6);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.boltGeo.rotateX(Math.PI / 2); // point along +Z
  }

  private acquire(kind: ProjKind): Projectile {
    for (const p of this.pool) {
      if (!p.active && p.kind === kind) {
        p.active = true;
        p.mesh.visible = true;
        return p;
      }
    }
    const mesh = new THREE.Group();
    let mat: THREE.Material;
    if (kind === 'bolt') {
      mat = new THREE.MeshBasicMaterial({ color: 0x7df9ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
      const m = new THREE.Mesh(this.boltGeo, mat);
      mesh.add(m);
    } else {
      mat = new THREE.MeshBasicMaterial({ color: 0xffc9a0 });
      const body = new THREE.Mesh(this.missileGeo, mat);
      body.rotation.x = Math.PI / 2;
      mesh.add(body);
      const glow = new THREE.PointLight(0xff7a45, 3, 4);
      mesh.add(glow);
    }
    this.scene.add(mesh);
    const p: Projectile = {
      active: true, kind, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      speed: 0, targetId: 0, damage: 0, splash: 0, life: 0, smokeT: 0, mesh,
    };
    this.pool.push(p);
    return p;
  }

  fireBolt(from: THREE.Vector3, target: Enemy, damage: number) {
    const p = this.acquire('bolt');
    p.pos.copy(from);
    p.targetId = target.id;
    p.damage = damage;
    p.splash = 0;
    p.speed = 42;
    p.life = 2.5;
    _v1.subVectors(target.position, from).normalize();
    p.vel.copy(_v1).multiplyScalar(p.speed);
    p.mesh.position.copy(from);
    p.mesh.lookAt(_v2.copy(from).add(p.vel));
  }

  fireMissile(from: THREE.Vector3, target: Enemy, damage: number, splash: number) {
    const p = this.acquire('missile');
    p.pos.copy(from);
    p.targetId = target.id;
    p.damage = damage;
    p.splash = splash;
    p.speed = 10;
    p.life = 5;
    p.smokeT = 0;
    _v1.subVectors(target.position, from).normalize();
    p.vel.copy(_v1).multiplyScalar(p.speed);
    p.mesh.position.copy(from);
  }

  update(dt: number, enemies: Enemy[], ctx: ProjectileHitCtx) {
    // sub-step physics so fast projectiles never tunnel through enemies
    const steps = Math.max(1, Math.ceil(dt / 0.0167));
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      if (!this.step(sdt, enemies, ctx)) return;
    }
  }

  /** One physics sub-step. Returns false when the whole batch is done. */
  private step(dt: number, enemies: Enemy[], ctx: ProjectileHitCtx): boolean {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { this.deactivate(p); continue; }

      const target = enemies.find(e => e.id === p.targetId && e.alive);

      if (p.kind === 'bolt') {
        // slight homing so bolts stay satisfying
        if (target) {
          _v1.subVectors(target.position, p.pos).normalize().multiplyScalar(p.speed);
          p.vel.lerp(_v1, Math.min(1, dt * 10));
        }
        _v2.copy(p.pos); // previous position for swept collision
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);
        p.mesh.lookAt(_v2.copy(p.pos).add(p.vel));
        if (target) {
          const hitR = 0.45 + target.def.radius * 0.6;
          if (segSphereHit(_v2, p.pos, target.position, hitR)) {
            ctx.damageEnemy(target, p.damage);
            ctx.effects.flash(p.pos, 0x7df9ff, 0.9, 0.1);
            this.deactivate(p);
          }
        }
      } else {
        // missile: home toward target (or last known position)
        const desired = _v1;
        if (target) {
          desired.subVectors(target.position, p.pos);
        } else {
          desired.copy(p.vel).normalize();
        }
        desired.normalize();
        p.speed = Math.min(24, p.speed + 26 * dt);
        const steer = target ? Math.min(1, dt * 5.5) : 1;
        p.vel.lerp(desired.multiplyScalar(p.speed), steer);
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);
        p.mesh.lookAt(_v2.copy(p.pos).add(p.vel));
        // smoke trail
        p.smokeT -= dt;
        if (p.smokeT <= 0) {
          p.smokeT = 0.028;
          ctx.particles.spawn(
            p.pos.x, p.pos.y, p.pos.z,
            (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6 + 0.4, (Math.random() - 0.5) * 0.6,
            new THREE.Color(0x8899aa), 0.55 + Math.random() * 0.3, 0.6, 1.2,
          );
        }
        const hitRadius = target ? 0.5 + target.def.radius : 0.6;
        if (target && p.pos.distanceTo(target.position) < hitRadius + p.speed * dt) {
          this.explode(p, ctx, target.position);
        } else if (p.pos.y < 0.15) {
          this.explode(p, ctx, p.pos);
        }
      }
    }
    return true;
  }

  private explode(p: Projectile, ctx: ProjectileHitCtx, at: THREE.Vector3) {
    ctx.effects.explosion(at, p.splash > 3 ? 1.25 : 1.0, ctx.particles, 0xff7a45);
    if (p.splash > 0) {
      ctx.splashDamage(at, p.splash, p.damage);
    }
    this.deactivate(p);
  }

  private deactivate(p: Projectile) {
    p.active = false;
    p.mesh.visible = false;
  }

  clear() {
    for (const p of this.pool) this.deactivate(p);
  }
}

/** True if segment a→b passes within r of point c. */
function segSphereHit(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, r: number): boolean {
  _ab.subVectors(b, a);
  const lenSq = _ab.lengthSq();
  let t = lenSq > 0 ? _ac.subVectors(c, a).dot(_ab) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  _closest.copy(a).addScaledVector(_ab, t);
  return _closest.distanceToSquared(c) <= r * r;
}

const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _closest = new THREE.Vector3();