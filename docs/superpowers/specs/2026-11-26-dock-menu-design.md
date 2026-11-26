# Dock / taskbar menu and floating-note link — design

Date: 2026-11-26
Builds on: `2026-11-26-template-picker-design.md` (templates folder, Default/Blank, per-template commands).

## Intent

The plugin's promise is "take notes without switching back to Obsidian". Today you
still have to reach the Obsidian window to click the ribbon or run a command.
Obsidian is usually running in the background for this user, so the app icon is
always in reach: right-clicking it in the macOS Dock or the Windows taskbar should
offer "New Meeting note" and friends, opening the floating window directly.

The same mechanism needs a link (`obsidian://…`) on Windows; we make that link a
documented feature so Shortcuts, Raycast, Alfred, Stream Deck or a global-hotkey
tool can open floating notes too.

## Goals

- **Menu entries** on the app icon's right-click menu (macOS Dock menu, Windows
  taskbar jump-list "Tasks"):
  - Possible entries: Default, Blank, each folder template, Today's quick note.
  - Labels: `New Default note`, `New Blank note`, `New <label> note` (same label as
    the template list, so a clash reads `New Blank (template) note`),
    `Today's quick note`.
  - Fixed order: Default, Blank, folder templates A–Z, Today's quick note.
  - Choosing an entry opens the note in the floating window without bringing the
    main Obsidian window forward; it counts as "last used" like any other open.
- **Settings**: a new section "Dock and taskbar menu" with one toggle per possible
  entry.
  - Defaults: Default and Blank on; Today's quick note off.
  - A folder template is **off until switched on** — newly added templates never
    appear in the menu by themselves.
  - If a switched-on template is deleted, its entry disappears from the menu; if a
    template with the same name comes back, it is on again (choices are kept by
    template name).
  - Changes apply to the menu immediately.
- **Link** (documented in README):
  - `obsidian://floating-quick-note?template=Meeting` — new note from that template.
  - `template=default` / `template=blank` — the built-ins (case-insensitive; the
    built-in wins over a folder template with the same name, which stays reachable
    through its own menu entry and command).
  - `obsidian://floating-quick-note?today` — today's quick note.
  - No parameter — same as the ribbon button (Default, or the template list when a
    folder is set; the list does bring Obsidian forward).
  - Optional `vault=<name>`, which Obsidian itself uses to pick the vault. The
    menu's own links always include the current vault.
  - Unknown template → notice `Template "<name>" not found.`, nothing opens.
  - The link works whether or not the template is switched on for the menu.
- Entries are removed from the menu when the plugin is disabled or unloaded.

## Non-goals

- Linux (no equivalent menu).
- Showing the menu while Obsidian is closed on macOS (impossible: Dock menu items
  only exist while the app runs). On Windows the entries persist and clicking one
  starts Obsidian first — accepted, not optimised.
- A "Choose a template…" menu entry (would bring the main window forward).
- A menu-bar / tray icon.
- Merging entries from several open vaults; the vault whose plugin set the menu last
  owns it.

## Anti-goals

- Never replace or remove anything Obsidian or the OS puts in that menu (Obsidian
  currently adds nothing; keep it that way by only managing our own entries).
- A menu entry must never open a template the user didn't switch on, or a template
  from a previous templates folder.
- Turning the plugin off must leave no plugin entries behind (on Windows, clear the
  jump-list tasks on unload).
- No change to what the ribbon, commands or template list do today.

## Constraints

- Uses Electron main-process APIs through the same `electron.remote` /
  `@electron/remote` access the plugin already uses for always-on-top:
  `app.dock.setMenu(Menu)` on macOS, `app.setUserTasks(tasks)` on Windows. If the
  API isn't reachable, the feature quietly does nothing (log once, no notice spam).
- Windows tasks start `process.execPath` with the link as argument; Obsidian routes
  `obsidian://` links to the plugin via `registerObsidianProtocolHandler`
  ("floating-quick-note"). Clicking from a running Obsidian must not open a second
  instance (Obsidian's own single-instance handling covers this).
- `minAppVersion` stays 1.4.0.
- Settings: menu choices are not a fixed-key control, so like `lastTemplate` they're
  stored next to `settings` (key `menuItems`: list of entry keys) and validated on
  load. The existing settings-search test must keep passing.
- Only the Mac side can be verified on the owner's machine; Windows needs a manual
  check by a Windows user before release.

## Approaches considered

- **A. Dock/taskbar menu only**, link kept internal for Windows.
- **B. A + documented link (chosen).** Windows needs the link handler anyway; making
  it public costs README text and tests, and lets automation tools open floating
  notes — some without touching the Dock at all.
- **C. Menu-bar / tray icon.** Always one click away, but adds a second icon and
  isn't what was asked. Dropped.

## Decided by the owner after review

- **Main window coming forward is best effort.** No workarounds to hide or re-order
  the main Obsidian window after a Dock/taskbar/link open. If macOS or Windows brings
  it forward, that's accepted; the README states the limit after the owner's manual
  test on Mac.

## Calls made after review (designer's calls)

- **Settings on Obsidian 1.13+.** Checked in the installed Obsidian 1.15: when
  `getSettingDefinitions()` returns anything, Obsidian renders only those definitions
  and never calls `display()`. So the menu toggles must be a third definitions group,
  "Dock and taskbar menu", with one `toggle` per entry; the tab overrides
  `getControlValue` / `setControlValue` for keys like `menu:default`, `menu:file:Meeting`
  to read and write `menuItems`, and calls `update()` (when it exists) after templates
  change so the list of toggles stays current. `display()` gets the same toggles for
  Obsidian < 1.13. The settings-search test is updated to expect three groups and to
  allow `menu:` keys; every other key must still be in `settings`.
- **Same root cause, fixed here too:** the "templates folder equals notes folder"
  warning from the template-picker work is only in `display()`, so on 1.13+ it never
  shows. The definitions description is computed when definitions are built and the
  tab calls `update()` when either folder setting changes.
- **Windows entries on quit:** entries are cleared on every plugin unload, including a
  normal quit, and set again on load. So on Windows, like on Mac, entries exist only
  while Obsidian runs. Errs on the side of the anti-goal (no leftovers after disabling);
  cost: no "start Obsidian from the taskbar" path, which was accepted, not a goal.
- **Choices are kept by template name** across any change of the templates folder
  setting. The anti-goal "never a template from a previous folder" means the menu is
  rebuilt from the current folder whenever it changes, so no entry keeps an old path.
  A same-named template in a new folder counts as the same template.

## Left to the builder

- Entry keys for `menuItems` (e.g. `default`, `blank`, `today`, `file:<name>`), as
  long as choices survive a templates-folder rename.
- How the menu is rebuilt (on load after layout-ready, on template changes, on
  settings changes) — reuse the per-template command refresh.
- Settings layout of the toggles; showing a hint that the menu is Mac/Windows only.
- Whether the macOS Dock click calls the plugin directly or goes through the link
  (direct is simpler and avoids a round-trip).
- README section for the menu and the link, with a Shortcuts/Raycast example.
