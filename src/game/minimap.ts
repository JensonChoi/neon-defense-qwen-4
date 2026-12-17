import { MAP_HALF, PATHS, TOWERS } from './config';
import type { Enemy } from './enemies';
import type { Tower } from './towers';

const SIZE = 168;
const PAD = 8;

export class Minimap {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.canvas.style.cssText = 'width:168px;height:168px;';
    this.ctx = this.canvas.getContext('2d')!;
    this.bg = document.createElement('canvas');
    this.bg.width = SIZE;
    this.bg.height = SIZE;
    this.renderBackground();
  }

  private toMap(x: number, z: number): [number, number] {
    const s = (SIZE - PAD * 2) / (MAP_HALF * 2);
    return [PAD + (x + MAP_HALF) * s, PAD + (z + MAP_HALF) * s];
  }

  private renderBackground() {
    const g = this.bg.getContext('2d')!;
    g.fillStyle = 'rgba(5,8,16,0.92)';
    g.fillRect(0, 0, SIZE, SIZE);
    g.strokeStyle = 'rgba(34,211,238,0.5)';
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, SIZE - 1, SIZE - 1);
    // roads
    g.strokeStyle = 'rgba(90,120,160,0.55)';
    g.lineWidth = 3;
    g.lineJoin = 'round';
    for (const path of PATHS) {
      g.beginPath();
      path.forEach(([x, z], i) => {
        const [mx, my] = this.toMap(x, z);
        if (i === 0) g.moveTo(mx, my); else g.lineTo(mx, my);
      });
      g.stroke();
    }
  }

  draw(towers: Tower[], enemies: Enemy[], reactorHp: number, reactorMax: number) {
    const g = this.ctx;
    g.clearRect(0, 0, SIZE, SIZE);
    g.drawImage(this.bg, 0, 0);

    // reactor
    const [rx, ry] = this.toMap(0, 0);
    const frac = reactorHp / reactorMax;
    g.fillStyle = frac > 0.5 ? '#22d3ee' : frac > 0.25 ? '#fbbf24' : '#f87171';
    g.beginPath();
    g.arc(rx, ry, 4.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 1;
    g.stroke();

    // towers
    for (const t of towers) {
      const [x, y] = this.toMap(t.x, t.z);
      g.fillStyle = '#' + TOWERS[t.type].color.toString(16).padStart(6, '0');
      g.fillRect(x - 2, y - 2, 4, 4);
    }

    // enemies
    for (const e of enemies) {
      if (!e.alive) continue;
      const [x, y] = this.toMap(e.position.x, e.position.z);
      g.fillStyle = e.type === 'boss' ? '#f0abfc' : e.type === 'heavy' ? '#f87171' : '#fbbf24';
      const r = e.type === 'boss' ? 3.4 : e.type === 'heavy' ? 2.4 : 1.8;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
}