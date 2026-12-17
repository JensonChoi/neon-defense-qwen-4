import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import {
  START_CREDITS, REACTOR_MAX_HP, TOTAL_WAVES, PREP_TIME, WAVES, SLOTS, TOWERS,
  waveBonus, MAP_HALF, CREDIT_MULT,
} from './config';
import type {
  EnemyTypeId, GameCallbacks, HudState, Phase, Selection, Settings, TowerTypeId, TowerInfo,
} from './types';
import { buildEnvironment, type EnvironmentHandles } from './environment';
import { ParticleSystem, EffectsManager, FloatingTextLayer } from './effects';
import { EnemyManager, type Enemy } from './enemies';
import { TowerManager, type Tower } from './towers';
import { ProjectileManager, type ProjectileHitCtx } from './projectiles';
import { Minimap } from './minimap';
import { SoundManager } from './audio';

const SETTINGS_KEY = 'neon-defense-settings';
const BEST_KEY = 'neon-defense-best';

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { sound: true, music: true, bloom: true, shake: true, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { sound: true, music: true, bloom: true, shake: true };
}

function loadBest(): { wave: number; victory: boolean } {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { wave: 0, victory: false };
}

interface SpawnEntry { t: number; type: EnemyTypeId; path: number; }

const DEFAULT_CAM = { yaw: 0.42, pitch: 0.94, dist: 44 };
const MENU_CAM = { yaw: -1.2, pitch: 0.82, dist: 60 };

export class Game {
  // three
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private env!: EnvironmentHandles;
  private clock = new THREE.Clock();
  private elapsed = 0;

  // systems
  private particles: ParticleSystem;
  private effects: EffectsManager;
  private floatText: FloatingTextLayer;
  private enemies: EnemyManager;
  private towers: TowerManager;
  private projectiles: ProjectileManager;
  private sound = new SoundManager();
  private minimap: Minimap;

  // state
  private phase: Phase = 'menu';
  private paused = false;
  private speed = 1;
  private credits = START_CREDITS;
  private reactorHp = REACTOR_MAX_HP;
  private wave = 0;               // 1-based current/last wave
  private countdown = 0;
  private kills = 0;
  private comboCount = 0;
  private comboT = 0;
  private spawnQueue: SpawnEntry[] = [];
  private waveElapsed = 0;
  private settings: Settings = loadSettings();
  private best = loadBest();
  private selection: Selection | null = null;
  private buildType: TowerTypeId | null = null;

  // camera control
  private cam = { ...DEFAULT_CAM };
  private camTarget = { ...DEFAULT_CAM };
  private orbitTarget = new THREE.Vector3(0, 0, 0);
  private orbitTargetDesired = new THREE.Vector3(0, 0, 0);
  private keys = new Set<string>();
  private cinematicT = -1;
  private cinematicFrom = { ...MENU_CAM };

  // input
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragBtn = -1;
  private dragMoved = 0;
  private lastPX = 0;
  private lastPY = 0;
  private hoveredSlot = -1;
  private slotMarker: THREE.Group;
  private ghost: THREE.Group | null = null;

  // HUD plumbing
  private cb: GameCallbacks;
  private hudDirty = true;
  private hudTimer = 0;
  private lastHudJson = '';
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, cb: GameCallbacks) {
    this.container = container;
    this.cb = cb;

    // renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);
    // NOTE: cssText replaces ALL inline styles, so it must be applied before
    // setSize(). Otherwise the canvas loses its explicit width/height and gets
    // laid out at its raw drawing-buffer size (container size x pixel ratio)
    // anchored top-left, showing only a corner of the frame on HiDPI screens.
    this.renderer.domElement.style.cssText = 'position:absolute;inset:0;display:block;';
    this.renderer.setSize(container.clientWidth, container.clientHeight);

    // camera
    this.camera = new THREE.PerspectiveCamera(46, container.clientWidth / container.clientHeight, 0.5, 400);

    // post-processing
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(container.clientWidth, container.clientHeight), 0.55, 0.5, 0.6,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // world
    this.env = buildEnvironment(this.scene);
    this.particles = new ParticleSystem(this.scene);
    this.effects = new EffectsManager(this.scene);
    this.effects.shakeEnabled = this.settings.shake;
    this.floatText = new FloatingTextLayer(container, this.camera);
    this.enemies = new EnemyManager(this.scene);
    this.towers = new TowerManager(this.scene);
    this.projectiles = new ProjectileManager(this.scene);

    // selection marker (hover/selected slot highlight)
    this.slotMarker = new THREE.Group();
    const mRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.07, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    mRing.rotation.x = -Math.PI / 2;
    mRing.position.y = 0.3;
    this.slotMarker.add(mRing);
    const mDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.7, 24),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    mDisc.rotation.x = -Math.PI / 2;
    mDisc.position.y = 0.28;
    this.slotMarker.add(mDisc);
    this.slotMarker.visible = false;
    this.scene.add(this.slotMarker);

    // minimap
    this.minimap = new Minimap();
    this.minimap.canvas.style.cssText += 'position:absolute;right:14px;bottom:14px;border-radius:6px;pointer-events:none;';
    container.appendChild(this.minimap.canvas);

    this.applySettings(this.settings, false);
    this.bindEvents();
    // Sync camera aspect, renderer and composer with the container's real size
    // in case layout wasn't final when the Game was constructed.
    this.onResize();
    // Keep the view correct when the container is resized (window resize, zoom,
    // devtools, layout changes) — not just on window 'resize' events.
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(this.container);
    this.renderer.setAnimationLoop(() => this.frame());
    this.pushHud(true);
  }

  // -------------------------------------------------------------------------
  // events
  // -------------------------------------------------------------------------
  private bindEvents() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
  }

  private onContextMenu = (e: Event) => e.preventDefault();

  private onPointerDown = (e: PointerEvent) => {
    this.sound.init();
    this.dragBtn = e.button;
    this.dragMoved = 0;
    this.lastPX = e.clientX;
    this.lastPY = e.clientY;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent) => {
    const dx = e.clientX - this.lastPX;
    const dy = e.clientY - this.lastPY;
    this.lastPX = e.clientX;
    this.lastPY = e.clientY;
    if (this.dragBtn >= 0) this.dragMoved += Math.abs(dx) + Math.abs(dy);

    if (this.dragBtn === 2 && this.dragMoved > 4) {
      // rotate
      this.camTarget.yaw -= dx * 0.005;
      this.camTarget.pitch = THREE.MathUtils.clamp(this.camTarget.pitch + dy * 0.004, 0.45, 1.35);
      this.cinematicT = -1;
    }
    // hover detection (cheap; runs every move)
    this.updatePointerNDC(e);
    this.updateHover();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.dragBtn === e.button) {
      const wasDrag = this.dragMoved > 6;
      if (!wasDrag) {
        if (e.button === 0) this.handleClick(e);
        else if (e.button === 2) this.cancelSelection();
      }
      this.dragBtn = -1;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.camTarget.dist = THREE.MathUtils.clamp(this.camTarget.dist * (1 + Math.sign(e.deltaY) * 0.09), 18, 85);
    this.cinematicT = -1;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    this.keys.add(k);
    if (k === 'escape') this.cancelSelection();
    if (k === 'p') this.togglePause();
    if (k === ' ') this.startWaveNow();
    if (this.selection?.kind === 'slot') {
      const idx = ['1', '2', '3', '4', '5'].indexOf(k);
      if (idx >= 0) this.confirmBuild((['laser', 'missile', 'tesla', 'railgun', 'cryo'] as TowerTypeId[])[idx]);
    }
    if (k === 'u' && this.selection?.kind === 'tower') this.upgradeSelected();
    if (k === 'x' && this.selection?.kind === 'tower') this.sellSelected();
  };

  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()); };

  private onResize = () => {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  };

  private updatePointerNDC(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  }

  private pickSlot(): number {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.env.slotMeshes, false);
    if (hits.length) return hits[0].object.userData.slotIdx as number;
    return -1;
  }

  private pickTower(): Tower | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const groups = this.towers.towers.map(t => t.group);
    const hits = this.raycaster.intersectObjects(groups, true);
    if (!hits.length) return null;
    let o: THREE.Object3D | null = hits[0].object;
    while (o) {
      const t = this.towers.towers.find(tw => tw.group === o);
      if (t) return t;
      o = o.parent;
    }
    return null;
  }

  private updateHover() {
    if (this.phase !== 'prep' && this.phase !== 'wave') {
      this.renderer.domElement.style.cursor = 'default';
      return;
    }
    const slot = this.pickSlot();
    const tower = slot < 0 ? this.pickTower() : null;
    this.hoveredSlot = slot;
    this.renderer.domElement.style.cursor = (slot >= 0 || tower) ? 'pointer' : 'default';
  }

  private handleClick(e: PointerEvent) {
    this.sound.init();
    if (this.phase !== 'prep' && this.phase !== 'wave') return;
    this.updatePointerNDC(e);
    const slot = this.pickSlot();
    if (slot >= 0) {
      // clicking an occupied slot selects its tower
      const [x, z] = SLOTS[slot];
      const existing = this.towers.towerAt(x, z, 1.7);
      if (existing) { this.selectTower(existing); return; }
      this.selectSlot(slot);
      return;
    }
    const tower = this.pickTower();
    if (tower) { this.selectTower(tower); return; }
    this.cancelSelection();
  }

  // -------------------------------------------------------------------------
  // selection & building
  // -------------------------------------------------------------------------
  selectSlot(idx: number) {
    this.selection = { kind: 'slot', id: idx, x: SLOTS[idx][0], z: SLOTS[idx][1] };
    this.buildType = null;
    this.setGhost(null);
    const [x, z] = SLOTS[idx];
    this.slotMarker.visible = true;
    this.slotMarker.position.set(x, 0, z);
    this.towers.showRange(x, z, 6.5, 0x22d3ee);
    this.sound.play('click');
    this.hudDirty = true;
  }

  selectTower(t: Tower) {
    this.selection = { kind: 'tower', id: t.id, tower: t.info() };
    this.buildType = null;
    this.setGhost(null);
    this.slotMarker.visible = false;
    this.towers.showRange(t.x, t.z, t.stats.range, TOWERS[t.type].color);
    this.sound.play('click');
    this.hudDirty = true;
  }

  cancelSelection() {
    this.selection = null;
    this.buildType = null;
    this.setGhost(null);
    this.slotMarker.visible = false;
    this.towers.hideRange();
    this.hudDirty = true;
  }

  /** UI: hovering a build card shows a holographic preview. */
  setHoverBuild(type: TowerTypeId | null) {
    this.buildType = type;
    if (this.selection?.kind === 'slot' && type) {
      const [x, z] = SLOTS[this.selection.id];
      this.setGhost(type, x, z);
      this.towers.showRange(x, z, TOWERS[type].levels[0].range, TOWERS[type].color);
    } else {
      this.setGhost(null);
      if (this.selection?.kind === 'slot') {
        const [x, z] = SLOTS[this.selection.id];
        this.towers.showRange(x, z, 6.5, 0x22d3ee);
      }
    }
    this.hudDirty = true;
  }

  confirmBuild(type: TowerTypeId) {
    if (this.selection?.kind !== 'slot') return;
    const cost = TOWERS[type].levels[0].cost;
    if (this.credits < cost) {
      this.sound.play('error');
      this.cb.onToast(`Insufficient credits for ${TOWERS[type].name}`, 'bad');
      return;
    }
    const idx = this.selection.id;
    const [x, z] = SLOTS[idx];
    if (this.towers.towerAt(x, z, 1.7)) {
      this.sound.play('error');
      this.cb.onToast('Slot already occupied', 'bad');
      return;
    }
    this.credits -= cost;
    const t = this.towers.build(idx, type);
    this.sound.play('build');
    this.effects.burstSafe(new THREE.Vector3(x, 1, z), TOWERS[type].color);
    this.selectTower(t);
    this.hudDirty = true;
  }

  upgradeSelected() {
    if (this.selection?.kind !== 'tower') return;
    const id = this.selection.id;
    const t = this.towers.towers.find(tw => tw.id === id) ?? null;
    this.upgradeTower(t);
  }

  private upgradeTower(t: Tower | null) {
    if (!t) return;
    if (t.maxLevel) { this.cb.onToast('Tower already at maximum level', 'info'); return; }
    const cost = t.def.levels[t.level + 1].cost;
    if (this.credits < cost) {
      this.sound.play('error');
      this.cb.onToast(`Insufficient credits (need ¤${cost})`, 'bad');
      return;
    }
    this.credits -= cost;
    t.upgrade();
    this.sound.play('upgrade');
    this.effects.flash(new THREE.Vector3(t.x, 2, t.z), TOWERS[t.type].color, 2.5, 0.3);
    this.effects.ring(new THREE.Vector3(t.x, 0.3, t.z), TOWERS[t.type].color, 0.5, 8, 0.4, 0.7);
    if (this.selection?.kind === 'tower' && this.selection.id === t.id) {
      this.selection = { kind: 'tower', id: t.id, tower: t.info() };
      this.towers.showRange(t.x, t.z, t.stats.range, TOWERS[t.type].color);
    }
    this.cb.onToast(`${TOWERS[t.type].name} upgraded to level ${t.level + 1}`, 'good');
    this.hudDirty = true;
  }

  sellSelected() {
    if (this.selection?.kind !== 'tower') return;
    const id = (this.selection as { id: number }).id;
    const t = this.towers.towers.find(tw => tw.id === id) ?? null;
    this.sellTower(t);
  }

  private sellTower(t: Tower | null) {
    if (!t) return;
    const refund = Math.round(t.invested * 0.7);
    this.credits += refund;
    this.effects.burstSafe(new THREE.Vector3(t.x, 1, t.z), 0x9ca3af);
    this.towers.remove(t);
    this.sound.play('sell');
    this.cb.onToast(`Tower sold for ¤${refund}`, 'info');
    this.cancelSelection();
    this.hudDirty = true;
  }

  private setGhost(type: TowerTypeId | null, x = 0, z = 0) {
    if (this.ghost) {
      this.ghost.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.material) (m.material as THREE.Material).dispose();
      });
      this.scene.remove(this.ghost);
      this.ghost = null;
    }
    if (!type) return;
    const g = new THREE.Group();
    const color = TOWERS[type].color;
    const mat = new THREE.MeshBasicMaterial({
      color, wireframe: true, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 0.5, 6), mat);
    base.position.y = 0.5;
    g.add(base);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 1.4, 6), mat);
    body.position.y = 1.4;
    g.add(body);
    const top = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), mat);
    top.position.y = 2.4;
    g.add(top);
    g.position.set(x, 0.2 + Math.sin(this.elapsed * 3) * 0.08, z);
    this.ghost = g;
    this.scene.add(g);
  }

  // -------------------------------------------------------------------------
  // wave / game flow
  // -------------------------------------------------------------------------
  newGame() {
    this.sound.init();
    this.sound.play('click');
    if (this.settings.music) this.sound.startMusic();
    // reset state
    this.enemies.clear();
    this.towers.clear();
    this.projectiles.clear();
    this.credits = START_CREDITS;
    this.reactorHp = REACTOR_MAX_HP;
    this.wave = 0;
    this.kills = 0;
    this.comboCount = 0;
    this.comboT = 0;
    this.spawnQueue = [];
    this.paused = false;
    this.speed = 1;
    this.cancelSelection();
    // cinematic flyover
    this.cinematicFrom = { yaw: this.cam.yaw - 2.6, pitch: 1.25, dist: 95 };
    this.cinematicT = 0;
    this.camTarget = { ...DEFAULT_CAM };
    this.orbitTargetDesired.set(0, 0, 0);
    this.phase = 'prep';
    this.countdown = PREP_TIME;
    this.cb.onToast('Defend the reactor! Build towers before the first wave.', 'info');
    this.hudDirty = true;
  }

  startWaveNow() {
    if (this.phase !== 'prep') return;
    const bonus = Math.max(0, Math.floor(this.countdown) * 2);
    if (bonus > 0) {
      this.credits += bonus;
      this.cb.onToast(`Early start bonus: +¤${bonus}`, 'good');
    }
    this.beginWave();
  }

  private beginWave() {
    this.wave++;
    const groups = WAVES[this.wave - 1];
    this.spawnQueue = [];
    for (const g of groups) {
      for (let i = 0; i < g.count; i++) {
        this.spawnQueue.push({ t: g.delay + i * g.gap, type: g.type, path: g.path });
      }
    }
    this.spawnQueue.sort((a, b) => a.t - b.t);
    this.waveElapsed = 0;
    this.phase = 'wave';
    this.sound.play('waveStart');
    const hasBoss = groups.some(g => g.type === 'boss');
    if (hasBoss) {
      this.sound.play('bossWarn');
      this.cb.onToast(`⚠ WAVE ${this.wave}: BOSS MECH DETECTED ⚠`, 'warn');
    } else {
      this.cb.onToast(`WAVE ${this.wave} INCOMING`, 'warn');
    }
    this.hudDirty = true;
  }

  private endWave() {
    if (this.wave >= TOTAL_WAVES) {
      this.phase = 'victory';
      this.sound.play('victory');
      this.sound.stopMusic();
      this.saveBest(true);
      this.cb.onToast('VICTORY — THE CITY STANDS!', 'good');
    } else {
      const bonus = Math.floor(waveBonus(this.wave) * CREDIT_MULT);
      this.credits += bonus;
      this.phase = 'prep';
      this.countdown = PREP_TIME;
      this.cb.onToast(`Wave ${this.wave} cleared! +¤${bonus} bonus`, 'good');
    }
    this.hudDirty = true;
  }

  private saveBest(victory: boolean) {
    const reached = victory ? TOTAL_WAVES : Math.max(0, this.wave - (this.phase === 'defeat' ? 0 : 0));
    this.best = {
      wave: Math.max(this.best.wave, victory ? TOTAL_WAVES : this.wave),
      victory: this.best.victory || victory,
    };
    void reached;
    try { localStorage.setItem(BEST_KEY, JSON.stringify(this.best)); } catch { /* ignore */ }
  }

  togglePause() {
    if (this.phase !== 'prep' && this.phase !== 'wave') return;
    this.paused = !this.paused;
    this.sound.play('click');
    this.hudDirty = true;
  }

  setSpeed(s: number) {
    this.speed = s;
    this.sound.play('click');
    this.hudDirty = true;
  }

  toMenu() {
    this.phase = 'menu';
    this.paused = false;
    this.sound.stopMusic();
    this.enemies.clear();
    this.towers.clear();
    this.projectiles.clear();
    this.cancelSelection();
    this.camTarget = { ...MENU_CAM };
    this.hudDirty = true;
  }

  // -------------------------------------------------------------------------
  // settings & persistence
  // -------------------------------------------------------------------------
  applySettings(s: Settings, persist = true) {
    this.settings = { ...s };
    this.sound.soundOn = s.sound;
    this.sound.setMusicOn(s.music && this.phase !== 'menu');
    this.bloomPass.enabled = s.bloom;
    this.effects.shakeEnabled = s.shake;
    if (persist) {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    }
    this.hudDirty = true;
  }

  // -------------------------------------------------------------------------
  // combat helpers
  // -------------------------------------------------------------------------
  private damageEnemy = (e: Enemy, amount: number, ignoreArmor: boolean, source?: Tower) => {
    if (!e.alive) return;
    const killed = e.damage(amount, ignoreArmor);
    if (this.floatText) {
      this.floatText.spawn(
        new THREE.Vector3(e.position.x, e.position.y + e.height + 0.6, e.position.z),
        `-${Math.round(amount)}`, '#7df9ff', e.type === 'boss' ? 15 : 12,
      );
    }
    if (killed) this.killEnemy(e, source);
  };

  private killEnemy(e: Enemy, source?: Tower) {
    const reward = Math.floor(e.def.reward * CREDIT_MULT);
    this.credits += reward;
    this.kills++;
    if (source) source.kills++;
    // combo
    this.comboT = 1.6;
    this.comboCount++;
    let bonusTxt = '';
    if (this.comboCount > 0 && this.comboCount % 6 === 0) {
      const comboBonus = 12;
      this.credits += comboBonus;
      bonusTxt = ` COMBO x${this.comboCount}!`;
    }
    const big = e.type === 'boss' || e.type === 'heavy';
    this.effects.explosion(e.position, e.type === 'boss' ? 2.6 : big ? 1.4 : 0.8, this.particles,
      e.type === 'shield' ? 0x93c5fd : e.type === 'boss' ? 0xf0abfc : 0xffa94d);
    this.sound.play(big ? 'explosion' : 'enemyDie');
    this.floatText.spawn(
      new THREE.Vector3(e.position.x, e.position.y + 1.6, e.position.z),
      `+¤${reward}${bonusTxt}`, '#fbbf24', 13,
    );
    this.enemies.remove(e);
    this.hudDirty = true;
  }

  private splashDamage = (pos: THREE.Vector3, radius: number, amount: number, source?: Tower) => {
    for (const e of [...this.enemies.list]) {
      if (!e.alive) continue;
      const d = Math.hypot(e.position.x - pos.x, e.position.z - pos.z);
      if (d <= radius + e.def.radius) {
        this.damageEnemy(e, amount * (1 - 0.35 * (d / radius)), false, source);
      }
    }
  };

  private onReactorHit = (dmg: number, _pos: THREE.Vector3) => {
    this.reactorHp = Math.max(0, this.reactorHp - dmg);
    this.env.setReactorFlash(1);
    this.effects.shake(0.5, 0.4);
    this.effects.ring(new THREE.Vector3(0, 0.4, 0), 0xff3355, 1, 10, 0.5, 0.8);
    this.effects.flash(new THREE.Vector3(0, 3, 0), 0xff3355, 5, 0.25);
    this.sound.play('reactorHit');
    this.cb.onToast(`Reactor hit! -${dmg} HP`, 'bad');
    if (this.reactorHp <= 0) {
      this.phase = 'defeat';
      this.sound.play('defeat');
      this.sound.stopMusic();
      this.saveBest(false);
      this.cb.onToast('REACTOR DESTROYED', 'bad');
    }
    this.hudDirty = true;
  };

  private onEmp = (pos: THREE.Vector3, radius: number) => {
    this.effects.ring(new THREE.Vector3(pos.x, 0.4, pos.z), 0xf0abfc, 1, radius * 3, 0.6, 0.9);
    this.effects.flash(pos, 0xf0abfc, 6, 0.3);
    this.sound.play('emp');
    this.effects.shake(0.3, 0.3);
    let hit = 0;
    for (const t of this.towers.towers) {
      if (Math.hypot(t.x - pos.x, t.z - pos.z) <= radius) {
        t.disable(1.8);
        hit++;
      }
    }
    if (hit > 0) this.cb.onToast(`EMP discharge! ${hit} tower(s) offline`, 'warn');
    this.hudDirty = true;
  };

  private onShieldBreak = (pos: THREE.Vector3) => {
    this.effects.ring(new THREE.Vector3(pos.x, 0.5, pos.z), 0x60a5fa, 0.5, 9, 0.35, 0.8);
    this.effects.flash(pos, 0x93c5fd, 2.5, 0.15);
  };

  // -------------------------------------------------------------------------
  // main loop
  // -------------------------------------------------------------------------
  private frame() {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    // environment always animates
    this.env.update(dt, this.elapsed);
    this.particles.update(this.paused ? 0 : dt * this.speed);
    this.effects.update(dt);
    this.floatText.update(dt);

    if (this.phase === 'menu') {
      this.camTarget.yaw += dt * 0.06;
    }

    const simActive = (this.phase === 'prep' || this.phase === 'wave') && !this.paused;
    const simDt = simActive ? dt * this.speed : 0;

    if (simActive) {
      if (this.phase === 'prep') {
        this.countdown -= simDt;
        if (this.countdown <= 0) this.beginWave();
      } else {
        // spawn queue
        this.waveElapsed += simDt;
        while (this.spawnQueue.length && this.spawnQueue[0].t <= this.waveElapsed) {
          const s = this.spawnQueue.shift()!;
          const e = this.enemies.spawn(s.type, s.path, this.wave);
          if (s.type === 'boss') {
            this.effects.flash(e.position, 0xf0abfc, 4, 0.4);
          }
        }
        // enemies
        const ctx = {
          particles: this.particles,
          effects: this.effects,
          camera: this.camera,
          onReactorHit: this.onReactorHit,
          onKilled: () => {},
          onShieldBreak: this.onShieldBreak,
          onEmp: this.onEmp,
        };
        this.enemies.update(simDt, this.elapsed, ctx);
        // towers
        const tctx = {
          particles: this.particles,
          effects: this.effects,
          damageEnemy: this.damageEnemy,
          splashDamage: this.splashDamage,
          fireBolt: (from: THREE.Vector3, target: Enemy, damage: number) => this.projectiles.fireBolt(from, target, damage),
          fireMissile: (from: THREE.Vector3, target: Enemy, damage: number, splash: number) => this.projectiles.fireMissile(from, target, damage, splash),
          playSound: (n: string) => this.sound.play(n as any),
        };
        this.towers.update(simDt, this.elapsed, this.enemies.list, tctx);
        // projectiles
        const pctx: ProjectileHitCtx = {
          particles: this.particles,
          effects: this.effects,
          damageEnemy: (e, amount) => this.damageEnemy(e, amount, false),
          splashDamage: (pos, radius, amount) => this.splashDamage(pos, radius, amount),
        };
        this.projectiles.update(simDt, this.enemies.list, pctx);

        // combo timer
        if (this.comboT > 0) {
          this.comboT -= simDt;
          if (this.comboT <= 0) this.comboCount = 0;
        }

        // wave complete?
        if (this.phase === 'wave' && this.spawnQueue.length === 0 && this.enemies.count === 0) {
          this.endWave();
        }
      }
    }

    this.updateCamera(dt);
    this.updateVisualBits(dt);

    // render
    if (this.settings.bloom) this.composer.render();
    else this.renderer.render(this.scene, this.camera);

    // minimap
    this.minimap.draw(this.towers.towers, this.enemies.list, this.reactorHp, REACTOR_MAX_HP);

    // HUD throttle
    this.hudTimer -= dt;
    if (this.hudDirty || this.hudTimer <= 0) {
      this.hudTimer = 0.12;
      this.pushHud(false);
    }
  }

  private updateCamera(dt: number) {
    // WASD pan
    const panSpeed = this.cam.dist * 0.55 * dt;
    const fwd = new THREE.Vector3(-Math.sin(this.cam.yaw), 0, -Math.cos(this.cam.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    if (this.keys.has('w') || this.keys.has('arrowup')) this.orbitTargetDesired.addScaledVector(fwd, panSpeed);
    if (this.keys.has('s') || this.keys.has('arrowdown')) this.orbitTargetDesired.addScaledVector(fwd, -panSpeed);
    if (this.keys.has('a') || this.keys.has('arrowleft')) this.orbitTargetDesired.addScaledVector(right, -panSpeed);
    if (this.keys.has('d') || this.keys.has('arrowright')) this.orbitTargetDesired.addScaledVector(right, panSpeed);
    const lim = MAP_HALF - 6;
    this.orbitTargetDesired.x = THREE.MathUtils.clamp(this.orbitTargetDesired.x, -lim, lim);
    this.orbitTargetDesired.z = THREE.MathUtils.clamp(this.orbitTargetDesired.z, -lim, lim);

    // cinematic override
    if (this.cinematicT >= 0) {
      this.cinematicT += dt / 3.4;
      const t = Math.min(1, this.cinematicT);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // easeInOutCubic
      this.cam.yaw = THREE.MathUtils.lerp(this.cinematicFrom.yaw, DEFAULT_CAM.yaw, e);
      this.cam.pitch = THREE.MathUtils.lerp(this.cinematicFrom.pitch, DEFAULT_CAM.pitch, e);
      this.cam.dist = THREE.MathUtils.lerp(this.cinematicFrom.dist, DEFAULT_CAM.dist, e);
      if (t >= 1) this.cinematicT = -1;
    } else {
      const k = 1 - Math.pow(0.0001, dt); // smooth damp
      this.cam.yaw += (this.camTarget.yaw - this.cam.yaw) * k;
      this.cam.pitch += (this.camTarget.pitch - this.cam.pitch) * k;
      this.cam.dist += (this.camTarget.dist - this.cam.dist) * k;
    }

    this.orbitTarget.lerp(this.orbitTargetDesired, 1 - Math.pow(0.0001, dt));

    const cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
    const pos = new THREE.Vector3(
      this.orbitTarget.x + Math.sin(this.cam.yaw) * cp * this.cam.dist,
      this.orbitTarget.y + sp * this.cam.dist,
      this.orbitTarget.z + Math.cos(this.cam.yaw) * cp * this.cam.dist,
    );
    pos.add(this.effects.shakeOffset);
    this.camera.position.copy(pos);
    this.camera.lookAt(this.orbitTarget.x, this.orbitTarget.y + 1, this.orbitTarget.z);
  }

  private updateVisualBits(dt: number) {
    // slot marker pulse
    if (this.slotMarker.visible) {
      const s = 1 + Math.sin(this.elapsed * 4) * 0.06;
      this.slotMarker.scale.setScalar(s);
    }
    // ghost bob
    if (this.ghost) {
      this.ghost.rotation.y += dt * 1.5;
      this.ghost.position.y = 0.25 + Math.sin(this.elapsed * 3) * 0.1;
    }
    // hovered slot marker (only when nothing selected)
    if (!this.selection && this.hoveredSlot >= 0 && (this.phase === 'prep' || this.phase === 'wave')) {
      const [x, z] = SLOTS[this.hoveredSlot];
      this.slotMarker.visible = true;
      this.slotMarker.position.set(x, 0, z);
    } else if (!this.selection) {
      this.slotMarker.visible = false;
    }
  }

  // -------------------------------------------------------------------------
  // HUD
  // -------------------------------------------------------------------------
  private pushHud(force: boolean) {
    let sel: Selection | null = this.selection;
    if (sel && sel.kind === 'tower') {
      const info = this.refreshTowerInfo(sel.id);
      if (!info) { this.cancelSelection(); sel = null; }
      else sel = { kind: 'tower', id: sel.id, tower: info };
    }
    const state: HudState = {
      phase: this.phase,
      paused: this.paused,
      speed: this.speed,
      credits: Math.floor(this.credits),
      reactorHp: this.reactorHp,
      reactorMaxHp: REACTOR_MAX_HP,
      wave: this.wave,
      totalWaves: TOTAL_WAVES,
      enemiesLeft: this.spawnQueue.length + this.enemies.count,
      countdown: Math.max(0, Math.ceil(this.countdown)),
      selection: sel,
      buildType: this.buildType,
      kills: this.kills,
      combo: this.comboT > 0 ? this.comboCount : 0,
      settings: this.settings,
      best: this.best,
    };
    const json = JSON.stringify(state);
    if (!force && json === this.lastHudJson) return;
    this.lastHudJson = json;
    this.hudDirty = false;
    this.cb.onHud(state);
  }

  private refreshTowerInfo(id: number): TowerInfo | null {
    const t = this.towers.towers.find(tw => tw.id === id);
    return t ? t.info() : null;
  }

  getMinimapCanvas() { return this.minimap.canvas; }

  // --- test hooks (used by headless smoke tests) ---
  getPhaseForTest() { return this.phase; }
  getWaveForTest() { return this.wave; }
  getReactorHpForTest() { return this.reactorHp; }
  getKillsForTest() { return this.kills; }
  getCreditsForTest() { return Math.floor(this.credits); }
  addCreditsForTest(n: number) { this.credits += n; this.hudDirty = true; }
  getTowerCountForTest() { return this.towers.towers.length; }
  getEnemyCountForTest() { return this.enemies.count; }
  getSlotCountForTest() { return SLOTS.length; }
  getTowerIdsForTest() { return this.towers.towers.map(t => t.id); }
  selectTowerById(id: number) {
    const t = this.towers.towers.find(tw => tw.id === id);
    if (t) this.selectTower(t);
  }
  getBuildCostForTest(type: TowerTypeId) { return TOWERS[type].levels[0].cost; }
  getTowerLevelForTest(id: number) {
    const t = this.towers.towers.find(tw => tw.id === id);
    return t ? t.level : -1;
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('wheel', this.onWheel);
    el.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    this.resizeObserver.disconnect();
    this.sound.dispose();
    this.floatText.dispose();
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = (m as any).material;
      if (mat) {
        if (Array.isArray(mat)) mat.forEach((x: THREE.Material) => x.dispose());
        else mat.dispose?.();
      }
    });
    this.renderer.dispose();
    el.remove();
    this.minimap.canvas.remove();
  }
}

