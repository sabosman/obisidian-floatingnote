# Store listing — Floating Quick Note

Everything that shows up in the Obsidian community plugin store, in one place, for the next release (templates, Dock/taskbar menu, links, floating an existing note and moving it back, see-through and always-on-top controls in the window).

## Name

Floating Quick Note

## Short description

Used in `manifest.json` (`description`) and in the store's plugin list.

> Take notes in a small window that floats above your other apps. Start one from the sidebar, the Dock or taskbar, or a link in Shortcuts and Raycast.

148 characters. Starts with a verb, one idea, no "plugin" — per Obsidian's guidelines.

Alternatives considered:

- *Floating, always-on-top quick notes with templates, a Dock or taskbar menu, and links for Shortcuts and Raycast.* — covers every feature, reads like a list.
- *Open a floating, always-on-top note from anywhere: a hotkey, Shortcuts, Raycast, or the Dock and taskbar.* — strongest on "from anywhere", but "hotkey" suggests a built-in global hotkey.
- Previous (1.0.2): *Open a floating always-on-top note window for quick notes.*

## Store page (README intro)

The store shows the repository's README. Its opening:

> # Floating Quick Note
>
> **Take notes without leaving the app you're in.** Floating Quick Note opens a small Obsidian note that stays on top of Zoom, Teams, your browser or anything else, and saves straight into your vault.
>
> *(demo GIF)*
>
> ## Why you'll like it
>
> - Always within reach with one click on the sidebar button, a hotkey, or right-click Obsidian's icon in the Dock or taskbar.
> - Pick a template: meeting notes, a quick to-do, or a blank page for ideas. The one you used last is at the top.
> - Set its size, and make it see-through with one click to read what's behind it. It floats above your other apps until you close it.
> - Float a note you already have, like an agenda or a checklist, and move it back when you're done.
> - Works with your tools. Open notes from Shortcuts, Raycast, Alfred or a Stream Deck with an `obsidian://` link.
> - Every note is a normal file in your vault, named after its template and the time.
>
> Desktop only. The Dock and taskbar menu works on Mac and Windows.

## Demo GIF (to record)

Short (5–15 s), no audio, around 800 px wide so it stays light. Shot list:

1. A video call or browser fills the screen (not macOS full screen — notes can't float over those).
2. Right-click Obsidian's Dock icon → **New Meeting note**.
3. The floating note appears with the Meeting template filled in; type a line or two.
4. Click back into the call: the note stays on top.
5. Click the eye button on the note: it turns see-through and the call shows behind it. Click again to make it solid.

Optional second clip: Raycast → "New Meeting note" quicklink → the note opens.

Save as `docs/demo.gif` and replace the `TODO` comment at the top of the README with `![Floating Quick Note demo](docs/demo.gif)`.

## Store search entry

The store's search uses a copy of the description in Obsidian's public plugin list (`community-plugins.json` in the `obsidianmd/obsidian-releases` repository). After the release, check that entry and, if it still shows the old text, open a small pull request there so it matches:

```json
{
  "id": "floating-quick-note",
  "name": "Floating Quick Note",
  "author": "Sander Bosmans",
  "description": "Take notes in a small window that floats above your other apps. Start one from the sidebar, the Dock or taskbar, or a link in Shortcuts and Raycast.",
  "repo": "sabosman/obisidian-floatingnote"
}
```

## Before publishing

- [x] Windows check: taskbar entries open notes and disappear after quitting Obsidian or turning the plugin off; notes open on the screen the mouse is on
- [ ] Demo GIF recorded and added to the README
- [ ] Version bumped in `package.json`, `manifest.json` and `versions.json`
- [ ] Tag pushed and draft release reviewed and published (see README → Releasing)
- [ ] `community-plugins.json` entry checked
