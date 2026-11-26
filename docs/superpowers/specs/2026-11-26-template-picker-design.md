# Template picker for floating notes — design

Date: 2026-11-26
Covers GitHub issues #4 (multiple templates) and #3 (button → choose template → open note).

## Intent

Every floating note opens with the same structure (heading, date, divider). When the
user just wants to capture ideas they first have to delete it, which is friction at
the moment speed matters most. Different moments (a meeting, a quick to-do, a stream
of thoughts) want different starting shapes. This feature lets the user pick what
kind of note they are opening, and the floating window opens in that shape.

This is the first of two tracks ("more for existing users", then "more people finding
it" via listing, README and visuals). Only the first track is in scope here.

## Goals

- Templates are ordinary notes in a vault folder the user chooses in settings
  ("Templates folder"). Each Markdown file directly in that folder is one template;
  its file name (without `.md`) is the template name.
- Two templates are always available and built in:
  - **Default**: the existing "Default note content" setting, unchanged.
  - **Blank**: an empty note.
- Picking a template: the ribbon button and the "Open new note" command open a fuzzy
  search list (Obsidian's standard suggest popup) with Default, Blank and the folder's
  templates. Enter / click opens the floating window with that template, cursor placed
  at the end as today.
- The last-used template is listed first, so the usual case is click, Enter.
- One command per template, e.g. "New Meeting note", including Default and Blank, so
  users can bind a hotkey to a specific template and skip the list.
- Note naming: notes still go to the single "Notes folder". The file name puts the
  template name in front of the date part, e.g. `Meeting - 2026-11-26 14h30`.
  Default and Blank keep today's name (the "New note title format" setting) unchanged.
- Placeholders filled in when a note is created from any template (Default included):
  `{{date}}`, `{{time}}`, `{{title}}`, matching Obsidian's core Templates plugin.
  `{{date}}` keeps today's behaviour in Default (`YYYY-MM-DD HH:mm`) for backward
  compatibility.

## Non-goals

- Per-template folders or title formats (was Option B; can be added later via
  template frontmatter without breaking this design).
- Running Templater code (`<% … %>`); it is inserted as plain text.
- Changing "Open today's quick note": it keeps using Default and today's file name.
- Subfolders inside the template folder.
- Store listing / README / screenshots (second track).

## Anti-goals

- Existing users who never set a template folder must see **no change**: the ribbon
  button and "Open new note" open a Default note directly, with no list in between.
  (Accepted trade-off: for them, Blank is reachable only via its own command.)
- Opening a note must not get slower or need more steps than today for the common case.
- Existing settings and saved data must keep working; no migration that rewrites
  user content.

## Constraints

- Desktop only, single `main.ts`, current `minAppVersion` 1.4.0 stays.
- `Plugin.removeCommand` only exists from Obsidian 1.7.2, and `Vault.getFolderByPath`
  from 1.5.7. Use `getAbstractFileByPath` + `instanceof TFolder`, and call
  `removeCommand` only when it exists.
- Settings are validated on load (persisted JSON is untrusted); new fields follow the
  same pattern, and the settings-search test (`getSettingDefinitions` keys must equal
  the settings keys) has to keep passing — "last used template" is internal state, so
  store it outside `settings` or exempt it explicitly.
- Release process in README (version bump in three files, lint, test, build, tag).

## Approaches considered

- **A. Obsidian's own building blocks (chosen).** `FuzzySuggestModal` for the list,
  read template files from the vault, own placeholder replacement. No dependency on
  other plugins; everything decided above is fully under our control. Limit: Templater
  syntax is not executed.
- **B. A + render through Templater when installed.** Richer for power users, but ties
  the plugin to another plugin's internals and doubles testing. Can be layered on A later.
- **C. Open a blank floating note, then trigger core "Insert template".** Almost no
  code, but the note is created before the choice, so no template name in the title,
  no last-used ordering, and it requires the core Templates plugin. Dropped.

## Decided behaviour details

- List order: last used first, then Default, Blank, then folder templates
  alphabetically (no duplicates). If the last used template no longer exists,
  ignore it.
- Name clash: a folder template called "Default" or "Blank" is shown alongside the
  built-ins, labelled so they're distinguishable (builder's call on the label).
- Template folder set but empty or missing: still show the list with Default and
  Blank; if the folder path doesn't exist, show a short notice once in settings or on
  open (builder's call where).
- Per-template commands are refreshed when files are added, renamed or deleted in the
  template folder and when the folder setting changes. On Obsidian < 1.7.2 stale
  commands can't be removed; running a command whose template is gone shows a notice
  and falls back to the list (or Default when no folder is set).
- File name for folder templates: `<Template name> - <date part>` where the date part
  is today's date-time in the format `YYYY-MM-DD HH[h]mm`. Existing duplicate-suffix
  logic (`(2)`, `(3)`…) applies.

## Calls made after review (designer's calls, not discussed with the owner)

- **Placeholders:** support `{{date}}`, `{{time}}`, `{{title}}` and the format forms
  `{{date:FORMAT}}` / `{{time:FORMAT}}` (Moment formats), replacing every occurrence.
  In folder templates and Blank, `{{date}}` = `YYYY-MM-DD` and `{{time}}` = `HH:mm`
  (core Templates defaults); the core plugin's own format settings are **not** read.
  Default keeps `{{date}}` = `YYYY-MM-DD HH:mm`; "Open today's quick note" keeps
  `{{date}}` = `YYYY-MM-DD`. Both get replace-all and the new placeholders (harmless:
  the shipped Default text contains `{{date}}` once). `{{title}}` = the new note's file
  name without `.md`.
- **Last used:** any note opened from a template counts — via the list or a
  template's own command. Saved in the shared note-opening path.
- **Templates folder equal to Notes folder:** settings shows a warning under the
  field, and the plugin treats the templates folder as unset while they're equal
  (no list, no folder-template commands), so new notes never become templates.
- **Settings placement:** "Templates folder" goes in the existing "Note preferences"
  group (the settings test expects exactly the two current groups).

## Left to the builder

- Command ids (must be stable per template, e.g. derived from the file name) and
  exact command names.
- Settings UI wording for "Templates folder" (with a folder suggestion if cheap).
- Where last-used is persisted (plugin data file is fine).
- Test coverage: list shown/not shown depending on folder setting, last-used ordering,
  placeholder replacement, file naming, Blank produces an empty file, command refresh.
- Folding the README/settings description updates for this feature into the same change.
