const { test, expect } = require('@playwright/test');
const { openHub, waitForChapterExplore, getGameFrame, movePlayerEast } = require('../helpers');

test.describe('Stage 2 — Basic Gameplay (Init, Movement & Structural Sight)', () => {
  test('Chapter 1 enters EXPLORE mode, moves Sozan east via viewport-appropriate controls, and toggles Structural Sight', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await page.click('#btn-new');

    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);
    const frame = getGameFrame(page);
    expect(frame).toBeTruthy();

    const startState = await frame.evaluate(() => ({
      mode: window.__amApp.mode,
      zone: window.__amApp.ws.zone,
      x: window.__amApp.player.position.x,
      z: window.__amApp.player.position.z,
      sight: window.__amApp.sight,
      camYaw: window.__amApp.camYaw
    }));
    expect(startState.mode).toBe('EXPLORE');
    expect(startState.zone).toBe('bridge');
    expect(startState.sight).toBe(false);
    expect(startState.camYaw).toBe(0);

    // Move east (+X) using real WASD 'd' on Desktop or real #joy-zone touch drag on Android
    const isMobileProject = testInfo.project.name.includes('android');
    const moveRes = await movePlayerEast(page, fl, frame, isMobileProject, 0.8);
    expect(moveRes.deltaX).toBeGreaterThan(0.8);
    expect(Math.sin(moveRes.rotY)).toBeGreaterThan(0.2);

    // Toggle Structural Sight via keyboard Q (desktop) or #touch-sight button (Android)
    if (isMobileProject) {
      await expect(fl.locator('#touch-sight')).toBeVisible();
      await fl.locator('#touch-sight').click();
    } else {
      await page.keyboard.press('q');
    }

    await expect.poll(() => frame.evaluate(() => window.__amApp.sight)).toBe(true);
    await expect(fl.locator('body')).toHaveClass(/sight-active/);

    // Toggle back off
    if (isMobileProject) {
      await fl.locator('#touch-sight').click();
    } else {
      await page.keyboard.press('q');
    }

    await expect.poll(() => frame.evaluate(() => window.__amApp.sight)).toBe(false);
    await expect(fl.locator('body')).not.toHaveClass(/sight-active/);
    expect(errors).toEqual([]);
  });
});
