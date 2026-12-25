const { test, expect } = require('@playwright/test');
const {
  waitForChapterExplore,
  getGameFrame,
  movePlayerEast,
  launchChapterViaAtlas,
  clickChapterHudButton,
  dismissDialogue
} = require('../helpers');

async function triggerCurrentInteract(fl, isMobile) {
  await expect(fl.locator('#interact-banner')).toHaveClass(/show/, { timeout: 10_000 });
  if (isMobile && (await fl.locator('#touch-act').isVisible().catch(() => false))) {
    await fl.locator('#touch-act').click();
  } else {
    await fl.locator('#interact-banner').click();
  }
}

async function dismissIntroIfPresent(page, fl, frame) {
  await page.waitForTimeout(350);
  await dismissDialogue(page, fl, 20);
  await expect(fl.locator('#dialogue-box')).not.toHaveClass(/show/, { timeout: 10_000 });
  await expect.poll(() => frame.evaluate(() => window.__amApp.mode), { timeout: 10_000 }).toBe('EXPLORE');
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

test.describe('Stage 7B — Prologue Progression & Fast-Travel Stability', () => {
  /* ==========================================================================
     ISSUE A. PROLOGUE HIDING SEQUENCE -> CRATER PROGRESSION -> CHAPTER 2
     ========================================================================== */
  test('P1. Prologue hiding sequence (escape -> crater) has no fake shop, lets player recover plumb-bob & seal, inspect ridge & reach Chapter 1 Complete', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // 1. Enter 'escape' (The Night of Ash), reach Tomas at the western cellar arch & play the hiding sequence
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.bridgeDone = true;
      app.ws.flags.deliveredSage = true;
      app.ws.flags.dinnerStarted = true;
      app.loadZone('escape', { x: -9.5, z: 0 }, true);
      app.mode = 'EXPLORE';
      app.updateV8World(0.016);
    });

    // Verify no spurious auto-building or shop door spawned in escape
    const escapeAudit = await frame.evaluate(() => ({
      hasStruct: !!window.__amApp.zoneRoot.getObjectByName('am_struct'),
      doorCount: window.__amApp.interactables.filter((i) => i.isDoor).length
    }));
    expect(escapeAudit.hasStruct).toBe(false);
    expect(escapeAudit.doorCount).toBe(0);

    // Position within cellar interact radius (2.5) at x=-9.4 (east of -10.0 auto-trigger) & trigger via real UI
    await frame.evaluate(() => {
      window.__amApp.player.position.set(-9.4, 0, 0);
      window.__amApp.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await dismissDialogue(page, fl, 20);

    // Wait for curtain transition into 'crater', then dismiss the waking dialogue opened by finishEscapeSequence()
    await expect(fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 20_000 });
    await expect.poll(() => frame.evaluate(() => window.__amApp.ws.zone), { timeout: 15_000 }).toBe('crater');
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await dismissDialogue(page, fl, 15);
    await expect.poll(() => frame.evaluate(() => window.__amApp.mode), { timeout: 10_000 }).toBe('EXPLORE');

    // 2. Verify crater has ZERO fake shop/quarry structure, ZERO fake doors, visible glint markers, and clear ridge path
    const craterAudit = await frame.evaluate(() => {
      const app = window.__amApp;
      app.updateV8World(0.016);
      return {
        hasStruct: !!app.zoneRoot.getObjectByName('am_struct'),
        buildingCount: (app._v8Buildings || []).length,
        doorCount: app.interactables.filter((i) => i.isDoor).length,
        plumbVisible: !!(app._craterPlumbMesh && app._craterPlumbMesh.visible),
        sealVisible: !!(app._craterSealMesh && app._craterSealMesh.visible),
        ridgeWalkable: app.isWalkable(0, -5.8),
        spawnWalkable: app.isWalkable(app.player.position.x, app.player.position.z)
      };
    });
    expect(craterAudit.hasStruct).toBe(false);
    expect(craterAudit.buildingCount).toBe(0);
    expect(craterAudit.doorCount).toBe(0);
    expect(craterAudit.plumbVisible).toBe(true);
    expect(craterAudit.sealVisible).toBe(true);
    expect(craterAudit.ridgeWalkable).toBe(true);
    expect(craterAudit.spawnWalkable).toBe(true);

    // 3. Fast-travel must be locked while in crater prior to Chapter 1 completion (prevents escaping back to pre-destruction village)
    await clickChapterHudButton(fl, '#btn-map');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    const enabledCraterFt = await fl.locator('#modal-body button[data-m3-ft]:not([disabled])').count();
    expect(enabledCraterFt).toBe(0);
    await fl.locator('#btn-modal-close').click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });

    // 4. Search collapsed cellar beam -> recover Tomas's Brass Plumb-Bob
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(-4.6, 0, 3.6);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await dismissDialogue(page, fl, 15);
    expect(await frame.evaluate(() => ({
      gotPlumbBob: !!window.__amApp.ws.flags.gotPlumbBob,
      plumbHidden: !(window.__amApp._craterPlumbMesh && window.__amApp._craterPlumbMesh.visible)
    }))).toEqual({ gotPlumbBob: true, plumbHidden: true });

    // 5. Recover Melted Sanction Seal at northeast crater rim (works even without toggling Sight first!)
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(4.6, 0, -2.6);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await dismissDialogue(page, fl, 15);
    expect(await frame.evaluate(() => ({
      gotSeal: !!window.__amApp.ws.flags.gotSeal,
      sealHidden: !(window.__amApp._craterSealMesh && window.__amApp._craterSealMesh.visible),
      clerkVisible: !!(window.__amApp.clerkSprite && window.__amApp.clerkSprite.visible)
    }))).toEqual({ gotSeal: true, sealHidden: true, clerkVisible: true });

    // 6. Approach unobstructed Northern Ridge Overlook -> trigger Chapter 1 Finale & Chapter 1 Complete modal
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(0, 0, -5.8);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await dismissDialogue(page, fl, 20);

    // Chapter 1 Complete modal appears with functional Proceed to Chapter 2 button
    const nextCh2Btn = fl.locator('#ch1-next-ch2');
    await expect(nextCh2Btn).toBeVisible({ timeout: 15_000 });
    expect(await frame.evaluate(() => !!window.__amApp.ws.flags.ch1Complete)).toBe(true);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     ISSUE B. FAST TRAVEL ACROSS MULTIPLE DESTINATIONS + MOVEMENT + INTERACTION
     ========================================================================== */
  test('FT1. Fast travel across multiple zones in Chapter 1 & Chapter 2 keeps player walkable, camera synced, movement working & interactions functional', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    // --- PART 1: Chapter 1 Fast Travel (bridge -> square -> homestead -> bridge) ---
    const ch1 = await launchChapterViaAtlas(page, 0);

    // Discover square & homestead so they appear unlocked in the Chapter 1 Fast-Travel Map
    await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.bridgeDone = true;
      app.ws.flags.deliveredSage = true;
      window.AM_KERNEL.world.recordZone(app.ws, 'square', 1);
      window.AM_KERNEL.world.recordZone(app.ws, 'homestead', 1);
    });

    // Fast-travel #1: bridge -> square via real Map UI
    await clickChapterHudButton(ch1.fl, '#btn-map');
    await expect(ch1.fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    const toSquareBtn = ch1.fl.locator('#modal-body button[data-m3-ft="square"]');
    await expect(toSquareBtn).toBeEnabled({ timeout: 8_000 });
    await toSquareBtn.click();
    await waitForTransitionComplete(ch1.fl, ch1.frame, 'square');

    // Verify player spawn walkability, camera sync, and NPC presence in square
    const sqCheck = await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      app.updateV8World(0.016);
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        walkable: app.isWalkable(px, pz),
        camLookDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        camDesiredDist: Math.hypot(app.camDesiredLook.x - px, app.camDesiredLook.z - pz),
        hasMaren: app.interactables.some((i) => i.id === 'maren'),
        flagIntact: !!app.ws.flags.bridgeDone
      };
    });
    expect(sqCheck.walkable).toBe(true);
    expect(sqCheck.camLookDist).toBeLessThan(1.5);
    expect(sqCheck.camDesiredDist).toBeLessThan(1.5);
    expect(sqCheck.hasMaren).toBe(true);
    expect(sqCheck.flagIntact).toBe(true);

    // Verify real player movement works right after fast travel
    const sqMove = await movePlayerEast(page, ch1.fl, ch1.frame, isMobile, 0.7);
    expect(sqMove.deltaX).toBeGreaterThan(0.7);

    // Verify real NPC interaction works after fast travel (speak with Maren)
    await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      const m = app.interactables.find((i) => i.id === 'maren');
      app.player.position.set(m.pos.x + 1.1, 0, m.pos.z);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(ch1.fl, isMobile);
    await expect(ch1.fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(ch1.fl.locator('#dlg-name')).toContainText(/Maren/i);

    // Verify opening Map during active dialogue is safely blocked (cannot corrupt dialogue state)
    await ch1.frame.evaluate(() => window.__amApp.openBasinMap());
    await expect(ch1.fl.locator('#modal-overlay')).not.toHaveClass(/show/);
    await dismissDialogue(page, ch1.fl, 15);

    // Fast-travel #2: square -> homestead via real Map UI
    await clickChapterHudButton(ch1.fl, '#btn-map');
    await expect(ch1.fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await ch1.fl.locator('#modal-body button[data-m3-ft="homestead"]').click();
    await waitForTransitionComplete(ch1.fl, ch1.frame, 'homestead');

    const hsCheck = await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        walkable: app.isWalkable(px, pz),
        camLookDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        hasDesk: app.interactables.some((i) => i.id === 'desk'),
        flagIntact: !!app.ws.flags.deliveredSage
      };
    });
    expect(hsCheck.walkable).toBe(true);
    expect(hsCheck.camLookDist).toBeLessThan(1.5);
    expect(hsCheck.hasDesk).toBe(true);
    expect(hsCheck.flagIntact).toBe(true);

    // --- PART 2: Chapter 2 Fast Travel (quays -> collegium -> quays) ---
    const ch2 = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, ch2.fl, ch2.frame);

    await ch2.frame.evaluate(() => {
      window.AM_KERNEL.world.recordZone(window.__amApp.ws, 'collegium', 2);
    });

    await clickChapterHudButton(ch2.fl, '#btn-map');
    await expect(ch2.fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await ch2.fl.locator('#modal-body button[data-m3-ft="collegium"]').click();
    await waitForTransitionComplete(ch2.fl, ch2.frame, 'collegium');

    const colCheck = await ch2.frame.evaluate(() => {
      const app = window.__amApp;
      const px = app.player.position.x, pz = app.player.position.z;
      // Confirm collegium spawn is clear of street lantern at (-3.4, 3.6)
      const distFromLamp = Math.hypot(px - (-3.4), pz - 3.6);
      return {
        walkable: app.isWalkable(px, pz),
        distFromLamp,
        camLookDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        hasInteractables: app.interactables.length > 0
      };
    });
    expect(colCheck.walkable).toBe(true);
    expect(colCheck.distFromLamp).toBeGreaterThan(1.0);
    expect(colCheck.camLookDist).toBeLessThan(1.5);
    expect(colCheck.hasInteractables).toBe(true);

    const colMove = await movePlayerEast(page, ch2.fl, ch2.frame, isMobile, 0.7);
    expect(colMove.deltaX).toBeGreaterThan(0.7);

    // Fast-travel back collegium -> quays and verify movement & Quartermaster Brann shop interaction
    await clickChapterHudButton(ch2.fl, '#btn-map');
    await expect(ch2.fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await ch2.fl.locator('#modal-body button[data-m3-ft="quays"]').click();
    await waitForTransitionComplete(ch2.fl, ch2.frame, 'quays');

    const quaysCheck = await ch2.frame.evaluate(() => {
      const app = window.__amApp;
      return {
        walkable: app.isWalkable(app.player.position.x, app.player.position.z),
        hasShop: app.interactables.some((i) => i.id === 'shop')
      };
    });
    expect(quaysCheck.walkable).toBe(true);
    expect(quaysCheck.hasShop).toBe(true);
    expect(errors).toEqual([]);
  });
});
