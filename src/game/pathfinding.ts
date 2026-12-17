import * as THREE from 'three';
import { PATHS, REACTOR_RADIUS } from './config';

export interface PathData {
  pts: THREE.Vector3[];       // waypoints (y = 0)
  cum: number[];              // cumulative distance at each waypoint
  total: number;              // total length (until reactor edge)
  travel: number;             // distance at which an enemy "reaches" the reactor
}

export const PATH_DATA: PathData[] = PATHS.map((wp) => {
  const pts = wp.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const total = cum[cum.length - 1];
  return { pts, cum, total, travel: total - REACTOR_RADIUS * 0.55 };
});

/** Position + facing direction at distance `d` along path `i`. Writes into out/dir. */
export function pointAtPath(i: number, d: number, out: THREE.Vector3, dir: THREE.Vector3): void {
  const p = PATH_DATA[i];
  const dd = Math.min(d, p.total);
  let seg = 0;
  while (seg < p.pts.length - 2 && dd > p.cum[seg + 1]) seg++;
  const a = p.pts[seg], b = p.pts[seg + 1];
  const segLen = p.cum[seg + 1] - p.cum[seg];
  const t = segLen > 0 ? (dd - p.cum[seg]) / segLen : 0;
  out.lerpVectors(a, b, t);
  dir.subVectors(b, a).normalize();
}

export function pathDirection(i: number, d: number, dir: THREE.Vector3): THREE.Vector3 {
  const p = PATH_DATA[i];
  const dd = Math.min(d, p.total);
  let seg = 0;
  while (seg < p.pts.length - 2 && dd > p.cum[seg + 1]) seg++;
  dir.subVectors(p.pts[seg + 1], p.pts[seg]).normalize();
  return dir;
}