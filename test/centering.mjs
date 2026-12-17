/* Verifies the launch-centering fix: canvas fills the container and the
   reactor (world origin) projects to screen center, at deviceScaleFactor 2
   (the HiDPI case that used to show only the top-left quadrant). */
import { chromium } from 'playwright';

const URL = process.env.TEST_URL || 'http://localhost:4173/';

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function check(label, contextOpts) {
  const page = await browser.newPage(contextOpts);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  const r = await page.evaluate(() => {
    const g = window.__neonGame;
    const holder = document.querySelector('.nd-canvas-holder');
    const canvas = holder.querySelector('canvas');
    const hb = holder.getBoundingClientRect();
    const cb = canvas.getBoundingClientRect();
    // project the reactor (world origin, slightly above ground) through the camera
    const THREE_V = g.camera.position.clone(); // reuse a Vector3
    THREE_V.set(0, 1, 0);
    THREE_V.project(g.camera);
    return {
      holder: { w: hb.width, h: hb.height },
      canvasCss: { w: cb.width, h: cb.height, left: cb.left, top: cb.top },
      buffer: { w: canvas.width, h: canvas.height },
      reactorNdc: { x: THREE_V.x, y: THREE_V.y },
      dpr: window.devicePixelRatio,
    };
  });

  const ok =
    Math.abs(r.canvasCss.w - r.holder.w) < 1 &&
    Math.abs(r.canvasCss.h - r.holder.h) < 1 &&
    Math.abs(r.canvasCss.left) < 1 && Math.abs(r.canvasCss.top) < 1 &&
    Math.abs(r.reactorNdc.x) < 0.02 && Math.abs(r.reactorNdc.y) < 0.02;

  console.log(`[${label}] dpr=${r.dpr} holder=${r.holder.w}x${r.holder.h} canvasCss=${r.canvasCss.w}x${r.canvasCss.h}@(${r.canvasCss.left},${r.canvasCss.top}) buffer=${r.buffer.w}x${r.buffer.h} reactorNdc=(${r.reactorNdc.x.toFixed(3)},${r.reactorNdc.y.toFixed(3)}) errors=${errors.length}`);
  if (!ok) throw new Error(`${label}: FAIL`);
  console.log(`[${label}] PASS`);
  await page.close();
}

try {
  await check('launch-1x', { viewport: { width: 1440, height: 900 } });
  await check('launch-2x-hidpi', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await check('launch-1.5x-zoomed', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });

  // resize path still works
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const g = window.__neonGame;
    const canvas = document.querySelector('.nd-canvas-holder canvas');
    const cb = canvas.getBoundingClientRect();
    const v = g.camera.position.clone(); v.set(0, 1, 0); v.project(g.camera);
    return { w: cb.width, h: cb.height, x: v.x, y: v.y };
  });
  const ok = Math.abs(r.w - 1000) < 1 && Math.abs(r.h - 700) < 1 && Math.abs(r.x) < 0.02 && Math.abs(r.y) < 0.02;
  console.log(`[after-resize-2x] canvas=${r.w}x${r.h} reactorNdc=(${r.x.toFixed(3)},${r.y.toFixed(3)})`);
  if (!ok) throw new Error('resize: FAIL');
  console.log('[after-resize-2x] PASS');
  await page.close();
} finally {
  await browser.close();
}
console.log('ALL CENTERING CHECKS PASSED ✔');