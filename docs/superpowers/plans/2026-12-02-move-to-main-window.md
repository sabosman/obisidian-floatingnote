# Move to Main Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move a tab from a separate (floating) window back into the main window, from a command or the tab's right-click menu.

**Architecture:** `canUnfloat(leaf)` recognises a file tab in a separate window; `unfloatLeaf(leaf)` opens its view state in a new main-window tab next to the most recent one, then detaches the floating tab. The existing `file-menu` handler picks the float or move-back item per tab.

**Tech Stack:** TypeScript, Obsidian API (≥ 1.4.0), Jest + ts-jest with mocks in `__mocks__/`.

**Spec:** `docs/superpowers/specs/2026-12-02-move-to-main-window-design.md`

## Global Constraints

- Labels: command `Move floating note to main window` (id `unfloat-current-note`); tab menu item `Move to main window`; failure notice `Could not move this note to the main window.`
- Only public API: `getViewState`, `getEphemeralState`, `setViewState(state, eState)`, `getMostRecentLeaf(rootSplit)`, `createLeafInParent`, `revealLeaf`, `detach`.
- The floating tab is detached only after `setViewState` on the new tab resolved.
- `minAppVersion` stays `1.4.0`; full suite stays green.

## Review Focus

1. `setViewState` rejects → notice, floating tab not detached, new empty tab detached.
2. No main-window leaf (`getMostRecentLeaf` returns null) → new tab created in `rootSplit` at index 0.
3. Sidebar tab or main-window tab → no move-back item, command unavailable.
4. A tab in a separate window gets only "Move to main window", never "Open in floating window".
5. A local-graph node menu inside a floating window (leaf shows another file) → no move-back item for the graph tab.

---

### Task 1: `canUnfloat` and `unfloatLeaf`

**Files:** Modify `main.ts` (next to `floatLeaf`), `__mocks__/obsidian.ts` (`workspace.leftSplit`, `rightSplit`, `getMostRecentLeaf`, `createLeafInParent`, `revealLeaf`; leaf `getEphemeralState`, `setViewState`, `detach`, `parent`); Test `tests/plugin.test.ts` (`describe("move to main window")`).

**Interfaces — Produces:**
- `canUnfloat(leaf: WorkspaceLeaf | null | undefined): leaf is WorkspaceLeaf`
- `unfloatLeaf(leaf: WorkspaceLeaf): Promise<boolean>` — false without doing anything when `!canUnfloat(leaf)`.

- [ ] Step 1: failing tests — moves view + ephemeral state into a tab created at `mostRecent.parent`, index after it, then detaches the floating tab, reveals the new one; Review Focus 1, 2, 3 (`canUnfloat` false for root/left/right split and for no file).
- [ ] Step 2: `npx jest -t "move to main window"` → FAIL (not a function).
- [ ] Step 3: implement.
- [ ] Step 4: `npx jest` → all pass.
- [ ] Step 5: commit `feat: move a floating tab back to the main window`.

### Task 2: Command, tab menu item, README

**Files:** Modify `main.ts` (onload command; `file-menu` handler), `README.md`; Test `tests/plugin.test.ts`.

**Interfaces — Consumes:** `canUnfloat`, `unfloatLeaf` (Task 1), existing `canFloat`/`floatLeaf`.

- [ ] Step 1: failing tests — command `unfloat-current-note` checkCallback true only for a separate-window tab and calls `unfloatLeaf`; tab menu in a separate window shows exactly `[Move to main window]` (Review Focus 4); graph-node menu in a floating window shows no move-back item (Review Focus 5).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement; README: replace "Use Obsidian's own "Move to main window" to bring it back." with the command and the tab menu item.
- [ ] Step 4: `npx jest`, `npx tsc -noEmit -skipLibCheck`, `npx eslint main.ts tests __mocks__`, `npm run build` → clean.
- [ ] Step 5: commit `feat: command and tab menu to move a floating note back`.
