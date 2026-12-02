/**
 * Tests for FloatingNotePlugin (main.ts)
 *
 * Obsidian, Electron, and @electron/remote are fully mocked so these tests
 * run in plain Node without any browser or Obsidian runtime.
 */

import { App, FuzzySuggestModal, Notice, Platform, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { remote, mockWin } from "../__mocks__/electron";
import { BrowserWindow as remoteBrowserWindow, mockRemoteWin } from "../__mocks__/electronRemote";

// We import the plugin class *after* jest module mocks are in place.
// ts-jest will pick up jest.config.js moduleNameMapper automatically.
import FloatingNotePlugin, { FloatingNoteSettingTab, renderTemplate, templateId, templateLabel, BLANK_TEMPLATE, DEFAULT_TEMPLATE, TemplatePickerModal, type TemplateChoice, menuLink } from "../main.ts";
import { moment } from "obsidian";

// ── Helpers ────────────────────────────────────────────────────────────────

/** Construct a TFile with a path without fighting obsidian's zero-arg type declaration. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mkTFile = (path: string): TFile => new (TFile as any)(path);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mkTFolder = (path: string, children: Array<TFile | TFolder> = []): TFolder => new (TFolder as any)(path, children);

/** Create a plugin instance wired to a fresh mocked App */
function makePlugin(): FloatingNotePlugin {
    const app = new App() as unknown as import("obsidian").App;
    // The Plugin constructor in obsidian's real API takes (app, manifest).
    // Our mock extends EventEmitter so we can call new directly.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const plugin = new (FloatingNotePlugin as any)(app, { id: "test", name: "test" });
    return plugin as FloatingNotePlugin;
}

// ── loadSettings ───────────────────────────────────────────────────────────

describe("settings compatibility", () => {
    it("exposes every saved setting for search without reading or writing storage", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        const load = jest.spyOn(plugin, "loadData");
        const save = jest.spyOn(plugin, "saveData");
        const tab = new FloatingNoteSettingTab(plugin.app, plugin);
        const groups = tab.getSettingDefinitions();
        expect(groups.map(group => group.heading)).toEqual(["Note preferences", "Window", "Dock and taskbar menu"]);
        const controls = groups.flatMap(group => group.items.map(item => item.control));
        const settingKeys = controls.map(control => control.key).filter(key => !key.startsWith("menu:"));
        expect(settingKeys.sort()).toEqual(Object.keys(plugin.settings).sort());
        const menuKeys = controls.map(control => control.key).filter(key => key.startsWith("menu:"));
        expect(menuKeys).toEqual(plugin.listMenuEntries().map(entry => `menu:${entry.key}`));
        for (const control of controls) {
            if (control.type === "slider") {
                const value = plugin.settings[control.key as "windowWidth" | "windowHeight" | "opacity"];
                expect(value).toBeGreaterThanOrEqual(control.min);
                expect(value).toBeLessThanOrEqual(control.max);
            }
        }
        expect(load).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
        // Pre-1.13 Obsidian still renders through display().
        expect(() => tab.display()).not.toThrow();
    });
});

describe("loadSettings", () => {
    it("ignores malformed saved fields and clamps window settings", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            noteFolder: 42,
            noteTitleFormat: null,
            defaultNoteContent: false,
            alwaysOnTop: "false",
            windowWidth: -10,
            windowHeight: 5000,
            opacity: NaN,
        });
        await plugin.loadSettings();
        expect(plugin.settings.noteFolder).toBe("Quick Notes");
        expect(plugin.settings.noteTitleFormat).toBe("[Quick] - YYYY-MM-DD HH[h]mm");
        expect(plugin.settings.defaultNoteContent).toContain("{{date}}");
        expect(plugin.settings.alwaysOnTop).toBe(true);
        expect(plugin.settings.windowWidth).toBe(300);
        expect(plugin.settings.windowHeight).toBe(1000);
        expect(plugin.settings.opacity).toBe(100);
    });

    it("applies DEFAULT_SETTINGS when no saved data exists", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();

        expect(plugin.settings.noteFolder).toBe("Quick Notes");
        expect(plugin.settings.noteTitleFormat).toBe("[Quick] - YYYY-MM-DD HH[h]mm");
        expect(plugin.settings.windowWidth).toBe(480);
        expect(plugin.settings.windowHeight).toBe(600);
        expect(plugin.settings.alwaysOnTop).toBe(true);
        expect(plugin.settings.opacity).toBe(100);
    });

    it("migrates legacy noteFolder from 'Call Notes' → 'Quick Notes'", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            noteFolder: "Call Notes",
        });
        await plugin.loadSettings();
        expect(plugin.settings.noteFolder).toBe("Quick Notes");
    });

    it("migrates legacy noteTitleFormat from call format → quick format", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            noteTitleFormat: "Call - YYYY-MM-DD HH[h]mm",
        });
        await plugin.loadSettings();
        expect(plugin.settings.noteTitleFormat).toBe("[Quick] - YYYY-MM-DD HH[h]mm");
    });

    it("migrates old 'Quick - ...' title format (no square brackets)", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            noteTitleFormat: "Quick - YYYY-MM-DD HH[h]mm",
        });
        await plugin.loadSettings();
        expect(plugin.settings.noteTitleFormat).toBe("[Quick] - YYYY-MM-DD HH[h]mm");
    });

    it("wraps bare 'Note' title format in square brackets", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            noteTitleFormat: "Note",
        });
        await plugin.loadSettings();
        expect(plugin.settings.noteTitleFormat).toBe("[Note]");
    });

    it("migrates legacy defaultNoteContent from call template → quick template", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            defaultNoteContent: "# 📞 Call Notes\n\n**Date:** {{date}}\n\n---\n\n",
        });
        await plugin.loadSettings();
        expect(plugin.settings.defaultNoteContent).toBe(
            "# Quick Notes\n\n**Date:** {{date}}\n\n---\n\n"
        );
    });

    it("preserves user-customised settings without migrating them", async () => {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({
            noteFolder: "My Custom Folder",
            noteTitleFormat: "[Meeting] YYYY-MM-DD",
            windowWidth: 800,
            opacity: 80,
            alwaysOnTop: false,
        });
        await plugin.loadSettings();
        expect(plugin.settings.noteFolder).toBe("My Custom Folder");
        expect(plugin.settings.noteTitleFormat).toBe("[Meeting] YYYY-MM-DD");
        expect(plugin.settings.windowWidth).toBe(800);
        expect(plugin.settings.opacity).toBe(80);
        expect(plugin.settings.alwaysOnTop).toBe(false);
    });
});

// ── createNewQuickNote ─────────────────────────────────────────────────────

describe("createNewQuickNote", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("creates a note at <folder>/<formatted-title>.md", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        // Ensure folder path is set
        plugin.settings.noteFolder = "Quick Notes";

        const mockFile = mkTFile("Quick Notes/[Quick] - 2026-02-24 10h00.md");
        (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(mockFile);
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce(null);

        const file = await (plugin as unknown as { createNewQuickNote(): Promise<TFile> }).createNewQuickNote();

        expect(plugin.app.vault.create).toHaveBeenCalledTimes(1);
        const [calledPath, calledContent] = (plugin.app.vault.create as jest.Mock).mock.calls[0];
        expect(calledPath).toMatch(/^Quick Notes\//);
        expect(calledPath).toMatch(/\.md$/);
        expect(calledContent).not.toContain("{{date}}");
        expect(file).toBe(mockFile);
    });

    it("creates note at vault root when noteFolder is empty", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "";

        const mockFile = mkTFile("Quick - 2026-02-24 10h00.md");
        (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(mockFile);

        await (plugin as unknown as { createNewQuickNote(): Promise<TFile> }).createNewQuickNote();

        const [calledPath] = (plugin.app.vault.create as jest.Mock).mock.calls[0];
        expect(calledPath).not.toContain("/");
        expect(calledPath).toMatch(/\.md$/);
    });

    it("falls back to '(2)' suffix when the file already exists (same minute)", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "Quick Notes";

        const mockFile = mkTFile("Quick Notes/note (2).md");
        // First create call rejects (collision); second resolves
        (plugin.app.vault.create as jest.Mock)
            .mockRejectedValueOnce(new Error("File already exists"))
            .mockResolvedValueOnce(mockFile);

        const file = await (plugin as unknown as { createNewQuickNote(): Promise<TFile> }).createNewQuickNote();

        expect(plugin.app.vault.create).toHaveBeenCalledTimes(2);
        const [, collisionPath] = (plugin.app.vault.create as jest.Mock).mock.calls.map((c) => c[0]);
        expect(collisionPath).toMatch(/\(2\)\.md$/);
        expect(file).toBe(mockFile);
    });
});

// ── getOrCreateTodaysQuickNote ─────────────────────────────────────────────

describe("getOrCreateTodaysQuickNote", () => {
    beforeEach(() => jest.clearAllMocks());

    it("returns the existing TFile without creating a new one", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "Quick Notes";

        const existing = mkTFile("Quick Notes/2026-02-24 Quick Notes.md");
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce(existing);

        const file = await (
            plugin as unknown as { getOrCreateTodaysQuickNote(): Promise<TFile> }
        ).getOrCreateTodaysQuickNote();

        expect(plugin.app.vault.create).not.toHaveBeenCalled();
        expect(file).toBe(existing);
    });

    it("creates a new file when today's note doesn't exist yet", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "Quick Notes";

        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce(null);
        const newFile = mkTFile("Quick Notes/2026-02-24 Quick Notes.md");
        (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(newFile);

        const file = await (
            plugin as unknown as { getOrCreateTodaysQuickNote(): Promise<TFile> }
        ).getOrCreateTodaysQuickNote();

        expect(plugin.app.vault.create).toHaveBeenCalledTimes(1);
        const createdPath: string = (plugin.app.vault.create as jest.Mock).mock.calls[0][0];
        expect(createdPath).toMatch(/Quick Notes\.md$/);
        expect(file).toBe(newFile);
    });

    it("uses vault root when noteFolder is empty", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "";

        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce(null);
        const newFile = mkTFile("2026-02-24 Quick Notes.md");
        (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(newFile);

        await (
            plugin as unknown as { getOrCreateTodaysQuickNote(): Promise<TFile> }
        ).getOrCreateTodaysQuickNote();

        const createdPath: string = (plugin.app.vault.create as jest.Mock).mock.calls[0][0];
        expect(createdPath).not.toContain("/");
    });
});

// ── ensureFolderExists ────────────────────────────────────────────────────

describe("ensureFolderExists", () => {
    beforeEach(() => jest.clearAllMocks());

    it("does nothing when folder is an empty string", async () => {
        const plugin = makePlugin();
        await (plugin as unknown as { ensureFolderExists(f: string): Promise<void> }).ensureFolderExists("");
        expect(plugin.app.vault.createFolder).not.toHaveBeenCalled();
    });

    it("does NOT create folder when it already exists", async () => {
        const plugin = makePlugin();
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce({ path: "Notes" });
        await (plugin as unknown as { ensureFolderExists(f: string): Promise<void> }).ensureFolderExists("Notes");
        expect(plugin.app.vault.createFolder).not.toHaveBeenCalled();
    });

    it("creates folder when it is absent", async () => {
        const plugin = makePlugin();
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce(null);
        await (plugin as unknown as { ensureFolderExists(f: string): Promise<void> }).ensureFolderExists("NewFolder");
        expect(plugin.app.vault.createFolder).toHaveBeenCalledWith("NewFolder");
    });
});

// ── openFloatingNote ──────────────────────────────────────────────────────

describe("openFloatingNote", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers(); // Prevent setTimeout from firing after test teardown
    });
    afterEach(() => jest.useRealTimers());

    it("aborts early (no popout) when file creation returns null", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();

        // Both getAbstractFileByPath and vault.create return null → file is null
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        (plugin.app.vault.create as jest.Mock).mockResolvedValue(null);

        await plugin.openFloatingNote(true);

        // Without a file, the method should bail out before opening a popout
        expect(plugin.app.workspace.openPopoutLeaf).not.toHaveBeenCalled();
    });

    it("calls openPopoutLeaf with the configured dimensions", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.windowWidth = 600;
        plugin.settings.windowHeight = 700;
        plugin.settings.noteFolder = "";

        const mockFile = mkTFile("2026-02-24 Quick Notes.md");
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValueOnce(null);
        (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(mockFile);

        await plugin.openFloatingNote(false);

        expect(plugin.app.workspace.openPopoutLeaf).toHaveBeenCalledWith({
            size: { width: 600, height: 700 },
        });
    });

    describe("which screen the note opens on", () => {
        const secondScreen = { workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };
        afterEach(() => { delete (remote as { screen?: unknown }).screen; });

        async function openWith(screen: unknown, width = 400, height = 500) {
            (remote as { screen?: unknown }).screen = screen;
            const plugin = makePlugin();
            await plugin.loadSettings();
            plugin.settings.windowWidth = width;
            plugin.settings.windowHeight = height;
            plugin.settings.noteFolder = "";
            (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(mkTFile("note.md"));
            await plugin.openFloatingNote(true);
            return (plugin.app.workspace.openPopoutLeaf as jest.Mock).mock.calls[0][0] as unknown;
        }

        it("centers the note on the screen the mouse is on", async () => {
            const screen = {
                getCursorScreenPoint: jest.fn().mockReturnValue({ x: 2500, y: 300 }),
                getDisplayNearestPoint: jest.fn().mockReturnValue(secondScreen),
            };
            expect(await openWith(screen)).toEqual({ size: { width: 400, height: 500 }, x: 3000, y: 450 });
            expect(screen.getDisplayNearestPoint).toHaveBeenCalledWith({ x: 2500, y: 300 });
        });

        it("keeps a note bigger than the screen inside its top-left corner", async () => {
            const screen = {
                getCursorScreenPoint: jest.fn().mockReturnValue({ x: 2500, y: 300 }),
                getDisplayNearestPoint: jest.fn().mockReturnValue(secondScreen),
            };
            expect(await openWith(screen, 3000, 2000)).toEqual({ size: { width: 3000, height: 2000 }, x: 1920, y: 0 });
        });

        it("leaves the position to Obsidian when the screen API is missing or fails", async () => {
            expect(await openWith(undefined)).toEqual({ size: { width: 400, height: 500 } });
            const broken = { getCursorScreenPoint: () => { throw new Error("no"); }, getDisplayNearestPoint: jest.fn() };
            expect(await openWith(broken)).toEqual({ size: { width: 400, height: 500 } });
        });
    });

    it("uses the window timer and styles the new popout after opening", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "";
        (plugin.app.vault.create as jest.Mock).mockResolvedValueOnce(mkTFile("note.md"));
        const timer = jest.spyOn(window, "setTimeout");
        await plugin.openFloatingNote(true);
        expect(timer).toHaveBeenCalledWith(expect.any(Function), 200);
        const leaf = (plugin.app.workspace.openPopoutLeaf as jest.Mock).mock.results[0].value;
        expect(leaf.view.containerEl.ownerDocument.documentElement.setCssProps).not.toHaveBeenCalled();
        jest.advanceTimersByTime(200);
        expect(leaf.view.containerEl.ownerDocument.documentElement.setCssProps).toHaveBeenCalledWith({
            "--titlebar-background": "var(--background-secondary-alt)",
            "--titlebar-background-focused": "var(--background-secondary-alt)",
        });
        timer.mockRestore();
    });

    it.each([true, false])("opens ready to type (createNew=%s) without stealing focus later", async (createNew) => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "";
        const file = mkTFile("note.md");
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        (plugin.app.vault.create as jest.Mock).mockResolvedValue(file);
        await plugin.openFloatingNote(createNew);
        const leaf = (plugin.app.workspace.openPopoutLeaf as jest.Mock).mock.results[0].value;
        expect(leaf.openFile).toHaveBeenCalledWith(file, { active: true, state: { mode: "source" } });
        expect(plugin.app.workspace.setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: true });
        expect(leaf.view.editor.setCursor).toHaveBeenCalledWith({ line: 2, ch: 13 });
        expect(leaf.view.editor.focus).toHaveBeenCalledTimes(1);
        leaf.view.containerEl.ownerDocument.hasFocus.mockReturnValue(false);
        jest.advanceTimersByTime(200);
        expect(leaf.view.editor.focus).toHaveBeenCalledTimes(1);
        expect(leaf.view.editor.setCursor).toHaveBeenCalledTimes(1);
    });
});

// ── applyWindowSettings (Electron remote) ─────────────────────────────────

describe("applyWindowSettings (Electron remote)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        // Reset the electron mock to return the window by default
        remote.BrowserWindow.getFocusedWindow.mockReturnValue(mockWin);
    });

    it("sets always-on-top and workspace visibility when alwaysOnTop=true", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.alwaysOnTop = true;
        plugin.settings.opacity = 100;

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        expect(mockWin.setAlwaysOnTop).toHaveBeenCalledWith(true, "floating");
        expect(mockWin.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true);
    });

    it("targets the newest window (the new note) even when no window has focus", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.alwaysOnTop = true;
        plugin.settings.opacity = 80;
        const mainWin = { ...mockWin, id: 1, setAlwaysOnTop: jest.fn(), setVisibleOnAllWorkspaces: jest.fn(), setOpacity: jest.fn(), setTitle: jest.fn() };
        const popout = { ...mockWin, id: 5, setAlwaysOnTop: jest.fn(), setVisibleOnAllWorkspaces: jest.fn(), setOpacity: jest.fn(), setTitle: jest.fn() };
        remote.BrowserWindow.getAllWindows.mockReturnValueOnce([popout, mainWin]);
        remote.BrowserWindow.getFocusedWindow.mockReturnValue(null); // beforeEach restores it

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        expect(popout.setAlwaysOnTop).toHaveBeenCalledWith(true, "floating");
        expect(popout.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true);
        expect(popout.setOpacity).toHaveBeenCalledWith(0.8);
        expect(mainWin.setAlwaysOnTop).not.toHaveBeenCalled();
    });

    it("never makes Electron hide Obsidian's Dock icon", async () => {
        // visibleOnFullScreen without skipTransformProcessType makes Electron call app.dock.hide():
        // Obsidian loses its Dock icon, menu bar and our Dock menu until restart.
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.alwaysOnTop = true;
        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();
        for (const [, options] of mockWin.setVisibleOnAllWorkspaces.mock.calls) {
            expect(options?.visibleOnFullScreen === true && options?.skipTransformProcessType !== true).toBe(false);
        }
        expect(mockWin.setVisibleOnAllWorkspaces).toHaveBeenCalled();
    });

    it("does NOT call setAlwaysOnTop when alwaysOnTop=false", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.alwaysOnTop = false;

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        expect(mockWin.setAlwaysOnTop).not.toHaveBeenCalled();
    });

    it("calls setOpacity with normalised value when opacity < 100", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.opacity = 80;
        plugin.settings.alwaysOnTop = false;

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        expect(mockWin.setOpacity).toHaveBeenCalledWith(0.8);
    });

    it("does NOT call setOpacity when opacity is 100", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.opacity = 100;
        plugin.settings.alwaysOnTop = false;

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        expect(mockWin.setOpacity).not.toHaveBeenCalled();
    });

    it("sets the title to 'Quick notes'", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        expect(mockWin.setTitle).toHaveBeenCalledWith("Quick notes");
    });

    it("falls back to @electron/remote when primary API returns null window", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.alwaysOnTop = true;
        plugin.settings.opacity = 70;

        // Primary electron.remote returns null → fallback path triggered
        remote.BrowserWindow.getFocusedWindow.mockReturnValue(null); // beforeEach restores it
        remoteBrowserWindow.getFocusedWindow.mockReturnValueOnce(mockRemoteWin);

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();

        // Primary window mock should NOT have been called (it returned null)
        expect(mockWin.setAlwaysOnTop).not.toHaveBeenCalled();
        // Fallback mock should have been called
        expect(mockRemoteWin.setAlwaysOnTop).toHaveBeenCalledWith(true, "floating");
        expect(mockRemoteWin.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true);
        expect(mockRemoteWin.setOpacity).toHaveBeenCalledWith(0.7);
    });
});

// ── Edge cases ────────────────────────────────────────────────────────────

describe("Edge cases", () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });
    afterEach(() => jest.useRealTimers());

    it("opacity boundary: value of exactly 30 is applied (minimum slider value)", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.opacity = 30;
        plugin.settings.alwaysOnTop = false;
        remote.BrowserWindow.getFocusedWindow.mockReturnValue(mockWin);

        (plugin as unknown as { applyWindowSettings(): void }).applyWindowSettings();
        expect(mockWin.setOpacity).toHaveBeenCalledWith(0.3);
    });

    it("window dimensions: min-width 300 and min-height 200 are accepted", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.windowWidth = 300;
        plugin.settings.windowHeight = 200;
        plugin.settings.noteFolder = "";

        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        const f = mkTFile("note.md");
        (plugin.app.vault.create as jest.Mock).mockResolvedValue(f);

        await plugin.openFloatingNote(false);

        expect(plugin.app.workspace.openPopoutLeaf).toHaveBeenCalledWith({
            size: { width: 300, height: 200 },
        });
    });

    it("{{date}} placeholder in defaultNoteContent is replaced on note creation", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "";
        plugin.settings.defaultNoteContent = "Created: {{date}}";

        (plugin.app.vault.create as jest.Mock).mockResolvedValue(mkTFile("note.md"));

        await (plugin as unknown as { createNewQuickNote(): Promise<TFile> }).createNewQuickNote();

        const calledContent: string = (plugin.app.vault.create as jest.Mock).mock.calls[0][1];
        expect(calledContent).not.toContain("{{date}}");
        // Should contain a date-like string YYYY-MM-DD
        expect(calledContent).toMatch(/\d{4}-\d{2}-\d{2}/);
    });
});

// ── renderTemplate ────────────────────────────────────────────────────────

describe("renderTemplate", () => {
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

    it("fills every placeholder in Default content, with title = file name", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.noteFolder = "";
        plugin.settings.defaultNoteContent = "{{date}}|{{date}}|{{title}}";
        (plugin.app.vault.create as jest.Mock).mockReset().mockResolvedValue(mkTFile("note.md"));

        await (plugin as unknown as { createNewQuickNote(): Promise<TFile> }).createNewQuickNote();

        const [path, content]: [string, string] = (plugin.app.vault.create as jest.Mock).mock.calls[0];
        expect(content).not.toContain("{{");
        const [d1, d2, title] = content.split("|");
        expect(d1).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
        expect(d2).toBe(d1);
        expect(title).toBe(path.replace(/\.md$/, ""));
    });
});

// ── Templates folder & listing ────────────────────────────────────────────

/** Make the vault report a folder at `path` with the given child file paths (".../" suffix = subfolder). */
function seedFolder(plugin: FloatingNotePlugin, path: string, childPaths: string[]) {
    const children = childPaths.map(c => c.endsWith("/") ? mkTFolder(c.slice(0, -1)) : mkTFile(c));
    const folder = mkTFolder(path, children);
    (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockImplementation((p: string) =>
        p === path ? folder : children.find(c => c.path === p) ?? null);
    return folder;
}
const ids = (plugin: FloatingNotePlugin) => plugin.listTemplates().map(templateId);

describe("templates folder", () => {
    beforeEach(() => jest.clearAllMocks());

    it("normalizes the templates folder path", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "/Templates/";
        expect(plugin.getActiveTemplatesFolder()).toBe("Templates");
    });

    it("treats an empty templates folder setting as unset", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "  ";
        expect(plugin.getActiveTemplatesFolder()).toBeNull();
    });

    it.each([["Quick Notes", "Quick Notes"], ["quick notes/", "Quick Notes"]])(
        "treats a templates folder equal to the notes folder as unset (%s vs %s)", async (tpl, notes) => {
            const plugin = makePlugin();
            await plugin.loadSettings();
            plugin.settings.templatesFolder = tpl;
            plugin.settings.noteFolder = notes;
            expect(plugin.getActiveTemplatesFolder()).toBeNull();
        });

    it("lists built-ins then folder templates alphabetically", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Todo.md", "Templates/Meeting.md"]);
        expect(ids(plugin)).toEqual(["default", "blank", "file:Templates/Meeting.md", "file:Templates/Todo.md"]);
    });

    it("puts the last used template first", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Todo.md", "Templates/Meeting.md"]);
        plugin.lastTemplate = "file:Templates/Todo.md";
        expect(ids(plugin)).toEqual(["file:Templates/Todo.md", "default", "blank", "file:Templates/Meeting.md"]);
    });

    it("ignores a last-used template that no longer exists", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        plugin.lastTemplate = "file:Templates/Gone.md";
        expect(ids(plugin)).toEqual(["default", "blank", "file:Templates/Meeting.md"]);
    });

    it("ignores subfolders and non-markdown files", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Old/", "Templates/pic.png", "Templates/Board.canvas", "Templates/Meeting.md"]);
        expect(ids(plugin)).toEqual(["default", "blank", "file:Templates/Meeting.md"]);
    });

    it("lists only built-ins when the folder is missing", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        expect(ids(plugin)).toEqual(["default", "blank"]);
    });

    it("labels a folder template that clashes with a built-in", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Blank.md"]);
        const all = plugin.listTemplates();
        expect(all.map(c => templateLabel(c, all))).toEqual(["Default", "Blank", "Blank (template)"]);
    });

    it("validates and restores templatesFolder and lastTemplate", async () => {
        const bad = makePlugin();
        (bad as unknown as { _setSavedData: (d: object) => void })._setSavedData({ templatesFolder: 5, lastTemplate: {} });
        await bad.loadSettings();
        expect(bad.settings.templatesFolder).toBe("");
        expect(bad.lastTemplate).toBeNull();

        const good = makePlugin();
        (good as unknown as { _setSavedData: (d: object) => void })._setSavedData({ templatesFolder: "Templates", lastTemplate: "blank" });
        await good.loadSettings();
        expect(good.settings.templatesFolder).toBe("Templates");
        expect(good.lastTemplate).toBe("blank");
    });

    it("saves lastTemplate alongside the settings", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.lastTemplate = "blank";
        const save = jest.spyOn(plugin, "saveData");
        await plugin.saveSettings();
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ lastTemplate: "blank", noteFolder: "Quick Notes" }));
    });
});

// ── openNoteFromTemplate ──────────────────────────────────────────────────

describe("openNoteFromTemplate", () => {
    const meeting: TemplateChoice = { kind: "file", path: "Templates/Meeting.md", name: "Meeting" };
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
    });
    afterEach(() => jest.useRealTimers());

    async function setup() {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        (plugin.app.vault.create as jest.Mock).mockReset().mockImplementation(async (p: string) => mkTFile(p));
        return plugin;
    }

    it("Blank produces an empty file named with the title format", async () => {
        const plugin = await setup();
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        await plugin.openNoteFromTemplate(BLANK_TEMPLATE);
        const [path, content] = (plugin.app.vault.create as jest.Mock).mock.calls[0];
        expect(path).toMatch(/^Quick Notes\/Quick - \d{4}-\d{2}-\d{2} \d{2}h\d{2}\.md$/);
        expect(content).toBe("");
        expect(plugin.app.workspace.openPopoutLeaf).toHaveBeenCalledTimes(1);
    });

    it("folder template uses its name in the title and its rendered content", async () => {
        const plugin = await setup();
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        (plugin.app.vault.read as jest.Mock).mockResolvedValue("# {{title}}\n{{date}}");
        await plugin.openNoteFromTemplate(meeting);
        const [path, content]: [string, string] = (plugin.app.vault.create as jest.Mock).mock.calls[0];
        expect(path).toMatch(/^Quick Notes\/Meeting - \d{4}-\d{2}-\d{2} \d{2}h\d{2}\.md$/);
        const name = path.slice("Quick Notes/".length, -".md".length);
        expect(content).toMatch(new RegExp(`^# ${name}\\n\\d{4}-\\d{2}-\\d{2}$`));
    });

    it("folder template that was deleted shows a notice and opens nothing", async () => {
        const plugin = await setup();
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        await plugin.openNoteFromTemplate(meeting);
        expect(plugin.app.vault.create).not.toHaveBeenCalled();
        expect(plugin.app.workspace.openPopoutLeaf).not.toHaveBeenCalled();
        expect(plugin.lastTemplate).toBeNull();
    });

    it("records last used and saves", async () => {
        const plugin = await setup();
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        const save = jest.spyOn(plugin, "saveData");
        await plugin.openNoteFromTemplate(meeting);
        expect(plugin.lastTemplate).toBe("file:Templates/Meeting.md");
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ lastTemplate: "file:Templates/Meeting.md" }));
    });
});

// ── Template picker ───────────────────────────────────────────────────────

type MockModal = TemplatePickerModal & { open: jest.Mock; placeholder: string };
const modals = () => (FuzzySuggestModal as unknown as { instances: MockModal[] }).instances;

describe("startNewNote and the template picker", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        modals().length = 0;
    });

    async function setup(templatesFolder: string) {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = templatesFolder;
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        return { plugin, open };
    }

    it("opens a Default note directly when no templates folder is set", async () => {
        const { plugin, open } = await setup("");
        plugin.startNewNote();
        expect(open).toHaveBeenCalledWith(DEFAULT_TEMPLATE);
        expect(modals()).toHaveLength(0);
    });

    it("opens the list when a templates folder is set", async () => {
        const { plugin, open } = await setup("Templates");
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        plugin.startNewNote();
        expect(open).not.toHaveBeenCalled();
        const modal = modals()[0];
        expect(modal).toBeInstanceOf(TemplatePickerModal);
        expect(modal.open).toHaveBeenCalled();
        expect(modal.placeholder).toBe("Choose a template…");
        const items = modal.getItems();
        expect(items).toEqual(plugin.listTemplates());
        expect(items.map(i => modal.getItemText(i))).toEqual(["Default", "Blank", "Meeting"]);
        modal.onChooseItem(items[2]);
        expect(open).toHaveBeenCalledWith(items[2]);
    });

    it("shows a notice when the folder is missing", async () => {
        const { plugin } = await setup("Templates");
        (plugin.app.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
        const notices = (Notice as unknown as { messages: string[] }).messages;
        notices.length = 0;
        plugin.startNewNote();
        expect(notices).toContain('Templates folder "Templates" not found.');
        const modal = modals()[0];
        expect(modal.getItems().map(templateId)).toEqual(["default", "blank"]);
    });

    it("ribbon and 'Open new note' both call startNewNote", async () => {
        const plugin = makePlugin();
        const start = jest.spyOn(plugin, "startNewNote").mockImplementation(() => undefined);
        await plugin.onload();
        const [icon, tooltip, ribbonCb] = (plugin.addRibbonIcon as jest.Mock).mock.calls[0];
        expect(icon).toBe("sticky-note");
        expect(tooltip).toBe("Open new floating quick note");
        ribbonCb();
        const cmd = (plugin.addCommand as jest.Mock).mock.calls.map(c => c[0]).find(c => c.id === "open-new-note");
        cmd.callback();
        expect(start).toHaveBeenCalledTimes(2);
    });
});

// ── Per-template commands ─────────────────────────────────────────────────

describe("per-template commands", () => {
    beforeEach(() => jest.clearAllMocks());

    type Cmd = { id: string; name: string; callback: () => void };
    const added = (plugin: FloatingNotePlugin): Cmd[] => (plugin.addCommand as jest.Mock).mock.calls.map(c => c[0]);
    const removed = (plugin: FloatingNotePlugin) =>
        ((plugin as unknown as { removeCommand: jest.Mock }).removeCommand).mock.calls.map(c => c[0]);
    const vaultHandler = (plugin: FloatingNotePlugin, name: string) =>
        (plugin.app.vault.on as jest.Mock).mock.calls.find(c => c[0] === name)[1];

    async function loaded(files: string[]) {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({ templatesFolder: "Templates" });
        seedFolder(plugin, "Templates", files);
        await plugin.onload();
        return plugin;
    }

    it("registers Default and Blank commands on load", async () => {
        const plugin = await loaded([]);
        expect(added(plugin).map(c => [c.id, c.name])).toEqual(expect.arrayContaining([
            ["new-default-note", "New Default note"],
            ["new-blank-note", "New Blank note"],
        ]));
    });

    it("registers one command per folder template", async () => {
        const plugin = await loaded(["Templates/Meeting.md"]);
        const cmd = added(plugin).find(c => c.id === "new-template-meeting");
        expect(cmd?.name).toBe("New Meeting note");
    });

    it("refresh adds new templates once and removes deleted ones", async () => {
        const plugin = await loaded(["Templates/Meeting.md", "Templates/Todo.md"]);
        plugin.refreshTemplateCommands();
        plugin.refreshTemplateCommands();
        expect(added(plugin).filter(c => c.id === "new-template-todo")).toHaveLength(1);
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        plugin.refreshTemplateCommands();
        expect(removed(plugin)).toEqual(["new-template-todo"]);
    });

    it("refresh works without removeCommand (Obsidian < 1.7.2)", async () => {
        const plugin = await loaded(["Templates/Todo.md"]);
        (plugin as unknown as { removeCommand: undefined }).removeCommand = undefined;
        seedFolder(plugin, "Templates", []);
        expect(() => plugin.refreshTemplateCommands()).not.toThrow();
    });

    it("stale command shows a notice and falls back", async () => {
        const plugin = await loaded(["Templates/Meeting.md"]);
        const cmd = added(plugin).find(c => c.id === "new-template-meeting") as Cmd;
        seedFolder(plugin, "Templates", []);
        const notices = (Notice as unknown as { messages: string[] }).messages;
        notices.length = 0;
        const start = jest.spyOn(plugin, "startNewNote").mockImplementation(() => undefined);
        cmd.callback();
        expect(notices).toContain('Template "Meeting" no longer exists.');
        expect(start).toHaveBeenCalled();
    });

    it("a template command opens that template", async () => {
        const plugin = await loaded(["Templates/Meeting.md"]);
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        added(plugin).find(c => c.id === "new-template-meeting")?.callback();
        expect(open).toHaveBeenCalledWith({ kind: "file", path: "Templates/Meeting.md", name: "Meeting" });
    });

    it("vault create/delete/rename inside the templates folder triggers a refresh; outside it doesn't", async () => {
        const plugin = await loaded([]);
        const refresh = jest.spyOn(plugin, "refreshTemplateCommands");
        vaultHandler(plugin, "create")(mkTFile("Notes/x.md"));
        expect(refresh).not.toHaveBeenCalled();
        vaultHandler(plugin, "create")(mkTFile("Templates/New.md"));
        vaultHandler(plugin, "delete")(mkTFile("Templates/New.md"));
        vaultHandler(plugin, "rename")(mkTFile("Elsewhere/New.md"), "Templates/New.md");
        expect(refresh).toHaveBeenCalledTimes(3);
        // Three vault events plus the file-menu item and the layout-change sync.
        expect(plugin.registerEvent).toHaveBeenCalledTimes(5);
    });

    it("saving settings (e.g. a new templates folder) triggers a refresh", async () => {
        const plugin = await loaded([]);
        const refresh = jest.spyOn(plugin, "refreshTemplateCommands");
        plugin.settings.templatesFolder = "Other";
        await plugin.saveSettings();
        expect(refresh).toHaveBeenCalled();
    });
});

// ── Final review fixes ────────────────────────────────────────────────────

describe("final review fixes", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
    });
    afterEach(() => jest.useRealTimers());

    type Cmd = { id: string; name: string; callback: () => void };
    const added = (plugin: FloatingNotePlugin): Cmd[] => (plugin.addCommand as jest.Mock).mock.calls.map(c => c[0]);
    async function loaded(files: string[]) {
        const plugin = makePlugin();
        (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({ templatesFolder: "Templates" });
        seedFolder(plugin, "Templates", files);
        await plugin.onload();
        return plugin;
    }
    const templateCmds = (plugin: FloatingNotePlugin) => added(plugin).filter(c => c.id.startsWith("new-template-"));

    it("gives every template its own command, even with non-ASCII or punctuation-only differences", async () => {
        const plugin = await loaded(["Templates/会議.md", "Templates/メモ.md", "Templates/To-do.md", "Templates/To do.md", "Templates/Réunion.md"]);
        const cmds = templateCmds(plugin);
        expect(cmds).toHaveLength(5);
        expect(new Set(cmds.map(c => c.id)).size).toBe(5);
        expect(cmds.map(c => c.id)).toContain("new-template-会議");
        expect(cmds.map(c => c.id)).toContain("new-template-réunion");
    });

    it("keeps command ids when the templates folder is renamed", async () => {
        const plugin = await loaded(["Templates/Meeting.md"]);
        plugin.settings.templatesFolder = "Floating";
        seedFolder(plugin, "Floating", ["Floating/Meeting.md"]);
        plugin.refreshTemplateCommands();
        expect(templateCmds(plugin).map(c => c.id)).toEqual(["new-template-meeting", "new-template-meeting"]);
    });

    it("names a clashing folder template's command distinctly from the built-in", async () => {
        const plugin = await loaded(["Templates/Blank.md"]);
        expect(templateCmds(plugin).map(c => c.name)).toEqual(["New Blank (template) note"]);
    });

    it("opens the window even when saving last used fails", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        (plugin.app.vault.create as jest.Mock).mockReset().mockImplementation(async (p: string) => mkTFile(p));
        jest.spyOn(plugin, "saveData").mockRejectedValue(new Error("disk full"));
        const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
        await plugin.openNoteFromTemplate(BLANK_TEMPLATE);
        expect(plugin.app.workspace.openPopoutLeaf).toHaveBeenCalledTimes(1);
        expect(logged).toHaveBeenCalled();
        logged.mockRestore();
    });

    it("does not save when the template used is already the last used", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.lastTemplate = "blank";
        (plugin.app.vault.create as jest.Mock).mockReset().mockImplementation(async (p: string) => mkTFile(p));
        const save = jest.spyOn(plugin, "saveData");
        await plugin.openNoteFromTemplate(BLANK_TEMPLATE);
        expect(save).not.toHaveBeenCalled();
    });

    it("a leftover command for a template outside the current folder falls back", async () => {
        const plugin = await loaded(["Templates/Meeting.md"]);
        const cmd = templateCmds(plugin)[0];
        (plugin as unknown as { removeCommand: undefined }).removeCommand = undefined; // Obsidian < 1.7.2
        plugin.settings.templatesFolder = "Other";
        const start = jest.spyOn(plugin, "startNewNote").mockImplementation(() => undefined);
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        cmd.callback();
        expect(open).not.toHaveBeenCalled();
        expect(start).toHaveBeenCalled();
    });
});

// ── Menu entries (app-icon menu) ──────────────────────────────────────────

describe("menu entries", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
    });
    afterEach(() => jest.useRealTimers());

    async function setup(files: string[]) {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", files);
        return plugin;
    }

    it("lists every entry in fixed order with defaults", async () => {
        const plugin = await setup(["Templates/Todo.md", "Templates/Meeting.md"]);
        plugin.lastTemplate = "file:Templates/Todo.md"; // must not affect menu order
        const entries = plugin.listMenuEntries();
        expect(entries.map(e => e.key)).toEqual(["default", "blank", "file:Meeting", "file:Todo", "today"]);
        expect(entries.map(e => e.label)).toEqual(["New Default note", "New Blank note", "New Meeting note", "New Todo note", "Today's quick note"]);
        expect(entries.map(e => e.enabled)).toEqual([true, true, false, false, false]);
    });

    it("uses the clash label", async () => {
        const plugin = await setup(["Templates/Blank.md"]);
        expect(plugin.listMenuEntries().find(e => e.key === "file:Blank")?.label).toBe("New Blank (template) note");
    });

    it("setMenuEntryEnabled persists and refreshes", async () => {
        const plugin = await setup(["Templates/Meeting.md"]);
        const save = jest.spyOn(plugin, "saveData");
        const refresh = jest.spyOn(plugin, "refreshTemplateCommands");
        await plugin.setMenuEntryEnabled("file:Meeting", true);
        expect(plugin.menuItems).toContain("file:Meeting");
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ menuItems: expect.arrayContaining(["file:Meeting"]) }));
        expect(refresh).toHaveBeenCalled();
        await plugin.setMenuEntryEnabled("default", false);
        expect(plugin.menuItems).not.toContain("default");
    });

    it("validates saved menuItems", async () => {
        const bad = makePlugin();
        (bad as unknown as { _setSavedData: (d: object) => void })._setSavedData({ menuItems: "x" });
        await bad.loadSettings();
        expect(bad.menuItems).toEqual(["default", "blank"]);
        const mixed = makePlugin();
        (mixed as unknown as { _setSavedData: (d: object) => void })._setSavedData({ menuItems: ["blank", 3, "file:Meeting"] });
        await mixed.loadSettings();
        expect(mixed.menuItems).toEqual(["blank", "file:Meeting"]);
    });

    it("keeps a choice for a template that disappears and returns", async () => {
        const plugin = await setup(["Templates/Meeting.md"]);
        await plugin.setMenuEntryEnabled("file:Meeting", true);
        seedFolder(plugin, "Templates", []);
        expect(plugin.listMenuEntries().map(e => e.key)).not.toContain("file:Meeting");
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        expect(plugin.listMenuEntries().find(e => e.key === "file:Meeting")?.enabled).toBe(true);
    });

    it("matches a choice to a template case-insensitively", async () => {
        const plugin = await setup(["Templates/meeting.md"]);
        plugin.menuItems = ["file:Meeting"];
        expect(plugin.listMenuEntries().find(e => e.key === "file:meeting")?.enabled).toBe(true);
    });

    it("saving last used keeps menu choices", async () => {
        const plugin = await setup([]);
        plugin.menuItems = ["today"];
        (plugin.app.vault.create as jest.Mock).mockReset().mockImplementation(async (p: string) => mkTFile(p));
        const save = jest.spyOn(plugin, "saveData");
        await plugin.openNoteFromTemplate(BLANK_TEMPLATE);
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ menuItems: ["today"], lastTemplate: "blank" }));
    });

    it("each entry opens the right note", async () => {
        const plugin = await setup(["Templates/Meeting.md"]);
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        const today = jest.spyOn(plugin, "openFloatingNote").mockResolvedValue(undefined);
        const byKey = Object.fromEntries(plugin.listMenuEntries().map(e => [e.key, e]));
        byKey["default"].open();
        byKey["blank"].open();
        byKey["file:Meeting"].open();
        byKey["today"].open();
        expect(open.mock.calls.map(c => c[0])).toEqual([
            DEFAULT_TEMPLATE, BLANK_TEMPLATE, { kind: "file", path: "Templates/Meeting.md", name: "Meeting" },
        ]);
        expect(today).toHaveBeenCalledWith(false);
    });
});

// ── obsidian://floating-quick-note link ───────────────────────────────────

describe("floating-quick-note link", () => {
    beforeEach(() => jest.clearAllMocks());

    async function setup(files: string[]) {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", files);
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        const floating = jest.spyOn(plugin, "openFloatingNote").mockResolvedValue(undefined);
        const start = jest.spyOn(plugin, "startNewNote").mockImplementation(() => undefined);
        return { plugin, open, floating, start };
    }
    const link = (params: Record<string, string>) => ({ action: "floating-quick-note", ...params });

    it("registers the floating-quick-note link on load", async () => {
        const plugin = makePlugin();
        await plugin.onload();
        const [action, handler] = (plugin.registerObsidianProtocolHandler as jest.Mock).mock.calls[0];
        expect(action).toBe("floating-quick-note");
        const handle = jest.spyOn(plugin, "handleLink").mockImplementation(() => undefined);
        handler(link({ today: "true" }));
        expect(handle).toHaveBeenCalledWith(link({ today: "true" }));
    });

    it("opens today's note for ?today", async () => {
        const { plugin, floating, open } = await setup([]);
        plugin.handleLink(link({ today: "true", template: "Blank" }));
        expect(floating).toHaveBeenCalledWith(false);
        expect(open).not.toHaveBeenCalled();
    });

    it("opens a built-in by name", async () => {
        const { plugin, open } = await setup(["Templates/Default.md"]);
        plugin.handleLink(link({ template: "Blank" }));
        plugin.handleLink(link({ template: "default" }));
        expect(open.mock.calls.map(c => c[0])).toEqual([BLANK_TEMPLATE, DEFAULT_TEMPLATE]);
    });

    it("matches template names case-insensitively", async () => {
        const { plugin, open } = await setup(["Templates/Meeting.md"]);
        plugin.handleLink(link({ template: "meeting" }));
        expect(open).toHaveBeenCalledWith({ kind: "file", path: "Templates/Meeting.md", name: "Meeting" });
    });

    it("finds a template whose name has spaces and symbols", async () => {
        const { plugin, open } = await setup(["Templates/Q&A #1 ?.md"]);
        plugin.handleLink(link({ template: "Q&A #1 ?" }));
        expect(open).toHaveBeenCalledWith({ kind: "file", path: "Templates/Q&A #1 ?.md", name: "Q&A #1 ?" });
    });

    it("works for a template that is not switched on in the menu", async () => {
        const { plugin, open } = await setup(["Templates/Meeting.md"]);
        plugin.menuItems = [];
        plugin.handleLink(link({ template: "Meeting" }));
        expect(open).toHaveBeenCalled();
    });

    it("shows a notice for an unknown template", async () => {
        const { plugin, open, start } = await setup([]);
        const notices = (Notice as unknown as { messages: string[] }).messages;
        notices.length = 0;
        plugin.handleLink(link({ template: "Nope" }));
        expect(notices).toContain('Template "Nope" not found.');
        expect(open).not.toHaveBeenCalled();
        expect(start).not.toHaveBeenCalled();
    });

    it("no parameter behaves like the ribbon", async () => {
        const { plugin, start } = await setup([]);
        plugin.handleLink(link({ vault: "My Vault" }));
        expect(start).toHaveBeenCalled();
    });
});

// ── App-icon menu (Dock / taskbar) ────────────────────────────────────────

describe("app-icon menu", () => {
    const platform = Platform as { isMacOS: boolean; isWin: boolean };
    const app = remote.app as { dock: { setMenu: jest.Mock }; setUserTasks: jest.Mock; setAppUserModelId: jest.Mock; setJumpList: jest.Mock };
    const buildFromTemplate = remote.Menu.buildFromTemplate;
    beforeEach(() => {
        jest.clearAllMocks();
        platform.isMacOS = false;
        platform.isWin = false;
    });
    afterEach(() => {
        platform.isMacOS = false;
        platform.isWin = false;
    });

    async function setup(files: string[], menuItems: string[]) {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", files);
        plugin.menuItems = menuItems;
        return plugin;
    }
    const lastTemplate = () => buildFromTemplate.mock.calls.at(-1)?.[0] as Array<{ label: string; click: () => void }>;

    it("encodes vault and template names in task links", () => {
        expect(menuLink("My Vault", "file:Q&A #1")).toBe("obsidian://floating-quick-note?vault=My%20Vault&template=Q%26A%20%231&file");
        expect(menuLink("My Vault", "default")).toBe("obsidian://floating-quick-note?vault=My%20Vault&template=default");
        expect(menuLink("My Vault", "today")).toBe("obsidian://floating-quick-note?vault=My%20Vault&today");
    });

    it("sets the Dock menu on macOS with enabled entries", async () => {
        platform.isMacOS = true;
        const plugin = await setup(["Templates/Meeting.md"], ["blank", "file:Meeting"]);
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        plugin.applyAppMenu();
        const template = lastTemplate();
        expect(template.map(i => i.label)).toEqual(["New Blank note", "New Meeting note"]);
        expect(app.dock.setMenu).toHaveBeenCalledWith({ items: template });
        template[1].click();
        expect(open).toHaveBeenCalledWith({ kind: "file", path: "Templates/Meeting.md", name: "Meeting" });
        expect(app.setUserTasks).not.toHaveBeenCalled();
    });

    it("sets taskbar tasks on Windows", async () => {
        platform.isWin = true;
        const plugin = await setup(["Templates/Meeting.md"], ["file:Meeting", "today"]);
        plugin.applyAppMenu();
        expect(app.setUserTasks).toHaveBeenCalledWith([
            { program: process.execPath, arguments: menuLink("My Vault", "file:Meeting"), title: "New Meeting note",
              description: "New Meeting note", iconPath: process.execPath, iconIndex: 0 },
            { program: process.execPath, arguments: menuLink("My Vault", "today"), title: "Today's quick note",
              description: "Today's quick note", iconPath: process.execPath, iconIndex: 0 },
        ]);
        expect(app.dock.setMenu).not.toHaveBeenCalled();
    });

    it("files Windows tasks under Obsidian's own taskbar icon", async () => {
        // Without this, Windows files the tasks under Electron's default app ID: they then show
        // on the DevTools window's icon instead of Obsidian's.
        platform.isWin = true;
        const plugin = await setup([], ["default"]);
        plugin.applyAppMenu();
        plugin.onunload();
        expect(app.setAppUserModelId).toHaveBeenCalledWith("md.Obsidian");
        const idOrder = app.setAppUserModelId.mock.invocationCallOrder;
        const listOrder = [...app.setUserTasks.mock.invocationCallOrder, ...app.setJumpList.mock.invocationCallOrder]
            .sort((a, b) => a - b);
        expect(idOrder).toHaveLength(listOrder.length);
        idOrder.forEach((order, i) => expect(order).toBeLessThan(listOrder[i]));
    });

    it("leaves the app ID alone on macOS", async () => {
        platform.isMacOS = true;
        const plugin = await setup([], ["default"]);
        plugin.applyAppMenu();
        expect(app.setAppUserModelId).not.toHaveBeenCalled();
    });

    it("does nothing on Linux", async () => {
        const plugin = await setup([], ["default"]);
        plugin.applyAppMenu();
        expect(app.dock.setMenu).not.toHaveBeenCalled();
        expect(app.setUserTasks).not.toHaveBeenCalled();
    });

    it.each([["macOS", "isMacOS"], ["Windows", "isWin"]] as const)("clears the menu on unload (%s)", async (_name, flag) => {
        platform[flag] = true;
        const plugin = await setup([], ["default"]);
        plugin.onunload();
        if (flag === "isMacOS") {
            expect(buildFromTemplate).toHaveBeenLastCalledWith([]);
            expect(app.dock.setMenu).toHaveBeenCalledWith({ items: [] });
        } else {
            // An empty task list doesn't clear the taskbar menu on Windows; deleting the list does.
            expect(app.setJumpList).toHaveBeenCalledWith(null);
            expect(app.setUserTasks).not.toHaveBeenCalled();
        }
    });

    it("deletes the Windows list when every entry is switched off", async () => {
        platform.isWin = true;
        const plugin = await setup([], []);
        plugin.applyAppMenu();
        expect(app.setJumpList).toHaveBeenCalledWith(null);
        expect(app.setUserTasks).not.toHaveBeenCalled();
    });

    it("falls back to an empty task list when the list can't be deleted", async () => {
        platform.isWin = true;
        const saved = app.setJumpList;
        delete (app as { setJumpList?: jest.Mock }).setJumpList;
        try {
            const plugin = await setup([], ["default"]);
            plugin.onunload();
            expect(app.setUserTasks).toHaveBeenCalledWith([]);
        } finally {
            app.setJumpList = saved;
        }
    });

    it("rebuilds when templates or choices change", async () => {
        platform.isMacOS = true;
        const plugin = await setup(["Templates/Meeting.md"], ["default"]);
        plugin.refreshTemplateCommands();
        await plugin.setMenuEntryEnabled("file:Meeting", true);
        expect(app.dock.setMenu).toHaveBeenCalledTimes(2);
        expect(lastTemplate().map(i => i.label)).toEqual(["New Default note", "New Meeting note"]);
    });

    it("does nothing and logs once when remote is unavailable", async () => {
        platform.isMacOS = true;
        const saved = remote.app;
        remote.app = undefined;
        const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            const plugin = await setup([], ["default"]);
            expect(() => { plugin.applyAppMenu(); plugin.applyAppMenu(); }).not.toThrow();
            expect(logged).toHaveBeenCalledTimes(1);
        } finally {
            remote.app = saved;
            logged.mockRestore();
        }
    });
});

// ── Settings tab: menu toggles and Obsidian 1.13+ persistence ─────────────

describe("settings tab", () => {
    beforeEach(() => jest.clearAllMocks());

    async function setup(files: string[] = []) {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", files);
        const tab = new FloatingNoteSettingTab(plugin.app, plugin);
        return { plugin, tab };
    }

    it("menu toggles read and write menu choices", async () => {
        const { plugin, tab } = await setup(["Templates/Meeting.md"]);
        expect(tab.getControlValue("menu:blank")).toBe(true);
        expect(tab.getControlValue("menu:file:Meeting")).toBe(false);
        const enable = jest.spyOn(plugin, "setMenuEntryEnabled");
        await tab.setControlValue("menu:file:Meeting", true);
        expect(enable).toHaveBeenCalledWith("file:Meeting", true);
        expect(plugin.menuItems).toContain("file:Meeting");
    });

    it("saving a normal setting keeps last used and menu choices, and refreshes", async () => {
        const { plugin, tab } = await setup();
        plugin.lastTemplate = "blank";
        plugin.menuItems = ["today"];
        const save = jest.spyOn(plugin, "saveData");
        const refresh = jest.spyOn(plugin, "refreshTemplateCommands");
        await tab.setControlValue("noteFolder", "Inbox");
        expect(tab.getControlValue("noteFolder")).toBe("Inbox");
        expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ noteFolder: "Inbox", lastTemplate: "blank", menuItems: ["today"] }));
        expect(refresh).toHaveBeenCalled();
    });

    it("shows the folder clash warning in definitions", async () => {
        const { plugin, tab } = await setup();
        plugin.settings.noteFolder = "Templates";
        const item = tab.getSettingDefinitions()[0].items.find(i => i.name === "Templates folder");
        expect(item?.desc).toMatch(/must differ from the notes folder/);
    });

    it("refreshes the settings tab when templates change", async () => {
        const plugin = makePlugin();
        await plugin.onload();
        const tab = (plugin.addSettingTab as jest.Mock).mock.calls[0][0] as FloatingNoteSettingTab & { update?: jest.Mock };
        tab.update = jest.fn();
        plugin.refreshTemplateCommands();
        expect(tab.update).toHaveBeenCalled();
        tab.update = undefined; // Obsidian < 1.13
        expect(() => plugin.refreshTemplateCommands()).not.toThrow();
    });

    it("display() renders the menu toggles without throwing", async () => {
        const { tab } = await setup(["Templates/Meeting.md"]);
        expect(() => tab.display()).not.toThrow();
    });
});

// ── Final review fixes (app-icon menu) ────────────────────────────────────

describe("app-icon menu review fixes", () => {
    const platform = Platform as { isMacOS: boolean; isWin: boolean };
    beforeEach(() => jest.clearAllMocks());
    afterEach(() => { platform.isMacOS = false; platform.isWin = false; });

    it("a Windows entry for a folder template named Default opens that template, not the built-in", async () => {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Default.md"]);
        const link = menuLink("My Vault", "file:Default");
        const params = Object.fromEntries(new URL(link).searchParams.entries());
        const open = jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        plugin.handleLink({ action: "floating-quick-note", ...params });
        expect(open).toHaveBeenCalledWith({ kind: "file", path: "Templates/Default.md", name: "Default" });
        plugin.handleLink({ action: "floating-quick-note", template: "Default" }); // hand-typed: built-in
        expect(open).toHaveBeenLastCalledWith(DEFAULT_TEMPLATE);
    });

    it("the focused vault takes the menu back, and closing a window clears it", async () => {
        platform.isMacOS = true;
        const plugin = makePlugin();
        await plugin.onload();
        const events = (plugin.registerDomEvent as jest.Mock).mock.calls;
        const handler = (name: string) => events.find(c => c[0] === window && c[1] === name)?.[2];
        const setMenu = (remote.app as { dock: { setMenu: jest.Mock } }).dock.setMenu;
        setMenu.mockClear();
        handler("focus")();
        expect(setMenu).toHaveBeenCalledTimes(1);
        expect(remote.Menu.buildFromTemplate).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: "New Default note" })]));
        handler("beforeunload")();
        expect(remote.Menu.buildFromTemplate).toHaveBeenLastCalledWith([]);
    });
});

// ── "last used" hint in the template list ─────────────────────────────────

/** Minimal stand-in for an Obsidian HTMLElement: records classes, text and children. */
type FakeEl = { cls: string[]; text: string; children: FakeEl[]; addClass(c: string): void; setText(t: string): void;
    createDiv(o?: { cls?: string; text?: string }): FakeEl; createSpan(o?: { cls?: string; text?: string }): FakeEl };
function fakeEl(cls: string[] = [], text = ""): FakeEl {
    const el: FakeEl = {
        cls, text, children: [],
        addClass(c) { el.cls.push(c); },
        setText(t) { el.text = t; },
        createDiv(o) { const child = fakeEl(o?.cls ? [o.cls] : [], o?.text ?? ""); el.children.push(child); return child; },
        createSpan(o) { const child = fakeEl(o?.cls ? [o.cls] : [], o?.text ?? ""); el.children.push(child); return child; },
    };
    return el;
}
const allText = (el: FakeEl): string[] => [el.text, ...el.children.flatMap(allText)].filter(Boolean);

describe("template list last-used hint", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        modals().length = 0;
    });

    async function openList(lastTemplate: string | null) {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.templatesFolder = "Templates";
        seedFolder(plugin, "Templates", ["Templates/Meeting.md"]);
        plugin.lastTemplate = lastTemplate;
        jest.spyOn(plugin, "openNoteFromTemplate").mockResolvedValue(undefined);
        plugin.startNewNote();
        const modal = modals()[0];
        const render = (item: TemplateChoice) => {
            const el = fakeEl();
            modal.renderSuggestion({ item, match: { score: 0, matches: [] } }, el as unknown as HTMLElement);
            return el;
        };
        return { modal, render };
    }

    it("marks the last used template", async () => {
        const { modal, render } = await openList("file:Templates/Meeting.md");
        const [first, ...rest] = modal.getItems();
        expect(allText(render(first))).toEqual(["Meeting", "last used"]);
        for (const item of rest) expect(allText(render(item))).not.toContain("last used");
    });

    it("marks nothing when no template has been used yet", async () => {
        const { modal, render } = await openList(null);
        for (const item of modal.getItems()) expect(allText(render(item))).not.toContain("last used");
    });

    it("keeps search on the template name only", async () => {
        const { modal } = await openList("file:Templates/Meeting.md");
        expect(modal.getItemText(modal.getItems()[0])).toBe("Meeting");
    });
});


// ── Float an existing note ────────────────────────────────────────────────

describe("float an existing note", () => {
    const secondScreen = { workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        (Notice as unknown as { messages: string[] }).messages = [];
        (remote as { screen?: unknown }).screen = {
            getCursorScreenPoint: () => ({ x: 2500, y: 300 }),
            getDisplayNearestPoint: () => secondScreen,
        };
    });
    afterEach(() => {
        delete (remote as { screen?: unknown }).screen;
        jest.useRealTimers();
    });

    async function setupPlugin() {
        const plugin = makePlugin();
        await plugin.loadSettings();
        plugin.settings.windowWidth = 600;
        plugin.settings.windowHeight = 700;
        return plugin;
    }
    function mainLeaf(path = "Notes/Agenda.md"): WorkspaceLeaf {
        const leaf = new WorkspaceLeaf();
        (leaf.view as unknown as { file: TFile | null }).file = mkTFile(path);
        return leaf;
    }
    const workspace = (plugin: FloatingNotePlugin) =>
        plugin.app.workspace as unknown as { moveLeafToPopout: jest.Mock; openPopoutLeaf: jest.Mock };

    it("moves a main-window tab into a floating window with the note settings", async () => {
        const plugin = await setupPlugin();
        const leaf = mainLeaf();
        expect(plugin.floatLeaf(leaf)).toBe(true);
        expect(workspace(plugin).moveLeafToPopout).toHaveBeenCalledWith(leaf,
            { size: { width: 600, height: 700 }, x: 2900, y: 350 });
        jest.advanceTimersByTime(200);
        expect(mockWin.setAlwaysOnTop).toHaveBeenCalledWith(true, "floating");
    });

    it("only floats tabs in the main window's main area that show a file", async () => {
        const plugin = await setupPlugin();
        const elsewhere = mainLeaf();
        (elsewhere.getRoot as jest.Mock).mockReturnValue({ kind: "sidebar or popout" });
        const empty = new WorkspaceLeaf();
        expect(plugin.canFloat(elsewhere)).toBe(false);
        expect(plugin.canFloat(empty)).toBe(false);
        expect(plugin.canFloat(null)).toBe(false);
        expect(plugin.floatLeaf(elsewhere)).toBe(false);
        expect(plugin.floatLeaf(empty)).toBe(false);
        expect(workspace(plugin).moveLeafToPopout).not.toHaveBeenCalled();
        expect(plugin.canFloat(mainLeaf())).toBe(true);
    });

    it("keeps the cursor where it was in a moved note", async () => {
        const plugin = await setupPlugin();
        const leaf = mainLeaf();
        plugin.floatLeaf(leaf);
        jest.advanceTimersByTime(200);
        const editor = (leaf.view as unknown as { editor: { setCursor: jest.Mock; focus: jest.Mock } }).editor;
        expect(editor.setCursor).not.toHaveBeenCalled();
        expect(editor.focus).toHaveBeenCalled();
    });

    describe("command", () => {
        async function command(plugin: FloatingNotePlugin) {
            await plugin.onload();
            const calls = (plugin.addCommand as unknown as jest.Mock).mock.calls as Array<[{ id: string; name: string; checkCallback?: (checking: boolean) => boolean }]>;
            const cmd = calls.map(c => c[0]).find(c => c.id === "float-current-note");
            if (!cmd?.checkCallback) throw new Error("float-current-note with a checkCallback not registered");
            return cmd as { name: string; checkCallback: (checking: boolean) => boolean };
        }
        const activeView = (plugin: FloatingNotePlugin, leaf: WorkspaceLeaf | null) =>
            (plugin.app.workspace as unknown as { getActiveViewOfType: jest.Mock })
                .getActiveViewOfType.mockReturnValue(leaf ? { leaf } : null);

        it("floats the tab you're in", async () => {
            const plugin = await setupPlugin();
            const cmd = await command(plugin);
            expect(cmd.name).toBe("Open current note in floating window");
            const leaf = mainLeaf();
            activeView(plugin, leaf);
            expect(cmd.checkCallback(true)).toBe(true);
            expect(workspace(plugin).moveLeafToPopout).not.toHaveBeenCalled();
            cmd.checkCallback(false);
            expect(workspace(plugin).moveLeafToPopout).toHaveBeenCalledWith(leaf, expect.anything());
        });

        it("isn't available in a floating window or without a file", async () => {
            const plugin = await setupPlugin();
            const cmd = await command(plugin);
            const floating = mainLeaf();
            (floating.getRoot as jest.Mock).mockReturnValue({ kind: "popout" });
            activeView(plugin, floating);
            expect(cmd.checkCallback(true)).toBe(false);
            activeView(plugin, null);
            expect(cmd.checkCallback(true)).toBe(false);
            expect(cmd.checkCallback(false)).toBe(false);
            expect(workspace(plugin).moveLeafToPopout).not.toHaveBeenCalled();
        });
    });

    describe("right-click menu", () => {
        type Item = { title?: string; icon?: string; click?: () => unknown };
        async function fileMenu(plugin: FloatingNotePlugin) {
            await plugin.onload();
            plugin.settings.windowWidth = 600; // onload reloads the settings
            plugin.settings.windowHeight = 700;
            const on = (plugin.app.workspace as unknown as { on: jest.Mock }).on;
            const call = on.mock.calls.find(c => c[0] === "file-menu");
            if (!call) throw new Error("no file-menu handler");
            const handler = call[1] as (menu: unknown, file: unknown, source: string, leaf?: WorkspaceLeaf) => void;
            return (file: unknown, source: string, leaf?: WorkspaceLeaf) => {
                const items: Item[] = [];
                const menu = {
                    addItem(cb: (item: unknown) => void) {
                        const item: Item = {};
                        const api = {
                            setTitle(t: string) { item.title = t; return api; },
                            setIcon(i: string) { item.icon = i; return api; },
                            onClick(fn: () => unknown) { item.click = fn; return api; },
                        };
                        cb(api);
                        items.push(item);
                        return menu;
                    },
                };
                handler(menu, file, source, leaf);
                return items;
            };
        }
        const rootLeaves = (plugin: FloatingNotePlugin, leaves: WorkspaceLeaf[]) =>
            (plugin.app.workspace as unknown as { iterateRootLeaves: jest.Mock })
                .iterateRootLeaves.mockImplementation((cb: (leaf: WorkspaceLeaf) => void) => leaves.forEach(cb));
        const activeView = (plugin: FloatingNotePlugin, leaf: WorkspaceLeaf | null) =>
            (plugin.app.workspace as unknown as { getActiveViewOfType: jest.Mock })
                .getActiveViewOfType.mockReturnValue(leaf ? { leaf } : null);

        it("adds the item to a tab's menu and moves that tab", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const leaf = mainLeaf();
            const items = open((leaf.view as unknown as { file: TFile }).file, "tab-header", leaf);
            expect(items).toEqual([expect.objectContaining({ title: "Open in floating window", icon: "sticky-note" })]);
            void items[0].click?.();
            expect(workspace(plugin).moveLeafToPopout).toHaveBeenCalledWith(leaf, expect.anything());
        });

        it("adds nothing for a tab in a sidebar or another window, or for a folder", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const sidebar = mainLeaf();
            (sidebar.getRoot as jest.Mock).mockReturnValue((plugin.app.workspace as unknown as { leftSplit: unknown }).leftSplit);
            expect(open((sidebar.view as unknown as { file: TFile }).file, "tab-header", sidebar)).toEqual([]);
            expect(open(mkTFolder("Notes"), "file-explorer-context-menu")).toEqual([]);
        });

        it("moves the active tab when the file is open in several main-window tabs", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const first = mainLeaf("Notes/Agenda.md");
            const second = mainLeaf("Notes/Agenda.md");
            (second.view as unknown as { file: TFile }).file = (first.view as unknown as { file: TFile }).file;
            rootLeaves(plugin, [first, second]);
            activeView(plugin, second);
            const items = open((first.view as unknown as { file: TFile }).file, "file-explorer-context-menu");
            await items[0].click?.();
            expect(workspace(plugin).moveLeafToPopout).toHaveBeenCalledWith(second, expect.anything());
        });

        it("moves the first main-window tab showing the file when the active tab shows another", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const other = mainLeaf("Notes/Other.md");
            const agenda = mainLeaf("Notes/Agenda.md");
            rootLeaves(plugin, [other, agenda]);
            activeView(plugin, other);
            const items = open((agenda.view as unknown as { file: TFile }).file, "file-explorer-context-menu");
            await items[0].click?.();
            expect(workspace(plugin).moveLeafToPopout).toHaveBeenCalledWith(agenda, expect.anything());
        });

        it("floats the clicked note, not the graph tab, from a local graph's node menu", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const graph = mainLeaf("Notes/Hub.md"); // a local graph is a FileView for its centre note
            const node = mkTFile("Notes/Agenda.md");
            rootLeaves(plugin, [graph]);
            const items = open(node, "graph-context-menu", graph);
            expect(items).toHaveLength(1);
            await items[0].click?.();
            expect(workspace(plugin).moveLeafToPopout).not.toHaveBeenCalled();
            const popout = workspace(plugin).openPopoutLeaf.mock.results[0].value as WorkspaceLeaf;
            expect(popout.openFile).toHaveBeenCalledWith(node, expect.anything());
        });

        it("loads and moves a main-window tab Obsidian hasn't loaded yet", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const file = mkTFile("Notes/Agenda.md");
            const deferred = new WorkspaceLeaf();
            deferred.view = {} as never; // not a FileView until loaded
            (deferred.getViewState as jest.Mock).mockReturnValue({ type: "markdown", state: { file: "Notes/Agenda.md" } });
            (deferred.loadIfDeferred as jest.Mock).mockImplementation(() => {
                const loaded = mainLeaf("Notes/Agenda.md");
                deferred.view = loaded.view;
                return Promise.resolve();
            });
            rootLeaves(plugin, [deferred]);
            const items = open(file, "file-explorer-context-menu");
            await items[0].click?.();
            expect(deferred.loadIfDeferred).toHaveBeenCalled();
            expect(workspace(plugin).moveLeafToPopout).toHaveBeenCalledWith(deferred, expect.anything());
            expect(workspace(plugin).openPopoutLeaf).not.toHaveBeenCalled();
        });

        it("opens a new floating window when the file isn't open in the main window", async () => {
            const plugin = await setupPlugin();
            const open = await fileMenu(plugin);
            const floating = mainLeaf("Notes/Agenda.md");
            (floating.getRoot as jest.Mock).mockReturnValue({ kind: "popout" });
            rootLeaves(plugin, [floating]);
            const file = (floating.view as unknown as { file: TFile }).file;
            const items = open(file, "file-explorer-context-menu");
            await items[0].click?.();
            expect(workspace(plugin).moveLeafToPopout).not.toHaveBeenCalled();
            expect(workspace(plugin).openPopoutLeaf).toHaveBeenCalledWith({ size: { width: 600, height: 700 }, x: 2900, y: 350 });
            const popout = workspace(plugin).openPopoutLeaf.mock.results[0].value as WorkspaceLeaf;
            expect(popout.openFile).toHaveBeenCalledWith(file, expect.anything());
        });
    });

    it("shows a notice and leaves the tab when moving fails", async () => {
        const plugin = await setupPlugin();
        workspace(plugin).moveLeafToPopout.mockImplementation(() => { throw new Error("no popouts"); });
        expect(plugin.floatLeaf(mainLeaf())).toBe(false);
        expect((Notice as unknown as { messages: string[] }).messages)
            .toContain("Could not open this note in a floating window.");
        jest.advanceTimersByTime(200);
        expect(mockWin.setAlwaysOnTop).not.toHaveBeenCalled();
    });
});


// ── Move a floating note back to the main window ─────────────────────────

describe("move to main window", () => {
    type Ws = {
        getMostRecentLeaf: jest.Mock; createLeafInParent: jest.Mock; revealLeaf: jest.Mock;
        setActiveLeaf: jest.Mock; rootSplit: unknown; leftSplit: unknown; rightSplit: unknown;
    };
    const ws = (plugin: FloatingNotePlugin) => plugin.app.workspace as unknown as Ws;
    beforeEach(() => {
        jest.clearAllMocks();
        (Notice as unknown as { messages: string[] }).messages = [];
    });

    async function setupPlugin() {
        const plugin = makePlugin();
        await plugin.loadSettings();
        return plugin;
    }
    function fileLeaf(root: unknown, path = "Notes/Agenda.md"): WorkspaceLeaf {
        const leaf = new WorkspaceLeaf();
        (leaf.view as unknown as { file: TFile | null }).file = mkTFile(path);
        (leaf.getRoot as jest.Mock).mockReturnValue(root);
        return leaf;
    }
    const POPOUT = { kind: "popout window" };

    it("opens the note in a new main-window tab next to the last one, then closes the floating tab", async () => {
        const plugin = await setupPlugin();
        const floating = fileLeaf(POPOUT);
        (floating.getViewState as jest.Mock).mockReturnValue({ type: "markdown", state: { file: "Notes/Agenda.md", mode: "source" } });
        (floating.getEphemeralState as jest.Mock).mockReturnValue({ cursor: { from: { line: 3, ch: 1 } }, scroll: 12 });
        const tabs = { children: [] as unknown[] };
        const last = fileLeaf(ws(plugin).rootSplit, "Notes/Other.md");
        (last as unknown as { parent: unknown }).parent = tabs;
        tabs.children = [new WorkspaceLeaf(), last, new WorkspaceLeaf()];
        ws(plugin).getMostRecentLeaf.mockReturnValue(last);

        expect(await plugin.unfloatLeaf(floating)).toBe(true);

        expect(ws(plugin).getMostRecentLeaf).toHaveBeenCalledWith(ws(plugin).rootSplit);
        expect(ws(plugin).createLeafInParent).toHaveBeenCalledWith(tabs, 2);
        const created = ws(plugin).createLeafInParent.mock.results[0].value as WorkspaceLeaf;
        expect(created.setViewState).toHaveBeenCalledWith(
            { type: "markdown", state: { file: "Notes/Agenda.md", mode: "source" }, active: true },
            { cursor: { from: { line: 3, ch: 1 } }, scroll: 12 });
        expect(floating.detach).toHaveBeenCalled();
        expect((created.setViewState as jest.Mock).mock.invocationCallOrder[0])
            .toBeLessThan((floating.detach as jest.Mock).mock.invocationCallOrder[0]);
        expect(ws(plugin).revealLeaf).toHaveBeenCalledWith(created);
    });

    it("reuses an empty main-window tab instead of adding one next to it", async () => {
        const plugin = await setupPlugin();
        const empty = new WorkspaceLeaf();
        empty.view = { getViewType: () => "empty" } as never;
        ws(plugin).getMostRecentLeaf.mockReturnValue(empty);
        const floating = fileLeaf(POPOUT);
        expect(await plugin.unfloatLeaf(floating)).toBe(true);
        expect(ws(plugin).createLeafInParent).not.toHaveBeenCalled();
        expect(empty.setViewState).toHaveBeenCalled();
        expect(floating.detach).toHaveBeenCalled();
    });

    it("leaves a reused empty tab in place when the move fails", async () => {
        const plugin = await setupPlugin();
        const empty = new WorkspaceLeaf();
        empty.view = { getViewType: () => "empty" } as never;
        (empty.setViewState as jest.Mock).mockRejectedValue(new Error("view failed"));
        ws(plugin).getMostRecentLeaf.mockReturnValue(empty);
        const floating = fileLeaf(POPOUT);
        expect(await plugin.unfloatLeaf(floating)).toBe(false);
        expect(empty.detach).not.toHaveBeenCalled();
        expect(floating.detach).not.toHaveBeenCalled();
    });

    it("opens it at the start of the main area when the main window has no tab", async () => {
        const plugin = await setupPlugin();
        await plugin.unfloatLeaf(fileLeaf(POPOUT));
        expect(ws(plugin).createLeafInParent).toHaveBeenCalledWith(ws(plugin).rootSplit, 0);
    });

    it("keeps the floating tab when the main window can't open the note", async () => {
        const plugin = await setupPlugin();
        const floating = fileLeaf(POPOUT);
        const created = new WorkspaceLeaf();
        (created.setViewState as jest.Mock).mockRejectedValue(new Error("view failed"));
        ws(plugin).createLeafInParent.mockReturnValueOnce(created);
        expect(await plugin.unfloatLeaf(floating)).toBe(false);
        expect(floating.detach).not.toHaveBeenCalled();
        expect(created.detach).toHaveBeenCalled();
        expect((Notice as unknown as { messages: string[] }).messages).toContain("Could not move this note to the main window.");
    });

    describe("command and tab menu", () => {
        type Item = { title?: string; click?: () => unknown };
        async function loaded() {
            const plugin = await setupPlugin();
            await plugin.onload();
            return plugin;
        }
        function command(plugin: FloatingNotePlugin) {
            const calls = (plugin.addCommand as unknown as jest.Mock).mock.calls as Array<[{ id: string; name: string; checkCallback?: (c: boolean) => boolean }]>;
            const cmd = calls.map(c => c[0]).find(c => c.id === "unfloat-current-note");
            if (!cmd?.checkCallback) throw new Error("unfloat-current-note with a checkCallback not registered");
            return cmd as { name: string; checkCallback: (c: boolean) => boolean };
        }
        function menuFor(plugin: FloatingNotePlugin, file: unknown, source: string, leaf?: WorkspaceLeaf): Item[] {
            const on = (plugin.app.workspace as unknown as { on: jest.Mock }).on;
            const handler = on.mock.calls.find(c => c[0] === "file-menu")?.[1] as (m: unknown, f: unknown, s: string, l?: WorkspaceLeaf) => void;
            const items: Item[] = [];
            const menu = {
                addItem(cb: (item: unknown) => void) {
                    const item: Item = {};
                    const api = {
                        setTitle(t: string) { item.title = t; return api; },
                        setIcon() { return api; },
                        onClick(fn: () => unknown) { item.click = fn; return api; },
                    };
                    cb(api);
                    items.push(item);
                    return menu;
                },
            };
            handler(menu, file, source, leaf);
            return items;
        }
        const activeView = (plugin: FloatingNotePlugin, leaf: WorkspaceLeaf | null) =>
            (plugin.app.workspace as unknown as { getActiveViewOfType: jest.Mock })
                .getActiveViewOfType.mockReturnValue(leaf ? { leaf } : null);

        it("moves the floating tab you're in back with the command", async () => {
            const plugin = await loaded();
            const cmd = command(plugin);
            expect(cmd.name).toBe("Move floating note to main window");
            const floating = fileLeaf(POPOUT);
            activeView(plugin, floating);
            expect(cmd.checkCallback(true)).toBe(true);
            expect(ws(plugin).createLeafInParent).not.toHaveBeenCalled();
            cmd.checkCallback(false);
            await Promise.resolve();
            expect(ws(plugin).createLeafInParent).toHaveBeenCalled();
        });

        it("doesn't offer the command in the main window", async () => {
            const plugin = await loaded();
            activeView(plugin, fileLeaf(ws(plugin).rootSplit));
            expect(command(plugin).checkCallback(true)).toBe(false);
            activeView(plugin, null);
            expect(command(plugin).checkCallback(true)).toBe(false);
        });

        it("offers only \"Move to main window\" on a tab in a separate window", async () => {
            const plugin = await loaded();
            const floating = fileLeaf(POPOUT);
            const items = menuFor(plugin, (floating.view as unknown as { file: TFile }).file, "tab-header", floating);
            expect(items.map(i => i.title)).toEqual(["Move to main window"]);
            await items[0].click?.();
            expect(floating.detach).toHaveBeenCalled();
        });

        it("offers no move back on a graph node inside a floating window", async () => {
            const plugin = await loaded();
            const graph = fileLeaf(POPOUT, "Notes/Hub.md");
            const items = menuFor(plugin, mkTFile("Notes/Agenda.md"), "graph-context-menu", graph);
            expect(items.map(i => i.title)).not.toContain("Move to main window");
        });
    });

    it("only moves file tabs that are in a separate window", async () => {
        const plugin = await setupPlugin();
        for (const root of [ws(plugin).rootSplit, ws(plugin).leftSplit, ws(plugin).rightSplit]) {
            const leaf = fileLeaf(root);
            expect(plugin.canUnfloat(leaf)).toBe(false);
            expect(await plugin.unfloatLeaf(leaf)).toBe(false);
        }
        const empty = new WorkspaceLeaf();
        (empty.getRoot as jest.Mock).mockReturnValue(POPOUT);
        expect(plugin.canUnfloat(empty)).toBe(false);
        expect(plugin.canUnfloat(null)).toBe(false);
        expect(plugin.canUnfloat(fileLeaf(POPOUT))).toBe(true);
        expect(ws(plugin).createLeafInParent).not.toHaveBeenCalled();
    });
});


// ── Controls inside the floating window ──────────────────────────────────

describe("window controls", () => {
    const POPOUT = { kind: "popout window" };
    function fakeWindow(opacity = 1, onTop = true) {
        const win = {
            opacity, onTop,
            getOpacity: jest.fn(() => win.opacity),
            setOpacity: jest.fn((o: number) => { win.opacity = o; }),
            isAlwaysOnTop: jest.fn(() => win.onTop),
            setAlwaysOnTop: jest.fn((flag: boolean) => { win.onTop = flag; }),
        };
        return win;
    }
    function floatingLeaf(win: unknown, root: unknown = POPOUT): WorkspaceLeaf {
        const leaf = new WorkspaceLeaf();
        (leaf.view as unknown as { file: TFile }).file = mkTFile("Notes/Agenda.md");
        (leaf.view as unknown as { containerEl: { win: { electronWindow: unknown } } }).containerEl.win.electronWindow = win;
        (leaf.getRoot as jest.Mock).mockReturnValue(root);
        return leaf;
    }
    async function setupPlugin() {
        const plugin = makePlugin();
        await plugin.loadSettings();
        return plugin;
    }

    it("makes a solid window see-through at the see-through level, and solid again", async () => {
        const plugin = await setupPlugin();
        const win = fakeWindow(1);
        const leaf = floatingLeaf(win);
        plugin.toggleSeeThrough(leaf);
        expect(win.setOpacity).toHaveBeenLastCalledWith(0.5);
        plugin.toggleSeeThrough(leaf);
        expect(win.setOpacity).toHaveBeenLastCalledWith(1);
    });

    it("uses the see-through level from settings", async () => {
        const plugin = await setupPlugin();
        plugin.settings.seeThroughLevel = 70;
        const win = fakeWindow(1);
        plugin.toggleSeeThrough(floatingLeaf(win));
        expect(win.setOpacity).toHaveBeenLastCalledWith(0.7);
    });

    it("makes a window that opened see-through solid on the first press", async () => {
        const plugin = await setupPlugin();
        const win = fakeWindow(0.8);
        plugin.toggleSeeThrough(floatingLeaf(win));
        expect(win.setOpacity).toHaveBeenLastCalledWith(1);
    });

    it("flips always on top both ways at the floating level", async () => {
        const plugin = await setupPlugin();
        const win = fakeWindow(1, true);
        const leaf = floatingLeaf(win);
        plugin.toggleAlwaysOnTop(leaf);
        expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false, "floating");
        plugin.toggleAlwaysOnTop(leaf);
        expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true, "floating");
    });

    it("does nothing when the window can't be reached", async () => {
        const plugin = await setupPlugin();
        expect(() => plugin.toggleSeeThrough(floatingLeaf(undefined))).not.toThrow();
        expect(() => plugin.toggleAlwaysOnTop(floatingLeaf({}))).not.toThrow();
    });

    it("offers both commands only in a separate window and toggles that window", async () => {
        const plugin = await setupPlugin();
        await plugin.onload();
        const calls = (plugin.addCommand as unknown as jest.Mock).mock.calls as Array<[{ id: string; name: string; checkCallback?: (c: boolean) => boolean }]>;
        const byId = (id: string) => {
            const cmd = calls.map(c => c[0]).find(c => c.id === id);
            if (!cmd?.checkCallback) throw new Error(`${id} with a checkCallback not registered`);
            return cmd as { name: string; checkCallback: (c: boolean) => boolean };
        };
        const seeThrough = byId("toggle-see-through");
        const onTop = byId("toggle-always-on-top");
        expect(seeThrough.name).toBe("Toggle see-through");
        expect(onTop.name).toBe("Toggle always on top");
        const active = (leaf: WorkspaceLeaf | null) =>
            (plugin.app.workspace as unknown as { getActiveViewOfType: jest.Mock })
                .getActiveViewOfType.mockReturnValue(leaf ? { leaf } : null);
        const win = fakeWindow(1, true);
        active(floatingLeaf(win));
        expect(seeThrough.checkCallback(true)).toBe(true);
        expect(win.setOpacity).not.toHaveBeenCalled();
        seeThrough.checkCallback(false);
        onTop.checkCallback(false);
        expect(win.setOpacity).toHaveBeenCalledWith(0.5);
        expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false, "floating");
        active(floatingLeaf(fakeWindow(), (plugin.app.workspace as unknown as { rootSplit: unknown }).rootSplit));
        expect(seeThrough.checkCallback(true)).toBe(false);
        expect(onTop.checkCallback(true)).toBe(false);
        active(null);
        expect(seeThrough.checkCallback(true)).toBe(false);
    });

    describe("eye button", () => {
        type Action = jest.Mock<{ remove: jest.Mock }, [string, string, () => unknown]>;
        const actionOf = (leaf: WorkspaceLeaf) => (leaf.view as unknown as { addAction: Action }).addAction;
        const allLeaves = (plugin: FloatingNotePlugin, leaves: WorkspaceLeaf[]) =>
            (plugin.app.workspace as unknown as { iterateAllLeaves: jest.Mock })
                .iterateAllLeaves.mockImplementation((cb: (leaf: WorkspaceLeaf) => void) => leaves.forEach(cb));
        const rootSplit = (plugin: FloatingNotePlugin) => (plugin.app.workspace as unknown as { rootSplit: unknown }).rootSplit;
        const leftSplit = (plugin: FloatingNotePlugin) => (plugin.app.workspace as unknown as { leftSplit: unknown }).leftSplit;

        it("adds one eye button to notes in a separate window only", async () => {
            const plugin = await setupPlugin();
            const floating = floatingLeaf(fakeWindow());
            const main = floatingLeaf(fakeWindow(), rootSplit(plugin));
            const sidebar = floatingLeaf(fakeWindow(), leftSplit(plugin));
            allLeaves(plugin, [floating, main, sidebar]);
            plugin.syncWindowButtons();
            plugin.syncWindowButtons();
            expect(actionOf(floating)).toHaveBeenCalledTimes(1);
            expect(actionOf(floating)).toHaveBeenCalledWith("eye", "Toggle see-through", expect.any(Function));
            expect(actionOf(main)).not.toHaveBeenCalled();
            expect(actionOf(sidebar)).not.toHaveBeenCalled();
        });

        it("toggles see-through for that note's window when clicked", async () => {
            const plugin = await setupPlugin();
            const win = fakeWindow(1);
            const floating = floatingLeaf(win);
            allLeaves(plugin, [floating]);
            plugin.syncWindowButtons();
            void actionOf(floating).mock.calls[0][2]();
            expect(win.setOpacity).toHaveBeenCalledWith(0.5);
        });

        it("removes the button when the note moves back or closes", async () => {
            const plugin = await setupPlugin();
            const moving = floatingLeaf(fakeWindow());
            const closing = floatingLeaf(fakeWindow());
            allLeaves(plugin, [moving, closing]);
            plugin.syncWindowButtons();
            const movingButton = actionOf(moving).mock.results[0].value;
            const closingButton = actionOf(closing).mock.results[0].value;
            (moving.getRoot as jest.Mock).mockReturnValue(rootSplit(plugin));
            allLeaves(plugin, [moving]);
            plugin.syncWindowButtons();
            expect(movingButton.remove).toHaveBeenCalled();
            expect(closingButton.remove).toHaveBeenCalled();
        });

        it("syncs on layout changes and removes every button when the plugin turns off", async () => {
            const plugin = await setupPlugin();
            await plugin.onload();
            const floating = floatingLeaf(fakeWindow());
            allLeaves(plugin, [floating]);
            const on = (plugin.app.workspace as unknown as { on: jest.Mock }).on;
            const layoutChange = on.mock.calls.find(c => c[0] === "layout-change")?.[1] as (() => void) | undefined;
            expect(layoutChange).toBeDefined();
            layoutChange?.();
            expect(actionOf(floating)).toHaveBeenCalledTimes(1);
            plugin.onunload();
            expect(actionOf(floating).mock.results[0].value.remove).toHaveBeenCalled();
        });
    });

    it("loads the see-through level within 30–90 and defaults to 50", async () => {
        for (const [saved, expected] of [[10, 30], [120, 90], ["70", 50], [65, 65]] as const) {
            const plugin = makePlugin();
            (plugin as unknown as { _setSavedData: (d: object) => void })._setSavedData({ seeThroughLevel: saved });
            await plugin.loadSettings();
            expect(plugin.settings.seeThroughLevel).toBe(expected);
        }
    });

    it("shows the see-through level in the Window settings", async () => {
        const plugin = await setupPlugin();
        const groups = new FloatingNoteSettingTab(plugin.app, plugin).getSettingDefinitions();
        const item = groups.find(g => g.heading === "Window")?.items.find(i => i.control.key === "seeThroughLevel");
        expect(item?.name).toBe("See-through level (%)");
        expect(item?.control).toEqual({ type: "slider", key: "seeThroughLevel", min: 30, max: 90, step: 5 });
    });
});
