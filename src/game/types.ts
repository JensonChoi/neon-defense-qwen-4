export type EnemyTypeId = 'scout' | 'assault' | 'heavy' | 'shield' | 'boss';
export type TowerTypeId = 'laser' | 'missile' | 'tesla' | 'railgun' | 'cryo';

export type Phase = 'menu' | 'prep' | 'wave' | 'victory' | 'defeat';

export interface EnemyDef {
  name: string;
  hp: number;
  speed: number;
  armor: number;
  shield: number;
  reward: number;
  dmgToReactor: number;
  radius: number;
  color: number;
}

export interface TowerLevel {
  cost: number;        // cost to reach this level (level 0 = build cost)
  damage: number;
  rate: number;        // attacks per second (or ticks per second for cryo)
  range: number;
  special?: string;    // description of the level-3 perk
}

export interface TowerDef {
  name: string;
  desc: string;
  color: number;
  cssColor: string;
  proj: 'bolt' | 'missile' | 'arc' | 'rail' | 'aura';
  levels: [TowerLevel, TowerLevel, TowerLevel];
}

export interface WaveGroup {
  type: EnemyTypeId;
  count: number;
  gap: number;    // seconds between spawns in this group
  delay: number;  // seconds after wave start
  path: number;   // index into PATHS
}

export type Wave = WaveGroup[];

export interface TowerInfo {
  id: number;
  type: TowerTypeId;
  level: number;            // 0..2
  damage: number;
  rate: number;
  range: number;
  kills: number;
  upgradeCost: number | null;
  sellValue: number;
  special: string | null;
}

export type Selection =
  | { kind: 'slot'; id: number; x: number; z: number }
  | { kind: 'tower'; id: number; tower: TowerInfo };

export interface HudState {
  phase: Phase;
  paused: boolean;
  speed: number;
  credits: number;
  reactorHp: number;
  reactorMaxHp: number;
  wave: number;
  totalWaves: number;
  enemiesLeft: number;
  countdown: number;
  selection: Selection | null;
  buildType: TowerTypeId | null;   // hovered build option (ghost preview)
  kills: number;
  combo: number;
  settings: Settings;
  best: BestRecord;
}

export interface Settings {
  sound: boolean;
  music: boolean;
  bloom: boolean;
  shake: boolean;
}

export interface BestRecord {
  wave: number;
  victory: boolean;
}

export interface GameCallbacks {
  onHud: (s: HudState) => void;
  onToast: (msg: string, kind: 'info' | 'warn' | 'good' | 'bad') => void;
}

export const TOWER_ORDER: TowerTypeId[] = ['laser', 'missile', 'tesla', 'railgun', 'cryo'];
export const ENEMY_ORDER: EnemyTypeId[] = ['scout', 'assault', 'heavy', 'shield', 'boss'];