const { test, expect } = require('@playwright/test');
const {
  openHub,
  waitForChapterExplore,
  getGameFrame,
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

async function saveInChapterSlot(fl, slotId) {
  await clickChapterHudButton(fl, '#btn-save');
  await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
  const saveBtn = fl.locator(`#modal-body button[data-save="${slotId}"], #modal-body button[data-sv="${slotId}"]`).first();
  await expect(saveBtn).toBeVisible({ timeout: 10_000 });
  await saveBtn.click();
  const loadBtn = fl.locator(`#modal-body button[data-load="${slotId}"], #modal-body button[data-ld="${slotId}"]`).first();
  await expect(loadBtn).toBeVisible({ timeout: 10_000 });
}

async function restoreSlotViaHub(page, fl, slotId) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#master-hub')).toBeVisible({ timeout: 15_000 });
  await page.click('#btn-saves');
  await expect(page.locator('#modal-bg')).toHaveClass(/show/, { timeout: 10_000 });
  const resumeBtn = page.locator(`#m-body button[data-ld="${slotId}"]`);
  await expect(resumeBtn).toBeVisible({ timeout: 10_000 });
  await resumeBtn.click();
  await waitForChapterExplore(page, fl);
  return getGameFrame(page);
}

test.describe('Stage 6 — Expanded Gameplay QA (Milestone 2)', () => {
  /* ==========================================================================
     A. CHAPTER PROGRESSION, PREREQUISITES & CARRY-FORWARD TRANSITIONS
     ========================================================================== */
  test('A1. Chapter entry points (Ch.1, Ch.2, Ch.3, Basin) launch cleanly with single iframe and enforce zone prerequisites', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    // 1. Chapter 1 entry & prerequisite: East exit to Square is blocked before bridgeDone
    const ch1 = await launchChapterViaAtlas(page, 0);
    expect(await ch1.frame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone
    }))).toEqual({ chapter: 1, zone: 'bridge' });

    await ch1.frame.evaluate(() => {
      const ex = window.__amApp.interactables.find((i) => i.id === 'to_square');
      window.__amApp.player.position.set(ex.pos.x - 0.8, 0, ex.pos.z);
    });
    await triggerCurrentInteract(ch1.fl, isMobile);
    await expect(ch1.fl.locator('#toast')).toHaveClass(/show/, { timeout: 8_000 });
    expect(await ch1.frame.evaluate(() => window.__amApp.ws.zone)).toBe('bridge');

    // 2. Chapter 2 entry & prerequisite: Collegium grate to Cistern is locked before metIsolde
    const ch2 = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, ch2.fl, ch2.frame);
    expect(await ch2.frame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone
    }))).toEqual({ chapter: 2, zone: 'quays' });

    await ch2.frame.evaluate(() => {
      window.__amApp.loadZone('collegium', { x: 9.8, z: -2.5 }, true);
      window.__amApp.mode = 'EXPLORE';
    });
    await triggerCurrentInteract(ch2.fl, isMobile);
    await expect(ch2.fl.locator('#toast')).toContainText(/locked/i, { timeout: 8_000 });
    expect(await ch2.frame.evaluate(() => window.__amApp.ws.zone)).toBe('collegium');

    // 3. Chapter 3 & Basin Atlas entry points boot cleanly with zero duplicate game iframes
    const ch3 = await launchChapterViaAtlas(page, 2);
    await dismissIntroIfPresent(page, ch3.fl, ch3.frame);
    expect(await ch3.frame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone
    }))).toEqual({ chapter: 3, zone: 'locks' });
    expect(page.frames().filter((f) => f !== page.mainFrame()).length).toBe(1);

    const basin = await launchChapterViaAtlas(page, 6);
    await dismissIntroIfPresent(page, basin.fl, basin.frame);
    expect(await basin.frame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone
    }))).toEqual({ chapter: 7, zone: 'aldermere_ward' });
    expect(page.frames().filter((f) => f !== page.mainFrame()).length).toBe(1);
    expect(errors).toEqual([]);
  });

  test('A2. Chapter 1 to Chapter 2 carry-forward transition persists state and restores Chapter 2 after reload', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // Prepare valid Chapter 1 completion state and open the real Chapter 1 Complete modal
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.bridgeDone = true;
      app.ws.flags.gotPlumbBob = true;
      app.ws.flags.gotSeal = true;
      app.ws.flags.ch1Complete = true;
      app.addItem('plumbbob', 'Tomas’s Brass Plumb-Bob', 'Carry-forward tool');
      app.addItem('seal', 'Melted Concordat Sanction Seal', 'Carry-forward seal');
      app.showChapter1Complete();
    });

    const nextCh2Btn = fl.locator('#ch1-next-ch2');
    await expect(nextCh2Btn).toBeVisible({ timeout: 12_000 });
    await nextCh2Btn.click();

    await waitForChapterExplore(page, fl);
    const ch2Frame = getGameFrame(page);
    expect(ch2Frame).toBeTruthy();
    await dismissIntroIfPresent(page, fl, ch2Frame);

    const ch2State = await ch2Frame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone,
      questIds: (window.__amApp.ws.rpg && window.__amApp.ws.rpg.questItems || []).map((q) => q.id)
    }));
    expect(ch2State.chapter).toBe(2);
    expect(ch2State.zone).toBe('quays');
    expect(ch2State.questIds).toContain('plumbbob');
    expect(ch2State.questIds).toContain('seal');

    // Save to Slot 1 in Chapter 2, reload entire page, and verify Hub Resume returns to Chapter 2
    await saveInChapterSlot(fl, 'slot1');
    const restoredFrame = await restoreSlotViaHub(page, fl, 'slot1');
    expect(restoredFrame).toBeTruthy();

    expect(await restoredFrame.evaluate(() => ({
      chapter: window.__amApp.ws.chapter,
      zone: window.__amApp.ws.zone
    }))).toEqual({ chapter: 2, zone: 'quays' });
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     B. INVENTORY MANAGEMENT (SHOP PURCHASE, PACK UI, SELL, CONSUMPTION, GUARDS)
     ========================================================================== */
  test('B. Shop purchase, 8-Category Pack UI consistency, gear sale, combat salve consumption & invalid-op guards', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, fl, frame);

    // Position Sozan beside Quartermaster Brann ('shop' interactable) and open real Shop UI
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.marks = 300;
      const m = app.interactables.find((i) => i.id === 'shop');
      app.player.position.set(m.pos.x + 0.9, 0, m.pos.z + 0.6);
    });
    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });

    // Buy Notched Concordat Saber (75M) via real UI button & verify duplicate buy button disables
    const buyGearBtn = fl.locator('#modal-body button[data-m2-buy-gear="w_concordat_saber"]');
    await expect(buyGearBtn).toBeVisible({ timeout: 10_000 });
    await expect(buyGearBtn).toBeEnabled();
    await buyGearBtn.click();

    await expect(fl.locator('#modal-body button[data-m2-buy-gear="w_concordat_saber"]')).toBeDisabled({ timeout: 8_000 });
    const afterBuy = await frame.evaluate(() => ({
      marks: window.__amApp.ws.marks,
      ownedCount: window.__amApp.ws.rpg.owned.filter((id) => id === 'w_concordat_saber').length
    }));
    expect(afterBuy.marks).toBe(225); // 300 - 75
    expect(afterBuy.ownedCount).toBe(1);

    await fl.locator('#btn-modal-close').click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });

    // Open real Workbench -> 8-Category Pack tab -> verify item appears & sell spare gear via real UI
    await clickChapterHudButton(fl, '#btn-anchor');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await fl.locator('#modal-tabs button', { hasText: /Pack/i }).click();

    const sellBtn = fl.locator('#modal-body button[data-m2-sell="w_concordat_saber"]');
    await expect(sellBtn).toBeVisible({ timeout: 10_000 });
    await sellBtn.click();

    const afterSell = await frame.evaluate(() => ({
      marks: window.__amApp.ws.marks,
      stillOwned: window.__amApp.ws.rpg.owned.includes('w_concordat_saber')
    }));
    expect(afterSell.stillOwned).toBe(false);
    expect(afterSell.marks).toBe(225 + Math.max(10, Math.round(75 * 0.5)));

    // Verify invalid inventory operations are safely rejected by AM_KERNEL.rpg
    const guardAudit = await frame.evaluate(() => {
      const rpg = window.AM_KERNEL.rpg;
      const ws = window.__amApp.ws;
      return {
        sellEquipped: rpg.sellItem(ws, ws.rpg.equipped.sozan.weapon),
        sellQuest: rpg.sellItem(ws, 'seal'),
        discardQuest: rpg.discardItem(ws, 'plumbbob'),
        sellMissing: rpg.sellItem(ws, 'nonexistent_gear_id'),
        equipUnowned: rpg.equipItem(ws, 'sozan', 'weapon', 'w_warden_claymore'),
        equipWrongSlot: rpg.equipItem(ws, 'sozan', 'armor', 'w_surveyor_blade')
      };
    });
    expect(guardAudit.sellEquipped.ok).toBe(false);
    expect(guardAudit.sellQuest.ok).toBe(false);
    expect(guardAudit.discardQuest.ok).toBe(false);
    expect(guardAudit.sellMissing.ok).toBe(false);
    expect(guardAudit.equipUnowned.ok).toBe(false);
    expect(guardAudit.equipWrongSlot.ok).toBe(false);

    await fl.locator('#btn-modal-close').click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });

    // Verify consumable usage through real combat UI (#cmd-items -> Field Bandage -> ally .unit-card)
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.items.bandage = 2;
      app.startCombat('qa_stage6_consumable', [
        { id: 'qa_c1', name: 'Cistern Scavenger', art: 'scavenger', archetype: 'scavenger', hp: 220, maxHp: 220, def: 10, poise: 8 }
      ], true, () => {});
      const sozan = app.combat.units.find((u) => u.id === 'sozan');
      if (sozan) sozan.hp = Math.max(20, sozan.maxHp - 50);
      app.renderCombatHUD();
    });

    await expect(fl.locator('#combat-hud')).toHaveClass(/show/, { timeout: 10_000 });
    await waitForPartyTurn(frame);

    const preSalve = await frame.evaluate(() => ({
      bandages: window.__amApp.ws.items.bandage,
      hp: window.__amApp.combat.units.find((u) => u.id === 'sozan').hp
    }));

    await fl.locator('#cmd-items').click();
    const bandageBtn = fl.locator('#skill-drawer .skill-item', { hasText: /Field Bandage/i });
    await expect(bandageBtn).toBeVisible({ timeout: 8_000 });
    await bandageBtn.click();

    const sozanCard = fl.locator('#party-cluster .unit-card').first();
    await expect(sozanCard).toHaveClass(/selectable/, { timeout: 8_000 });
    await sozanCard.click();

    await expect.poll(async () => {
      return frame.evaluate(() => window.__amApp.ws.items.bandage);
    }, { timeout: 10_000 }).toBe(preSalve.bandages - 1);

    const hpAfterSalve = await frame.evaluate(() => window.__amApp.combat.units.find((u) => u.id === 'sozan').hp);
    expect(hpAfterSalve).toBeGreaterThan(preSalve.hp);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     C. EQUIPMENT UI, UNEQUIP, COSMETIC SEPARATION & SAVE/RELOAD PERSISTENCE
     ========================================================================== */
  test('C. Real Workbench UI equips/replaces/unequips Weapon, Armour & Accessory, preserves +0-stat cosmetics & survives reload', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const { fl, frame } = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, fl, frame);

    // Grant test gear ownership for real UI equip testing across all 3 slots
    await frame.evaluate(() => {
      const ws = window.__amApp.ws;
      for (const id of ['w_concordat_saber', 'a_iron_hauberk', 'ac_seam_lens']) {
        if (!ws.rpg.owned.includes(id)) ws.rpg.owned.push(id);
      }
    });

    await clickChapterHudButton(fl, '#btn-anchor');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await fl.locator('#modal-tabs button', { hasText: /Equipment/i }).click();

    // 1. Unequip Weapon via real UI (__NONE__) -> confirm null stays null & stats drop cleanly
    await fl.locator('#modal-body button[data-m2-slot="weapon"]').click();
    await fl.locator('#modal-body button[data-m2-cand="__NONE__"]').click();
    await fl.locator('#m2-confirm-equip').click();

    const unarmed = await frame.evaluate(() => ({
      slot: window.__amApp.ws.rpg.equipped.sozan.weapon,
      bonuses: window.AM_KERNEL.rpg.computeBonuses(window.__amApp.ws, 'sozan')
    }));
    expect(unarmed.slot).toBeNull();

    // 2. Equip w_concordat_saber via real UI -> verify exact +9 Atk delta (no duplicate bonus)
    await fl.locator('#modal-body button[data-m2-cand="w_concordat_saber"]').click();
    await fl.locator('#m2-confirm-equip').click();
    const afterWeapon = await frame.evaluate(() => ({
      slot: window.__amApp.ws.rpg.equipped.sozan.weapon,
      bonuses: window.AM_KERNEL.rpg.computeBonuses(window.__amApp.ws, 'sozan')
    }));
    expect(afterWeapon.slot).toBe('w_concordat_saber');
    expect(afterWeapon.bonuses.atk - unarmed.bonuses.atk).toBe(9);

    // 3. Replace Armor with a_iron_hauberk via real UI
    await fl.locator('#modal-body button[data-m2-slot="armor"]').click();
    await fl.locator('#modal-body button[data-m2-cand="a_iron_hauberk"]').click();
    await fl.locator('#m2-confirm-equip').click();

    // 4. Replace Accessory with ac_seam_lens via real UI
    await fl.locator('#modal-body button[data-m2-slot="accessory"]').click();
    await fl.locator('#modal-body button[data-m2-cand="ac_seam_lens"]').click();
    await fl.locator('#m2-confirm-equip').click();

    const statsBeforeCosmetic = await frame.evaluate(() => ({
      eq: JSON.parse(JSON.stringify(window.__amApp.ws.rpg.equipped.sozan)),
      bonuses: window.AM_KERNEL.rpg.computeBonuses(window.__amApp.ws, 'sozan')
    }));
    expect(statsBeforeCosmetic.eq).toEqual({
      weapon: 'w_concordat_saber',
      armor: 'a_iron_hauberk',
      accessory: 'ac_seam_lens'
    });

    // 5. Switch to Cosmetic Wardrobe tab and verify zero stat change
    await fl.locator('#modal-tabs button', { hasText: /Cosmetic/i }).click();
    const statsAfterCosmetic = await frame.evaluate(() =>
      window.AM_KERNEL.rpg.computeBonuses(window.__amApp.ws, 'sozan')
    );
    expect(statsAfterCosmetic).toEqual(statsBeforeCosmetic.bonuses);

    await fl.locator('#btn-modal-close').click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });

    // 6. Save to Slot 2, reload page, restore via Hub Save Manager, and verify equipment & stats persist
    await saveInChapterSlot(fl, 'slot2');
    const restoredFrame = await restoreSlotViaHub(page, fl, 'slot2');
    const restoredEquip = await restoredFrame.evaluate(() => ({
      eq: JSON.parse(JSON.stringify(window.__amApp.ws.rpg.equipped.sozan)),
      bonuses: window.AM_KERNEL.rpg.computeBonuses(window.__amApp.ws, 'sozan')
    }));
    expect(restoredEquip.eq).toEqual(statsBeforeCosmetic.eq);
    expect(restoredEquip.bonuses).toEqual(statsBeforeCosmetic.bonuses);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     D. BOSS ENCOUNTER (MARENTH) INITIALIZATION, DEFEAT, REWARDS & UNIQUENESS
     ========================================================================== */
  test('D. Chapter 2 Marenth boss encounter initializes, resolves defeat through real UI, grants unique rewards & prevents duplicates on reload', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const { fl, frame } = await launchChapterViaAtlas(page, 1);
    await dismissIntroIfPresent(page, fl, frame);

    // Load Restricted Sub-Archive and launch real Marenth boss encounter
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.loadZone('archive', { x: 0, z: 4.0 }, true);
      app.mode = 'EXPLORE';
      app.launchMarenthBoss(true);
    });

    // Boss entrance dialogue opens first -> dismiss via real UI -> Combat HUD opens
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#dlg-name')).toContainText(/Marenth/i);
    await dismissDialogue(page, fl, 15);

    await expect(fl.locator('#combat-hud')).toHaveClass(/show/, { timeout: 10_000 });
    await waitForPartyTurn(frame);

    const bossInit = await frame.evaluate(() => {
      const app = window.__amApp;
      const boss = app.combat.units.find((u) => u.id === 'marenth');
      return {
        isBossFight: app.combat.isBossFight,
        encId: app.combat.encId,
        encounterId: app.combat.encounterId,
        bossHp: boss ? boss.hp : 0,
        fleeDisabled: document.getElementById('cmd-flee').disabled
      };
    });
    expect(bossInit.isBossFight).toBe(true);
    expect(bossInit.encId).toBe('marenth_boss');
    expect(bossInit.encounterId).toBe('marenth_boss');
    expect(bossInit.bossHp).toBe(455);
    expect(bossInit.fleeDisabled).toBe(true); // Boss Lock must keep Retreat disabled

    // Execute a real Light Strike on Marenth first to verify full live combat damage
    const enemyCard = fl.locator('#enemy-cluster .enemy-card').first();
    await fl.locator('#cmd-strike').click();
    await expect(enemyCard).toHaveClass(/targetable/, { timeout: 5_000 });
    await enemyCard.click();
    await expect.poll(
      () => frame.evaluate(() => window.__amApp.combat.units.find((u) => u.id === 'marenth').hp),
      { timeout: 12_000 }
    ).toBeLessThan(455);

    // Wait for next party turn, bring Marenth to finishing-blow HP, and defeat via real UI Light Strike
    await waitForPartyTurn(frame);
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.combat.wave2Triggered = true;
      for (const u of app.combat.units) {
        if (u.team === 'enemy') u.hp = (u.id === 'marenth') ? 1 : 0;
      }
      app.renderCombatHUD();
    });

    await fl.locator('#cmd-strike').click();
    const livingBossCard = fl.locator('#enemy-cluster .enemy-card:not(.dead)').first();
    await expect(livingBossCard).toHaveClass(/targetable/, { timeout: 5_000 });
    await livingBossCard.click();

    // Post-boss victory dialogue -> dismiss -> wait for Chapter 2 Complete modal -> close via #ch2-stay
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 15_000 });
    await dismissDialogue(page, fl, 20);

    const stayBtn = fl.locator('#ch2-stay');
    await expect(stayBtn).toBeVisible({ timeout: 12_000 });
    await stayBtn.click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });

    const postBoss = await frame.evaluate(() => {
      const ws = window.__amApp.ws;
      return {
        bossDefeated: !!ws.flags.bossDefeated,
        ch2Complete: !!ws.flags.ch2Complete,
        saberCount: ws.rpg.owned.filter((id) => id === 'w_concordat_saber').length,
        rewardedCount: (ws.rewardedEncounters || []).filter((id) => id === 'marenth_boss').length,
        docCount: (ws.documents || []).filter((d) => d.id === 'doc_sanction44').length
      };
    });
    expect(postBoss.bossDefeated).toBe(true);
    expect(postBoss.ch2Complete).toBe(true);
    expect(postBoss.saberCount).toBe(1);
    expect(postBoss.rewardedCount).toBe(1);
    expect(postBoss.docCount).toBe(1);

    // Save to Slot 3, reload, restore, and confirm boss rewards persist with zero duplication
    await saveInChapterSlot(fl, 'slot3');
    const restored = await restoreSlotViaHub(page, fl, 'slot3');

    const afterReload = await restored.evaluate(() => {
      const ws = window.__amApp.ws;
      window.AM_KERNEL.rpg.grantBattleProgression(ws, 2, true, 'marenth_boss');
      return {
        bossDefeated: !!ws.flags.bossDefeated,
        saberCount: ws.rpg.owned.filter((id) => id === 'w_concordat_saber').length,
        docCount: (ws.documents || []).filter((d) => d.id === 'doc_sanction44').length
      };
    });
    expect(afterReload.bossDefeated).toBe(true);
    expect(afterReload.saberCount).toBe(1);
    expect(afterReload.docCount).toBe(1);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     E. SAVE/LOAD RECOVERY, CORRUPTED DATA & REPEATED RELOAD SAFETY
     ========================================================================== */
  test('E. Corrupted & schema-invalid saves recover safely in Hub and in-chapter Import, and repeated reloads do not duplicate items', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);

    // Inject corrupted JSON & invalid-schema JSON into isolated Playwright browser storage
    await page.evaluate(() => {
      localStorage.setItem('am_complete_slot2', '{broken json!!!');
      localStorage.setItem('am_complete_slot3', JSON.stringify({ notASave: true, version: 0 }));
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#master-hub')).toBeVisible({ timeout: 15_000 });

    // Open Hub Save Manager -> must not crash & corrupted slots must not show Load/Resume
    await page.click('#btn-saves');
    await expect(page.locator('#modal-bg')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(page.locator('#m-body button[data-ld="slot2"]')).toHaveCount(0);
    await expect(page.locator('#m-body button[data-ld="slot3"]')).toHaveCount(0);

    // Reject schema-invalid JSON in Hub import
    await page.fill('#hub-io', JSON.stringify({ chapter: 99, zone: '' }));
    await page.click('#hub-imp');
    await expect(page.locator('#hub-toast')).toHaveClass(/show/, { timeout: 8_000 });
    await page.click('#m-close');

    // Launch Chapter 1, test in-chapter corrupted JSON rejection, save valid Slot 1, and reload twice
    await page.click('#btn-new');
    const fl = page.frameLocator('#game-frame');
    await waitForChapterExplore(page, fl);

    await clickChapterHudButton(fl, '#btn-save');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    await fl.locator('#save-io-box').fill('{"bad": true}');
    await fl.locator('#btn-import-save').click();
    await expect(fl.locator('#toast')).toHaveClass(/show/, { timeout: 8_000 });

    await fl.locator('#modal-body button[data-save="slot1"]').click();
    await expect(fl.locator('#modal-body button[data-load="slot1"]')).toBeVisible({ timeout: 10_000 });

    // Reload twice and confirm inventory & document counts stay invariant
    const counts = [];
    for (let r = 0; r < 2; r++) {
      const rf = await restoreSlotViaHub(page, fl, 'slot1');
      counts.push(await rf.evaluate(() => ({
        inv: window.__amApp.ws.inventory.length,
        docs: window.__amApp.ws.documents.length
      })));
    }
    expect(counts[0]).toEqual(counts[1]);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     F. DIALOGUE CHOICE OUTCOMES & MOBILE NPC INTERACTION PERSISTENCE
     ========================================================================== */
  test('F. Dialogue choice [2] records story outcome (+2 Calcification, doc_tomas_oath), persists across reload & prevents duplicates on repeat talk', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 0);

    // Set the 3 bridge load points inspected and approach Tomas via real mobile/desktop ACT trigger
    await frame.evaluate(() => {
      const app = window.__amApp;
      app.ws.flags.spokeTomasIntro = true;
      app.ws.flags.seamWest = true;
      app.ws.flags.seamCenter = true;
      app.ws.flags.seamWedge = true;
      const t = app.interactables.find((i) => i.id === 'tomas');
      app.player.position.set(t.pos.x - 1.1, t.pos.y, t.pos.z);
    });

    await triggerCurrentInteract(fl, isMobile);
    await expect(fl.locator('#dialogue-box')).toHaveClass(/show/, { timeout: 10_000 });

    // Advance until choice buttons render, then select choice index 1 ("Where the weight will snap first", +2 Calc)
    let pickedChoice1 = false;
    for (let step = 0; step < 12; step++) {
      const c1 = fl.locator('#dlg-footer button[data-dlg-choice="1"]');
      if (await c1.isVisible().catch(() => false)) {
        pickedChoice1 = true;
        await c1.click();
        break;
      }
      const nextBtn = fl.locator('#dlg-footer button').first();
      if (await nextBtn.isVisible().catch(() => false)) await nextBtn.click();
      await page.waitForTimeout(220);
    }
    expect(pickedChoice1).toBe(true);
    await dismissDialogue(page, fl, 15);

    // Repeat interaction with Tomas -> must NOT duplicate doc_tomas_oath
    await triggerCurrentInteract(fl, isMobile);
    await dismissDialogue(page, fl, 10);

    const outcome = await frame.evaluate(() => ({
      choice: window.__amApp.ws.storyChoices && window.__amApp.ws.storyChoices.ch1_bridge_oath,
      calc: window.__amApp.ws.calcificationIndex,
      bridgeDone: !!window.__amApp.ws.flags.bridgeDone,
      oathDocCount: window.__amApp.ws.documents.filter((d) => d.id === 'doc_tomas_oath').length
    }));
    expect(outcome.bridgeDone).toBe(true);
    expect(outcome.choice && outcome.choice.val).toBe('faults');
    expect(outcome.calc).toBeGreaterThanOrEqual(2);
    expect(outcome.oathDocCount).toBe(1);

    // Save to Slot 1, reload, restore, and confirm completed quest & choice persist
    await saveInChapterSlot(fl, 'slot1');
    const rf = await restoreSlotViaHub(page, fl, 'slot1');

    const restoredOutcome = await rf.evaluate(() => ({
      choice: window.__amApp.ws.storyChoices && window.__amApp.ws.storyChoices.ch1_bridge_oath,
      bridgeDone: !!window.__amApp.ws.flags.bridgeDone,
      oathDocCount: window.__amApp.ws.documents.filter((d) => d.id === 'doc_tomas_oath').length
    }));
    expect(restoredOutcome.bridgeDone).toBe(true);
    expect(restoredOutcome.choice && restoredOutcome.choice.val).toBe('faults');
    expect(restoredOutcome.oathDocCount).toBe(1);
    expect(errors).toEqual([]);
  });

  /* ==========================================================================
     G. MOBILE & RESPONSIVE INTERFACE REGRESSION (HUD, MODALS, COMBAT OVERLAP)
     ========================================================================== */
  test('G. Responsive layout check: zero horizontal overflow, accessible modals, readable dialogue & non-overlapping combat HUD', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const isMobile = testInfo.project.name.includes('android');

    const { fl, frame } = await launchChapterViaAtlas(page, 1);

    // 1. Check Chapter 2 intro dialogue fits cleanly within viewport with zero horizontal overflow
    await page.waitForTimeout(350);
    const vp = page.viewportSize();
    const dlgBox = await fl.locator('#dialogue-box.show').boundingBox().catch(() => null);
    if (dlgBox && vp) {
      expect(dlgBox.x).toBeGreaterThanOrEqual(-2);
      expect(dlgBox.x + dlgBox.width).toBeLessThanOrEqual(vp.width + 2);
      expect(dlgBox.y + dlgBox.height).toBeLessThanOrEqual(vp.height + 2);
    }
    await dismissIntroIfPresent(page, fl, frame);

    // 2. Explore mode: zero horizontal overflow & mobile touch controls visible on Android
    const exploreMetrics = await frame.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      touchActive: document.getElementById('touch-controls').classList.contains('active')
    }));
    expect(exploreMetrics.overflow).toBeLessThanOrEqual(2);
    if (isMobile) {
      expect(exploreMetrics.touchActive).toBe(true);
      await expect(fl.locator('#joy-zone')).toBeVisible();
      await expect(fl.locator('#touch-act')).toBeVisible();
      await expect(fl.locator('#touch-sight')).toBeVisible();
    }

    // 3. Workbench Equipment & Pack modals stay inside viewport with visible Close button
    await clickChapterHudButton(fl, '#btn-anchor');
    await expect(fl.locator('#modal-overlay')).toHaveClass(/show/, { timeout: 10_000 });
    for (const tabRx of [/Equipment/i, /Pack/i]) {
      await fl.locator('#modal-tabs button', { hasText: tabRx }).click();
      const cardBox = await fl.locator('#modal-card').boundingBox();
      const closeBox = await fl.locator('#btn-modal-close').boundingBox();
      expect(cardBox).toBeTruthy();
      expect(closeBox).toBeTruthy();
      expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(vp.width + 2);
      expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(vp.height + 2);
      const modalOverflow = await frame.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(modalOverflow).toBeLessThanOrEqual(2);
    }
    await fl.locator('#btn-modal-close').click();
    await expect(fl.locator('#modal-overlay')).not.toHaveClass(/show/, { timeout: 10_000 });

    // 4. Combat HUD geometry: no overlap between #turn-ribbon and #enemy-cluster, or #enemy-cluster and #cmd-grid
    await frame.evaluate(() => {
      window.__amApp.startCombat('qa_stage6_layout', [
        { id: 'qa_l1', name: 'Registry Scout', art: 'scavenger', archetype: 'scavenger', hp: 200, maxHp: 200, def: 10, poise: 10 }
      ], true, () => {});
    });
    await expect(fl.locator('#combat-hud')).toHaveClass(/show/, { timeout: 10_000 });
    await waitForPartyTurn(frame);

    const combatLayout = await frame.evaluate(() => {
      const r = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
      };
      const overlaps = (a, b) => !!(a && b && a.x < b.right - 2 && a.right > b.x + 2 && a.y < b.bottom - 2 && a.bottom > b.y + 2);
      const turn = r('#turn-ribbon');
      const enemy = r('#enemy-cluster .enemy-card');
      const cmd = r('#cmd-grid');
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        turnEnemyOverlap: overlaps(turn, enemy),
        enemyCmdOverlap: overlaps(enemy, cmd),
        cmdInViewport: !!(cmd && cmd.right <= window.innerWidth + 2 && cmd.bottom <= window.innerHeight + 2)
      };
    });
    expect(combatLayout.overflow).toBeLessThanOrEqual(2);
    expect(combatLayout.turnEnemyOverlap).toBe(false);
    expect(combatLayout.enemyCmdOverlap).toBe(false);
    expect(combatLayout.cmdInViewport).toBe(true);
    expect(errors).toEqual([]);
  });
});
