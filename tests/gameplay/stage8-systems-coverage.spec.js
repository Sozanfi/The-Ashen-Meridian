const { test, expect } = require('@playwright/test');
const {
  movePlayerEast,
  launchChapterViaAtlas,
  clickChapterHudButton,
  dismissDialogue
} = require('../helpers');

async function waitForPartyTurn(frame) {
  await expect.poll(async () => {
    return frame.evaluate(() => {
      const app = window.__amApp;
      const u = app.combat && app.combat.currentUnit && app.combat.currentUnit();
      return !!(app.mode === 'COMBAT' && !app.busyCombat && u && u.team === 'party');
    });
  }, { timeout: 20_000 }).toBe(true);
}

async function dismissIntroIfPresent(page, fl, frame) {
  await page.waitForTimeout(350);
  await dismissDialogue(page, fl, 20);
  await expect(fl.locator('#dialogue-box')).not.toHaveClass(/show/, { timeout: 10_000 });
  await expect.poll(() => frame.evaluate(() => window.__amApp.mode), { timeout: 10_000 }).toBe('EXPLORE');
}

async function triggerCurrentInteract(fl, isMobile) {
  await expect(fl.locator('#interact-banner')).toHaveClass(/show/, { timeout: 10_000 });
  if (isMobile && (await fl.locator('#touch-act').isVisible().catch(() => false))) {
    await fl.locator('#touch-act').click();
  } else {
    await fl.locator('#interact-banner').click();
  }
}

async function waitForTransitionComplete(fl, frame, expectedZone) {
  await expect(fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 20_000 });
  await expect.poll(
    () => frame.evaluate(() => ({
      zone: window.__amApp.ws.zone,
      mode: window.__amApp.mode,
      transitioning: !!window.__amApp._transitioning
    })),
    { timeout: 15_000 }
  ).toEqual({ zone: expectedZone, mode: 'EXPLORE', transitioning: false });
}

async function movePlayerSouth(page, fl, frame, isMobile, minDeltaZ = 0.6) {
  const startZ = await frame.evaluate(() => window.__amApp.player.position.z);

  if (isMobile) {
    await expect(fl.locator('#touch-controls')).toHaveClass(/active/, { timeout: 10_000 });
    const joyZone = fl.locator('#joy-zone');
    await expect(joyZone).toBeVisible({ timeout: 10_000 });
    const box = await joyZone.boundingBox();
    expect(box).toBeTruthy();
    const cx = box.x + box.width * 0.5;
    const cy = box.y + box.height * 0.5;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    try {
      await page.mouse.move(cx, cy + 38, { steps: 4 });
      await expect.poll(
        () => frame.evaluate(() => window.__amApp.player.position.z),
        { timeout: 20_000, intervals: [150, 250, 350] }
      ).toBeGreaterThan(startZ + minDeltaZ);
    } finally {
      await page.mouse.up();
    }
  } else {
    const box = await fl.locator('#canvas-wrap').boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await frame.evaluate(() => window.focus());
    await page.keyboard.down('s');
    try {
      await expect.poll(
        () => frame.evaluate(() => window.__amApp.player.position.z),
        { timeout: 20_000, intervals: [150, 250, 350] }
      ).toBeGreaterThan(startZ + minDeltaZ);
    } finally {
      await page.keyboard.up('s');
    }
  }

  const endZ = await frame.evaluate(() => window.__amApp.player.position.z);
  return { startZ, endZ, deltaZ: endZ - startZ };
}

test.describe('Stage 8 — Expanded Systems Coverage (Death/Respawn, Abilities, Retreat, Camera, Interiors, Basin & Mobile Controls)', () => {
  /* ==========================================================================
     S8-1. AXIOM SKILL DRAWER (#cmd-vectors), STRAIN ACCOUNTING & NON-BOSS RETREAT
     ========================================================================== */
  test('S8-1. Chapter 2 Axiom skill drawer (#cmd-vectors) accounts for Strain and non-boss Retreat (#cmd-flee) returns cleanly to EXPLORE', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const { fl, frame } = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, fl, frame);

    // Launch a controlled non-boss skirmish
    await frame.evaluate(() => {
      window.__amApp.startCombat('qa_stage8_vectors_flee', [
        { id: 'qa_v1', name: 'Registry Enforcer', art: 'scavenger', archetype: 'scavenger', hp: 320, maxHp: 320, def: 10, poise: 10 }
      ], true, () => {});
    });

    await expect(fl.locator('#combat-hud')).toHaveClass(/show/, { timeout: 10_000 });
    await waitForPartyTurn(frame);

    // Non-boss fight must keep Retreat enabled with label "Retreat"
    const fleeBtn = fl.locator('#cmd-flee');
    await expect(fleeBtn).toBeEnabled();
    await expect(fleeBtn).toHaveText(/Retreat/i);

    // Capture pre-cast enemy HP, Sozan Strain, and exact previewed Strain cost for Hairline Mark
    const preCast = await frame.evaluate(() => {
      const app = window.__amApp;
      const sozan = app.combat.units.find((u) => u.id === 'sozan');
      const enemy = app.combat.units.find((u) => u.team === 'enemy');
      // Spy on executeSkill to record the exact post-cast Strain before next-turn cooling runs
      const origExec = app.combat.executeSkill.bind(app.combat);
      app._qaLastCast = null;
      app.combat.executeSkill = (u, sk, t) => {
        const prev = app.combat.previewStrainCost(u, sk, t);
        const evs = origExec(u, sk, t);
        app._qaLastCast = {
          skillId: sk.id,
          previewNet: prev.net,
          previewAfter: prev.after,
          strainRightAfter: u.strain,
          safeThreshold: u.safeThreshold,
          targetHasOverextended: !!(t && t.seams && t.seams.has('Overextended'))
        };
        return evs;
      };
      return {
        enemyHp: enemy.hp,
        sozanStrain: sozan.strain,
        hasHairline: Array.isArray(sozan.skills) && sozan.skills.includes('sozan_hairline')
      };
    });
    expect(preCast.hasHairline).toBe(true);

    // Open real Vectors skill drawer -> select Hairline Mark -> click real enemy card
    await fl.locator('#cmd-vectors').click();
    await expect(fl.locator('#skill-drawer')).toHaveClass(/show/, { timeout: 8_000 });
    const hairlineBtn = fl.locator('#skill-drawer .skill-item', { hasText: /Hairline Mark/i });
    await expect(hairlineBtn).toBeVisible({ timeout: 8_000 });
    await expect(hairlineBtn).toBeEnabled();
    await hairlineBtn.click();

    await expect(fl.locator('#skill-drawer')).not.toHaveClass(/show/, { timeout: 5_000 });
    const enemyCard = fl.locator('#enemy-cluster .enemy-card').first();
    await expect(enemyCard).toHaveClass(/targetable/, { timeout: 5_000 });
    await enemyCard.click();

    // Verify damage dealt, Overextended seam applied, and exact Strain accounting
    await expect.poll(
      () => frame.evaluate(() => window.__amApp.combat.units.find((u) => u.team === 'enemy').hp),
      { timeout: 12_000 }
    ).toBeLessThan(preCast.enemyHp);

    const castReport = await frame.evaluate(() => window.__amApp._qaLastCast);
    expect(castReport).toBeTruthy();
    expect(castReport.skillId).toBe('sozan_hairline');
    expect(castReport.previewNet).toBeGreaterThan(0);
    expect(castReport.strainRightAfter).toBe(castReport.previewAfter);
    expect(castReport.strainRightAfter).toBeGreaterThan(preCast.sozanStrain);
    expect(castReport.targetHasOverextended).toBe(true);

    // Wait for next party turn and confirm normal start-of-turn Strain cooling occurred
    await waitForPartyTurn(frame);
    const cooledStrain = await frame.evaluate(() => window.__amApp.combat.units.find((u) => u.id === 'sozan').strain);
    expect(cooledStrain).toBeLessThan(castReport.strainRightAfter);

    // Execute real non-boss Retreat (#cmd-flee) -> verify clean return to EXPLORE
    await expect(fleeBtn).toBeEnabled();
    await fleeBtn.click();

    await expect(fl.locator('#combat-hud')).not.toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#top-hud')).toHaveClass(/show/, { timeout: 10_000 });
    const postFlee = await frame.evaluate(() => ({
      mode: window.__amApp.mode,
      combatActive: !!(window.__amApp.combat && window.__amApp.combat.active)
    }));
    expect(postFlee).toEqual({ mode: 'EXPLORE', combatActive: false });
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     S8-2. CHAPTER 2 PARTY DEATH OVERLAY & WAYPOINT RESPAWN
     ========================================================================== */
  test('S8-2. Chapter 2 defeat shows Death Overlay (#death-overlay) and Awaken at Waypoint (#btn-wake-waypoint) respawns Sozan playable', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, fl, frame);

    const beforeDeath = await frame.evaluate(() => {
      const app = window.__amApp;
      return {
        deaths: app.ws.deaths || 0,
        waypoint: JSON.parse(JSON.stringify(app.ws.waypoint))
      };
    });

    // Start controlled skirmish and set Sozan to 1 HP against a direct damaging intent
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.startCombat('qa_stage8_death', [
        { id: 'qa_d1', name: 'Cistern Bruiser', art: 'scavenger', archetype: 'scavenger', hp: 260, maxHp: 260, def: 10, poise: 10 }
      ], true, () => {});
    });

    await expect(fl.locator('#combat-hud')).toHaveClass(/show/, { timeout: 10_000 });
    await waitForPartyTurn(frame);

    await frame.evaluate(() => {
      const app = window.__amApp;
      const sozan = app.combat.units.find((u) => u.id === 'sozan');
      const enemy = app.combat.units.find((u) => u.team === 'enemy');
      sozan.hp = 1;
      sozan.guarding = false;
      sozan.deflecting = false;
      sozan.evading = false;
      enemy.staggered = false;
      enemy.intent = { type: 'heavy', name: 'Crowbar Lunge', dmg: 40, strain: 22 };
      app.renderCombatHUD();
    });

    // Attack so turn passes to enemy, who deals fatal blow -> triggers onPartyDeath()
    const enemyCard = fl.locator('#enemy-cluster .enemy-card').first();
    await fl.locator('#cmd-strike').click();
    await expect(enemyCard).toHaveClass(/targetable/, { timeout: 5_000 });
    await enemyCard.click();

    await expect(fl.locator('#death-overlay')).toHaveClass(/show/, { timeout: 15_000 });
    await expect(fl.locator('#death-meta')).toContainText(`DEATH #${beforeDeath.deaths + 1}`);
    await expect(fl.locator('#combat-hud')).not.toHaveClass(/show/, { timeout: 5_000 });

    // Click real Awaken at Bound Waypoint button -> transitions back to bound waypoint in EXPLORE
    const wakeBtn = fl.locator('#btn-wake-waypoint');
    await expect(wakeBtn).toBeVisible({ timeout: 8_000 });
    await wakeBtn.click();

    await expect(fl.locator('#death-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });
    await waitForTransitionComplete(fl, frame, beforeDeath.waypoint.zone);

    const respawned = await frame.evaluate((wp) => {
      const app = window.__amApp;
      app.updateV8World(0.016);
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        deaths: app.ws.deaths,
        zone: app.ws.zone,
        distFromWp: Math.hypot(px - wp.x, pz - wp.z),
        walkable: app.isWalkable(px, pz),
        camLookDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz)
      };
    }, beforeDeath.waypoint);

    expect(respawned.deaths).toBe(beforeDeath.deaths + 1);
    expect(respawned.zone).toBe(beforeDeath.waypoint.zone);
    expect(respawned.distFromWp).toBeLessThan(2.5);
    expect(respawned.walkable).toBe(true);
    expect(respawned.camLookDist).toBeLessThan(1.5);

    // Verify player can genuinely move immediately after waypoint recall (south lane from (6.2, -1.8) is wide open)
    const moveRes = await movePlayerSouth(page, fl, frame, isMobile, 0.6);
    expect(moveRes.deltaZ).toBeGreaterThan(0.6);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     S8-3. CAMERA CYCLING, BUILDING INTERIORS, INTERIOR FAST TRAVEL & BASIN TRAVEL
     ========================================================================== */
  test('S8-3. Camera direction cycling, Ch.1 building interior enter/exit, interior fast travel, and Meridian Basin multi-zone fast travel work reliably', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    // --- PART A: Camera direction cycling (S -> E -> N -> W -> S) ---
    const ch1 = await launchChapterViaAtlas(page, 0);
    const expectedShorts = ['Cam: E', 'Cam: N', 'Cam: W', 'Cam: S'];
    const expectedIdxs = [1, 2, 3, 0];

    for (let step = 0; step < 4; step++) {
      await clickChapterHudButton(ch1.fl, '#btn-cam-dir');
      await expect(ch1.fl.locator('#btn-cam-dir')).toHaveText(expectedShorts[step], { timeout: 5_000 });
      const idx = await ch1.frame.evaluate(() => window.__amApp.camYawIdx);
      expect(idx).toBe(expectedIdxs[step]);
      // Respect V26 220ms multi-touch debounce between consecutive taps on the same HUD button
      await page.waitForTimeout(260);
    }

    // --- PART B: Building interior entry & exit (Ch.1 square -> Bramhollow Apothecary -> square) ---
    await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.bridgeDone = true;
      window.AM_KERNEL.world.recordZone(app.ws, 'square', 1);
      app.loadZone('square', { x: -7.8, z: 0.4 }, true);
      app.mode = 'EXPLORE';
      app.updateV8World(0.016);
      app.updateExplore(0.016);
    });

    const hasApothDoor = await ch1.frame.evaluate(() =>
      window.__amApp.interactables.some((i) => i.id === 'int_apoth' && i.isDoor)
    );
    expect(hasApothDoor).toBe(true);

    await triggerCurrentInteract(ch1.fl, isMobile);
    await expect.poll(
      () => ch1.frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        mode: window.__amApp.mode
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: true, mode: 'EXPLORE' });
    await expect(ch1.fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });
    await expect(ch1.fl.locator('#loc-title')).toContainText(/Interior/i);

    const interiorMove = await movePlayerEast(page, ch1.fl, ch1.frame, isMobile, 0.5);
    expect(interiorMove.deltaX).toBeGreaterThan(0.5);

    // Walk to exit rug and exit back to square
    await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(0, 0, 3.4);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(ch1.fl, isMobile);
    await expect.poll(
      () => ch1.frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        zone: window.__amApp.ws.zone,
        mode: window.__amApp.mode
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: false, zone: 'square', mode: 'EXPLORE' });
    await expect(ch1.fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });
    expect(await ch1.frame.evaluate(() =>
      window.__amApp.isWalkable(window.__amApp.player.position.x, window.__amApp.player.position.z)
    )).toBe(true);

    // --- PART C: Fast travel directly out of an active building interior ---
    await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(-7.8, 0, 0.4);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(ch1.fl, isMobile);
    await expect.poll(
      () => ch1.frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        mode: window.__amApp.mode
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: true, mode: 'EXPLORE' });
    await expect(ch1.fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });

    await clickChapterHudButton(ch1.fl, '#btn-map');
    await expect(ch1.fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    // While inside an interior, even the current exterior zone ("square") and "bridge" must be enabled to travel
    await expect(ch1.fl.locator('#modal-body button[data-m3-ft="square"]')).toBeEnabled({ timeout: 5_000 });
    await expect(ch1.fl.locator('#modal-body button[data-m3-ft="bridge"]')).toBeEnabled({ timeout: 5_000 });
    await ch1.fl.locator('#modal-body button[data-m3-ft="bridge"]').click();
    await waitForTransitionComplete(ch1.fl, ch1.frame, 'bridge');

    const postIntFt = await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        inInt: !!app._inInterior,
        extRet: app._exteriorReturn,
        walkable: app.isWalkable(px, pz),
        camLookDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz)
      };
    });
    expect(postIntFt.inInt).toBe(false);
    expect(postIntFt.extRet).toBeNull();
    expect(postIntFt.walkable).toBe(true);
    expect(postIntFt.camLookDist).toBeLessThan(1.5);

    // --- PART D: Meridian Basin multi-zone fast travel (aldermere_ward -> velmarch_cove -> highland_watch) ---
    const basin = await launchChapterViaAtlas(page, 6);
    await dismissIntroIfPresent(page, basin.fl, basin.frame);
    expect(await basin.frame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone
    }))).toEqual({ chapter: 7, zone: 'aldermere_ward' });

    for (const dest of ['velmarch_cove', 'highland_watch']) {
      await clickChapterHudButton(basin.fl, '#btn-map');
      await expect(basin.fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
      const destBtn = basin.fl.locator(`#modal-body button[data-m3-ft="${dest}"]`);
      await expect(destBtn).toBeEnabled({ timeout: 8_000 });
      await destBtn.click();
      await waitForTransitionComplete(basin.fl, basin.frame, dest);

      const bCheck = await basin.frame.evaluate(() => {
        const app = window.__amApp;
        app.updateV8World(0.016);
        const px = app.player.position.x, pz = app.player.position.z;
        return {
          walkable: app.isWalkable(px, pz),
          camLookDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
          camDesiredDist: Math.hypot(app.camDesiredLook.x - px, app.camDesiredLook.z - pz),
          hasInteractables: app.interactables.length > 0
        };
      });
      expect(bCheck.walkable).toBe(true);
      expect(bCheck.camLookDist).toBeLessThan(1.5);
      expect(bCheck.camDesiredDist).toBeLessThan(1.5);
      expect(bCheck.hasInteractables).toBe(true);
    }

    const hiMove = await movePlayerEast(page, basin.fl, basin.frame, isMobile, 0.7);
    expect(hiMove.deltaX).toBeGreaterThan(0.7);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     S8-4. MOBILE SPRINT TOGGLE (#touch-run) & QUICK-DRAWER (#btn-hud-more)
     ========================================================================== */
  test('S8-4. Mobile sprint toggle (#touch-run) and HUD quick-drawer (#btn-hud-more) work cleanly on Android; desktop HUD & keyboard parity holds', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    if (isMobile) {
      // 1. Mobile Sprint toggle (#touch-run)
      await expect(fl.locator('#touch-controls')).toHaveClass(/active/, { timeout: 10_000 });
      const runBtn = fl.locator('#touch-run');
      await expect(runBtn).toBeVisible();
      await expect(runBtn).toHaveText('RUN');
      expect(await frame.evaluate(() => !!window.__amApp.mobileSprint)).toBe(false);

      await runBtn.click();
      await expect(runBtn).toHaveClass(/run-on/, { timeout: 5_000 });
      await expect(runBtn).toHaveText('RUN ON');
      expect(await frame.evaluate(() => !!window.__amApp.mobileSprint)).toBe(true);

      // Respect 220ms V26 multi-touch debounce before toggling back off
      await page.waitForTimeout(260);
      await runBtn.click();
      await expect(runBtn).not.toHaveClass(/run-on/, { timeout: 5_000 });
      await expect(runBtn).toHaveText('RUN');
      expect(await frame.evaluate(() => !!window.__amApp.mobileSprint)).toBe(false);

      // 2. Mobile HUD quick-drawer (#btn-hud-more / #hud-drawer)
      const moreBtn = fl.locator('#btn-hud-more');
      const drawer = fl.locator('#hud-drawer');
      await expect(moreBtn).toBeVisible();
      await expect(drawer).not.toHaveClass(/open/);

      await moreBtn.click();
      await expect(moreBtn).toHaveClass(/open/, { timeout: 5_000 });
      await expect(drawer).toHaveClass(/open/, { timeout: 5_000 });
      await expect(fl.locator('#btn-cam-dir')).toBeVisible();
      await expect(fl.locator('#btn-ledger')).toBeVisible();
      await expect(fl.locator('#btn-save')).toBeVisible();

      // Tapping #btn-cam-dir cycles camera AND keeps quick-drawer open
      await fl.locator('#btn-cam-dir').click();
      await expect(fl.locator('#btn-cam-dir')).toHaveText('Cam: E', { timeout: 5_000 });
      await expect(drawer).toHaveClass(/open/);

      // Tapping #btn-ledger closes the drawer and opens Field Ledger modal
      await page.waitForTimeout(260);
      await fl.locator('#btn-ledger').click();
      await expect(drawer).not.toHaveClass(/open/, { timeout: 5_000 });
      await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
      await fl.locator('#btn-modal-close').click();
      await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });
    } else {
      // Desktop parity: quick-drawer toggle is hidden and HUD tools are directly visible
      await expect(fl.locator('#btn-hud-more')).toBeHidden();
      await expect(fl.locator('#btn-cam-dir')).toBeVisible();
      await expect(fl.locator('#btn-ledger')).toBeVisible();
      await expect(fl.locator('#btn-save')).toBeVisible();

      // Keyboard 'c' cycles camera direction cleanly on desktop
      const box = await fl.locator('#canvas-wrap').boundingBox();
      expect(box).toBeTruthy();
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await frame.evaluate(() => window.focus());
      await page.keyboard.press('c');
      await expect(fl.locator('#btn-cam-dir')).toHaveText('Cam: E', { timeout: 5_000 });
      expect(await frame.evaluate(() => window.__amApp.camYawIdx)).toBe(1);
    }

    expect(errors).toEqual([]);
  });
});
