// Mock for the 'obsidian' module
// Provides minimal stubs for all APIs used by main.ts

import { EventEmitter } from "events";

// ── moment stub ────────────────────────────────────────────────────────────
// We use the real moment library via jest's actual resolvers outside this mock,
// but the plugin imports moment from 'obsidian', so we proxy it here.
// eslint-disable-next-line @typescript-eslint/no-var-requires
export const moment = require("moment");

// ── Platform (tests flip these) ───────────────────────────────────────────
export const Platform = { isMacOS: false, isWin: false };

// ── TFile ─────────────────────────────────────────────────────────────────
export class TFile {
    path: string;
    name: string;
    basename: string;
    extension: string;
    constructor(path: string) {
        this.path = path;
        this.name = path.split("/").pop() ?? path;
        const dot = this.name.lastIndexOf(".");
        this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
        this.extension = dot > 0 ? this.name.slice(dot + 1) : "";
    }
}

// ── TFolder ───────────────────────────────────────────────────────────────
export class TFolder {
    path: string;
    name: string;
    children: Array<TFile | TFolder>;
    constructor(path: string, children: Array<TFile | TFolder> = []) {
        this.path = path;
        this.name = path.split("/").pop() ?? path;
        this.children = children;
    }
}

// ── normalizePath (same rules as Obsidian's) ──────────────────────────────
export function normalizePath(path: string): string {
    const cleaned = path.replace(/[\\/]+/g, "/").replace(/^\/+|\/+$/g, "");
    return cleaned === "" ? "/" : cleaned;
}

// ── Notice ────────────────────────────────────────────────────────────────
export class Notice {
    /** Every message shown, oldest first, so tests can assert on user-facing text. */
    static messages: string[] = [];
    message: string;
    constructor(message: string, _timeout?: number) {
        this.message = message;
        Notice.messages.push(message);
    }
}

// ── WorkspaceLeaf stub ────────────────────────────────────────────────────
// ── Views and leaves ──────────────────────────────────────────────────────
/** The main window's main area; leaves report it from getRoot() unless a test says otherwise. */
export const ROOT_SPLIT = { kind: "rootSplit" };
export const LEFT_SPLIT = { kind: "leftSplit" };
export const RIGHT_SPLIT = { kind: "rightSplit" };

export class FileView {
        file: TFile | null = null;
        addAction = jest.fn((_icon: string, _title: string, _cb: () => unknown) => ({ remove: jest.fn() }));
        getViewType(): string { return "markdown"; }
}
export class MarkdownView extends FileView {
        editor = {
            lastLine: jest.fn().mockReturnValue(2),
            getLine: jest.fn().mockReturnValue("Existing text"),
            setCursor: jest.fn(),
            focus: jest.fn(),
        };
        containerEl = {
            /** Obsidian puts each window's BrowserWindow on its DOM window as `electronWindow`. */
            win: { electronWindow: undefined as unknown },
            ownerDocument: {
                defaultView: { focus: jest.fn() },
                hasFocus: jest.fn().mockReturnValue(true),
                documentElement: {
                    setCssProps: jest.fn(),
                },
            },
        };
}
export class WorkspaceLeaf {
    view: FileView = new MarkdownView();
    openFile = jest.fn().mockResolvedValue(undefined);
    getRoot = jest.fn((): unknown => ROOT_SPLIT);
    getViewState = jest.fn((): { type: string; state?: Record<string, unknown> } => ({ type: "empty", state: {} }));
    loadIfDeferred = jest.fn().mockResolvedValue(undefined);
    getEphemeralState = jest.fn((): Record<string, unknown> => ({}));
    setViewState = jest.fn().mockResolvedValue(undefined);
    detach = jest.fn();
    parent: unknown = null;
}

// ── App stub ──────────────────────────────────────────────────────────────
export class App {
    workspace = {
        setActiveLeaf: jest.fn(),
        onLayoutReady: jest.fn((cb: () => void) => cb()),
        openPopoutLeaf: jest.fn().mockReturnValue(new WorkspaceLeaf()),
        rootSplit: ROOT_SPLIT,
        leftSplit: LEFT_SPLIT,
        rightSplit: RIGHT_SPLIT,
        getMostRecentLeaf: jest.fn((): unknown => null),
        createLeafInParent: jest.fn((): unknown => new WorkspaceLeaf()),
        revealLeaf: jest.fn().mockResolvedValue(undefined),
        moveLeafToPopout: jest.fn(),
        getActiveViewOfType: jest.fn((): unknown => null),
        iterateRootLeaves: jest.fn(),
        iterateAllLeaves: jest.fn(),
        on: jest.fn((name: string, cb: (...args: unknown[]) => void) => ({ name, cb })),
    };
    vault = {
        getAbstractFileByPath: jest.fn().mockReturnValue(null),
        create: jest.fn(),
        createFolder: jest.fn().mockResolvedValue(undefined),
        read: jest.fn().mockResolvedValue(""),
        getName: jest.fn(() => "My Vault"),
        on: jest.fn((name: string, cb: (...args: unknown[]) => void) => ({ name, cb })),
    };
}

// ── Plugin base class ─────────────────────────────────────────────────────
export class Plugin extends EventEmitter {
    app: App;
    manifest: Record<string, unknown>;

    // Stored data backing loadData / saveData
    private _data: Record<string, unknown> = {};

    constructor(app: App, manifest: Record<string, unknown> = {}) {
        super();
        this.app = app;
        this.manifest = manifest;
    }

    async loadData(): Promise<Record<string, unknown>> {
        return this._data;
    }

    async saveData(data: Record<string, unknown>): Promise<void> {
        this._data = { ...data };
    }

    /** Seed saved data for migration tests */
    _setSavedData(data: Record<string, unknown>) {
        this._data = { ...data };
    }

    addCommand = jest.fn();
    removeCommand: jest.Mock | undefined = jest.fn();
    registerEvent = jest.fn();
    registerObsidianProtocolHandler = jest.fn();
    registerDomEvent = jest.fn();
    addRibbonIcon = jest.fn();
    addSettingTab = jest.fn();
}

// ── FuzzySuggestModal stub ────────────────────────────────────────────────
export class FuzzySuggestModal<T> {
    /** Every modal constructed, newest last, so tests can reach the one the plugin opened. */
    static instances: FuzzySuggestModal<unknown>[] = [];
    app: App;
    placeholder = "";
    open = jest.fn();
    close = jest.fn();
    constructor(app: App) {
        this.app = app;
        FuzzySuggestModal.instances.push(this as FuzzySuggestModal<unknown>);
    }
    setPlaceholder(text: string) {
        this.placeholder = text;
    }
    getItems(): T[] { return []; }
    getItemText(_item: T): string { void _item; return ""; }
    onChooseItem(_item: T, _evt: unknown): void { void _item; void _evt; }
    /** Like Obsidian: writes the item's text into the element. */
    renderSuggestion(match: { item: T }, el: { setText(text: string): void }): void {
        el.setText(this.getItemText(match.item));
    }
}

// ── PluginSettingTab stub ─────────────────────────────────────────────────
export class PluginSettingTab {
    app: App;
    plugin: Plugin;
    containerEl = {
        empty: jest.fn(),
        createEl: jest.fn().mockReturnValue({}),
    };
    constructor(app: App, plugin: Plugin) {
        this.app = app;
        this.plugin = plugin;
    }
    display() {
        return;
    }
    /** Same as Obsidian 1.13+: read/write plugin.settings and save only that object. */
    getControlValue(key: string): unknown {
        return (this.plugin as unknown as { settings: Record<string, unknown> }).settings[key];
    }
    setControlValue(key: string, value: unknown): Promise<void> {
        const settings = (this.plugin as unknown as { settings: Record<string, unknown> }).settings;
        settings[key] = value;
        return this.plugin.saveData(settings);
    }
}

// ── Setting stub ──────────────────────────────────────────────────────────
export class Setting {
    setName = jest.fn().mockReturnThis();
    setHeading = jest.fn().mockReturnThis();
    setDesc = jest.fn().mockReturnThis();
    addText = jest.fn().mockReturnThis();
    addTextArea = jest.fn().mockReturnThis();
    addToggle = jest.fn().mockReturnThis();
    addSlider = jest.fn().mockReturnThis();
    constructor(_containerEl: unknown) {
        void _containerEl;
    }
}
