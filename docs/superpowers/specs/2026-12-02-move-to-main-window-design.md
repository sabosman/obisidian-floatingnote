# Move a floating note back to the main window — design

Date: 2026-12-02
Follows: `2026-11-28-float-existing-note-design.md` (#5). Short design, approved by the owner.

## Intent

#5 lets a tab float. Obsidian has "Move to new window" but no way back except dragging the tab
into the main window (checked in the Obsidian 1.15.1 bundle). The #5 README wrongly pointed to an
Obsidian "Move to main window". This adds that action.

## Goals

- **Command** "Move floating note to main window" (hotkey-able), only while the active tab is in a
  separate window.
- **Right-click a tab in a separate window** → "Move to main window".
- The note opens as a new tab in the main window next to the most recent main-window tab and
  becomes active, with the same view state (mode) and cursor/scroll (ephemeral state). The tab
  leaves the separate window; if it was the only tab, Obsidian closes that window.
- The main window comes forward (best effort).
- Works in every separate Obsidian window, not only ones this plugin opened.
- README: replace the wrong sentence with this action.

## Approaches

Obsidian has no public "move leaf to main window". **Chosen:** reopen the same view state in a new
main-window tab, then detach the floating tab. Alternatives (internal drag/drop API, re-parenting
the leaf) rely on private API and could break between versions.

## Anti-goals

- Never lose the note: the floating tab is only detached after the main-window tab has the view.
  If opening fails, show `Could not move this note to the main window.` and keep the floating tab.
- No change to floating (#5), new notes, templates, menu or links.
- No item or command for tabs already in the main window or in a sidebar.

## Designer's calls

- "Separate window" = the leaf's root is none of `rootSplit`, `leftSplit`, `rightSplit`, and it
  shows a file (`FileView` with a file).
- Placement: `createLeafInParent(mostRecentMainLeaf.parent, itsIndex + 1)`; with no main-window
  leaf, `createLeafInParent(rootSplit, 0)`.
- Main window forward: `revealLeaf(newLeaf)` plus `window.focus()` of the plugin's (main) window.
