# Window Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users flip a floating window between solid and see-through, and toggle always-on-top, from the window itself.

**Architecture:** `electronWindowOf(leaf)` reads the BrowserWindow Obsidian stores on each window (`containerEl.win.electronWindow`). Two toggle methods act on it; two commands call them for the active tab; an eye button is kept on every file tab in a separate window by re-syncing on `layout-change`.

**Tech Stack:** TypeScript, Obsidian API (≥ 1.4.0), Electron via Obsidian, Jest + ts-jest with mocks in `__mocks__/`.

**Spec:** `docs/superpowers/specs/2026-12-02-window-controls-design.md`

## Global Constraints

- Labels: commands `Toggle see-through` (id `toggle-see-through`) and `Toggle always on top` (id `toggle-always-on-top`); button label `Toggle see-through`, icon `eye`; setting `See-through level (%)`, slider 30–90 step 5, default 50, desc `How see-through a floating window gets when you switch see-through on.`
- See-through = `getOpacity() < 1`. Toggle: see-through → `setOpacity(1)`; solid → `setOpacity(seeThroughLevel / 100)`. Always on top: `setAlwaysOnTop(!isAlwaysOnTop(), "floating")`.
- Missing `electronWindow` (or its methods) → do nothing, no error.
- Settings: stored with the other settings, clamped 30–90 on load like `opacity`; in both `getSettingDefinitions` ("Window" group, after "Window opacity (%)") and `display()`; the settings-search test stays green.
- `minAppVersion` 1.4.0; full suite green.

## Review Focus

1. A button on a note that moves back to the main window → removed on the next `layout-change`.
2. Plugin turned off → every added button removed.
3. A second `layout-change` → no duplicate button on the same view.
4. Window opened at 80% opacity → first toggle makes it solid (100%).
5. Saved `seeThroughLevel` of 10, 120 or a string → clamped to 30/90 or default 50.

---

### Task 1: Toggles, commands and the setting

**Files:** Modify `main.ts` (settings type/defaults/load/definitions/display; new methods near `canUnfloat`; two commands in `onload`), `__mocks__/obsidian.ts` (`MarkdownView.containerEl.win`); Test `tests/plugin.test.ts` (`describe("window controls")`).

**Interfaces — Produces:**
- `interface ControlledWindow { getOpacity?(): number; setOpacity?(o: number): void; isAlwaysOnTop?(): boolean; setAlwaysOnTop?(flag: boolean, level?: string): void }`
- `electronWindowOf(leaf: WorkspaceLeaf): ControlledWindow | null` (private)
- `toggleSeeThrough(leaf: WorkspaceLeaf): void`, `toggleAlwaysOnTop(leaf: WorkspaceLeaf): void` (public)
- Setting key `seeThroughLevel: number`.

- [ ] Step 1: failing tests — solid window → `setOpacity(0.5)`; window at 0.8 → `setOpacity(1)` (RF 4); level 70 → `setOpacity(0.7)`; always-on-top flips both ways with `"floating"`; no `electronWindow` → nothing thrown; commands present with names above, checkCallback true only for a `canUnfloat` active tab and calls the toggle; load clamps `seeThroughLevel` (RF 5); definitions include `seeThroughLevel` slider 30–90 step 5.
- [ ] Step 2: `npx jest -t "window controls"` → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: `npx jest` → all pass.
- [ ] Step 5: commit `feat: toggle see-through and always on top for a floating window`.

### Task 2: Eye button and README

**Files:** Modify `main.ts` (`syncWindowButtons()`, `registerEvent(workspace.on("layout-change", …))`, `onLayoutReady` sync, `onunload` cleanup), `__mocks__/obsidian.ts` (`workspace.iterateAllLeaves`; view `addAction` returning an element with `remove`), `README.md` (Commands table + a "See-through in a meeting" note + Settings bullet); Test `tests/plugin.test.ts`.

**Interfaces — Consumes:** `canUnfloat`, `toggleSeeThrough` (Task 1). **Produces:** `syncWindowButtons(): void` (public) — for every leaf from `iterateAllLeaves`: `canUnfloat(leaf)` and no button for its view → `view.addAction("eye", "Toggle see-through", () => this.toggleSeeThrough(leaf))`; a tracked view no longer `canUnfloat` or gone → `button.remove()`. Track with `Map<View, HTMLElement>`.

- [ ] Step 1: failing tests — floating tab gets one button, main/sidebar tab none; clicking calls `toggleSeeThrough`; second sync no duplicate (RF 3); tab moved to main → button removed (RF 1); `onunload` removes all (RF 2); `layout-change` handler registered and calls sync.
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement; README updates.
- [ ] Step 4: `npx jest`, `npx tsc -noEmit -skipLibCheck`, `npx eslint main.ts tests __mocks__`, `npm run build` → clean.
- [ ] Step 5: commit `feat: see-through button on floating notes`.
