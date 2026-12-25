# Ashen Meridian — Complete 2.5D Dark-Fantasy RPG

Self-contained HTML5/Three.js 2.5D dark-fantasy RPG (`index.html`) with a stabilised Playwright + axe-core QA suite runnable directly on GitHub Actions from an Android phone.

## Quick Repository Upload (Android Chrome — No PC Needed)

1. Extract `ashen-meridian-stabilised.zip`.
2. Upload **`index.html`**, **`package.json`**, **`playwright.config.js`**, **`README.md`**, and **`QA_REPAIR_REPORT.md`** to your repository root.
3. Upload `.github/workflows/qa.yml` and the `tests/` folder (`tests/helpers.js`, `tests/smoke.spec.js`, `tests/accessibility/ashen-meridian-a11y.spec.js`, and `tests/gameplay/ashen-meridian-stage2.spec.js` through `stage5.spec.js`).
4. Open the **Actions** tab -> **Ashen Meridian QA Suite** -> run workflow across Desktop Chromium, Android Portrait (`412x915`), and Android Landscape (`844x390`).

## Note on `package-lock.json`

This stabilisation bundle was produced in an offline sandbox without Node/npm, so a fabricated `package-lock.json` was intentionally omitted (fake lockfiles break `npm ci` integrity checks). `.github/workflows/qa.yml` automatically uses `npm ci` once a genuine `package-lock.json` is committed, and falls back safely to `npm install --no-audit --no-fund` until then.

## QA Suite Overview

* **Smoke (`tests/smoke.spec.js`):** Master Hub load, scene tabs, 7-chapter Atlas, corrupted JSON guard, Chapter 1 launch.
* **Accessibility (`tests/accessibility/ashen-meridian-a11y.spec.js`):** WCAG 2.2 AA + best-practice axe-core scan, pinch-zoom viewport verification, semantic landmarks, horizontal overflow check.
* **Stage 2 (`tests/gameplay/ashen-meridian-stage2.spec.js`):** Chapter 1 exploration, real WASD (`d`) movement on desktop, real `#joy-zone` joystick drag on Android, eastward facing & displacement verification, and Structural Sight (`Q` / `#touch-sight`).
* **Stage 3 (`tests/gameplay/ashen-meridian-stage3.spec.js`):** Field Ledger UI + full Manual Slot 1 save -> `localStorage` verification -> page reload -> Master Hub Resume (`data-ld="slot1"`) -> state match & in-chapter Load button check.
* **Stage 4 (`tests/gameplay/ashen-meridian-stage4.spec.js`):** Physical NPC proximity prompt, ACT dialogue, dialogue choices, Bramhollow Square quest progression & duplicate item/document protection.
* **Stage 5 (`tests/gameplay/ashen-meridian-stage5.spec.js`):** Chapter 2 real combat (Light Strike, Heavy Break, Deflect/Evade, Brace, enemy intent, real `.enemy-card` clicks without `force: true`, turn/round progression, `encId`/`encounterId` parity) + full 26-item equipment, 10 boss-drop, and `+0 Stats` cosmetic verification via `AM_KERNEL.rpg.computeBonuses()`.
