import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Pooled particle system (single THREE.Points draw call)
// ---------------------------------------------------------------------------
const MAX_PARTICLES = 2400;

interface Particle {
  life: number; maxLife: number;
  vx: number; vy: number; vz: number;
  gravity: number; drag: number;
  size: number;
  r: number; g: number; b: number;
}

export class ParticleSystem {
  points: THREE.Points;
  private positions: Float32Array;
  private colors: Float32Array;
  private particles: Particle[] = [];
  private free: number[] = [];

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -9999;
      this.free.push(MAX_PARTICLES - 1 - i);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.32, vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number,
    color: THREE.Color, life: number, gravity = 0, drag = 0) {
    if (this.free.length === 0) return;
    const i = this.free.pop()!;
    this.positions[i * 3] = x; this.positions[i * 3 + 1] = y; this.positions[i * 3 + 2] = z;
    this.colors[i * 3] = color.r; this.colors[i * 3 + 1] = color.g; this.colors[i * 3 + 2] = color.b;
    this.particles[i] = { life, maxLife: life, vx, vy, vz, gravity, drag, size: 1, r: color.r, g: color.g, b: color.b };
  }

  burst(pos: THREE.Vector3, color: THREE.Color, count: number, speed: number, life: number, gravity = -6, drag = 1.5) {
    for (let i = 0; i < count; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.35 + Math.random() * 0.65);
      this.spawn(
        pos.x, pos.y, pos.z,
        s * Math.sin(ph) * Math.cos(th), Math.abs(s * Math.cos(ph)) * 0.9 + speed * 0.15, s * Math.sin(ph) * Math.sin(th),
        color, life * (0.6 + Math.random() * 0.7), gravity, drag,
      );
    }
  }

  update(dt: number) {
    const pos = this.positions;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p || p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        pos[i * 3 + 1] = -9999;
        this.particles[i] = undefined as any;
        this.free.push(i);
        continue;
      }
      p.vy += p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d; p.vy *= d; p.vz *= d;
      pos[i * 3] += p.vx * dt;
      pos[i * 3 + 1] += p.vy * dt;
      pos[i * 3 + 2] += p.vz * dt;
      const f = p.life / p.maxLife;
      this.colors[i * 3] = p.r * f; this.colors[i * 3 + 1] = p.g * f; this.colors[i * 3 + 2] = p.b * f;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Transient meshes: shockwave rings, beams, arcs, flashes — all pooled/updated
// ---------------------------------------------------------------------------
interface FadingMesh {
  mesh: THREE.Mesh | THREE.Line;
  life: number; maxLife: number;
  kind: 'ring' | 'beam' | 'arc' | 'flash';
  grow?: number;       // ring expansion speed
  baseOpacity: number;
}

export class EffectsManager {
  private fading: FadingMesh[] = [];
  private scene: THREE.Scene;
  private shakeTime = 0;
  private shakeAmp = 0;
  shakeEnabled = true;
  private ringGeo = new THREE.RingGeometry(0.85, 1, 32);
  private flashTex: THREE.Texture;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    // radial gradient texture for flashes / glows
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.flashTex = new THREE.CanvasTexture(c);
  }

  get shakeOffset(): THREE.Vector3 {
    if (this.shakeTime <= 0 || !this.shakeEnabled) return new THREE.Vector3();
    const a = this.shakeAmp * Math.min(1, this.shakeTime / 0.25);
    return new THREE.Vector3(
      (Math.random() - 0.5) * a, (Math.random() - 0.5) * a * 0.6, (Math.random() - 0.5) * a,
    );
  }

  shake(amp: number, time = 0.35) {
    if (!this.shakeEnabled) return;
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  addShocked(m: FadingMesh) { this.fading.push(m); }

  ring(pos: THREE.Vector3, color: number, startScale: number, grow: number, life: number, opacity = 0.8) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(pos);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.fading.push({ mesh, life, maxLife: life, kind: 'ring', grow, baseOpacity: opacity });
  }

  flash(pos: THREE.Vector3, color: number, scale: number, life = 0.18) {
    const mat = new THREE.SpriteMaterial({
      map: this.flashTex, color, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.setScalar(scale);
    this.scene.add(s);
    this.fading.push({ mesh: s as any, life, maxLife: life, kind: 'flash', baseOpacity: 1 });
  }

  /** Cylinder beam from a to b that fades quickly (railgun / laser impact). */
  beam(a: THREE.Vector3, b: THREE.Vector3, color: number, radius: number, life = 0.18) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(radius, radius, len, 6, 1, true);
    geo.translate(0, len / 2, 0);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(a);
    mesh.lookAt(b);
    this.scene.add(mesh);
    this.fading.push({ mesh, life, maxLife: life, kind: 'beam', baseOpacity: 0.9 });
  }

  /** Jagged lightning arc between two points. */
  arc(a: THREE.Vector3, b: THREE.Vector3, color: number, life = 0.14, segments = 7) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      if (i > 0 && i < segments) {
        p.x += (Math.random() - 0.5) * 0.7;
        p.y += (Math.random() - 0.5) * 0.7;
        p.z += (Math.random() - 0.5) * 0.7;
      }
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.fading.push({ mesh: line, life, maxLife: life, kind: 'arc', baseOpacity: 1 });
  }

  /** Small constructive sparkle burst (build/sell feedback). */
  burstSafe(pos: THREE.Vector3, color: number) {
    // particles are owned by the game; burst via ring+flash instead
    this.ring(new THREE.Vector3(pos.x, 0.3, pos.z), color, 0.4, 6, 0.35, 0.6);
    this.flash(pos, color, 1.6, 0.18);
  }

  explosion(pos: THREE.Vector3, scale: number, particles: ParticleSystem, color = 0xffa94d) {
    const c = new THREE.Color(color);
    particles.burst(pos, c, Math.round(26 * scale), 7 * scale, 0.7, -8, 1.2);
    particles.burst(pos, new THREE.Color(0xffffff), Math.round(8 * scale), 4 * scale, 0.3, -2, 2);
    this.flash(pos, color, 3.2 * scale, 0.16);
    this.ring(new THREE.Vector3(pos.x, 0.15, pos.z), color, 0.5, 14 * scale, 0.4, 0.5);
    this.shake(0.14 * scale, 0.25);
  }

  update(dt: number) {
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    if (this.shakeTime === 0) this.shakeAmp = 0;
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const f = this.fading[i];
      f.life -= dt;
      const t = Math.max(0, f.life / f.maxLife);
      const mat = (f.mesh as any).material as THREE.Material & { opacity: number };
      mat.opacity = f.baseOpacity * t;
      if (f.kind === 'ring' && f.grow) {
        f.mesh.scale.addScalar(f.grow * dt);
      } else if (f.kind === 'beam') {
        (f.mesh as THREE.Mesh).scale.x = (f.mesh as THREE.Mesh).scale.z = Math.max(0.05, t);
      }
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        const m = (f.mesh as any).material;
        if (Array.isArray(m)) m.forEach((x: THREE.Material) => x.dispose()); else m.dispose();
        if (f.kind === 'beam' || f.kind === 'arc') (f.mesh as THREE.Mesh).geometry.dispose();
        this.fading.splice(i, 1);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Floating damage / credit numbers (DOM based, pooled)
// ---------------------------------------------------------------------------
interface FloatText {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  life: number; maxLife: number;
  vy: number;
}

export class FloatingTextLayer {
  private texts: FloatText[] = [];
  private layer: HTMLDivElement;
  private camera: THREE.Camera;
  private pool: HTMLDivElement[] = [];

  constructor(container: HTMLElement, camera: THREE.Camera) {
    this.camera = camera;
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
    container.appendChild(this.layer);
  }

  spawn(pos: THREE.Vector3, text: string, color: string, size = 13) {
    let el = this.pool.pop();
    if (!el) {
      el = document.createElement('div');
      this.layer.appendChild(el);
    }
    el.textContent = text;
    el.style.cssText = `position:absolute;color:${color};font-weight:700;font-size:${size}px;` +
      `font-family:'Rajdhani','Segoe UI',sans-serif;text-shadow:0 0 6px ${color};will-change:transform,opacity;` +
      `transform:translate(-50%,-50%);letter-spacing:0.5px;`;
    el.style.opacity = '1';
    this.texts.push({ el, pos: pos.clone(), life: 0.9, maxLife: 0.9, vy: 1.6 });
  }

  update(dt: number) {
    const v = new THREE.Vector3();
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) {
        t.el.style.opacity = '0';
        this.pool.push(t.el);
        this.texts.splice(i, 1);
        continue;
      }
      t.pos.y += t.vy * dt;
      v.copy(t.pos).project(this.camera);
      if (v.z > 1) { t.el.style.opacity = '0'; continue; }
      const x = (v.x * 0.5 + 0.5) * this.layer.clientWidth;
      const y = (-v.y * 0.5 + 0.5) * this.layer.clientHeight;
      t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%,-50%)`;
      t.el.style.opacity = String(Math.min(1, t.life / (t.maxLife * 0.5)));
    }
  }

  dispose() { this.layer.remove(); }
}