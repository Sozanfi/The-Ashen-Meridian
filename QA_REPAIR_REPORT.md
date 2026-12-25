# Ashen Meridian — QA Failure Investigation & Repair Report

## 1. Environment Transparency Statement

This investigation and repair was performed in a Python-only offline sandbox **without Node.js, npm, Playwright, or Chromium installed**.

* Every game-code and test-code finding below was verified directly against the attached `index.html` and `ashen-meridian-qa-kit.zip` source files.
* **Zero Playwright tests were executed inside this sandbox.** Every browser test is explicitly marked **`NOT EXECUTED`** below until run via GitHub Actions.
* **`package-lock.json` was intentionally NOT fabricated:** generating fake lockfile SHA-512 integrity hashes without `npm` causes `npm ci` to fail immediately in GitHub Actions. `.github/workflows/qa.yml` automatically runs `npm ci` if a genuine `package-lock.json` is committed and safely uses `npm install --no-audit --no-fund` otherwise.

---

## 2. Failure-by-Failure Investigation & Root Cause Analysis

### Failure 1 — Stage 2 & Stage 3 Desktop: `#am-minimap-wrap` Intercepts Click on `#canvas-wrap`
* **Original failure:** Desktop Chromium failed on `fl.locator('#canvas-wrap').click({ position: { x: 120, y: 120 } })` because `#am-minimap-wrap` / `#am-minimap-canvas` intercepted the pointer event.
* **Root cause:** In `AM_KERNEL.world.updateMinimap()` (`index.html`), `#am-minimap-wrap` is fixed at `top: 68px; left: 14px; width: 112px; height: 112px; z-index: 11; pointer-events: auto;` — occupying `[14..126] x [68..180]`. Clicking `{ x: 120, y: 120 }` landed directly inside the minimap's clickable hitbox.
* **Classification:** **Test Defect** (minimap behavior is intentional; no desktop save persistence defect was found).
* **Fix applied:** Added `focusGameViewport()` in `tests/helpers.js` which clicks the center of `#canvas-wrap` (`width * 0.5, height * 0.5`) — unobstructed on Desktop (`640, 360`), Android Portrait, and Android Landscape — and focuses the chapter iframe window.

### Failure 2 — Stage 2 Android Portrait & Landscape: Movement Distance Only `+0.1675` (`-7.0` -> `-6.8325`)
* **Original failure:** Expected `movedState.x > -6.2` (`startState.x + 0.8`), received `-6.8325`.
* **Root cause (verified mathematically from `ch1` `updateExplore(dt)`):**
  * Spawn position is `x = -7.0, z = 2.2`, `camYaw = 0`, `baseSpeed = 3.35`, and frame delta is clamped to `dt = Math.min(this.clock.getDelta(), 0.05)`.
  * Movement direction was **correct** (`+X` east: `3.35 * 0.05 = +0.1675` -> `-7.0 + 0.1675 = -6.8325`).
  * Under SwiftShader software WebGL on Pixel 7 emulation (`DPR > 1`), only **1 animation frame** completed during the fixed `waitForTimeout(800)` hold! Additionally, Android tests were pressing keyboard `d` instead of dragging the actual mobile touch joystick (`#joy-zone`).
* **Classification:** **Test Defect**.
* **Fix applied:** Added `movePlayerEast()` in `tests/helpers.js`:
  * On **Android Portrait & Landscape**, verifies `#touch-controls.active` and drags the real `#joy-zone` joystick right (`cx + 38, cy`) while polling `player.position.x` with `expect.poll(..., { timeout: 20_000 })` until `deltaX > 0.8`, releasing cleanly in `finally`.
  * On **Desktop Chromium**, focuses the center of `#canvas-wrap` and holds real WASD `d` while polling until `deltaX > 0.8`.
  * Also verifies eastward facing (`Math.sin(rotY) > 0.2`) and preserves Structural Sight checks (`Q` on desktop, `#touch-sight` on Android).

### Failure 3 — Stage 5 Combat: `#enemy-cluster .enemy-card` Intercepted by `#canvas-wrap` (All 3 Projects)
* **Original failure:** Clicking `#enemy-cluster .enemy-card` timed out in Desktop Chromium, Android Portrait, and Android Landscape because `#canvas-wrap` intercepted the pointer event.
* **Root cause (verified directly in `index.html` across `ch2`, `ch3`, `ch4`, `ch5`, `ch6`, `basin`):**
  * All 6 combat chapters define:
    ```css
    #combat-hud { position: fixed; inset: 0; pointer-events: none; z-index: 16; display: none; }
    #combat-hud .panel, #combat-hud .btn { pointer-events: auto; }
    ```
  * In `renderCombatHUD()`, enemy target cards are created with `className = "enemy-card ..."` (and party cards with `className = "unit-card ..."`) — **neither class includes `.panel` or `.btn`**, and neither `#enemy-cluster` nor `#party-cluster` re-enables `pointer-events`.
  * As a result, `.enemy-card` and `.unit-card` inherited `pointer-events: none` from `#combat-hud`, causing every tap/click on an enemy card (or ally card for Salves/heals) to pass straight through to `#canvas-wrap` underneath!
  * Additionally, in the Master Hub's injected `qaCss` for portrait phones (`max-width: 768px`), `#enemy-cluster` was placed at `top: 92px`, which could sit slightly behind a wrapped 2-line `#combat-log` under `#turn-ribbon` (`top: 52px`).
* **Classification:** **GENUINE GAME DEFECT (High Severity — affects all 6 combat chapters `ch2`–`basin`)**.
* **Fix applied (minimal targeted CSS fix in `index.html`):**
  * Updated `#combat-hud` pointer-events rule in `ch2`, `ch3`, `ch4`, `ch5`, `ch6`, and `basin` to:
    ```css
    #combat-hud .panel, #combat-hud .btn, #combat-hud .enemy-card:not(.dead), #combat-hud .unit-card { pointer-events: auto; }
    ```
    (Preserves `.enemy-card.dead { pointer-events: none; }` specificity so defeated enemies remain unclickable.)
  * Updated portrait `qaCss` `#enemy-cluster` top offset from `92px` to `114px` to prevent any overlap with `#turn-ribbon` / `#combat-log`.
  * Extended Stage 5 combat test to click `.enemy-card` directly (**without `force: true`**) and verify Light Strike, Heavy Break, Deflect/Evade (`#cmd-parry`), Brace (`#cmd-brace`), enemy intent display, turn/round progression, and `encId`/`encounterId` parity.

### Failure 4 — Stage 5 Equipment & Cosmetics: `TypeError: rpg.getHeroBonuses is not a function`
* **Original failure:** `tests/gameplay/ashen-meridian-stage5.spec.js` called `rpg.getHeroBonuses(ws, 'sozan')`, which threw `TypeError: rpg.getHeroBonuses is not a function`.
* **Root cause:** The actual exported method on `window.AM_KERNEL.rpg` is **`computeBonuses(ws, heroId, overrideSlot, overrideId)`**, paired with **`equipItem(ws, heroId, slot, itemId)`** and `window.AM_KERNEL.cosmetics.setAppearanceMode()` / `equipCosmetic()` / `isOwned()`.
* **Classification:** **Test Defect**.
* **Fix applied:** Rewrote the Stage 5 equipment & cosmetics test to use the genuine public kernel methods (`rpg.computeBonuses`, `rpg.equipItem`, `cos.setAppearanceMode`, `cos.equipCosmetic`, `cos.isOwned`) — without adding any fake methods to the game — and expanded assertions to verify all 10 weapons, all 8 armour pieces, all 8 accessories, all 10 boss drops, real stat deltas, `+0 Stats` cosmetic separation, and free defaults (`meridian_cape`, `royal_navy_5f`).

### Configuration Audit Fixes
* **`playwright.config.js`:** Changed `retries: process.env.CI ? 1 : 0` to `retries: 0` so intermittent defects are surfaced honestly rather than concealed.
* **`.github/workflows/qa.yml`:** Added conditional `npm ci` (when `package-lock.json` is committed) with safe fallback to `npm install --no-audit --no-fund`.
* **Stage 4 (`tests/gameplay/ashen-meridian-stage4.spec.js`):** Preserved **100% unchanged** from the passing baseline.

---

## 3. Files Changed

| File | Type | Summary |
|---|---|---|
| `index.html` | **Modified (Game)** | Fixed `#combat-hud` `pointer-events` for `.enemy-card:not(.dead)` & `.unit-card` across `ch2`–`basin`; adjusted portrait `qaCss` `#enemy-cluster` top offset (`92px` -> `114px`). |
| `package.json` | **Modified (QA)** | Bumped version to `26.1.1`. |
| `playwright.config.js` | **Modified (QA)** | Set `retries: 0` for deterministic failure visibility. |
| `.github/workflows/qa.yml` | **Modified (CI)** | Supports `npm ci` when lockfile exists, falls back to `npm install --no-audit --no-fund`. |
| `tests/helpers.js` | **Modified (QA)** | Added `focusGameViewport()` and `movePlayerEast()` (real `#joy-zone` drag on Android, real center-focused `d` hold on Desktop, frame-rate-safe polling). |
| `tests/gameplay/ashen-meridian-stage2.spec.js` | **Modified (QA)** | Uses `movePlayerEast()`, verifies `+X` east direction & facing, preserves Structural Sight desktop + mobile checks. |
| `tests/gameplay/ashen-meridian-stage3.spec.js` | **Modified (QA)** | Uses `movePlayerEast()` (eliminating desktop minimap click interception); preserves full save/localStorage/reload/Hub Resume/in-chapter Load verification. |
| `tests/gameplay/ashen-meridian-stage4.spec.js` | **Preserved** | Kept byte-for-byte identical to passing baseline. |
| `tests/gameplay/ashen-meridian-stage5.spec.js` | **Modified (QA)** | Added real `.enemy-card` targeting checks (no `force: true`), Brace & Deflect stance assertions, enemy intent & round progression checks; replaced `getHeroBonuses()` with real `computeBonuses()` + `equipItem()` across all 26 items, 10 boss drops & cosmetics. |
| `tests/smoke.spec.js` | **Preserved** | Verified clean against current Hub DOM. |
| `tests/accessibility/ashen-meridian-a11y.spec.js` | **Preserved** | Verified clean against current Hub landmarks & viewport. |
| `README.md` | **Updated** | Documented fresh upload steps and `package-lock.json` note. |
| `QA_REPAIR_REPORT.md` | **Created** | This complete investigation and repair report. |

---

## 4. Test Execution Results

* **Tests executed in this sandbox:** `0` (Node.js, npm, Playwright, and Chromium are unavailable in this environment).
* **Tests passed:** `0` (verified statically only — awaiting GitHub Actions run).
* **Tests failed:** `0`.
* **Tests NOT EXECUTED (must be run in GitHub Actions):**
  * `tests/smoke.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/accessibility/ashen-meridian-a11y.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage2.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage3.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage4.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**
  * `tests/gameplay/ashen-meridian-stage5.spec.js` (Desktop Chromium, Android Portrait, Android Landscape) — **NOT EXECUTED**

---

## 5. Remaining Risks & Unverified Features

1. **GitHub Actions re-run pending:** Live Playwright execution of all 6 specs across all 3 projects has not yet been observed after applying these fixes.
2. **`package-lock.json` not committed yet:** Because npm is unavailable in this sandbox, the first GitHub Actions run will install dependencies via `npm install --no-audit --no-fund`. Generating and committing a real `package-lock.json` later will activate `npm ci` automatically.
3. **Full 10-boss live combat playthrough & Chapters 3–6 / Basin end-to-end runtime:** Stage 5 verifies Chapter 2 real combat and all 10 boss-drop mappings + 26 gear items, while individual live combat execution of all 10 bosses and full Chapters 3–6 / Basin progression remain to be covered in Stage 6 after this baseline is green.
4. **Physical Android device testing:** Playwright Pixel 7 projects emulate viewports and touch pointers but cannot replace testing real multi-touch gestures, pinch-zoom, and GPU memory behavior on physical Android hardware.

---

## 6. Final Verdict

**B. PARTIALLY STABILISED** — Every confirmed failure from the Playwright logs (including the genuine combat HUD `pointer-events` defect across Chapters 2–6 and Basin) has been diagnosed from the source and repaired cleanly, but live GitHub Actions execution of the complete Playwright suite has not yet run to confirm all checks pass.
