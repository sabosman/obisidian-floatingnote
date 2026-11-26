# Template Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users open a floating note from a chosen template (vault folder + built-in Default and Blank), via a fuzzy list or a per-template command.

**Architecture:** Everything stays in `main.ts`, as today. Pure helpers (placeholder rendering, template listing) are exported so they can be unit-tested. A `TemplateChoice` value flows from the list or a command into one shared `openNoteFromTemplate` path, which creates the note, records it as last used, and opens the popout using the existing window code.

**Tech Stack:** TypeScript, Obsidian plugin API (`FuzzySuggestModal`, `Vault`, `normalizePath`), Jest + ts-jest with the hand-written mock in `__mocks__/obsidian.ts`, esbuild.

**Spec:** `docs/superpowers/specs/2026-11-26-template-picker-design.md`

## Global Constraints

- `minAppVersion` stays `1.4.0`. Don't use `Vault.getFolderByPath` (1.5.7); use `getAbstractFileByPath` + `instanceof TFolder`. Call `removeCommand` only when `typeof this.removeCommand === "function"` (added in 1.7.2).
- All code lives in `main.ts`; tests in `tests/plugin.test.ts`; mocks are extended only in `__mocks__/obsidian.ts`.
- With no templates folder set (or one equal to Notes folder), the ribbon and "Open new note" open a Default note directly, exactly as today.
- Default content placeholder `{{date}}` = `YYYY-MM-DD HH:mm`; "Open today's quick note" `{{date}}` = `YYYY-MM-DD`; folder templates and Blank: `{{date}}` = `YYYY-MM-DD`, `{{time}}` = `HH:mm`.
- Folder-template file name: `<Template name> - ` + `YYYY-MM-DD HH[h]mm`. Default and Blank use the `noteTitleFormat` setting.
- Persisted JSON is untrusted: validate every new field on load by type.
- `getSettingDefinitions()` keys must equal `Object.keys(settings)`, and there must be exactly two groups ("Note preferences", "Window"). `lastTemplate` is therefore **not** part of `settings`.
- Every task ends green on: `npm run lint`, `npm test -- --runInBand`, `npm run build`.

## Review Focus

1. Templates folder typed with a trailing or leading slash (`Templates/`, `/Templates`) is treated the same as `Templates` → Task 2 test `normalizes the templates folder path`.
2. Templates folder that doesn't exist (typo, or renamed) → the list still shows Default and Blank and a notice explains it; nothing crashes → Task 2 test `lists only built-ins when the folder is missing` and Task 4 test `shows a notice when the folder is missing`.
3. Folder contains subfolders, non-Markdown files (images, canvases) → only top-level `.md` files become templates → Task 2 test `ignores subfolders and non-markdown files`.
4. Template contains unknown placeholders (`{{foo}}`) or Templater code (`<% … %>`) → left untouched, not stripped → Task 1 test `leaves unknown placeholders and Templater code alone`.
5. A template is deleted or renamed after being used/registered → last-used entry is skipped; running its stale command shows a notice and falls back → Task 2 test `ignores a last-used template that no longer exists`, Task 5 test `stale command shows a notice and falls back`.

---

### Task 1: Placeholder rendering

**Files:**
- Modify: `main.ts` (new exported function near the top; `createNewQuickNote`, `getOrCreateTodaysQuickNote`)
- Test: `tests/plugin.test.ts` (new `describe("renderTemplate")`)

**Interfaces:**
- Produces:
  ```ts
  export interface RenderContext {
    title: string;                       // file name without .md
    dateFormat: string;                  // used for bare {{date}}
    timeFormat: string;                  // used for bare {{time}}
    format: (pattern: string) => string; // formats "now", e.g. p => currentMoment().format(p)
  }
  export function renderTemplate(content: string, ctx: RenderContext): string;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
const fixedFormat = (p: string) => moment("2026-11-26T14:30:00").format(p);
const ctx = { title: "Meeting - 2026-11-26 14h30", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm", format: fixedFormat };

it("replaces every occurrence of date, time and title", () => {
  expect(renderTemplate("{{date}} {{date}} {{time}} {{title}}", ctx))
    .toBe("2026-11-26 2026-11-26 14:30 Meeting - 2026-11-26 14h30");
});
it("supports custom formats", () => {
  expect(renderTemplate("{{date:dddd}} {{time:HH[h]}}", ctx)).toBe("Thursday 14h");
});
it("leaves unknown placeholders and Templater code alone", () => {
  expect(renderTemplate("{{foo}} <% tp.date.now() %>", ctx)).toBe("{{foo}} <% tp.date.now() %>");
});
it("tolerates spaces inside braces", () => {
  expect(renderTemplate("{{ date }}", ctx)).toBe("2026-11-26");
});
```
Also update the existing `createNewQuickNote` test: with `defaultNoteContent = "{{date}}|{{date}}|{{title}}"`, the content passed to `vault.create` has no `{{` left and the `{{title}}` part equals the created file's name without `.md`.

- [ ] **Step 2: Run** `npm test -- --runInBand -t renderTemplate` — Expected: FAIL (`renderTemplate` not exported).

- [ ] **Step 3: Implement `renderTemplate`** with one regex: `/\{\{\s*(date|time|title)(?::([^}]*))?\s*\}\}/g`. `title` ignores any format. Then use it in `createNewQuickNote` (dateFormat `YYYY-MM-DD HH:mm`, title = the candidate's file name, so render inside the suffix loop) and `getOrCreateTodaysQuickNote` (dateFormat `YYYY-MM-DD`). Both use timeFormat `HH:mm`.

- [ ] **Step 4: Run** `npm test -- --runInBand` — Expected: all PASS.

- [ ] **Step 5: Commit** — `git commit -am "feat: render date, time and title placeholders in templates"`

---

### Task 2: Templates folder setting and template listing

**Files:**
- Modify: `main.ts` (settings interface/defaults/loading/saving, settings UI both paths, new methods)
- Modify: `__mocks__/obsidian.ts` (add `TFolder` with `path` and `children`, `normalizePath`, a `vault.read` mock, `Setting` needs nothing new)
- Test: `tests/plugin.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type TemplateChoice =
    | { kind: "default" }
    | { kind: "blank" }
    | { kind: "file"; path: string; name: string }; // name = basename without .md
  export function templateId(choice: TemplateChoice): string;   // "default" | "blank" | "file:<path>"
  export function templateLabel(choice: TemplateChoice, all: TemplateChoice[]): string;
  // FloatingNotePlugin:
  settings.templatesFolder: string;               // default ""
  lastTemplate: string | null;                    // a templateId; persisted next to settings
  getActiveTemplatesFolder(): string | null;      // normalized; null if empty or equal to noteFolder
  listTemplates(): TemplateChoice[];
  ```

- [ ] **Step 1: Write the failing tests**
  - `normalizes the templates folder path`: `templatesFolder = "/Templates/"` → `getActiveTemplatesFolder()` is `"Templates"`.
  - `treats a templates folder equal to the notes folder as unset`: both `"Quick Notes"` (also `"quick notes/"` vs `"Quick Notes"`) → `null`.
  - `lists built-ins then folder templates alphabetically`: folder has `Todo.md`, `Meeting.md` → ids `["default","blank","file:Templates/Meeting.md","file:Templates/Todo.md"]`.
  - `puts the last used template first`: `lastTemplate = "file:Templates/Todo.md"` → order `Todo, Default, Blank, Meeting`, no duplicates.
  - `ignores a last-used template that no longer exists`: `lastTemplate = "file:Templates/Gone.md"` → same order as without it.
  - `ignores subfolders and non-markdown files`: children include a `TFolder` and `pic.png` → not listed.
  - `lists only built-ins when the folder is missing`: `getAbstractFileByPath` returns null → `["default","blank"]`.
  - `labels a folder template that clashes with a built-in`: folder has `Blank.md` → its label is `"Blank (template)"`, built-in label stays `"Blank"`.
  - Settings: saved `{ templatesFolder: 5, lastTemplate: {} }` → `""` and `null`; saved valid strings are restored. `saveSettings()` writes `lastTemplate` alongside settings fields. The existing "exposes every saved setting" test passes unchanged (templatesFolder sits in "Note preferences").

- [ ] **Step 2: Run** `npm test -- --runInBand` — Expected: new tests FAIL.

- [ ] **Step 3: Implement.** `saveSettings` → `saveData({ ...this.settings, lastTemplate: this.lastTemplate })`. Settings item: name "Templates folder", desc "Folder with notes to use as templates. Leave blank to always open the default template." placeholder `Templates/Floating`. In `display()`, add a description line under the field when it matches Notes folder: "Templates folder must differ from the notes folder; it's ignored until changed." (update on change). Folder comparison is case-insensitive after `normalizePath`.

- [ ] **Step 4: Run** lint, tests, build — Expected: all PASS.

- [ ] **Step 5: Commit** — `git commit -am "feat: add templates folder setting and template listing"`

---

### Task 3: Create and open a note from a template

**Files:**
- Modify: `main.ts` (`createNewQuickNote` → generalized; `openFloatingNote` split)
- Test: `tests/plugin.test.ts`

**Interfaces:**
- Consumes: `TemplateChoice`, `templateId`, `renderTemplate`, `lastTemplate`, `saveSettings` (Tasks 1–2).
- Produces:
  ```ts
  createNoteFromTemplate(choice: TemplateChoice): Promise<TFile | null>; // private
  openNoteFromTemplate(choice: TemplateChoice): Promise<void>;           // public
  openFloatingNote(createNew: boolean): Promise<void>; // kept: true → openNoteFromTemplate({kind:"default"}), false → today's note
  ```

- [ ] **Step 1: Write the failing tests**
  - `Blank produces an empty file named with the title format`: path is `Quick Notes/<noteTitleFormat formatted>.md`, content `""`.
  - `folder template uses its name in the title and its rendered content`: `vault.read` returns `"# {{title}}\n{{date}}"` → path matches `/^Quick Notes\/Meeting - \d{4}-\d{2}-\d{2} \d{2}h\d{2}\.md$/`, content is `# Meeting - …\n` + today `YYYY-MM-DD`.
  - `folder template that was deleted shows a notice and opens nothing`: `getAbstractFileByPath(path)` returns null → no `vault.create`, no popout.
  - `records last used and saves`: after `openNoteFromTemplate(meeting)`, `lastTemplate === "file:Templates/Meeting.md"` and `saveData` was called with it.
  - Existing `openFloatingNote(true/false)` tests keep passing unchanged.

- [ ] **Step 2: Run** `npm test -- --runInBand` — Expected: new tests FAIL.

- [ ] **Step 3: Implement.** Reuse the existing suffix loop and `ensureFolderExists`. Read folder templates with `vault.read(file)`. Move the popout-opening half of `openFloatingNote` into a private `openFileInPopout(file: TFile)`; both paths call it. Only set and save `lastTemplate` when a file was created. Notice text when the template is gone: `Template "<name>" no longer exists.`

- [ ] **Step 4: Run** lint, tests, build — Expected: all PASS.

- [ ] **Step 5: Commit** — `git commit -am "feat: create floating notes from a chosen template"`

---

### Task 4: Template picker list

**Files:**
- Modify: `main.ts` (new `TemplatePickerModal`, new `startNewNote`, ribbon and `open-new-note` command call it)
- Modify: `__mocks__/obsidian.ts` (add `FuzzySuggestModal` stub with `open()`, `setPlaceholder()`)
- Test: `tests/plugin.test.ts`

**Interfaces:**
- Consumes: `listTemplates`, `templateLabel`, `getActiveTemplatesFolder`, `openNoteFromTemplate`.
- Produces:
  ```ts
  export class TemplatePickerModal extends FuzzySuggestModal<TemplateChoice> // getItems, getItemText, onChooseItem
  startNewNote(): void; // public — entry point for ribbon and "Open new note"
  ```

- [ ] **Step 1: Write the failing tests**
  - `opens a Default note directly when no templates folder is set`: `startNewNote()` → `openNoteFromTemplate` called with `{kind:"default"}`, no modal opened.
  - `opens the list when a templates folder is set`: modal `open` called; `getItems()` equals `listTemplates()`; `getItemText` returns `templateLabel`; `onChooseItem(meeting)` calls `openNoteFromTemplate(meeting)`.
  - `shows a notice when the folder is missing`: folder set but not found → a `Notice` containing `not found` and the list still opens with Default and Blank.
  - The ribbon callback and the `open-new-note` command callback both call `startNewNote`.

- [ ] **Step 2: Run** `npm test -- --runInBand` — Expected: FAIL.

- [ ] **Step 3: Implement.** Placeholder text `Choose a template…`. Notice text: `Templates folder "<path>" not found.`

- [ ] **Step 4: Run** lint, tests, build — Expected: all PASS.

- [ ] **Step 5: Commit** — `git commit -am "feat: pick a template from a list when opening a floating note"`

---

### Task 5: Per-template commands, kept in sync

**Files:**
- Modify: `main.ts` (`onload`, new `refreshTemplateCommands`, settings `onChange` for templatesFolder and noteFolder)
- Modify: `__mocks__/obsidian.ts` (`registerEvent`, `removeCommand`, `app.vault.on`, `app.workspace.onLayoutReady`)
- Test: `tests/plugin.test.ts`

**Interfaces:**
- Consumes: `listTemplates`, `openNoteFromTemplate`, `startNewNote`, `getActiveTemplatesFolder`.
- Produces: `refreshTemplateCommands(): void` (public, idempotent).

Command ids and names (stable, fixed here):
- `new-default-note` → "New Default note"; `new-blank-note` → "New Blank note" — registered once in `onload`, always.
- Folder templates: id `new-template-` + path lowercased with every run of non-`[a-z0-9]` replaced by `-`; name `New <name> note`.

- [ ] **Step 1: Write the failing tests**
  - `registers Default and Blank commands on load`.
  - `registers one command per folder template`: `Meeting.md` → `addCommand` with id `new-template-templates-meeting-md`, name `New Meeting note`.
  - `refresh adds new templates once and removes deleted ones`: call refresh twice with the same files → one `addCommand` per template; remove `Todo.md`, refresh → `removeCommand("new-template-templates-todo-md")`.
  - `refresh works without removeCommand (Obsidian < 1.7.2)`: `removeCommand` undefined → no throw.
  - `stale command shows a notice and falls back`: run Meeting's callback after the file is gone → Notice `Template "Meeting" no longer exists.` and `startNewNote` called.
  - `vault create/delete/rename inside the templates folder triggers a refresh; outside it doesn't`.
  - Changing the templatesFolder or noteFolder setting triggers a refresh.

- [ ] **Step 2: Run** `npm test -- --runInBand` — Expected: FAIL.

- [ ] **Step 3: Implement.** Track registered folder-template ids in a `Map<id, path>`. First refresh runs in `workspace.onLayoutReady` (the vault index isn't complete before then). Register `vault.on("create" | "delete" | "rename")` via `registerEvent`; for rename also check the old path. Callbacks look up the template by path when run, not when registered.

- [ ] **Step 4: Run** lint, tests, build — Expected: all PASS.

- [ ] **Step 5: Update README** "What it does", "How to use it" and "Settings" to cover templates, the list, per-template commands and placeholders (`{{date}}`, `{{time}}`, `{{title}}`, `{{date:FORMAT}}`). Rebuild `main.js` with `npm run build`.

- [ ] **Step 6: Commit** — `git commit -am "feat: add a command per template and document templates"`
