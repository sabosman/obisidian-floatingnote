# Controls inside the floating window — design

Date: 2026-12-02
Issue: #6. Short design, approved by the owner.

## Intent

In a meeting the owner wants to make the floating note see-through, to read what's behind it,
and make it solid again to type. Today window settings are applied once when the window opens;
changing them in settings only affects the next window.

## Goals

- **Command "Toggle see-through"** (hotkey-able) and an **eye button** in the note's header row
  (top right, `view.addAction`), shown only on notes in a separate window.
  It flips the window the note is in between solid (100%) and the **See-through level**.
- **New setting "See-through level"**: slider 30–90%, step 5, default 50.
- Windows still open per **Window opacity**; a window below 100% counts as see-through, so the
  first press makes it solid.
- **Command "Toggle always on top"** for the window you're in (no button).
- Changes last for that window only; settings stay the defaults for new windows.
- Works in any separate Obsidian window, including Obsidian's own "Move to new window".

## Approaches

- **A. One switch (chosen):** solid ↔ see-through level. One click or hotkey mid-meeting.
- B. Step up/down 10% per press — exact, but several presses and two hotkeys.
- C. A slider in the window — most control, two actions each time, more on screen.

## Non-goals

- Settings changes still don't reach windows that are already open.
- Linux: Electron has no window opacity there; the switch does nothing.
- No always-on-top button.

## Anti-goals

- Never change a window other than the one the note is in.
- No button on notes in the main window or a sidebar; no leftover buttons after a note moves back
  or the plugin is turned off.
- No change to how notes open, float or move back.

## Constraints

- The window: every Obsidian window's DOM `window` has `electronWindow` (its BrowserWindow, set by
  Obsidian via `remote.getCurrentWindow()`, used by Obsidian's own `WorkspaceContainer.focus`).
  Reach it through `view.containerEl.win.electronWindow`. Not in the public typings: feature-detect,
  and do nothing when it's missing.
- Electron: `getOpacity`/`setOpacity`, `isAlwaysOnTop`/`setAlwaysOnTop(flag, "floating")`.
- `minAppVersion` stays 1.4.0 (`addAction` since 1.1.0).

## Designer's calls

- Commands are available only when the active tab is a file tab in a separate window
  (the existing `canUnfloat` test).
- Button: icon `eye`, label "Toggle see-through". Buttons are added and removed on `layout-change`
  and removed on unload.
- "See-through" means current opacity below 100%.
