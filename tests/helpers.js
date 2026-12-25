const { expect } = require('@playwright/test');

const TARGET_PATH = process.env.TARGET_URL ? '' : '/index.html';

async function openHub(page) {
  await page.goto(TARGET_PATH || process.env.TARGET_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#master-hub')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#btn-new')).toBeVisible({ timeout: 15_000 });
}

async function waitForChapterExplore(page, frameLocator) {
  await expect(page.locator('#game-frame')).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('#chapter-loader')).toBeHidden({ timeout: 30_000 });
  await expect(frameLocator.locator('#top-hud')).toBeVisible({ timeout: 20_000 });
  await expect(frameLocator.locator('#curtain')).not.toHaveClass(/show/, { timeout: 20_000 });
}

function getGameFrame(page) {
  return page.frames().find((f) => f !== page.mainFrame()) || null;
}

async function focusGameViewport(page, frameLocator, frame) {
  // Click the exact center of #canvas-wrap — guaranteed clear of #am-minimap-wrap
  // (top-left [14..126, 68..180]), #top-hud, #touch-controls, and #interact-banner.
  const box = await frameLocator.locator('#canvas-wrap').boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  if (frame) {
    await frame.evaluate(() => window.focus());
  }
}

async function movePlayerEast(page, frameLocator, frame, isMobile, minDeltaX = 0.8) {
  const startState = await frame.evaluate(() => ({
    x: window.__amApp.player.position.x,
    z: window.__amApp.player.position.z,
    rotY: window.__amApp.player.rotation.y
  }));

  if (isMobile) {
    // Exercise the real inward mobile joystick (#joy-zone) via pointer drag to the right (+X east)
    await expect(frameLocator.locator('#touch-controls')).toHaveClass(/active/, { timeout: 10_000 });
    const joyZone = frameLocator.locator('#joy-zone');
    await expect(joyZone).toBeVisible({ timeout: 10_000 });
    const box = await joyZone.boundingBox();
    expect(box).toBeTruthy();
    const cx = box.x + box.width * 0.5;
    const cy = box.y + box.height * 0.5;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    try {
      await page.mouse.move(cx + 38, cy, { steps: 4 });
      await expect.poll(async () => {
        return frame.evaluate(() => window.__amApp.player.position.x);
      }, { timeout: 20_000, intervals: [150, 250, 350] }).toBeGreaterThan(startState.x + minDeltaX);
    } finally {
      await page.mouse.up();
    }
  } else {
    // Focus iframe center (avoiding #am-minimap-wrap) and hold real WASD 'd' key (+X east)
    await focusGameViewport(page, frameLocator, frame);
    await page.keyboard.down('d');
    try {
      await expect.poll(async () => {
        return frame.evaluate(() => window.__amApp.player.position.x);
      }, { timeout: 20_000, intervals: [150, 250, 350] }).toBeGreaterThan(startState.x + minDeltaX);
    } finally {
      await page.keyboard.up('d');
    }
  }

  const endState = await frame.evaluate(() => ({
    x: window.__amApp.player.position.x,
    z: window.__amApp.player.position.z,
    rotY: window.__amApp.player.rotation.y
  }));

  return {
    startX: startState.x,
    endX: endState.x,
    deltaX: endState.x - startState.x,
    rotY: endState.rotY
  };
}

async function launchChapterViaAtlas(page, chapterIndex) {
  await openHub(page);
  await page.click('#btn-atlas');
  await expect(page.locator('#modal-bg')).toHaveClass(/show/, { timeout: 10_000 });
  const buttons = page.locator('#m-body .ch-row button');
  await expect(buttons.nth(chapterIndex)).toBeVisible({ timeout: 10_000 });
  await buttons.nth(chapterIndex).click();
  const fl = page.frameLocator('#game-frame');
  await waitForChapterExplore(page, fl);
  return { fl, frame: getGameFrame(page) };
}

async function clickChapterHudButton(frameLocator, btnSelector) {
  const btn = frameLocator.locator(btnSelector);
  if (!(await btn.isVisible())) {
    const moreBtn = frameLocator.locator('#btn-hud-more');
    if (await moreBtn.isVisible()) {
      await moreBtn.click();
    }
  }
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await btn.click();
}

async function dismissDialogue(page, frameLocator, maxSteps = 20) {
  for (let i = 0; i < maxSteps; i++) {
    const visible = await frameLocator.locator('#dialogue-box.show').isVisible().catch(() => false);
    if (!visible) return;
    const footerBtn = frameLocator.locator('#dlg-footer button').first();
    if (await footerBtn.isVisible().catch(() => false)) {
      await footerBtn.click();
    } else {
      await page.keyboard.press('e');
    }
    await page.waitForTimeout(220);
  }
}

module.exports = {
  openHub,
  waitForChapterExplore,
  getGameFrame,
  focusGameViewport,
  movePlayerEast,
  launchChapterViaAtlas,
  clickChapterHudButton,
  dismissDialogue
};
