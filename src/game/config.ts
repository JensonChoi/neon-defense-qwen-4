import type { EnemyDef, EnemyTypeId, TowerDef, TowerTypeId, Wave, WaveGroup } from './types';

// ---------------------------------------------------------------------------
// Map layout
// ---------------------------------------------------------------------------
export const MAP_HALF = 32;          // playable area is [-MAP_HALF, MAP_HALF]^2
export const REACTOR_RADIUS = 4.4;
export const ROAD_WIDTH = 4.4;

export type Pt = [number, number];

// Enemy approach roads, all converging on the reactor at (0, 0).
export const PATHS: Pt[][] = [
  // West approach
  [[-30, 14], [-20, 14], [-20, 4], [-8, 4], [0, 0]],
  // East approach
  [[30, -14], [20, -14], [20, -4], [8, -4], [0, 0]],
  // North approach
  [[10, -30], [10, -18], [-4, -18], [-4, -6], [0, 0]],
];

export interface Segment { a: Pt; b: Pt; len: number; dir: Pt; }

export const SEGMENTS: Segment[] = (() => {
  const out: Segment[] = [];
  for (const path of PATHS) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      out.push({ a, b, len, dir: [dx / len, dz / len] });
    }
  }
  return out;
})();

/** Distance from point (x,z) to the nearest road centerline. */
export function distToRoads(x: number, z: number): number {
  let best = Infinity;
  for (const s of SEGMENTS) {
    const [ax, az] = s.a, [bx, bz] = s.b;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (s.len * s.len)));
    const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
    best = Math.min(best, Math.hypot(x - px, z - pz));
  }
  return best;
}

// ---------------------------------------------------------------------------
// Tower placement slots — generated alongside the roads, validated in code.
// ---------------------------------------------------------------------------
function generateSlots(): Pt[] {
  const slots: Pt[] = [];
  const ok = (x: number, z: number) => {
    if (Math.abs(x) > MAP_HALF - 3 || Math.abs(z) > MAP_HALF - 3) return false;
    if (Math.hypot(x, z) < REACTOR_RADIUS + 3.2) return false;
    if (distToRoads(x, z) < 3.0 || distToRoads(x, z) > 5.2) return false;
    for (const s of slots) if (Math.hypot(x - s[0], z - s[1]) < 3.6) return false;
    return true;
  };
  for (const s of SEGMENTS) {
    const perp: Pt = [-s.dir[1], s.dir[0]];
    const steps = Math.max(1, Math.floor(s.len / 4.2));
    for (let i = 0; i <= steps; i++) {
      const t = (i + 0.5) / (steps + 1);
      const cx = s.a[0] + (s.b[0] - s.a[0]) * t;
      const cz = s.a[1] + (s.b[1] - s.a[1]) * t;
      for (const side of [-1, 1]) {
        const x = cx + perp[0] * 3.9 * side;
        const z = cz + perp[1] * 3.9 * side;
        if (ok(x, z)) slots.push([x, z]);
      }
    }
  }
  return slots;
}

export const SLOTS: Pt[] = generateSlots();

// Deterministic RNG (mulberry32)
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Economy / rules
// ---------------------------------------------------------------------------
export const START_CREDITS = 400;
export const REACTOR_MAX_HP = 20;
export const TOTAL_WAVES = 20;
export const PREP_TIME = 18;         // seconds between waves
export const SELL_RATIO = 0.7;
export const WAVE_BONUS_BASE = 40;
export const WAVE_BONUS_PER = 7;
/** Global multiplier for credits from killing enemies and clearing waves (playtest buff). */
export const CREDIT_MULT = 2;

// ---------------------------------------------------------------------------
// Enemy definitions (base stats; HP scales with wave)
// ---------------------------------------------------------------------------
export const ENEMIES: Record<EnemyTypeId, EnemyDef> = {
  scout:  { name: 'Scout Drone',  hp: 30,  speed: 6.4, armor: 0, shield: 0,   reward: 8,   dmgToReactor: 1, radius: 0.55, color: 0x67e8f9 },
  assault:{ name: 'Assault Bot',  hp: 82,  speed: 4.0, armor: 1, shield: 0,   reward: 14,  dmgToReactor: 1, radius: 0.7,  color: 0xfbbf24 },
  heavy:  { name: 'Heavy Mech',   hp: 320, speed: 2.3, armor: 4, shield: 0,   reward: 32,  dmgToReactor: 2, radius: 1.15, color: 0xf87171 },
  shield: { name: 'Shield Drone', hp: 130, speed: 4.4, armor: 2, shield: 150, reward: 24,  dmgToReactor: 1, radius: 0.7,  color: 0x93c5fd },
  boss:   { name: 'Boss Mech',    hp: 2400, speed: 1.75, armor: 6, shield: 0, reward: 220, dmgToReactor: 5, radius: 1.9,  color: 0xf0abfc },
};

export function enemyHpFor(type: EnemyTypeId, wave: number): number {
  const base = ENEMIES[type].hp;
  if (type === 'boss') return Math.round(1900 + wave * 140);
  return Math.round(base * (1 + 0.12 * (wave - 1)));
}
export function enemyShieldFor(type: EnemyTypeId, wave: number): number {
  if (type !== 'shield') return 0;
  return Math.round(ENEMIES.shield.shield * (1 + 0.11 * (wave - 1)));
}

// ---------------------------------------------------------------------------
// Tower definitions
// ---------------------------------------------------------------------------
export const TOWERS: Record<TowerTypeId, TowerDef> = {
  laser: {
    name: 'Laser Turret',
    desc: 'Rapid-fire energy bolts. Shreds fast targets.',
    color: 0x22d3ee, cssColor: '#22d3ee', proj: 'bolt',
    levels: [
      { cost: 100, damage: 9,  rate: 3.2, range: 7.0 },
      { cost: 90,  damage: 15, rate: 4.0, range: 7.8 },
      { cost: 150, damage: 26, rate: 5.0, range: 8.6, special: 'TWIN BARRAGE — fires double bolts' },
    ],
  },
  missile: {
    name: 'Missile Launcher',
    desc: 'Homing rockets with heavy splash damage.',
    color: 0xff7a45, cssColor: '#ff7a45', proj: 'missile',
    levels: [
      { cost: 200, damage: 55,  rate: 0.55, range: 9.0 },
      { cost: 170, damage: 95,  rate: 0.65, range: 10.0 },
      { cost: 280, damage: 160, rate: 0.75, range: 11.0, special: 'CLUSTER WARHEAD — wider blast radius' },
    ],
  },
  tesla: {
    name: 'Tesla Coil',
    desc: 'Electrical arcs that chain between enemies.',
    color: 0xa78bfa, cssColor: '#a78bfa', proj: 'arc',
    levels: [
      { cost: 175, damage: 16, rate: 1.1, range: 6.5 },
      { cost: 150, damage: 26, rate: 1.3, range: 7.0 },
      { cost: 240, damage: 40, rate: 1.5, range: 7.5, special: 'OVERLOAD — chains to 6 enemies' },
    ],
  },
  railgun: {
    name: 'Railgun',
    desc: 'Penetrating magenta slugs. Hits everything in a line.',
    color: 0xe879f9, cssColor: '#e879f9', proj: 'rail',
    levels: [
      { cost: 350, damage: 110, rate: 0.45, range: 12.0 },
      { cost: 300, damage: 190, rate: 0.50, range: 13.5 },
      { cost: 520, damage: 320, rate: 0.55, range: 15.0, special: 'DEPLETING ROUND — devastating pierce' },
    ],
  },
  cryo: {
    name: 'Cryo Tower',
    desc: 'Chills all enemies in range, slowing them.',
    color: 0x7dd3fc, cssColor: '#7dd3fc', proj: 'aura',
    levels: [
      { cost: 125, damage: 4,  rate: 1.5, range: 5.5 },
      { cost: 110, damage: 7,  rate: 1.8, range: 6.2 },
      { cost: 180, damage: 11, rate: 2.2, range: 7.0, special: 'DEEP FREEZE — slows enemies to 30% speed' },
    ],
  },
};

// Cryo slow multiplier by tower level (lower = stronger slow)
export const CRYO_SLOW = [0.55, 0.42, 0.3];
// Tesla chain targets by level
export const TESLA_CHAINS = [3, 4, 6];
export const TESLA_CHAIN_RANGE = 5.0;
export const TESLA_FALLOFF = 0.75;
// Missile splash radius by level
export const MISSILE_SPLASH = [2.4, 2.8, 3.4];

// ---------------------------------------------------------------------------
// Waves — 20 handcrafted waves
// ---------------------------------------------------------------------------
function g(type: EnemyTypeId, count: number, gap: number, delay: number, path: number): WaveGroup {
  return { type, count, gap, delay, path };
}

export const WAVES: Wave[] = [
  // 1 — learn the ropes
  [g('scout', 6, 1.4, 0, 0)],
  // 2
  [g('scout', 8, 1.1, 0, 0), g('scout', 3, 1.2, 6, 1)],
  // 3 — first assault bots
  [g('assault', 5, 1.8, 0, 0), g('scout', 5, 1.0, 5, 1)],
  // 4
  [g('assault', 8, 1.5, 0, 0), g('scout', 6, 0.9, 4, 1), g('assault', 3, 2.0, 10, 2)],
  // 5 — BOSS
  [g('boss', 1, 0, 2, 2), g('assault', 6, 1.6, 6, 0), g('scout', 6, 0.8, 12, 1)],
  // 6 — scout rush
  [g('scout', 14, 0.55, 0, 0), g('scout', 8, 0.6, 3, 1), g('scout', 6, 0.7, 6, 2)],
  // 7 — heavies arrive
  [g('heavy', 4, 4.0, 0, 1), g('assault', 8, 1.2, 3, 0), g('scout', 6, 0.8, 8, 2)],
  // 8 — shield drones
  [g('shield', 5, 2.2, 0, 0), g('assault', 8, 1.3, 4, 1), g('scout', 8, 0.7, 8, 2)],
  // 9
  [g('scout', 14, 0.5, 0, 0), g('heavy', 5, 3.5, 4, 1), g('assault', 6, 1.4, 8, 2)],
  // 10 — BOSS + shields
  [g('boss', 1, 0, 2, 0), g('shield', 6, 2.0, 5, 1), g('assault', 8, 1.2, 8, 2), g('scout', 8, 0.6, 12, 0)],
  // 11
  [g('heavy', 6, 3.2, 0, 1), g('shield', 6, 2.0, 4, 2), g('assault', 8, 1.2, 6, 0)],
  // 12 — swarm
  [g('scout', 20, 0.4, 0, 0), g('scout', 12, 0.45, 2, 1), g('assault', 10, 1.0, 5, 2)],
  // 13
  [g('shield', 9, 1.7, 0, 0), g('heavy', 6, 3.0, 3, 1), g('assault', 8, 1.2, 6, 2)],
  // 14 — mixed formation
  [g('assault', 10, 1.0, 0, 0), g('shield', 6, 1.8, 3, 1), g('heavy', 5, 3.0, 5, 2), g('scout', 10, 0.5, 9, 0)],
  // 15 — DOUBLE BOSS
  [g('boss', 2, 14, 1, 0), g('assault', 10, 1.1, 5, 1), g('shield', 6, 1.8, 8, 2)],
  // 16
  [g('heavy', 9, 2.6, 0, 1), g('shield', 9, 1.6, 3, 0), g('assault', 10, 1.0, 6, 2)],
  // 17
  [g('scout', 18, 0.4, 0, 0), g('assault', 12, 0.9, 3, 1), g('shield', 8, 1.6, 6, 2), g('heavy', 6, 2.8, 8, 0)],
  // 18
  [g('assault', 14, 0.8, 0, 0), g('shield', 10, 1.4, 3, 1), g('heavy', 8, 2.4, 5, 2), g('scout', 12, 0.5, 10, 1)],
  // 19 — everything
  [g('scout', 16, 0.4, 0, 0), g('heavy', 8, 2.4, 2, 1), g('shield', 10, 1.4, 4, 2), g('assault', 14, 0.8, 6, 0), g('scout', 10, 0.5, 12, 2)],
  // 20 — FINAL: triple boss
  [g('boss', 3, 10, 1, 0), g('boss', 1, 0, 30, 2), g('assault', 14, 0.8, 6, 1), g('shield', 10, 1.4, 10, 0), g('heavy', 8, 2.2, 14, 1), g('scout', 14, 0.4, 18, 2)],
];

export function waveBonus(wave: number): number {
  return WAVE_BONUS_BASE + wave * WAVE_BONUS_PER;
}

/** Fraction of wave-1 HP a wave's enemies get — used for HUD flavor. */
export function waveHpMult(wave: number): number {
  return 1 + 0.12 * (wave - 1);
}