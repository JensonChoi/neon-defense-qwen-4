/* Headless smoke test: boots the game, plays through core mechanics, checks for errors. */
import { chromium } from 'playwright';

const URL = process.env.TEST_URL || 'http://localhost:4173/';

(async () => {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  // --- main menu renders ---
  const title = await page.textContent('.nd-title-glitch');
  console.log('TITLE:', title);
  if (!title?.includes('NEON DEFENSE')) throw new Error('menu title missing');
  await page.screenshot({ path: 'shots/01-menu.png' });

  // --- start game via real button ---
  await page.click('text=INITIATE DEFENSE');
  await page.waitForTimeout(4200); // cinematic flyover
  const phase1 = await page.evaluate(() => window.__neonGame ? 'hooked' : 'no-hook');
  console.log('GAME HOOK:', phase1);

  // --- build towers through the public API (simulates real clicks downstream) ---
  const result = await page.evaluate(() => {
    const g = window.__neonGame;
    const out = { steps: [] };
    // select slot 0 and build a laser
    g.selectSlot(0);
    g.confirmBuild('laser');
    out.steps.push('built laser at slot0, credits=' + g.getCreditsForTest());
    // a few more towers of each type
    const types = ['cryo', 'missile', 'tesla', 'railgun'];
    for (let i = 1; i <= 4; i++) {
      g.selectSlot(i);
      g.confirmBuild(types[i - 1]);
    }
    out.steps.push('built 4 more towers');
    // upgrade slot 0 tower
    return out;
  });
  console.log(result.steps.join('\n'));

  await page.screenshot({ path: 'shots/02-built.png' });

  // --- run wave 1 at 3x speed ---
  await page.evaluate(() => {
    const g = window.__neonGame;
    g.setSpeed(3);
    g.startWaveNow();
  });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'shots/03-wave1.png' });

  // wait for wave 1 to finish (prep phase returns) — up to 60s
  let won = false;
  for (let i = 0; i < 120; i++) {
    const phase = await page.evaluate(() => window.__neonGame.getPhaseForTest());
    if (phase === 'prep' || phase === 'victory' || phase === 'defeat') { won = true; break; }
    await page.waitForTimeout(500);
  }
  console.log('WAVE1 RESULT phase:', await page.evaluate(() => window.__neonGame.getPhaseForTest()));
  await page.screenshot({ path: 'shots/04-after-wave1.png' });

  // --- simulate a long run: cheat credits, spam towers, fast-forward all 20 waves ---
  const longRun = await page.evaluate(async () => {
    const g = window.__neonGame;
    g.setSpeed(3);
    const log = [];
    for (let w = 0; w < 24; w++) {
      const phase = g.getPhaseForTest();
      if (phase === 'victory' || phase === 'defeat') break;
      if (phase === 'prep') {
        g.addCreditsForTest(6000);
        const types = ['laser', 'tesla', 'missile', 'railgun', 'cryo'];
        const n = g.getSlotCountForTest();
        // build on every empty slot, then upgrade everything twice
        for (let s = 0; s < n; s++) {
          g.selectSlot(s);
          g.confirmBuild(types[s % 5]);
        }
        for (let pass = 0; pass < 2; pass++) {
          for (const id of g.getTowerIdsForTest()) {
            g.selectTowerById(id);
            g.upgradeSelected();
          }
        }
        g.startWaveNow();
      }
      // wait until phase changes
      const t0 = Date.now();
      while (Date.now() - t0 < 90000) {
        await new Promise(r => setTimeout(r, 400));
        const p = g.getPhaseForTest();
        if (p !== 'wave') break;
      }
      log.push(`after loop ${w}: phase=${g.getPhaseForTest()} wave=${g.getWaveForTest()} hp=${g.getReactorHpForTest()} kills=${g.getKillsForTest()}`);
      if (g.getPhaseForTest() === 'defeat') break;
    }
    return log;
  });
  console.log(longRun.join('\n'));

  const finalPhase = await page.evaluate(() => window.__neonGame.getPhaseForTest());
  console.log('FINAL PHASE:', finalPhase);
  await page.screenshot({ path: 'shots/05-final.png' });

  if (errors.length) {
    console.log('CONSOLE/PAGE ERRORS:\n' + errors.slice(0, 20).join('\n---\n'));
    process.exitCode = 1;
  } else {
    console.log('NO RUNTIME ERRORS ✔');
  }

  await browser.close();
})().catch(e => { console.error('TEST FAILED:', e); process.exit(1); });