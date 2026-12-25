const { test, expect } = require('@playwright/test');
const {
  openHub,
  waitForChapterExplore,
  getGameFrame,
  movePlayerEast,
  launchChapterViaAtlas,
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

test.describe('Stage 7 — Targeted C1–C4 Stability & Physics Regression', () => {
  /* ==========================================================================
     C1. MOVEMENT ANIMATION, FOOTSTEPS & DUST WHILE BLOCKED
     ========================================================================== */
  test('C1. Open-ground movement animates normally; blocked movement pauses animation, footsteps, and dust', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // 1. Open-ground movement works normally and advances walk animation + footsteps
    await frame.evaluate(() => {
      const app = window.__amApp;
      app._qaStepCount = 0;
      app._qaDustCount = 0;
      const origStep = app.audio.playStep.bind(app.audio);
      app.audio.playStep = (...args) => { app._qaStepCount++; return origStep(...args); };
      const origDust = app._spawnFootstepDust.bind(app);
      app._spawnFootstepDust = (...args) => { app._qaDustCount++; return origDust(...args); };
      app.audio.stepTimer = 0;
      app.player.position.set(-10.0, 0, 2.2);
      if (app.player.userData) {
        app.player.userData.lastX = -10.0;
        app.player.userData.lastZ = 2.2;
        app.player.userData.walkDist = 0;
      }
    });

    const openMove = await movePlayerEast(page, fl, frame, isMobile, 0.8);
    expect(openMove.deltaX).toBeGreaterThan(0.8);

    const openCheck = await frame.evaluate(() => ({
      steps: window.__amApp._qaStepCount,
      dust: window.__amApp._qaDustCount
    }));
    expect(openCheck.steps).toBeGreaterThan(0);

    // 2. Place player flush against the solid east creek edge of west bank (-3.15, 9.60)
    //    where moving east (+X) is blocked by walkRect maxX = -3.15
    const blockedResult = await frame.evaluate(() => {
      const app = window.__amApp;
      app.player.position.set(-3.15, 0, 9.60);
      if (app.player.userData) {
        app.player.userData.lastX = -3.15;
        app.player.userData.lastZ = 9.60;
        app.player.userData.walkDist = 0;
        app.player.userData.stepDustFlag = false;
      }
      // Reset spies and force stepTimer = 0 so any unguarded footstep triggers immediately
      app._qaStepCount = 0;
      app._qaDustCount = 0;
      app.audio.stepTimer = 0;
      app.keys['d'] = true;

      const startX = app.player.position.x;
      const startZ = app.player.position.z;
      let maxWalkDist = 0;
      let anyDustFlag = false;
      try {
        for (let i = 0; i < 25; i++) {
          app.updateExplore(0.04);
          if (app.player.userData && app.player.userData.stepDustFlag) {
            anyDustFlag = true;
          }
          app.updateV8World(0.04);
          const wd = (app.player.userData && app.player.userData.walkDist) || 0;
          if (wd > maxWalkDist) maxWalkDist = wd;
        }
      } finally {
        app.keys['d'] = false;
      }

      const ud = app.player.userData || {};
      const rows = (ud.tex && ud.tex.userData && ud.tex.userData.rows) || 4;
      const expectedIdleOffsetY = (rows === 11) ? (10 / 11) : (rows === 10 ? 0.90 : (rows === 5 ? 0.80 : 0.75));
      return {
        canStepEast: app.isWalkable(-3.05, 9.60),
        displacement: Math.hypot(app.player.position.x - startX, app.player.position.z - startZ),
        maxWalkDist,
        anyDustFlag,
        steps: app._qaStepCount,
        dust: app._qaDustCount,
        offsetY: ud.tex ? ud.tex.offset.y : null,
        expectedIdleOffsetY
      };
    });

    expect(blockedResult.canStepEast).toBe(false);
    expect(blockedResult.displacement).toBeLessThan(0.01);
    expect(blockedResult.maxWalkDist).toBe(0);
    expect(blockedResult.anyDustFlag).toBe(false);
    expect(blockedResult.steps).toBe(0);
    expect(blockedResult.dust).toBe(0);
    if (blockedResult.offsetY !== null) {
      expect(Math.abs(blockedResult.offsetY - blockedResult.expectedIdleOffsetY)).toBeLessThan(0.02);
    }
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     C2. TOMAS BRIDGE CORRIDOR WALKABILITY & INTERACTION
     ========================================================================== */
  test('C2. Player crosses Chapter 1 bridge in both directions past Tomas, Tomas stays interactable, and NPC collision remains intact', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // 1. Cross bridge eastbound (west bank -> east bank) and westbound (east bank -> west bank)
    const bridgeAudit = await frame.evaluate(() => {
      const app = window.__amApp;
      const tomasIt = app.interactables.find((i) => i.id === 'tomas');
      const tomasRig = app.sprites.find((s) => s !== app.player && s.visible && Math.hypot(s.position.x - tomasIt.pos.x, s.position.z - tomasIt.pos.z) < 0.5);

      // Walk eastbound from (-5.0, 2.2) across bridge past Tomas to east bank
      app.player.position.set(-5.0, 0, 2.2);
      app.keys['d'] = true;
      try {
        for (let i = 0; i < 120 && app.player.position.x < 5.5; i++) {
          app.updateExplore(0.04);
          app.updateV8World(0.04);
        }
      } finally {
        app.keys['d'] = false;
      }
      const eastReachedX = app.player.position.x;

      // Walk westbound from east bank back across bridge past Tomas to west bank
      app.keys['a'] = true;
      try {
        for (let i = 0; i < 120 && app.player.position.x > -5.0; i++) {
          app.updateExplore(0.04);
          app.updateV8World(0.04);
        }
      } finally {
        app.keys['a'] = false;
      }
      const westReachedX = app.player.position.x;

      // Confirm NPC collision still blocks walking straight into Tomas's body
      app.player.position.set(tomasIt.pos.x, 0.685, tomasIt.pos.z + 0.85);
      const blockedWalkingIntoTomas = !app.isWalkable(tomasIt.pos.x, tomasIt.pos.z + 0.45);

      // Position player on the bridge centerline beside Tomas for real UI interaction
      app.player.position.set(tomasIt.pos.x, 0.685, 2.2);
      app.updateExplore(0.016);

      return {
        tomasVisible: !!(tomasRig && tomasRig.visible),
        eastReachedX,
        westReachedX,
        blockedWalkingIntoTomas
      };
    });

    expect(bridgeAudit.tomasVisible).toBe(true);
    expect(bridgeAudit.eastReachedX).toBeGreaterThanOrEqual(5.5);
    expect(bridgeAudit.westReachedX).toBeLessThanOrEqual(-5.0);
    expect(bridgeAudit.blockedWalkingIntoTomas).toBe(true);

    // 2. Tomas remains interactable via real UI trigger
    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#dlg-name')).toContainText(/Tomas/i);
    await dismissDialogue(page, fl, 15);

    // 3. Other NPC collision elsewhere (Maren in square) remains intact
    const otherNpcBlocked = await frame.evaluate(() => {
      const app = window.__amApp;
      app.loadZone('square', { x: -9.8, z: 2.5 }, true);
      app.updateV8World(0.016);
      const marenIt = app.interactables.find((i) => i.id === 'maren');
      app.player.position.set(marenIt.pos.x, 0, marenIt.pos.z + 1.0);
      return !app.isWalkable(marenIt.pos.x, marenIt.pos.z + 0.4);
    });
    expect(otherNpcBlocked).toBe(true);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     C3. WORLD-SPACE COLLISION BAKING, NO ORIGIN PHANTOMS & DEDUPLICATION
     ========================================================================== */
  test('C3. Nested transformed meshes bake world-space colliders with deduplication and zero world-origin phantoms', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const { frame } = await launchChapterViaAtlas(page, 0);

    const colliderAudit = await frame.evaluate(() => {
      const app = window.__amApp;
      app.loadZone('square', { x: -9.8, z: 2.5 }, true);
      app.mode = 'EXPLORE';
      app.updateV8World(0.016);

      // 1. World origin (0, 0) must be clear of phantom colliders from wellGrp/stallGrp/cartGrp
      const originWalkable = app.isWalkable(0, 0) && app.isWalkable(0.4, 0) && app.isWalkable(-0.4, 0);
      const originAutoHits = (app._v8AutoColliders || []).filter(
        (c) => 0 >= c.minX && 0 <= c.maxX && 0 >= c.minZ && 0 <= c.maxZ
      ).length;

      // 2. Existing manual colliders remain intact at their true world coordinates
      const manualWellSolid = !app._v8StaticWalkable(0, 3.0);
      const manualStallSolid = !app._v8StaticWalkable(-4.6, 0.2);
      const manualCartSolid = !app._v8StaticWalkable(6.8, 6.2);
      const manualCountBefore = app.colliders.length;

      // 3. Add a nested transformed group (translation + parent rotation.y + parent scale)
      //    in the open south-center plaza of square and re-bake automatic colliders
      const baseAutoCount = app._v8AutoColliders.length;
      const grp = new THREE.Group();
      grp.position.set(2.0, 0, 11.5);
      grp.rotation.y = Math.PI / 4;
      grp.scale.set(2, 1, 1);

      const box1 = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, 1.2, 0.6),
        new THREE.MeshStandardMaterial({ color: 0x665544 })
      );
      box1.position.set(1.0, 0.6, 0);
      grp.add(box1);
      app.zoneRoot.add(grp);
      app._bakeV10SolidColliders();

      const autoAfterFirst = app._v8AutoColliders.length;
      const expX = 2.0 + 2.0 * Math.cos(Math.PI / 4); // ~3.414
      const expZ = 11.5 - 2.0 * Math.sin(Math.PI / 4); // ~10.086
      const worldBlocked = !app._v8StaticWalkable(expX, expZ);
      const localOriginStillOpen = app._v8StaticWalkable(1.0, 0);

      const matchedBox = app._v8AutoColliders.find((c) => {
        const cx = (c.minX + c.maxX) * 0.5;
        const cz = (c.minZ + c.maxZ) * 0.5;
        return Math.hypot(cx - expX, cz - expZ) < 0.1;
      });

      // Expected rotated half-extents: hw = (1.0 * 2) * 0.5 + 0.08 = 1.08, hd = (0.6 * 1) * 0.5 + 0.08 = 0.38
      const hw = 1.08, hd = 0.38;
      const expRx = hw * Math.abs(Math.cos(Math.PI / 4)) + hd * Math.abs(Math.sin(Math.PI / 4));
      const expRz = hw * Math.abs(Math.sin(Math.PI / 4)) + hd * Math.abs(Math.cos(Math.PI / 4));
      const gotRx = matchedBox ? (matchedBox.maxX - matchedBox.minX) * 0.5 : 0;
      const gotRz = matchedBox ? (matchedBox.maxZ - matchedBox.minZ) * 0.5 : 0;

      // 4. Add an identical duplicate mesh in the same spot and re-bake -> must NOT duplicate collider
      const boxDup = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, 1.2, 0.6),
        new THREE.MeshStandardMaterial({ color: 0x665544 })
      );
      boxDup.position.set(1.0, 0.6, 0);
      grp.add(boxDup);
      app._bakeV10SolidColliders();
      const autoAfterDup = app._v8AutoColliders.length;

      return {
        originWalkable,
        originAutoHits,
        manualWellSolid,
        manualStallSolid,
        manualCartSolid,
        manualCountIntact: app.colliders.length === manualCountBefore,
        addedOneCollider: autoAfterFirst === baseAutoCount + 1,
        worldBlocked,
        localOriginStillOpen,
        rxErr: Math.abs(gotRx - expRx),
        rzErr: Math.abs(gotRz - expRz),
        dedupHeld: autoAfterDup === autoAfterFirst
      };
    });

    expect(colliderAudit.originWalkable).toBe(true);
    expect(colliderAudit.originAutoHits).toBe(0);
    expect(colliderAudit.manualWellSolid).toBe(true);
    expect(colliderAudit.manualStallSolid).toBe(true);
    expect(colliderAudit.manualCartSolid).toBe(true);
    expect(colliderAudit.manualCountIntact).toBe(true);
    expect(colliderAudit.addedOneCollider).toBe(true);
    expect(colliderAudit.worldBlocked).toBe(true);
    expect(colliderAudit.localOriginStillOpen).toBe(true);
    expect(colliderAudit.rxErr).toBeLessThan(0.05);
    expect(colliderAudit.rzErr).toBeLessThan(0.05);
    expect(colliderAudit.dedupHeld).toBe(true);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     C4. ALPHA-CUTOUT MATERIALS VS BLENDED EFFECTS (WEBGL + SAFE MODE)
     ========================================================================== */
  test('C4. Alpha-cutout character/foliage/weapon materials use transparent:false + alphaTest; blended effects stay transparent; Safe Mode renders cleanly', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    // 1. WebGL Ch.1 audit: sprite & foliage cutouts vs blended shadows/water/particles/sight rings
    const ch1 = await launchChapterViaAtlas(page, 0);
    const ch1Mats = await ch1.frame.evaluate(() => {
      const app = window.__amApp;
      const spriteMat = app.player && app.player.userData ? app.player.userData.mat : null;
      const shadowMat = app.player && app.player.userData && app.player.userData.shadowMesh ? app.player.userData.shadowMesh.material : null;

      let foliageCount = 0;
      let foliageAllOpaqueCutout = true;
      let waterTransparent = null;
      app.zoneRoot.traverse((obj) => {
        if (obj.userData && obj.userData.isFoliage) {
          obj.traverse((c) => {
            if (c.isMesh && c.material) {
              foliageCount++;
              if (c.material.transparent !== false || !(c.material.alphaTest > 0.3)) {
                foliageAllOpaqueCutout = false;
              }
            }
          });
        }
        if (obj.isMesh && obj.material && app.waterTex && obj.material.map === app.waterTex) {
          waterTransparent = obj.material.transparent;
        }
      });

      return {
        isWebGL: !(app.renderer && app.renderer.isFallback2D),
        spriteTransparent: spriteMat ? spriteMat.transparent : null,
        spriteAlphaTest: spriteMat ? spriteMat.alphaTest : null,
        foliageCount,
        foliageAllOpaqueCutout,
        shadowTransparent: shadowMat ? shadowMat.transparent : null,
        waterTransparent,
        particlesTransparent: app.particles && app.particles.material ? app.particles.material.transparent : null,
        sightRingTransparent: app.sightRingMat ? app.sightRingMat.transparent : null
      };
    });

    expect(ch1Mats.spriteTransparent).toBe(false);
    expect(ch1Mats.spriteAlphaTest).toBeCloseTo(0.55, 2);
    expect(ch1Mats.foliageCount).toBeGreaterThan(0);
    expect(ch1Mats.foliageAllOpaqueCutout).toBe(true);
    expect(ch1Mats.shadowTransparent).toBe(true);
    expect(ch1Mats.waterTransparent).toBe(true);
    expect(ch1Mats.particlesTransparent).toBe(true);
    expect(ch1Mats.sightRingTransparent).toBe(true);

    // 2. WebGL Ch.2 audit: equipped weapon attachment cutout material uses transparent:false + alphaTest:0.35
    const ch2 = await launchChapterViaAtlas(page, 1);
    const wepMat = await ch2.frame.evaluate(() => {
      const ud = window.__amApp.player && window.__amApp.player.userData;
      const m = ud && ud.weaponMat;
      return m ? { transparent: m.transparent, alphaTest: m.alphaTest } : null;
    });
    expect(wepMat).toBeTruthy();
    expect(wepMat.transparent).toBe(false);
    expect(wepMat.alphaTest).toBeCloseTo(0.35, 2);

    // 3. Safe Mode (THREE.__isFallbackShim) boot & render check on fresh isolated page
    const safePage = await page.context().newPage();
    const safeErrors = [];
    safePage.on('pageerror', (e) => safeErrors.push(String(e)));
    await safePage.addInitScript(() => {
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, attrs) {
        if (String(type || '').toLowerCase().includes('webgl')) return null;
        return origGetContext.call(this, type, attrs);
      };
    });

    try {
      await openHub(safePage);
      await safePage.click('#btn-new');
      const safeFl = safePage.frameLocator('#game-frame');
      await waitForChapterExplore(safePage, safeFl);
      const safeFrame = getGameFrame(safePage);
      expect(safeFrame).toBeTruthy();

      const safeCheck = await safeFrame.evaluate(() => {
        const app = window.__amApp;
        const sm = app.player && app.player.userData ? app.player.userData.mat : null;
        return {
          isShim: !!(window.THREE && window.THREE.__isFallbackShim),
          isFallback2D: !!(app.renderer && app.renderer.isFallback2D),
          spriteTransparent: sm ? sm.transparent : null,
          spriteAlphaTest: sm ? sm.alphaTest : null,
          drawCalls: (app.renderer && app.renderer.info && app.renderer.info.render) ? app.renderer.info.render.calls : 0
        };
      });

      expect(safeCheck.isShim).toBe(true);
      expect(safeCheck.isFallback2D).toBe(true);
      expect(safeCheck.spriteTransparent).toBe(false);
      expect(safeCheck.spriteAlphaTest).toBeCloseTo(0.55, 2);
      expect(safeCheck.drawCalls).toBeGreaterThan(0);
      expect(safeErrors).toEqual([]);
    } finally {
      await safePage.close();
    }

    expect(errors).toEqual([]);
  });
});
