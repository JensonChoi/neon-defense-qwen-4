/* Legit-economy balance test: no cheat credits — AI must earn everything. */
import { chromium } from 'playwright';

const URL = process.env.TEST_URL || 'http://localhost:4173/';

(async () => {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.click('text=INITIATE DEFENSE');
  await page.waitForTimeout(4000);

  const log = await page.evaluate(async () => {
    const g = window.__neonGame;
    g.setSpeed(3);
    const out = [];
    const types = ['laser', 'laser', 'cryo', 'tesla', 'missile', 'railgun'];
    // spread slot order across the 3 approach roads (slots are grouped by road)
    const n = g.getSlotCountForTest();
    const third = Math.floor(n / 3);
    const order = [];
    for (let round = 0; round < third + 1; round++) {
      for (const base of [0, third, third * 2]) {
        const i = base + round;
        if (i < n) order.push(i);
      }
    }
    let orderIdx = 0;
    let lastWave = -1;

    for (let guard = 0; guard < 400; guard++) {
      const phase = g.getPhaseForTest();
      if (phase === 'victory' || phase === 'defeat') break;

      if (phase === 'prep' || phase === 'wave') {
        // spend policy: build next tower when affordable, else upgrade lowest-level tower
        let acted = true;
        let iterations = 0;
        while (acted && iterations++ < 80) {
          acted = false;
          const credits = g.getCreditsForTest();
          const towerCount = g.getTowerCountForTest();
          // build plan: cheap towers first, spread across the map
          const plan = ['laser', 'cryo', 'laser', 'tesla', 'laser', 'missile', 'laser', 'cryo', 'railgun', 'tesla'];
          if (towerCount < 10 && orderIdx < order.length) {
            const want = plan[orderIdx % plan.length];
            if (credits >= g.getBuildCostForTest(want)) {
              const slot = order[orderIdx];
              g.selectSlot(slot);
              const before = g.getTowerCountForTest();
              g.confirmBuild(want);
              orderIdx++;
              if (g.getTowerCountForTest() > before) acted = true;
            }
          } else if (credits >= 350) {
            // upgrade the lowest-level tower
            const ids = g.getTowerIdsForTest();
            let bestId = -1, bestLv = 99;
            for (const id of ids) {
              const lv = g.getTowerLevelForTest(id);
              if (lv < bestLv) { bestLv = lv; bestId = id; }
            }
            if (bestId >= 0 && bestLv < 2) {
              g.selectTowerById(bestId);
              const before = g.getCreditsForTest();
              g.upgradeSelected();
              if (g.getCreditsForTest() < before) acted = true;
            }
          }
        }
      }

      if (phase === 'prep') g.startWaveNow();

      const w = g.getWaveForTest();
      if (w !== lastWave && (phase === 'wave' || phase === 'prep')) {
        lastWave = w;
      }
      // wait for phase transition out of wave
      const t0 = Date.now();
      while (Date.now() - t0 < 120000) {
        await new Promise(r => setTimeout(r, 300));
        const p = g.getPhaseForTest();
        if (p !== 'wave') break;
      }
      out.push(`wave ${g.getWaveForTest()} done -> phase=${g.getPhaseForTest()} hp=${g.getReactorHpForTest()} credits=${g.getCreditsForTest()} towers=${g.getTowerCountForTest()}`);
      if (g.getPhaseForTest() === 'defeat') break;
    }
    out.push(`FINAL: phase=${g.getPhaseForTest()} wave=${g.getWaveForTest()} kills=${g.getKillsForTest()}`);
    return out;
  });

  console.log(log.join('\n'));
  if (errors.length) {
    console.log('ERRORS:\n' + errors.slice(0, 10).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('NO RUNTIME ERRORS ✔');
  }
  await browser.close();
})().catch(e => { console.error('TEST FAILED:', e); process.exit(1); });