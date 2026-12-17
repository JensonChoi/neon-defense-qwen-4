import * as THREE from 'three';
import { MAP_HALF, PATHS, REACTOR_RADIUS, ROAD_WIDTH, SLOTS, SEGMENTS, mulberry32, distToRoads } from './config';

export interface EnvironmentHandles {
  reactorCore: THREE.Mesh;
  reactorRingA: THREE.Mesh;
  reactorRingB: THREE.Mesh;
  reactorLight: THREE.PointLight;
  slotMeshes: THREE.Mesh[];
  update: (dt: number, t: number) => void;
  setReactorFlash: (f: number) => void;
}

function makeGridTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#070a12';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(40,70,110,0.35)';
  g.lineWidth = 1;
  g.strokeRect(0.5, 0.5, 255, 255);
  g.strokeStyle = 'rgba(30,50,85,0.18)';
  for (let i = 32; i < 256; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  return tex;
}

function makeWindowTexture(rng: () => number, hue: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#05070d';
  g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 124; y += 8) {
    for (let x = 4; x < 60; x += 8) {
      if (rng() < 0.42) {
        const l = 40 + rng() * 55;
        g.fillStyle = `hsl(${hue + rng() * 30 - 15}, 90%, ${l}%)`;
        g.fillRect(x, y, 5, 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

function makeBillboardTexture(text: string, color: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(2,4,10,0.9)';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.strokeRect(4, 4, 248, 120);
  g.font = 'bold 44px "Arial Black", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.fillStyle = color;
  g.fillText(text, 128, 64);
  // scanlines
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < 128; y += 4) g.fillRect(0, y, 256, 2);
  return new THREE.CanvasTexture(c);
}

const NEON_PALETTE = [0x22d3ee, 0xe879f9, 0xa78bfa, 0x60a5fa, 0xf472b6, 0x34d399];

export function buildEnvironment(scene: THREE.Scene): EnvironmentHandles {
  const rng = mulberry32(1337);
  const root = new THREE.Group();
  scene.add(root);

  // ---- ground -------------------------------------------------------------
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({ map: makeGridTexture(), color: 0x9aa7c0, roughness: 0.42, metalness: 0.55 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  root.add(ground);

  // ---- roads ----------------------------------------------------------------
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x11141d, roughness: 0.35, metalness: 0.6 });
  const edgeMats = NEON_PALETTE.slice(0, 3).map(c =>
    new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85 }));
  const roadGeoCache = new Map<string, THREE.BoxGeometry>();
  let edgeIdx = 0;
  SEGMENTS.forEach((s, i) => {
    const w = ROAD_WIDTH;
    const geoKey = `${s.len.toFixed(2)}`;
    let geo = roadGeoCache.get(geoKey);
    if (!geo) { geo = new THREE.BoxGeometry(w, 0.16, s.len + w * 0.6); roadGeoCache.set(geoKey, geo); }
    const road = new THREE.Mesh(geo, roadMat);
    const mx = (s.a[0] + s.b[0]) / 2, mz = (s.a[1] + s.b[1]) / 2;
    road.position.set(mx, 0.08 + i * 0.001, mz);
    road.rotation.y = Math.atan2(s.dir[0], s.dir[1]);
    root.add(road);
    // neon edge strips
    const stripGeo = new THREE.BoxGeometry(0.14, 0.06, s.len + w * 0.6);
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(stripGeo, edgeMats[edgeIdx++ % edgeMats.length]);
      const px = -s.dir[1] * (w / 2 - 0.1) * side;
      const pz = s.dir[0] * (w / 2 - 0.1) * side;
      strip.position.set(mx + px, 0.19, mz + pz);
      strip.rotation.y = road.rotation.y;
      root.add(strip);
    }
  });

  // intersection pads
  for (const path of PATHS) {
    for (let i = 1; i < path.length - 1; i++) {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(ROAD_WIDTH * 0.72, ROAD_WIDTH * 0.72, 0.14, 8),
        roadMat,
      );
      pad.position.set(path[i][0], 0.075, path[i][1]);
      root.add(pad);
    }
  }

  // ---- tower slot pads ------------------------------------------------------
  const slotMat = new THREE.MeshStandardMaterial({
    color: 0x0e2233, roughness: 0.4, metalness: 0.7,
    emissive: 0x0a3a4a, emissiveIntensity: 0.7,
  });
  const slotGeo = new THREE.CylinderGeometry(1.5, 1.7, 0.22, 6);
  const slotRingGeo = new THREE.TorusGeometry(1.55, 0.05, 6, 6);
  const slotRingMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.5 });
  const slotMeshes: THREE.Mesh[] = [];
  for (const [x, z] of SLOTS) {
    const pad = new THREE.Mesh(slotGeo, slotMat);
    pad.position.set(x, 0.11, z);
    pad.rotation.y = Math.PI / 6;
    pad.userData.slotIdx = slotMeshes.length;
    root.add(pad);
    slotMeshes.push(pad);
    const ring = new THREE.Mesh(slotRingGeo, slotRingMat);
    ring.position.set(x, 0.24, z);
    ring.rotation.x = -Math.PI / 2;
    root.add(ring);
  }

  // ---- buildings ------------------------------------------------------------
  const winTexes = [
    makeWindowTexture(rng, 190), makeWindowTexture(rng, 285),
    makeWindowTexture(rng, 210), makeWindowTexture(rng, 320),
  ];
  const buildingMats = winTexes.map(t => new THREE.MeshStandardMaterial({
    map: t, color: 0x8b93a8, roughness: 0.7, metalness: 0.35,
    emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.55,
  }));
  const trimMats = NEON_PALETTE.map(c => new THREE.MeshBasicMaterial({ color: c }));
  const placed: { x: number; z: number; r: number }[] = [];
  const buildingGeos: THREE.BoxGeometry[] = [];
  for (let i = 0; i < 420 && placed.length < 78; i++) {
    const x = (rng() * 2 - 1) * (MAP_HALF + 14);
    const z = (rng() * 2 - 1) * (MAP_HALF + 14);
    if (Math.abs(x) < MAP_HALF + 2 && Math.abs(z) < MAP_HALF + 2 && distToRoads(x, z) < 7.5) continue;
    if (Math.hypot(x, z) < REACTOR_RADIUS + 9) continue;
    let tooClose = false;
    for (const [sx, sz] of SLOTS) if (Math.hypot(x - sx, z - sz) < 4.6) { tooClose = true; break; }
    if (tooClose) continue;
    const w = 2.6 + rng() * 4.5, d = 2.6 + rng() * 4.5;
    const r = Math.max(w, d) * 0.72;
    for (const p of placed) if (Math.hypot(x - p.x, z - p.z) < p.r + r + 1.2) { tooClose = true; break; }
    if (tooClose) continue;
    placed.push({ x, z, r });
    const distC = Math.hypot(x, z);
    const h = 5 + rng() * 9 + Math.max(0, (distC - 20)) * (0.5 + rng() * 0.9);
    const geo = new THREE.BoxGeometry(w, h, d);
    buildingGeos.push(geo);
    const b = new THREE.Mesh(geo, buildingMats[Math.floor(rng() * buildingMats.length)]);
    b.position.set(x, h / 2, z);
    b.rotation.y = Math.floor(rng() * 4) * Math.PI / 2 + (rng() - 0.5) * 0.1;
    root.add(b);
    // neon trim on rooftop
    if (rng() < 0.75) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.12, d * 1.02), trimMats[Math.floor(rng() * trimMats.length)]);
      trim.position.set(x, h + 0.06, z);
      trim.rotation.y = b.rotation.y;
      root.add(trim);
    }
    // antenna
    if (rng() < 0.4) {
      const ant = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.08, 2.5 + rng() * 3, 4),
        new THREE.MeshStandardMaterial({ color: 0x333a4d, roughness: 0.6, metalness: 0.8 }),
      );
      ant.position.set(x + (rng() - 0.5) * w * 0.5, h + 1.6, z + (rng() - 0.5) * d * 0.5);
      root.add(ant);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), trimMats[Math.floor(rng() * trimMats.length)]);
      tip.position.set(ant.position.x, ant.position.y + 1.6, ant.position.z);
      root.add(tip);
    }
  }

  // ---- holographic billboards ------------------------------------------------
  const billboards: { mat: THREE.MeshBasicMaterial; phase: number; speed: number }[] = [];
  const bbTexts: [string, string][] = [
    ['NEON', '#22d3ee'], ['ARASAKA', '#e879f9'], ['SYNTH', '#a78bfa'],
    ['CHROME', '#60a5fa'], ['NIGHT CITY', '#f472b6'], ['VOLT', '#34d399'],
    ['ZEN', '#22d3ee'], ['DATA//', '#e879f9'],
  ];
  for (let i = 0; i < 14; i++) {
    const [txt, col] = bbTexts[i % bbTexts.length];
    const tex = makeBillboardTexture(txt, col);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const bb = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.6), mat);
    // attach near a random building, facing center-ish
    const p = placed[Math.floor(rng() * placed.length)];
    const ang = Math.atan2(-p.z, -p.x);
    bb.position.set(p.x + Math.cos(ang) * 2.2, 4 + rng() * 10, p.z + Math.sin(ang) * 2.2);
    bb.rotation.y = ang + Math.PI / 2 + (rng() - 0.5) * 0.4;
    root.add(bb);
    billboards.push({ mat, phase: rng() * 10, speed: 0.6 + rng() * 1.4 });
  }

  // ---- street glow blobs (fake wet reflections) --------------------------------
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  for (let i = 0; i < 40; i++) {
    const seg = SEGMENTS[Math.floor(rng() * SEGMENTS.length)];
    const t = rng();
    const x = seg.a[0] + (seg.b[0] - seg.a[0]) * t + (rng() - 0.5) * 3;
    const z = seg.a[1] + (seg.b[1] - seg.a[1]) * t + (rng() - 0.5) * 3;
    const mat = new THREE.SpriteMaterial({
      map: glowTex, color: NEON_PALETTE[Math.floor(rng() * NEON_PALETTE.length)],
      transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.position.set(x, 0.3, z);
    s.scale.set(3 + rng() * 3, 1 + rng() * 1.2, 1);
    root.add(s);
  }

  // ---- reactor ---------------------------------------------------------------
  const reactor = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1a2233, roughness: 0.35, metalness: 0.85 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(REACTOR_RADIUS, REACTOR_RADIUS + 0.8, 0.7, 8), baseMat);
  base.position.y = 0.35;
  reactor.add(base);
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.5, 1),
    new THREE.MeshStandardMaterial({
      color: 0x0a2530, emissive: 0x22d3ee, emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.4,
    }),
  );
  core.position.y = 3.1;
  reactor.add(core);
  const cage = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.1, 1),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.35 }),
  );
  cage.position.y = 3.1;
  reactor.add(cage);
  const ringA = new THREE.Mesh(
    new THREE.TorusGeometry(2.7, 0.09, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9 }),
  );
  ringA.position.y = 3.1;
  reactor.add(ringA);
  const ringB = ringA.clone();
  ringB.material = new THREE.MeshBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.7 });
  ringB.scale.setScalar(0.82);
  reactor.add(ringB);
  // pylons
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 4.6, 6), baseMat);
    pylon.position.set(Math.cos(a) * (REACTOR_RADIUS - 1), 2.3, Math.sin(a) * (REACTOR_RADIUS - 1));
    reactor.add(pylon);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
    tip.position.set(pylon.position.x, 4.7, pylon.position.z);
    reactor.add(tip);
  }
  const reactorLight = new THREE.PointLight(0x22d3ee, 60, 30, 1.8);
  reactorLight.position.set(0, 5, 0);
  reactor.add(reactorLight);
  root.add(reactor);

  // ---- rain -------------------------------------------------------------------
  const RAIN_COUNT = 1300;
  const rainPos = new Float32Array(RAIN_COUNT * 3);
  const rainVel = new Float32Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainPos[i * 3] = (rng() * 2 - 1) * 55;
    rainPos[i * 3 + 1] = rng() * 34;
    rainPos[i * 3 + 2] = (rng() * 2 - 1) * 55;
    rainVel[i] = 22 + rng() * 14;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({
    color: 0x8fb8d8, size: 0.09, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  rain.frustumCulled = false;
  root.add(rain);

  // ---- lights -------------------------------------------------------------------
  scene.add(new THREE.AmbientLight(0x28324a, 1.1));
  const hemi = new THREE.HemisphereLight(0x3a4a7a, 0x0a0c14, 0.9);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0x7a8fc0, 0.5);
  key.position.set(20, 40, 10);
  scene.add(key);
  const magenta = new THREE.PointLight(0xe879f9, 40, 45, 1.9);
  magenta.position.set(-18, 9, -14);
  scene.add(magenta);
  const blue = new THREE.PointLight(0x60a5fa, 40, 45, 1.9);
  blue.position.set(16, 9, 12);
  scene.add(blue);

  // ---- fog & background -----------------------------------------------------------
  scene.fog = new THREE.FogExp2(0x05070f, 0.011);
  scene.background = new THREE.Color(0x05070f);

  let flash = 0;

  return {
    reactorCore: core,
    reactorRingA: ringA,
    reactorRingB: ringB,
    reactorLight,
    slotMeshes,
    setReactorFlash(f: number) { flash = Math.max(flash, f); },
    update(dt, t) {
      core.rotation.y += dt * 0.8;
      core.rotation.x += dt * 0.3;
      cage.rotation.y -= dt * 0.5;
      ringA.rotation.x = Math.PI / 2 + Math.sin(t * 0.7) * 0.35;
      ringA.rotation.y += dt * 1.2;
      ringB.rotation.x = Math.PI / 2 - Math.sin(t * 0.9) * 0.5;
      ringB.rotation.y -= dt * 0.9;
      // rain fall
      const pos = rainGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < RAIN_COUNT; i++) {
        arr[i * 3 + 1] -= rainVel[i] * dt;
        if (arr[i * 3 + 1] < 0) {
          arr[i * 3 + 1] = 30 + Math.random() * 6;
          arr[i * 3] = (Math.random() * 2 - 1) * 55;
          arr[i * 3 + 2] = (Math.random() * 2 - 1) * 55;
        }
      }
      pos.needsUpdate = true;
      // billboard flicker
      for (const b of billboards) {
        b.mat.opacity = 0.55 + 0.35 * Math.abs(Math.sin(t * b.speed + b.phase)) *
          (Math.random() < 0.02 ? 0.3 : 1);
      }
      // reactor damage flash
      if (flash > 0) {
        flash = Math.max(0, flash - dt * 2.2);
        const m = core.material as THREE.MeshStandardMaterial;
        m.emissive.setHex(flash > 0.4 ? 0xff3355 : 0x22d3ee);
        m.emissiveIntensity = 2.2 + flash * 5;
        reactorLight.color.setHex(flash > 0.4 ? 0xff3355 : 0x22d3ee);
      }
    },
  };
}