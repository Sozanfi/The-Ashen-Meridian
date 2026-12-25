# Ashen Meridian — Milestone 2: Expanded Gameplay QA Report

## Protected Baseline
- **Repository:** `https://github.com/Sozanfi/The-Ashen-Meridian`
- **Reference Branch:** `stable-v26-qa-pass` (`226622743b312aac0e1dbcd43a686a59e01ddae0`)
- **Production Code (`index.html`):** Deliberately untouched (`14,447,236` bytes)
- **Existing QA Suite (21 gameplay tests + Smoke + Accessibility):** Deliberately untouched

## Feature Inventory (Verified Against `index.html`)

### 1. Implemented and Testable
- **Chapter Atlas & Multi-Chapter Boot (`ch1`–`ch6`, `basin`):** All 7 chapters launch cleanly via `#btn-atlas` with `activeLaunch.seq` duplicate-launch protection.
- **Carry-Forward Chapter Transitions:** `ch1` -> `ch2` (`#ch1-next-ch2` / `AM_LAUNCH_CHAPTER`) through `ch6` -> `basin` serialize and carry forward state and Quest Key Items.
- **In-Chapter Zone & Quest Prerequisites:** `ch1` `to_square` (`bridgeDone`), `to_homestead` (`deliveredSage`), `bess` (`spokeMarenSquare`), `ridge_overlook` (`gotPlumbBob && gotSeal`); `ch2` `to_cistern` (`metIsolde`).
- **Inventory, Quartermaster Shop & 8-Category Pack:** Buying gear (`data-m2-buy-gear`) and salves (`data-buy` / `data-m2-buy-salve`, max 5), selling unequipped spare gear (`data-m2-sell`, 50% Silver Marks refund), combat salve consumption (`#cmd-items` -> `#skill-drawer` -> `.unit-card`), and rejection of invalid operations (selling equipped gear, selling/discarding locked Quest Key Items, equipping unowned or wrong-slot gear).
- **Equipment Workbench UI & Stat Calculations:** Slot switching (`data-m2-slot`), item preview (`data-m2-cand`), equipping/replacing/unequipping (`#m2-confirm-equip`, `__NONE__`), stat recalculation via `AM_KERNEL.rpg.computeBonuses()`, `+0`-stat cosmetic separation, and persistence across reload.
- **Boss Encounters & Unique Rewards:** `marenth_boss` (and Chapters 3–6 / Basin bosses) initialize with entrance dialogue, Boss Lock (`#cmd-flee` disabled), `BOSS_DROPS`, and reward deduplication (`ws.rewardedEncounters` + `!ws.rpg.owned.includes(dropId)`).
- **Save/Load & Corruption Recovery:** `MasterStore` (`IndexedDB` + `localStorage`) validates records with `validateSaveRecord()`, handles corrupted JSON safely without crashing, and preserves inventory/document counts across repeated reloads.
- **Dialogue Choices & Mobile Controls:** `AM_KERNEL.story.renderDialogue()` renders `button[data-dlg-choice]`, persists `ws.storyChoices` across reloads, and supports Desktop Chromium, Android Portrait (`412x915`), and Android Landscape (`844x390`).

### 2. Implemented but Incomplete
- **Discard UI:** `AM_KERNEL.rpg.discardItem()` guards locked Quest Key Items (`{ ok: false }`) and returns `{ ok: true }` otherwise, but does not remove non-quest items from `ws.rpg.owned` or expose a Discard button in the Pack UI (gear removal uses Sell; consumable removal uses combat items).
- **Atlas Chapter Locks:** All 7 chapters are intentionally unlocked in the Master Hub Atlas for direct chapter jumping; progression gates apply inside chapters.
- **Out-of-Combat Consumables:** Salves/bandages are consumed in combat (`#cmd-items`); out-of-combat recovery uses Tavern rest.

### 3. Not Implemented
- **Unavailable / Disabled Dialogue Choices:** `AM_KERNEL.story.renderDialogue()` renders all choices in `ln.choices` as enabled buttons; locked/conditional dialogue choices are not implemented.

### 4. Cannot Be Verified Automatically
- **Physical Android Device Behaviour:** Real-device touch latency, WebGL GPU memory pressure, Web Audio playback, and thermal behaviour cannot be replaced by SwiftShader-emulated Pixel 7 viewports.
- **Live Playwright Execution in This Offline Sandbox:** Node.js, npm, Playwright, and Chromium are unavailable in this sandbox (`NOT EXECUTED`).

## New Tests Added (`tests/gameplay/stage6-expanded.spec.js`)
1. `A1` — Chapter entry points (`ch1`, `ch2`, `ch3`, `basin`), single-iframe integrity & zone prerequisites.
2. `A2` — Chapter 1 -> Chapter 2 carry-forward transition, quest-item transfer & save/reload restore.
3. `B` — Quartermaster Brann shop purchase, 8-Category Pack consistency, spare gear sale, invalid-op guards & combat Field Bandage consumption.
4. `C` — Real Workbench UI Weapon/Armour/Accessory equip, replace & unequip, `+0`-stat cosmetic verification & save/reload persistence.
5. `D` — Chapter 2 Marenth boss encounter initialization, Boss Lock check, live combat defeat via real UI, unique relic/doc rewards & reload non-duplication.
6. `E` — Corrupted & schema-invalid save recovery in Master Hub and in-chapter Import + repeated reload non-duplication.
7. `F` — Dialogue choice `[2]` outcome (`+2` Calcification, `doc_tomas_oath`), mobile/desktop ACT interaction, repeat-talk non-duplication & reload persistence.
8. `G` — Responsive layout check across Desktop, Android Portrait & Android Landscape (horizontal overflow, dialogue bounds, modal accessibility & non-overlapping combat HUD).

*(8 tests × 3 browser projects = 24 new automated gameplay checks; total gameplay suite = 45 tests.)*

## Files Modified vs. Left Untouched
- **Added:** `tests/gameplay/stage6-expanded.spec.js`, `QA_MILESTONE2_REPORT.md`
- **Deliberately Untouched:** `index.html`, `package.json`, `playwright.config.js`, `.github/workflows/qa.yml`, `README.md`, `tests/helpers.js`, `tests/smoke.spec.js`, `tests/accessibility/ashen-meridian-a11y.spec.js`, `tests/gameplay/ashen-meridian-stage2.spec.js`, `tests/gameplay/ashen-meridian-stage3.spec.js`, `tests/gameplay/ashen-meridian-stage4.spec.js`, `tests/gameplay/stage5-repaired.spec.js`.

## Test Execution Status
- **Status:** `NOT EXECUTED` (Node.js / Playwright / Chromium not installed in this offline sandbox).
- **Action Required:** Upload `tests/gameplay/stage6-expanded.spec.js` (and optionally `QA_MILESTONE2_REPORT.md`) to your repository and run **Ashen Meridian QA Suite** in GitHub Actions to verify all 45 gameplay tests + Smoke + Accessibility across Desktop Chromium, Android Portrait, and Android Landscape.
