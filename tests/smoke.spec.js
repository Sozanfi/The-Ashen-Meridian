const { test, expect } = require('@playwright/test');
const { openHub, waitForChapterExplore } = require('./helpers');

test.describe('Smoke QA — Hub, Atlas, Save Manager & Chapter 1 Launch', () => {
  test('Master Hub initialises cleanly with zero uncaught errors and all 7 chapters registered', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await expect(page.locator('#hub-scene-cvs')).toBeVisible();
    await expect(page.locator('#engine-label')).not.toBeEmpty();

    // Scene switcher tabs work
    const tabs = page.locator('#sc-tabs .sc-tab');
    await expect(tabs).toHaveCount(3);
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveClass(/active/);

    // Chapter Atlas lists all 7 chapters (Ch.1-Ch.6 + Basin)
    await page.click('#btn-atlas');
    await expect(page.locator('#modal-bg')).toHaveClass(/show/);
    const rows = await page.locator('#m-body .ch-row').count();
    expect(rows).toBeGreaterThanOrEqual(7);
    await page.click('#m-close');
    await expect(page.locator('#modal-bg')).not.toHaveClass(/show/);

    // Save Manager opens and rejects malformed JSON gracefully
    await page.click('#btn-saves');
    await expect(page.locator('#modal-bg')).toHaveClass(/show/);
    await page.fill('#hub-io', '{corrupted json');
    await page.click('#hub-imp');
    await expect(page.locator('#hub-toast')).toHaveClass(/show/);
    await page.click('#m-close');

    expect(errors).toEqual([]);
  });

  test('New Campaign launches Chapter 1 without persistent loading overlay', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);
    await page.click('#btn-new');

    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);
    await expect(fl.locator('#loc-title')).toContainText(/Bramhollow/i);
    expect(errors).toEqual([]);
  });
});
