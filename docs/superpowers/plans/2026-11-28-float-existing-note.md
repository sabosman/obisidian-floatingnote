# Float an Existing Note Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users move an open tab, or a file from the file explorer, into a floating window with the plugin's window settings.

**Architecture:** One core method moves a main-window tab with `workspace.moveLeafToPopout(leaf, data)` and then runs the same "finish floating" step new notes use (focus, header colour, window settings after 200 ms). A command, the tab menu and the file-explorer menu call it; the file explorer falls back to the existing `openFileInPopout` when the file isn't open.

**Tech Stack:** TypeScript, Obsidian API (≥ 1.4.0), Jest + ts-jest with hand-written mocks in `__mocks__/`.

**Spec:** `docs/superpowers/specs/2026-11-28-float-existing-note-design.md`

## Global Constraints

- `minAppVersion` stays `1.4.0`; only public API (`moveLeafToPopout` since 0.15.4, `file-menu` since 0.9.12).
- Labels: command `Open current note in floating window` (id `float-current-note`); menu item `Open in floating window`.
- Only tabs whose `leaf.getRoot() === app.workspace.rootSplit` and whose view is a `FileView` with a `file` can float.
- Window data for a moved tab is the same as for a new note: `{ size: { width, height }, ...popoutPosition(width, height) }`.
- No change to new-note, template, menu or link behaviour; the full suite (currently 114 tests) stays green.

## Review Focus

1. The command is run while focus is in a floating window → command unavailable (checkCallback false), nothing moves.
2. A file open in two main-window tabs, chosen from the file explorer → the active tab moves if it is one of them, else the first found.
3. `moveLeafToPopout` throws → notice `Could not open this note in a floating window.`, tab stays, no window settings applied.
4. A Markdown tab in a sidebar → not floatable (no command, no menu item).
5. File explorer on a file only open in a floating window → opens a new floating window (it isn't in the main window).

Each line has its test in Task 1, 2 or 3 below.

---

### Task 1: Core — move a tab into a floating window

**Files:**
- Modify: `main.ts` (`openFileInPopout`, new methods next to it; obsidian import adds `FileView`)
- Modify: `__mocks__/obsidian.ts` (`FileView`, `WorkspaceLeaf.getRoot`, `workspace.rootSplit`, `workspace.moveLeafToPopout`)
- Test: `tests/plugin.test.ts` (new `describe("float an existing note")`)

**Interfaces:**
- Produces:
  - `canFloat(leaf: WorkspaceLeaf | null | undefined): leaf is WorkspaceLeaf` (public) — true when the leaf's root is `rootSplit` and `leaf.view` is a `FileView` with a non-null `file`.
  - `floatLeaf(leaf: WorkspaceLeaf): boolean` (public) — returns false and does nothing if `!canFloat(leaf)`; otherwise moves it, finishes floating, returns true; on a thrown error shows the notice and returns false.
  - `private finishFloating(leaf: WorkspaceLeaf): void` — the existing post-open steps of `openFileInPopout` (setActiveLeaf + focus + cursor at end for Markdown, then the 200 ms timer with `lightenPopoutHeaderBar`, `applyWindowSettings`, refocus). `openFileInPopout` calls it after `openFile`.
- Mock shape: `class FileView { file: TFile | null = null }`; mock `MarkdownView extends FileView`; `WorkspaceLeaf.getRoot = jest.fn(() => app root)` — give the mock `App` a `workspace.rootSplit = {}` object and make new leaves return it by default; `moveLeafToPopout: jest.fn()`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("float an existing note", () => {
    function mainLeaf(plugin: FloatingNotePlugin, path = "Notes/Agenda.md") {
        const leaf = new WorkspaceLeaf();
        leaf.view.file = mkTFile(path);
        leaf.getRoot = jest.fn(() => plugin.app.workspace.rootSplit);
        return leaf;
    }

    it("moves a main-window tab into a floating window with the note settings", async () => {
        // settings 600×700; remote.screen: cursor on workArea { x: 1920, y: 0, width: 2560, height: 1400 }
        expect(plugin.floatLeaf(leaf)).toBe(true);
        expect(workspace.moveLeafToPopout).toHaveBeenCalledWith(leaf, { size: { width: 600, height: 700 }, x: 2900, y: 350 });
        jest.advanceTimersByTime(200); // jest.useFakeTimers() in this describe
        expect(mockWin.setAlwaysOnTop).toHaveBeenCalledWith(true, "floating");
    });
    it("only floats tabs in the main window's main area that show a file", () => {
        // root = some other object (sidebar or popout) → canFloat false, floatLeaf false, no move
        // view.file = null → false
    });
    it("shows a notice and leaves the tab when moving fails", () => {
        // moveLeafToPopout throws → false; Notice.messages contains
        // "Could not open this note in a floating window."; setAlwaysOnTop not called after 200 ms
    });
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `npx jest -t "float an existing note"` — Expected: FAIL (`floatLeaf` is not a function).

- [ ] **Step 3: Implement `canFloat`, `floatLeaf`, `finishFloating`** in `main.ts`; extract `finishFloating` from `openFileInPopout` without changing its behaviour. Extend the local `declare module "obsidian"` `Workspace` type only if `moveLeafToPopout` with `x`/`y` doesn't type-check.

- [ ] **Step 4: Run the full suite** — `npx jest` → all pass (existing popout tests prove the extraction kept behaviour).

- [ ] **Step 5: Commit** — `git commit -m "feat: move an open tab into a floating window"`

### Task 2: Command "Open current note in floating window"

**Files:** Modify `main.ts` (onload), `__mocks__/obsidian.ts` (`workspace.getActiveViewOfType`); Test `tests/plugin.test.ts`.

**Interfaces:**
- Consumes: `canFloat`, `floatLeaf` (Task 1).
- Produces: command `{ id: "float-current-note", name: "Open current note in floating window", checkCallback }` where the leaf is `workspace.getActiveViewOfType(FileView)?.leaf`.

- [ ] **Step 1: Failing tests** — find the command in `addCommand.mock.calls` by id; `checkCallback(true)` is true for a main-window tab and false when the active view's leaf is in a popout (Review Focus 1) or there's no active file view; `checkCallback(false)` calls `floatLeaf` with that leaf.
- [ ] **Step 2: Run** `npx jest -t "float an existing note"` → FAIL (command not registered).
- [ ] **Step 3: Register the command** in `onload` after the existing commands.
- [ ] **Step 4: Run** `npx jest` → all pass.
- [ ] **Step 5: Commit** — `feat: command to float the current note`

### Task 3: Right-click items on tabs and files, plus README

**Files:** Modify `main.ts` (onload: `registerEvent(app.workspace.on("file-menu", …))`, new `floatFile(file: TFile)`), `__mocks__/obsidian.ts` (`workspace.on`, `workspace.iterateRootLeaves`, a `Menu` stub whose `addItem(cb)` passes an item with chainable `setTitle/setIcon/onClick`), `README.md`; Test `tests/plugin.test.ts`.

**Interfaces:**
- Consumes: `canFloat`, `floatLeaf` (Task 1); existing `openFileInPopout(file)`.
- Produces: `floatFile(file: TFile): Promise<void>` (public) — the main-window tab showing `file` (active one first, via `getActiveViewOfType(FileView)?.leaf`, else first from `iterateRootLeaves` that `canFloat` and shows `file`) is moved with `floatLeaf`; if none, `openFileInPopout(file)`.
- Menu handler `(menu, file, source, leaf)`: no item when `file` isn't a `TFile`; with a `leaf` (tab menu) add the item only if `canFloat(leaf)` and its click calls `floatLeaf(leaf)`; without a leaf the click calls `floatFile(file)`. Item: title `Open in floating window`, icon `sticky-note`.

- [ ] **Step 1: Failing tests**
  - tab menu with a floatable leaf → one item titled `Open in floating window`; click → `moveLeafToPopout` with that leaf
  - tab menu with a popout/sidebar leaf → no item (Review Focus 4)
  - folder → no item
  - explorer, file open in two main tabs, second is active → the active one moves (Review Focus 2)
  - explorer, file not open in the main window (only in a popout leaf) → `openPopoutLeaf` + `openFile` with that file (Review Focus 5)
- [ ] **Step 2: Run** `npx jest -t "float an existing note"` → FAIL.
- [ ] **Step 3: Implement** the handler and `floatFile`.
- [ ] **Step 4: Run** `npx jest`, `npm run build`, `npx eslint main.ts tests __mocks__` → all clean.
- [ ] **Step 5: README** — under "How to use it", a short "Float a note you already have" part: the command, right-click a tab or a file → "Open in floating window"; the tab moves out of the main window and closing the floating window closes it.
- [ ] **Step 6: Commit** — `feat: float a note from the tab or file menu`
