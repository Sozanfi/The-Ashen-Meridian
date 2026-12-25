# Ashen Meridian — Stage 5 Targeted QA Repair Report (Post-Run #8)

**Baseline Run:** GitHub Actions Run #8 (`51768111833`, commit `8cc7f7033ac87504b94447b3b156ac4534351ab7`)  
**Baseline Outcome:** Smoke & Accessibility PASSED; Gameplay 15 passed, 6 failed (2 Stage 5 tests x 3 projects: Desktop Chromium, Android Portrait, Android Landscape).

---

## 1. Environment Transparency Statement

This investigation and repair was performed in a Python-only offline sandbox **without Node.js, npm, Playwright, or Chromium installed**.

* Every defect below was proven by direct inspection of the actual `index.html` and `tests/gameplay/ashen-meridian-stage5.spec.js` from commit `8cc7f7033ac87504b94447b3b156ac4534351ab7`.
* **Zero Playwright tests were executed inside this sandbox.** All browser tests are explicitly reported as **`NOT EXECUTED`** below and must be run in GitHub Actions to verify the fixes.

---

## 2. Root-Cause Report — Failure A (Combat UI Pointer Interception)

### A1. `.enemy-card` Intercepted by `#canvas-wrap` (Desktop Chromium & Android Portrait)
* **Why the previous repair report didn't match Run #8:** Direct inspection of the actual `index.html` committed in Run #8 confirmed the previous CSS fix was **not present** in `index.html` (all 6 combat chapters still contained `#combat-hud .panel, #combat-hud .btn { pointer-events: auto; }`, and Hub `qaCss` still had `top:calc(92px + env(safe-area-inset-top,0px)) !important`). This happened because the previous sandbox run reset `index.html` between the patch step and the ZIP packaging step.
* **Verified technical root cause (`index.html` — `ch2`, `ch3`, `ch4`, `ch5`, `ch6`, `basin`):**
  * `#combat-hud` has `position: fixed; inset: 0; pointer-events: none; z-index: 16;`.
  * Only `#combat-hud .panel, #combat-hud .btn` restored `pointer-events: auto;`.
  * In `renderCombatHUD()`, enemy cards are rendered with `class="enemy-card ..."` inside `#enemy-cluster` and ally cards with `class="unit-card ..."` inside `#party-cluster` — neither carries `.panel` or `.btn`.
  * Therefore, active enemy cards and party cards inherited `pointer-events: none`, causing all clicks and taps to fall straight through to `#canvas-wrap`.
* **Classification:** **Genuine Game Defect (High Severity — affects all 6 combat chapters)**.
* **Fix applied in `index.html`:**
  1. Updated `#combat-hud` pointer-events rule across `ch2`, `ch3`, `ch4`, `ch5`, `ch6`, and `basin` to:
     ```css
     #combat-hud .panel, #combat-hud .btn, #combat-hud .enemy-card:not(.dead), #combat-hud .unit-card { pointer-events: auto; }
     ```
     Defeated enemies retain `.enemy-card.dead { pointer-events: none; }` and remain unclickable.
  2. Updated Hub `qaCss` for portrait phones (`orientation: portrait` & `max-width: 768px`) to position `#combat-hud #turn-ribbon` at `top: calc(8px + env(safe-area-inset-top, 0px))` (since `#top-hud` is hidden in combat) and `#combat-hud #enemy-cluster` at `top: calc(104px + env(safe-area-inset-top, 0px))`, giving >25px clearance below `#turn-ribbon` and `#combat-log`.

### A2. `#dialogue-box.show` / `#dlg-text` Intercepts `#cmd-strike` (Android Landscape)
* **Verified technical root cause (Dual Defect — Game State Transition + Test Setup):**
  1. In `ch2` (`btn-new-ch2`), launching Chapter 2 calls `transitionTo('quays', ..., () => { this.openDialogue([...]); })`, opening Chapter 2's introductory monologue (`#dialogue-box.show`, `z-index: 24`) right as `#curtain` fades out.
  2. In **all 6 combat chapters** (`ch2`–`basin`), `startCombat()` hides `#interact-banner` and `#top-hud` and shows `#combat-hud` (`z-index: 16`), **but never closes an active `#dialogue-box` (`z-index: 24`)**. On Android Landscape (`844x390`), `#dialogue-box` (`width: 740px`, bottom-centered) directly overlaps `#command-area` / `#cmd-strike`.
  3. Meanwhile, `tests/gameplay/ashen-meridian-stage5.spec.js` did not import or call `dismissDialogue(page, fl)` before calling `startCombat(...)`.
* **Classification:** **Both a Genuine Game Defect (`startCombat()` leaves `#dialogue-box.show` open) and a Test Setup Defect (Stage 5 skipped dismissing Chapter 2's opening dialogue)**.
* **Fix applied:**
  1. **Game (`index.html`, `ch2`–`basin` `startCombat()`):** Explicitly remove `.show` from `#dialogue-box` and clear `this.dlg = null` at the entry of `startCombat()`. Boss intro dialogues opened afterwards by `playBossEntrance()` and all overworld dialogues remain 100% intact.
  2. **Test (`tests/gameplay/ashen-meridian-stage5.spec.js`):** Imported `dismissDialogue` from `../helpers`, dismissed Chapter 2's intro dialogue through the real UI, and asserted `#dialogue-box` is hidden and `mode === 'EXPLORE'` before starting combat.

---

## 3. Root-Cause Report — Failure B (Weapon Stat Verification)

* **Original failure:** `expect(audit.weaponStatChecks).toBe(true)` received `false` on Desktop Chromium, Android Portrait, and Android Landscape.
* **Verified technical root cause (`index.html` — `AM_KERNEL.rpg.ensureState()`):**
  ```js
  equipped[hid] = {
    weapon: (pe.weapon && this.GEAR[pe.weapon] && owned.includes(pe.weapon)) ? pe.weapon : (hid === 'sozan' ? 'w_surveyor_blade' : null),
    armor: (pe.armor && this.GEAR[pe.armor] && owned.includes(pe.armor)) ? pe.armor : (hid === 'sozan' ? 'a_traveler_coat' : null),
    accessory: (pe.accessory && this.GEAR[pe.accessory] && owned.includes(pe.accessory)) ? pe.accessory : (hid === 'sozan' ? 'ac_surveyor_charm' : null)
  };
  ```
  * When `rpg.equipItem(ws, 'sozan', 'weapon', null)` unequipped Sozan's weapon (either via the Workbench "Preview Unequip" -> `__NONE__`, via transferring Sozan's starter gear to a companion, or in the Stage 5 test), `ws.rpg.equipped.sozan.weapon` was set to `null`.
  * Immediately afterward, `rpg.computeBonuses(ws, 'sozan')` called `this.ensureState(ws, null, ws.chapter || 2)`.
  * Because `pe.weapon` was `null` (falsy), `ensureState()` **silently re-equipped `'w_surveyor_blade'` (`atk: +3`)** onto Sozan! (And likewise snapped `armor` back to `'a_traveler_coat'` `+8 HP / +1 Def` and `accessory` back to `'ac_surveyor_charm'` `+4 Safe / +1 Poise`.)
  * As a result, `unarmedBonuses.atk` was `3` instead of `0`, making `b.atk - unarmedBonuses.atk` equal to `w.atk - 3` instead of `w.atk` for all 10 weapons (and also breaking armour & accessory delta checks and duplicating starter gear when transferred to companions!).
* **Classification:** **Genuine Game Defect in `AM_KERNEL.rpg.ensureState()`**.
* **Fix applied:**
  1. **Game (`index.html` — `AM_KERNEL.rpg.ensureState()`):** Added `resolveSlot(sl, defId)` so an explicit `null` (`pe[sl] === null`) stays `null`, while uninitialized Sozan state (`!hasPrevEq`) still receives starter defaults (`w_surveyor_blade`, `a_traveler_coat`, `ac_surveyor_charm`).
  2. **Test (`tests/gameplay/ashen-meridian-stage5.spec.js`):** Added full per-weapon, per-armour, and per-accessory diagnostic records (`weaponId`, `declaredAtk`, `equipOk`, `actualEquippedId`, `computedAtk`, `unarmedBaselineAtk`, `actualAtkDiff`, `expectedAtkDiff`, `passed`, plus `failedWeapons`, `failedArmor`, `failedAccessories`, and `unequipStaysNull`) and verified all stat deltas (`atk`, `hp`, `def`, `safe`, `poise`) across all 26 gear items, all 10 boss drops, and `+0 Stats` cosmetics (`meridian_cape`, `royal_navy_5f`).

---

## 4. Modified vs. Unchanged Files

### Modified Files
1. **`index.html`** — Minimal targeted fixes only:
   * Enabled `pointer-events: auto` for `#combat-hud .enemy-card:not(.dead)` and `#combat-hud .unit-card` in `ch2`, `ch3`, `ch4`, `ch5`, `ch6`, `basin`.
   * Closed `#dialogue-box` (`classList.remove('show')`, `this.dlg = null`) inside `startCombat()` in `ch2`, `ch3`, `ch4`, `ch5`, `ch6`, `basin`.
   * Adjusted portrait `qaCss` `#turn-ribbon` (`top: 8px`) and `#enemy-cluster` (`top: 104px`) to eliminate portrait overlap.
   * Fixed `AM_KERNEL.rpg.ensureState()` to preserve explicit `null` unequipped slots for Sozan instead of snapping them back to starter gear.
2. **`tests/gameplay/ashen-meridian-stage5.spec.js`** — Imported and used `dismissDialogue()` before controlled combat; added full per-item diagnostic reporting (`failedWeapons`, `failedArmor`, `failedAccessories`, `unequipStaysNull`) and full stat-delta checks across all 26 items.
3. **`QA_REPAIR_REPORT.md`** — Updated with Run #8 verified root causes and exact changes.

### Unchanged Files (Preserved Intact)
* `package.json`
* `playwright.config.js`
* `.github/workflows/qa.yml`
* `README.md`
* `tests/helpers.js`
* `tests/smoke.spec.js`
* `tests/accessibility/ashen-meridian-a11y.spec.js`
* `tests/gameplay/ashen-meridian-stage2.spec.js`
* `tests/gameplay/ashen-meridian-stage3.spec.js`
* `tests/gameplay/ashen-meridian-stage4.spec.js`

---

## 5. Validation & Test Execution Results

### Static Checks (Executed in Sandbox — PASSED)
* Verified all 7 chapter HTML payloads parse cleanly out of `const CHAPTERS = {...}` JSON with zero unescaped `</script>` tags and matched `<script>`/`</script>` counts.
* Verified `#combat-hud .enemy-card:not(.dead), #combat-hud .unit-card { pointer-events: auto; }` is present in all 6 combat chapters (`ch2`, `ch3`, `ch4`, `ch5`, `ch6`, `basin`) **inside the final packaged ZIP**.
* Verified `startCombat()` closes `#dialogue-box` in all 6 combat chapters **inside the final packaged ZIP**.
* Verified Hub `qaCss` portrait `#turn-ribbon` (`8px`) and `#enemy-cluster` (`104px`) **inside the final packaged ZIP**.
* Verified `AM_KERNEL.rpg.ensureState()` preserves `pe[sl] === null` **inside the final packaged ZIP** and mathematically confirmed all 10 weapons, 8 armours, and 8 accessories produce exact `actualDiff === declaredStat` deltas.

### Playwright Browser Execution Results (Sandbox Lacks Node/Playwright)
* **Passed:** `0` (in sandbox)
* **Failed:** `0` (in sandbox)
* **NOT EXECUTED (requires GitHub Actions run):**
  * `tests/smoke.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/accessibility/ashen-meridian-a11y.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage2.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage3.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage4.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage5.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**

---

## 6. Remaining Known Issues & Status

1. **GitHub Actions Verification Pending:** Upload the 3 changed files from `ashen-meridian-stage5-repair.zip` (`index.html`, `tests/gameplay/ashen-meridian-stage5.spec.js`, and `QA_REPAIR_REPORT.md`) to your repository and rerun **Ashen Meridian QA Suite** to confirm all 21 gameplay tests + smoke + accessibility pass across all 3 projects.
2. **Status:** **PARTIALLY STABILISED — Awaiting GitHub Actions Playwright Verification.**
