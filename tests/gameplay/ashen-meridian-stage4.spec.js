const { test, expect } = require('@playwright/test');
const { openHub, waitForChapterExplore, getGameFrame, dismissDialogue } = require('../helpers');

test.describe('Stage 4 — Real NPC Interaction, Dialogue Choices & Quest Progression', () => {
  test('Physical approach to Tomas triggers interact prompt, ACT dialogue, and choice UI', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await page.click('#btn-new');

    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);
    const frame = getGameFrame(page);

    // Position Sozan beside Tomas on the bridge and trigger via real interact banner
    await frame.evaluate(() => {
      const t = window.__amApp.interactables.find((i) => i.id === 'tomas');
      window.__amApp.player.position.set(t.pos.x - 1.2, t.pos.y, t.pos.z);
    });
    await expect(fl.locator('#interact-banner')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#interact-label')).toContainText(/Tomas/i);

    await fl.locator('#interact-banner').click();
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#dlg-name')).toContainText(/Tomas/i);

    await dismissDialogue(page, fl);
    expect(await frame.evaluate(() => window.__amApp.ws.flags.spokeTomasIntro)).toBe(true);

    // Complete the 3 bridge inspections and verify choice button UI appears on report-back
    await frame.evaluate(() => {
      const f = window.__amApp.ws.flags;
      f.seamWest = true; f.seamCenter = true; f.seamWedge = true;
    });
    await fl.locator('#interact-banner').click();
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });

    // Advance until real dialogue choice buttons appear, then click choice 0
    let sawChoice = false;
    for (let step = 0; step < 12; step++) {
      const choiceBtn = fl.locator('#dlg-footer button[data-dlg-choice="0"]');
      if (await choiceBtn.isVisible().catch(() => false)) {
        sawChoice = true;
        await choiceBtn.click();
        break;
      }
      const nextBtn = fl.locator('#dlg-footer button').first();
      if (await nextBtn.isVisible().catch(() => false)) await nextBtn.click();
      await page.waitForTimeout(220);
    }
    expect(sawChoice).toBe(true);
    await dismissDialogue(page, fl);
    expect(await frame.evaluate(() => window.__amApp.ws.flags.bridgeDone)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('Bramhollow Square quest chain (Bess prerequisite, Maren sage quest, no duplicate items/docs)', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await page.click('#btn-new');

    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);
    const frame = getGameFrame(page);

    // Load Bramhollow Square cleanly with bridgeDone set
    await frame.evaluate(() => {
      window.__amApp.ws.flags.bridgeDone = true;
      window.__amApp.loadZone('square', { x: -4.6, z: 3.2 }, true);
      window.__amApp.mode = 'EXPLORE';
    });
    await page.waitForTimeout(300);

    // 1. Old Bess prerequisite before speaking to Maren (must NOT give sage yet)
    await frame.evaluate(() => {
      const b = window.__amApp.interactables.find((i) => i.id === 'bess');
      window.__amApp.player.position.set(b.pos.x - 1.1, 0, b.pos.z);
    });
    await expect(fl.locator('#interact-banner')).toHaveClass(/show/);
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);
    expect(await frame.evaluate(() => window.__amApp.ws.flags.gotSage)).toBe(false);

    // 2. Speak to Maren to receive sage quest
    await frame.evaluate(() => {
      const m = window.__amApp.interactables.find((i) => i.id === 'maren');
      window.__amApp.player.position.set(m.pos.x + 1.1, 0, m.pos.z);
    });
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);
    expect(await frame.evaluate(() => window.__amApp.ws.flags.spokeMarenSquare)).toBe(true);

    // 3. Collect Dried Meadow-Sage from Old Bess & verify no duplicate on repeat talk
    await frame.evaluate(() => {
      const b = window.__amApp.interactables.find((i) => i.id === 'bess');
      window.__amApp.player.position.set(b.pos.x - 1.1, 0, b.pos.z);
    });
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);

    const sageCount = await frame.evaluate(() => window.__amApp.ws.inventory.filter((x) => x.id === 'sage').length);
    expect(sageCount).toBe(1);

    // 4. Deliver sage to Maren
    await frame.evaluate(() => {
      const m = window.__amApp.interactables.find((i) => i.id === 'maren');
      window.__amApp.player.position.set(m.pos.x + 1.1, 0, m.pos.z);
    });
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);
    expect(await frame.evaluate(() => window.__amApp.ws.flags.deliveredSage)).toBe(true);

    // 5. Doran document logged once & never duplicated
    await frame.evaluate(() => {
      const d = window.__amApp.interactables.find((i) => i.id === 'drivers');
      window.__amApp.player.position.set(d.pos.x - 1.1, 0, d.pos.z);
    });
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);
    await fl.locator('#interact-banner').click();
    await dismissDialogue(page, fl);

    const docCount = await frame.evaluate(() => window.__amApp.ws.documents.filter((x) => x.id === 'doc_ridge').length);
    expect(docCount).toBe(1);
    expect(errors).toEqual([]);
  });
});
