# Floating Quick Note

Floating Quick Note is an Obsidian plugin that lets you open a small, detached note window that stays on top of your other apps. It is great for taking notes during meetings or while you are working in other programs without having to switch back and forth to Obsidian.

## What it does

- Opens a floating window that stays visible even when you use other apps like Meet, Zoom or Teams.
- Comes with a button in the sidebar for quick access.
- Start each note from the right template: meeting notes, a quick to-do, an empty page for ideas, or anything you keep in your templates folder.
- You can customize the window size, transparency, and where your notes are saved.

## How to use it

1. Click the pin icon in the sidebar to open a new quick note.
2. Use the command palette (Cmd/Ctrl + P) and search for "Floating Quick Note" to open a new one.
3. You can also set up a keyboard shortcut in the Obsidian settings if you use it often.

## Templates

1. Create a folder for your templates, for example `Templates/Floating`, and add a note for each kind of floating note you use (say `Meeting` and `Quick to-do`).
2. Set **Templates folder** in the plugin settings to that folder.
3. Click the sidebar button or run "Open new note": a list appears with your templates plus two built-ins:
   - **Default**: the "Default note content" from settings.
   - **Blank**: an empty note, for when you just want to start typing.

   The template you used last is at the top, so pressing Enter repeats it.
4. Each template also gets its own command, such as "New Meeting note", so you can give your favourite one a hotkey and skip the list. "New Default note" and "New Blank note" are always available, even without a templates folder.

Notes made from a template are saved in your notes folder and named after the template, for example `Meeting - 2026-11-26 14h30`.

Templates can use these placeholders:

| Placeholder | Becomes |
|---|---|
| `{{date}}` | Today's date, e.g. `2026-11-26` (the Default template shows date and time) |
| `{{time}}` | The current time, e.g. `14:30` |
| `{{title}}` | The new note's name |
| `{{date:dddd D MMMM}}`, `{{time:HH[h]mm}}` | Date or time in your own [Moment.js format](https://momentjs.com/docs/#/displaying/format/) |

Without a templates folder, the plugin works exactly as before: the sidebar button opens a Default note straight away.

## Settings

You can find the settings for this plugin under **Settings -> Floating Quick Note**. Here you can change:

- **Notes folder**: Where your quick notes are stored.
- **Templates folder**: The folder with your templates (see above). It must be different from the notes folder.
- **Title format**: How the notes are named.
- **Default content**: What text should be in a new note by default.
- **Always on top**: Whether the window should stay above other apps.
- **Window size and opacity**: Adjust how big and how transparent the window is.

## Installation

Requires Obsidian Desktop 1.4.0 or newer.

### From the Obsidian Community Store
1. Open Obsidian and go to **Settings**.
2. Select **Community plugins**.
3. Click **Browse** and search for "Floating Quick Note".
4. Click **Install**, then **Enable**.

### Manual installation (for testing)
1. Create a folder named `floating-quick-note` in your vault's `.obsidian/plugins/` directory.
2. Copy the `main.js` and `manifest.json` files into that folder.
3. Enable the plugin in the Obsidian settings.

## Releasing

Update `package.json`, `manifest.json`, and `versions.json` together, run
`npm ci --ignore-scripts`, `npm run lint`, `npm test -- --runInBand`, and
`npm run build`, then commit the updated source and `main.js`.

Push a tag matching the version exactly (for example, `1.0.1`, without a `v`
prefix). The release workflow builds from that tag, attests `main.js` and
`manifest.json`, and uploads those exact files to a draft GitHub release.
Review and publish the draft before asking the Obsidian reviewer to recheck it.
Do not replace those assets with a local build: the attestation covers their
exact contents. Existing `1.0.0` assets are not changed by this workflow.

Verify a downloaded release asset with:

```sh
gh attestation verify main.js --repo sabosman/obisidian-floatingnote
```
