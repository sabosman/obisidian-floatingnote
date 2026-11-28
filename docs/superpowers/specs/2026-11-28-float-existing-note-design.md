# Float an existing note — design

Date: 2026-11-28
Issue: #5. Short design (small change), approved by the owner.

## Intent

Only new notes can float today. Users want to pop out a note they already have open
(an agenda, a checklist, a talk script) so it stays on top of their other apps.
Obsidian's own "Open in new window" doesn't float; this adds the floating part.

## Goals

- **Command** "Open current note in floating window" (hotkey-able): moves the tab you're in.
- **Tab right-click** → "Open in floating window": moves that tab.
- **File explorer right-click on a file** → "Open in floating window": if that file is open in a
  tab in the main window, that tab moves; otherwise it opens in a new floating window.
  Folders get no item.
- The floating window gets the same settings as a new floating note: size, transparency,
  always-on-top, centered on the screen the mouse is on.

## Approaches

- **A. Float a copy:** the tab stays, a second view floats. Safe, but leaves two copies open.
- **B. Move the tab out (chosen by the owner):** like dragging a tab into its own window. The
  note leaves the main window; closing the floating window closes it.

## Non-goals

- Moving a floating note back into the main window (Obsidian's drag and "Move to main window"
  already do this).

## Anti-goals

- No change to how new floating notes, templates, the menu or links behave.
- Never move a tab out of a separate window or a sidebar.

## Constraints

- `workspace.moveLeafToPopout(leaf, data)` (public since 0.15.4) moves the tab; `data` takes
  `size`, `x`, `y`. `minAppVersion` stays 1.4.0.
- `file-menu` event gives `(menu, file, source, leaf?)`; `leaf` is set for a tab's menu.

## Designer's calls

- Any tab showing a file can float (notes, PDFs, canvases), not only Markdown.
- The command and menu items only appear for tabs in the main window's main area
  (`leaf.getRoot() === workspace.rootSplit`); tabs already in another window or a sidebar don't get them.
- Moving the last tab out leaves Obsidian's empty tab behind — accepted.
- File explorer, file open in several main-window tabs: the active one moves if it's one of
  them, otherwise the first found.
- If moving fails (e.g. popouts unsupported), show a notice and leave the tab where it is.

## Left to the builder

- Menu item icon; how the "finish floating" step (focus, header colour, window settings) is
  shared between new and moved notes.
