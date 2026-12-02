# Floating Quick Note

**Take notes without leaving the app you're in.** Floating Quick Note opens a small Obsidian note that stays on top of Zoom, Teams, your browser or anything else, and saves straight into your vault.

<!-- TODO: add a short demo GIF here: right-click the Dock icon → "New Meeting note" → the note floats over a video call. -->

## Why you'll like it

- Always within reach with one click on the sidebar button, a hotkey, or right-click Obsidian's icon in the Dock or taskbar.
- Pick a template: meeting notes, a quick to-do, or a blank page for ideas. The one you used last is at the top.
- Set its size, and make it see-through with one click to read what's behind it. It floats above your other apps until you close it.
- Float a note you already have, like an agenda or a checklist, and move it back when you're done.
- Works with your tools. Open notes from Shortcuts, Raycast, Alfred or a Stream Deck with an `obsidian://` link.
- Every note is a normal file in your vault, named after its template and the time.

Desktop only. The Dock and taskbar menu works on Mac and Windows.

## How to use it

1. Click the sticky-note icon in the sidebar to open a new quick note.
2. Use the command palette (Cmd/Ctrl + P) and search for "Floating Quick Note" to open a new one.
3. You can also set up a keyboard shortcut in the Obsidian settings if you use it often.

A floating note opens on the screen your mouse is on.

### Float a note you already have

Keep an agenda, a checklist or a talk script on top of your other apps:

- Run **Open current note in floating window** from the command palette (it can have a hotkey too), or
- Right-click a tab or a file in the file explorer and choose **Open in floating window**.

The tab moves out of the main window into a floating one, with the same size and transparency as a new quick note. Closing the floating window closes the note. To bring it back, run **Move floating note to main window** or right-click its tab and choose **Move to main window**.

### Commands

All commands are in the command palette under "Floating Quick Note", and each one can have a hotkey:

| Command | What it does |
|---|---|
| Open new note | Same as the sidebar button: a Default note, or the template list once a templates folder is set |
| New Default note, New Blank note | A new note from that built-in, without the list |
| New *template* note | A new note from one of your templates, for example "New Meeting note" |
| Open today's quick note (floating) | Today's note, reused all day |
| Open current note in floating window | Moves the tab you're in into a floating window |
| Move floating note to main window | Moves the floating tab you're in back into the main window |
| Toggle see-through | Makes the floating window you're in see-through, or solid again |
| Toggle always on top | Lets the floating window you're in go behind other apps, or brings it back on top |

### See-through in a meeting

Click the eye button at the top right of a floating note, or run **Toggle see-through**, to read what's behind the note. Click it again to make the note solid for typing. How see-through it gets is the **See-through level** setting. The change is just for that window: the next floating note opens the way your settings say. (Not available on Linux.)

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

## Right-click menu and links

### Dock and taskbar menu

While Obsidian is running, right-click its icon in the Dock (Mac) or the taskbar (Windows) and pick an entry such as **New Meeting note**. The note opens in a floating window straight away.

Choose which entries appear under **Settings → Floating Quick Note → Dock and taskbar menu**:

- **New Default note** and **New Blank note** are on to begin with.
- Each template in your templates folder has its own switch and stays off until you turn it on, so new templates never appear by themselves.
- **Today's quick note** opens the note for today.

Good to know:

- The menu is only there while Obsidian is running. It's removed when you quit Obsidian or turn the plugin off.
- macOS or Windows may bring the main Obsidian window forward as well. Minimise it, and the floating note stays on top.
- On a Mac, floating notes can't appear over apps in full screen: macOS only allows that if Obsidian gives up its Dock icon. Take the app out of full screen (or use a split view) to keep the note next to it.
- If you have more than one vault open, the menu belongs to the vault that set it most recently.
- Linux has no equivalent menu.

### Links

Anything that can open a link can start a floating note:

| Link | Opens |
|---|---|
| `obsidian://floating-quick-note?template=Meeting` | A new note from the template "Meeting" (any capitalisation) |
| `obsidian://floating-quick-note?template=blank` | A new empty note (`default` for the Default template) |
| `obsidian://floating-quick-note?today` | Today's quick note |
| `obsidian://floating-quick-note` | Same as the sidebar button |

Add `&vault=My%20Vault` to pick a vault when you have several. Use `%20` for spaces in names, for example `template=Quick%20to-do`. Links work for every template, whether or not it's switched on for the menu.

**Example: a macOS Shortcut.** Create a shortcut with the action **Open URLs** and the link `obsidian://floating-quick-note?template=Meeting`, then give it a keyboard shortcut in the Shortcuts app. Raycast and Alfred can open the same link as a quicklink.

## Settings

You can find the settings for this plugin under **Settings → Floating Quick Note**:

- **Notes folder**: where your quick notes are saved.
- **Templates folder**: the folder with your templates (see above). It must be different from the notes folder.
- **New note title format**: how Default and Blank notes are named. Notes from your own templates are named after the template.
- **Default note content**: the text of the Default template.
- **Always on top**: whether floating windows stay above other apps.
- **Window width, height and opacity**: how big and how transparent floating windows are when they open. These also apply to notes you float from a tab.
- **See-through level**: how see-through a window gets when you switch see-through on (see above).
- **Dock and taskbar menu**: which entries appear when you right-click Obsidian's icon (see above).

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
