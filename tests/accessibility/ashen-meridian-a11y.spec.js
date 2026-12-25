const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { openHub } = require('../helpers');

test.describe('Accessibility & Mobile Responsiveness QA (WCAG 2.2 AA)', () => {
  test('Viewport permits pinch-to-zoom, semantic landmarks exist, and zero critical/serious axe violations occur', async ({ page }) => {
    await openHub(page);

    // 1. Mobile zoom must NOT be restricted
    const vp = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(vp || '').not.toMatch(/user-scalable\s*=\s*no/i);
    expect(vp || '').not.toMatch(/maximum-scale\s*=\s*1(\.0)?(\D|$)/i);

    // 2. Semantic landmarks exist
    await expect(page.locator('header.hub-topbar')).toBeVisible();
    await expect(page.locator('main.hub-main')).toBeVisible();
    await expect(page.locator('nav.hub-actions')).toBeVisible();
    await expect(page.locator('footer.hub-botbar')).toBeVisible();

    // 3. No horizontal overflow on desktop or mobile viewports
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    // 4. Run axe-core WCAG 2.2 AA + best-practice audit
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();

    const blocking = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
    if (results.violations.length > 0) {
      console.log('Axe findings:', JSON.stringify(results.violations.map((v) => ({
        id: v.id, impact: v.impact, count: v.nodes.length
      }))));
    }
    expect(blocking).toEqual([]);
  });
});
