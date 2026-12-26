const { test, expect } = require('@playwright/test');
const {
  movePlayerEast,
  launchChapterViaAtlas,
  clickChapterHudButton
} = require('../helpers');

async function triggerCurrentInteract(fl, isMobile) {
  await expect(fl.locator('#interact-banner')).toHaveClass(/show/, { timeout: 10_000 });
  if (isMobile && (await fl.locator('#touch-act').isVisible().catch(() => false))) {
    await fl.locator('#touch-act').click();
  } else {
    await fl.locator('#interact-banner').click();
  }
}

async function movePlayerSouth(page, fl, frame, isMobile, minDeltaZ = 0.65) {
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

test.describe('Stage 9A — Surgical Interior Camera Sync & Building Exit Collision (D1 & D2)', () => {
  /* ==========================================================================
     D1. BRAMHOLLOW APOTHECARY ENTRY/EXIT, CAMERA SYNC & REPEATED INPUT GUARDS
     ========================================================================== */
  test('S9A-1. Bramhollow Apothecary enter/exit synchronises all camera vectors, resists repeated transition input, and preserves colliders', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // Move to Bramhollow Square in front of the Apothecary door and record baseline collider counts
    const baseline = await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.bridgeDone = true;
      app.loadZone('square', { x: -7.8, z: 0.4 }, true);
      app.mode = 'EXPLORE';
      app.updateV8World(0.016);
      app.updateExplore(0.016);
      return {
        manualCount: app.colliders.length,
        autoCount: (app._v8AutoColliders || []).length,
        hasApothDoor: app.interactables.some((i) => i.id === 'int_apoth' && i.isDoor)
      };
    });
    expect(baseline.hasApothDoor).toBe(true);

    // Trigger entry into Bramhollow Apothecary
    await triggerCurrentInteract(fl, isMobile);

    // Spam movement input & repeated enterBuilding/triggerInteract calls while transitioning
    const midEnterState = await frame.evaluate(() => {
      const app = window.__amApp;
      const wasTransitioning = !!app._transitioning;
      app.keys['d'] = true;
      app.keys['w'] = true;
      if (app.joy) { app.joy.x = 0.9; app.joy.z = -0.9; }
      app.triggerInteract();
      const doorIt = app.interactables.find((i) => i.id === 'int_apoth');
      if (doorIt) doorIt.action();
      return { wasTransitioning, mode: app.mode };
    });
    expect(midEnterState.wasTransitioning).toBe(true);
    expect(midEnterState.mode).toBe('CUTSCENE');

    // Wait for interior transition to finish cleanly
    await expect.poll(
      () => frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        mode: window.__amApp.mode,
        transitioning: !!window.__amApp._transitioning
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: true, mode: 'EXPLORE', transitioning: false });
    await expect(fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });

    // Verify stale inputs cleared and all 4 interior camera vectors are synchronised to player
    const insideCheck = await frame.evaluate(() => {
      const app = window.__amApp;
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        keysCleared: Object.keys(app.keys).filter((k) => app.keys[k]).length === 0,
        joyCleared: app.joy.x === 0 && app.joy.z === 0,
        walkable: app.isWalkable(px, pz),
        targetDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        desiredLookDist: Math.hypot(app.camDesiredLook.x - px, app.camDesiredLook.z - pz),
        camPosSyncDist: app.camera.position.distanceTo(app.camDesiredPos)
      };
    });
    expect(insideCheck.keysCleared).toBe(true);
    expect(insideCheck.joyCleared).toBe(true);
    expect(insideCheck.walkable).toBe(true);
    expect(insideCheck.targetDist).toBeLessThan(0.5);
    expect(insideCheck.desiredLookDist).toBeLessThan(0.5);
    expect(insideCheck.camPosSyncDist).toBeLessThan(0.6);

    // Move inside interior, then approach exit rug and exit while sending repeated input
    const insideMove = await movePlayerEast(page, fl, frame, isMobile, 0.5);
    expect(insideMove.deltaX).toBeGreaterThan(0.5);

    await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(0, 0, 3.4);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);

    // Spam repeated exitBuilding() & keys during exit transition
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.keys['a'] = true;
      if (app.joy) { app.joy.x = -0.8; app.joy.z = 0.8; }
      app.exitBuilding();
      app.triggerInteract();
    });

    await expect.poll(
      () => frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        zone: window.__amApp.ws.zone,
        mode: window.__amApp.mode,
        transitioning: !!window.__amApp._transitioning
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: false, zone: 'square', mode: 'EXPLORE', transitioning: false });
    await expect(fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });

    // Verify valid walkable exit, synchronised exterior camera, cleared stale state, and exact collider counts
    const afterExit = await frame.evaluate(() => {
      const app = window.__amApp;
      app.updateV8World(0.016);
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        walkable: app.isWalkable(px, pz),
        extReturnCleared: app._exteriorReturn === null,
        keysCleared: Object.keys(app.keys).filter((k) => app.keys[k]).length === 0,
        targetDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        desiredLookDist: Math.hypot(app.camDesiredLook.x - px, app.camDesiredLook.z - pz),
        camPosSyncDist: app.camera.position.distanceTo(app.camDesiredPos),
        manualCount: app.colliders.length,
        autoCount: (app._v8AutoColliders || []).length
      };
    });
    expect(afterExit.walkable).toBe(true);
    expect(afterExit.extReturnCleared).toBe(true);
    expect(afterExit.keysCleared).toBe(true);
    expect(afterExit.targetDist).toBeLessThan(0.5);
    expect(afterExit.desiredLookDist).toBeLessThan(0.5);
    expect(afterExit.camPosSyncDist).toBeLessThan(0.8);
    expect(afterExit.manualCount).toBe(baseline.manualCount);
    expect(afterExit.autoCount).toBe(baseline.autoCount);

    // Immediate real movement after exiting Apothecary
    const postExitMove = await movePlayerSouth(page, fl, frame, isMobile, 0.65);
    expect(postExitMove.deltaZ).toBeGreaterThan(0.65);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     D2. RIVERSIDE MILLHOUSE ENTRY/EXIT, LANTERN COLLIDER & CAMERA RESTORATION
     ========================================================================== */
  test('S9A-2. Riverside Millhouse (int_mill) enter/exit syncs camera, restores rotated camera dir, keeps exit walkable & preserves lantern collider', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // Record pre-entry bridge collider baseline and confirm Millhouse lantern at (9.0, -1.6) is solid
    const bridgeBaseline = await frame.evaluate(() => {
      const app = window.__amApp;
      app.updateV8World(0.016);
      return {
        manualCount: app.colliders.length,
        autoCount: (app._v8AutoColliders || []).length,
        hasMillDoor: app.interactables.some((i) => i.id === 'int_mill' && i.isDoor),
        lanternSolidBefore: !app._v8StaticWalkable(9.0, -1.6),
        exitSpotOpen: app._v8StaticWalkable(7.1, -0.90)
      };
    });
    expect(bridgeBaseline.hasMillDoor).toBe(true);
    expect(bridgeBaseline.lanternSolidBefore).toBe(true);
    expect(bridgeBaseline.exitSpotOpen).toBe(true);

    // Cycle camera to East (Cam: E) before entering Millhouse to confirm exterior yaw & HUD label restore on exit
    await clickChapterHudButton(fl, '#btn-cam-dir');
    await expect(fl.locator('#btn-cam-dir')).toHaveText('Cam: E', { timeout: 5_000 });
    if (isMobile && (await fl.locator('#hud-drawer').evaluate((el) => el.classList.contains('open')))) {
      await page.waitForTimeout(260);
      await fl.locator('#btn-hud-more').click();
    }

    // Approach Riverside Millhouse door and enter
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(7.1, 0, -0.5);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);

    await expect.poll(
      () => frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        mode: window.__amApp.mode,
        transitioning: !!window.__amApp._transitioning
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: true, mode: 'EXPLORE', transitioning: false });
    await expect(fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });

    // Confirm interior camera synced and reset to Cam: S inside
    const millInside = await frame.evaluate(() => {
      const app = window.__amApp;
      const px = app.player.position.x, pz = app.player.position.z;
      return {
        camYawIdx: app.camYawIdx,
        targetDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        desiredLookDist: Math.hypot(app.camDesiredLook.x - px, app.camDesiredLook.z - pz),
        camPosSyncDist: app.camera.position.distanceTo(app.camDesiredPos)
      };
    });
    expect(millInside.camYawIdx).toBe(0);
    expect(millInside.targetDist).toBeLessThan(0.5);
    expect(millInside.desiredLookDist).toBeLessThan(0.5);
    expect(millInside.camPosSyncDist).toBeLessThan(0.6);

    // Exit Millhouse back to bridge
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(0, 0, 3.4);
      app.updateExplore(0.016);
    });
    await triggerCurrentInteract(fl, isMobile);

    await expect.poll(
      () => frame.evaluate(() => ({
        inInt: !!window.__amApp._inInterior,
        zone: window.__amApp.ws.zone,
        mode: window.__amApp.mode,
        transitioning: !!window.__amApp._transitioning
      })),
      { timeout: 15_000 }
    ).toEqual({ inInt: false, zone: 'bridge', mode: 'EXPLORE', transitioning: false });
    await expect(fl.locator('#curtain')).not.toHaveClass(/show/, { timeout: 10_000 });

    // Verify camera restored to Cam: E, all 4 camera vectors synced, exit walkable, lantern STILL solid, and ZERO missing/duplicated colliders!
    const afterMillExit = await frame.evaluate(() => {
      const app = window.__amApp;
      app.updateV8World(0.016);
      const px = app.player.position.x, pz = app.player.position.z;
      const btnCam = document.getElementById('btn-cam-dir');
      return {
        camYawIdx: app.camYawIdx,
        camBtnText: btnCam ? btnCam.textContent : null,
        walkable: app.isWalkable(px, pz),
        lanternStillSolid: !app._v8StaticWalkable(9.0, -1.6),
        targetDist: Math.hypot(app.camTarget.x - px, app.camTarget.z - pz),
        desiredLookDist: Math.hypot(app.camDesiredLook.x - px, app.camDesiredLook.z - pz),
        camPosSyncDist: app.camera.position.distanceTo(app.camDesiredPos),
        manualCount: app.colliders.length,
        autoCount: (app._v8AutoColliders || []).length
      };
    });
    expect(afterMillExit.camYawIdx).toBe(1);
    expect(afterMillExit.camBtnText).toBe('Cam: E');
    expect(afterMillExit.walkable).toBe(true);
    expect(afterMillExit.lanternStillSolid).toBe(true);
    expect(afterMillExit.targetDist).toBeLessThan(0.5);
    expect(afterMillExit.desiredLookDist).toBeLessThan(0.5);
    expect(afterMillExit.camPosSyncDist).toBeLessThan(0.8);
    expect(afterMillExit.manualCount).toBe(bridgeBaseline.manualCount);
    expect(afterMillExit.autoCount).toBe(bridgeBaseline.autoCount);

    // Reset camera to Cam: S and verify immediate real movement after exiting Millhouse
    await frame.evaluate(() => {
      window.__amApp.camYawIdx = 0;
      window.__amApp.camYaw = 0;
      window.__amApp.camTargetYaw = 0;
    });
    const postMillMove = await movePlayerSouth(page, fl, frame, isMobile, 0.65);
    expect(postMillMove.deltaZ).toBeGreaterThan(0.65);
    expect(errors).toEqual([]);
  });
});
