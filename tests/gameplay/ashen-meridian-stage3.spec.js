const { test, expect } = require('@playwright/test');
const { openHub, waitForChapterExplore, getGameFrame, clickChapterHudButton, movePlayerEast } = require('../helpers');

test.describe('Stage 3 — Field Ledger & Save/Load Persistence', () => {
  test('Quest ledger opens from real HUD button and displays Chapter 1 content', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await page.click('#btn-new');

    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);

    await clickChapterHudButton(fl, '#btn-ledger');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#modal-title')).toContainText(/Ledger/i);
    await expect(fl.locator('#modal-body')).not.toBeEmpty();

    await fl.locator('#btn-modal-close').click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test('Manual save persists across page reload and restores state via real Load/Resume UI', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await page.click('#btn-new');

    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);
    const frame = getGameFrame(page);
    expect(frame).toBeTruthy();

    // Move Sozan using real controls without touching #am-minimap-wrap
    const isMobileProject = testInfo.project.name.includes('android');
    const moved = await movePlayerEast(page, fl, frame, isMobileProject, 0.8);
    expect(moved.deltaX).toBeGreaterThan(0.8);

    // Record exact pre-save progression state
    const beforeSave = await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.seamWest = true;
      app.addItem('qa_test_chalk', 'QA Survey Chalk', 'Stage 3 persistence probe');
      return {
        chapter: app.ws.chapter,
        zone: app.ws.zone,
        x: Number(app.player.position.x.toFixed(2)),
        z: Number(app.player.position.z.toFixed(2)),
        seamWest: !!app.ws.flags.seamWest,
        hasItem: app.ws.inventory.some((i) => i.id === 'qa_test_chalk'),
        invCount: app.ws.inventory.length
      };
    });

    // Open real in-chapter Save modal & save Manual Slot 1
    await clickChapterHudButton(fl, '#btn-save');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });

    const slot1SaveBtn = fl.locator('#modal-body button[data-save="slot1"]');
    await expect(slot1SaveBtn).toBeVisible({ timeout: 10_000 });
    await slot1SaveBtn.click();

    // Confirm in-chapter Load button appears after save completes
    await expect(fl.locator('#modal-body button[data-load="slot1"]')).toBeVisible({ timeout: 10_000 });

    // Confirm genuine browser localStorage persistence
    const rawStored = await page.evaluate(() => localStorage.getItem('am_complete_slot1'));
    expect(rawStored).toBeTruthy();
    const parsedStored = JSON.parse(rawStored);
    expect(parsedStored.chapter).toBe(beforeSave.chapter);
    expect(parsedStored.zone).toBe(beforeSave.zone);
    expect(parsedStored.flags.seamWest).toBe(true);

    // Reload entire browser page
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#master-hub')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#btn-continue')).toBeVisible({ timeout: 15_000 });

    // Open Master Hub Save Manager & load Slot 1 via real Resume button (data-ld="slot1")
    await page.click('#btn-saves');
    await expect(page.locator('#modal-bg')).toHaveClass(/show/, { timeout: 10_000 });
    const hubResumeSlot1 = page.locator('#m-body button[data-ld="slot1"]');
    await expect(hubResumeSlot1).toBeVisible({ timeout: 10_000 });
    await hubResumeSlot1.click();

    // Wait for chapter restore & verify full state match
    await waitForChapterExplore(page, fl);
    const restoredFrame = getGameFrame(page);
    expect(restoredFrame).toBeTruthy();

    const afterLoad = await restoredFrame.evaluate(() => {
      const app = window.__amApp;
      return {
        chapter: app.ws.chapter,
        zone: app.ws.zone,
        x: Number(app.player.position.x.toFixed(2)),
        z: Number(app.player.position.z.toFixed(2)),
        seamWest: !!app.ws.flags.seamWest,
        hasItem: app.ws.inventory.some((i) => i.id === 'qa_test_chalk'),
        invCount: app.ws.inventory.length
      };
    });

    expect(afterLoad.chapter).toBe(beforeSave.chapter);
    expect(afterLoad.zone).toBe(beforeSave.zone);
    expect(Math.abs(afterLoad.x - beforeSave.x)).toBeLessThan(0.5);
    expect(Math.abs(afterLoad.z - beforeSave.z)).toBeLessThan(0.5);
    expect(afterLoad.seamWest).toBe(true);
    expect(afterLoad.hasItem).toBe(true);
    expect(afterLoad.invCount).toBe(beforeSave.invCount);

    // Confirm in-chapter Load button is also present inside Chapter 1 after reload
    await clickChapterHudButton(fl, '#btn-save');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#modal-body button[data-load="slot1"]')).toBeVisible({ timeout: 10_000 });
    expect(errors).toEqual([]);
  });
});
