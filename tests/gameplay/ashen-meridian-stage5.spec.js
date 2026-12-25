const { test, expect } = require('@playwright/test');
const { launchChapterViaAtlas, openHub } = require('../helpers');

async function waitForPartyTurn(frame) {
  await expect.poll(async () => {
    return frame.evaluate(() => {
      const app = window.__amApp;
      const u = app.combat && app.combat.currentUnit && app.combat.currentUnit();
      return !!(app.mode === 'COMBAT' && !app.busyCombat && u && u.team === 'party');
    });
  }, { timeout: 20_000 }).toBe(true);
}

test.describe('Stage 5 — Chapter 2 Real Combat, Equipment, Boss Drops & Cosmetics', () => {
  test('Chapter 2 combat executes Light Strike, Heavy Break, Deflect & Brace through real UI without force clicks', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const { fl, frame } = await launchChapterViaAtlas(page, 1); // Chapter 2
    expect(frame).toBeTruthy();

    // Start a controlled skirmish in Chapter 2 with enough HP for 4 tactical turns
    await frame.evaluate(() => {
      window.__amApp.startCombat('qa_stage5_skirmish', [
        { id: 'qa_e1', name: 'Registry Halberdier', art: 'scavenger', archetype: 'scavenger', hp: 320, maxHp: 320, def: 10, poise: 10 }
      ], true, () => {});
    });

    await expect(fl.locator('#combat-hud')).toHaveClass(/show/, { timeout: 10_000 });
    await expect(fl.locator('#cmd-grid')).toBeVisible();
    await waitForPartyTurn(frame);

    // Verify enemy intent & turn ribbon are rendered
    const enemyCard = fl.locator('#enemy-cluster .enemy-card').first();
    await expect(enemyCard).toBeVisible();
    await expect(enemyCard.locator('.enemy-intent')).not.toBeEmpty();
    await expect(fl.locator('#turn-list')).not.toBeEmpty();

    const hp0 = await frame.evaluate(() => window.__amApp.combat.units.find((u) => u.team === 'enemy').hp);

    // 1. Light Strike -> click real .enemy-card (NO force: true!) -> verify enemy HP decreases
    await fl.locator('#cmd-strike').click();
    await expect(enemyCard).toHaveClass(/targetable/, { timeout: 5_000 });
    await enemyCard.click();

    await expect.poll(async () => {
      return frame.evaluate(() => window.__amApp.combat.units.find((u) => u.team === 'enemy').hp);
    }, { timeout: 12_000 }).toBeLessThan(hp0);

    // 2. Heavy Break -> click real .enemy-card (NO force: true!) -> verify enemy HP decreases again
    await waitForPartyTurn(frame);
    const hpBeforeHeavy = await frame.evaluate(() => window.__amApp.combat.units.find((u) => u.team === 'enemy').hp);
    await fl.locator('#cmd-heavy').click();
    await expect(enemyCard).toHaveClass(/targetable/, { timeout: 5_000 });
    await enemyCard.click();

    await expect.poll(async () => {
      return frame.evaluate(() => window.__amApp.combat.units.find((u) => u.team === 'enemy').hp);
    }, { timeout: 12_000 }).toBeLessThan(hpBeforeHeavy);

    // 3. Deflect / Evade -> verify stance applies on the active party unit
    await waitForPartyTurn(frame);
    const deflectActorId = await frame.evaluate(() => window.__amApp.combat.currentUnit().id);
    await fl.locator('#cmd-parry').click();

    await expect.poll(async () => {
      return frame.evaluate((uid) => {
        const u = window.__amApp.combat.units.find((x) => x.id === uid);
        return !!(u && (u.deflecting || u.evading));
      }, deflectActorId);
    }, { timeout: 10_000 }).toBe(true);

    // 4. Brace (AoE) -> verify guarding stance & turn/round progression
    await waitForPartyTurn(frame);
    const braceActorId = await frame.evaluate(() => window.__amApp.combat.currentUnit().id);
    await fl.locator('#cmd-brace').click();

    await expect.poll(async () => {
      return frame.evaluate((uid) => {
        const u = window.__amApp.combat.units.find((x) => x.id === uid);
        return !!(u && u.guarding);
      }, braceActorId);
    }, { timeout: 10_000 }).toBe(true);

    // Wait for combat to cycle into next turn cleanly & verify encounter IDs remain synchronized
    await waitForPartyTurn(frame);
    const combatState = await frame.evaluate(() => ({
      encId: window.__amApp.combat.encId,
      encounterId: window.__amApp.combat.encounterId,
      round: window.__amApp.combat.round
    }));
    expect(combatState.encId).toBe('qa_stage5_skirmish');
    expect(combatState.encounterId).toBe('qa_stage5_skirmish');
    expect(combatState.round).toBeGreaterThanOrEqual(2);
    expect(errors).toEqual([]);
  });

  test('All 26 gear items (10W / 8A / 8Ac), 10 boss drops, stat bonuses & +0-stat cosmetics verify via real RPG kernel APIs', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await openHub(page);

    const audit = await page.evaluate(() => {
      const rpg = window.AM_KERNEL.rpg;
      const cos = window.AM_KERNEL.cosmetics;
      const allGear = Object.values(rpg.GEAR);
      const weapons = allGear.filter((g) => g.slot === 'weapon');
      const armor = allGear.filter((g) => g.slot === 'armor');
      const accessories = allGear.filter((g) => g.slot === 'accessory');

      // Verify all 10 boss drops map to valid gear records
      const expectedBosses = [
        'marenth_boss', 'courier_boss', 'arbiter_boss', 'isolde_duel', 'kald_boss',
        'veyr_finale', 'torin_duel', 'boiler_hulk', 'synd_duel', 'superboss'
      ];
      const bossDropMappings = expectedBosses.map((id) => ({
        bossId: id,
        dropId: rpg.BOSS_DROPS[id] || null,
        existsInGear: Boolean(rpg.BOSS_DROPS[id] && rpg.GEAR[rpg.BOSS_DROPS[id]])
      }));

      // Initialize real world state with all gear owned so equipItem() & computeBonuses() run authentically
      const ws = { chapter: 2, zone: 'quays', level: 2, flags: {}, rpg: null };
      rpg.ensureState(ws, null, 2);
      cos.ensureCosmeticState(ws, null);
      for (const g of allGear) {
        if (!ws.rpg.owned.includes(g.id)) ws.rpg.owned.push(g.id);
      }

      // Baseline stats with starter gear
      const starterWeapon = ws.rpg.equipped.sozan.weapon;
      const starterArmor = ws.rpg.equipped.sozan.armor;
      const baseBonuses = rpg.computeBonuses(ws, 'sozan');

      // Verify equipping every weapon updates computeBonuses() to match its atk delta
      rpg.equipItem(ws, 'sozan', 'weapon', null);
      const unarmedBonuses = rpg.computeBonuses(ws, 'sozan');
      const weaponStatChecks = weapons.every((w) => {
        const res = rpg.equipItem(ws, 'sozan', 'weapon', w.id);
        const b = rpg.computeBonuses(ws, 'sozan');
        return res.ok && (b.atk - unarmedBonuses.atk === (w.atk || 0));
      });
      rpg.equipItem(ws, 'sozan', 'weapon', starterWeapon);

      // Verify equipping every armour piece updates computeBonuses() to match its hp & def deltas
      rpg.equipItem(ws, 'sozan', 'armor', null);
      const unarmoredBonuses = rpg.computeBonuses(ws, 'sozan');
      const armorStatChecks = armor.every((a) => {
        const res = rpg.equipItem(ws, 'sozan', 'armor', a.id);
        const b = rpg.computeBonuses(ws, 'sozan');
        return res.ok
          && (b.hp - unarmoredBonuses.hp === (a.hp || 0))
          && (b.def - unarmoredBonuses.def === (a.def || 0));
      });
      rpg.equipItem(ws, 'sozan', 'armor', starterArmor);

      // Verify equipping every accessory updates computeBonuses() cleanly
      rpg.equipItem(ws, 'sozan', 'accessory', null);
      const noAccBonuses = rpg.computeBonuses(ws, 'sozan');
      const accStatChecks = accessories.every((ac) => {
        const res = rpg.equipItem(ws, 'sozan', 'accessory', ac.id);
        const b = rpg.computeBonuses(ws, 'sozan');
        return res.ok && (b.safe - noAccBonuses.safe === (ac.safe || 0));
      });

      // Verify cosmetic mode & default outfits grant ZERO gameplay stat advantage
      cos.setAppearanceMode(ws, 'armor');
      const statsArmorMode = rpg.computeBonuses(ws, 'sozan');
      cos.setAppearanceMode(ws, 'cosmetic');
      const teenEquipRes = cos.equipCosmetic(ws, 'teen', 'meridian_cape');
      const adultEquipRes = cos.equipCosmetic(ws, 'adult', 'royal_navy_5f');
      const statsCosmeticMode = rpg.computeBonuses(ws, 'sozan');

      const teenDefaultInCatalog = cos.CATALOG.teen.some((o) => o.key === 'meridian_cape' && o.freeDefault);
      const adultDefaultInCatalog = cos.CATALOG.adult.some((o) => o.key === 'royal_navy_5f' && o.freeDefault);

      return {
        weaponsCount: weapons.length,
        armorCount: armor.length,
        accessoriesCount: accessories.length,
        validBossDrops: bossDropMappings.filter((m) => m.existsInGear).length,
        weaponStatChecks,
        armorStatChecks,
        accStatChecks,
        cosmeticZeroAdvantage: JSON.stringify(statsArmorMode) === JSON.stringify(statsCosmeticMode),
        teenDefault: cos.FREE_DEFAULTS.teen,
        adultDefault: cos.FREE_DEFAULTS.adult,
        teenDefaultOwned: cos.isOwned(ws, 'meridian_cape'),
        adultDefaultOwned: cos.isOwned(ws, 'royal_navy_5f'),
        teenDefaultInCatalog,
        adultDefaultInCatalog,
        teenEquipOk: teenEquipRes.ok,
        adultEquipOk: adultEquipRes.ok
      };
    });

    expect(audit.weaponsCount).toBe(10);
    expect(audit.armorCount).toBe(8);
    expect(audit.accessoriesCount).toBe(8);
    expect(audit.validBossDrops).toBe(10);
    expect(audit.weaponStatChecks).toBe(true);
    expect(audit.armorStatChecks).toBe(true);
    expect(audit.accStatChecks).toBe(true);
    expect(audit.cosmeticZeroAdvantage).toBe(true);
    expect(audit.teenDefault).toBe('meridian_cape');
    expect(audit.adultDefault).toBe('royal_navy_5f');
    expect(audit.teenDefaultOwned).toBe(true);
    expect(audit.adultDefaultOwned).toBe(true);
    expect(audit.teenDefaultInCatalog).toBe(true);
    expect(audit.adultDefaultInCatalog).toBe(true);
    expect(audit.teenEquipOk).toBe(true);
    expect(audit.adultEquipOk).toBe(true);
    expect(errors).toEqual([]);
  });
});
