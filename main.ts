import {
  App,
  FileView,
  type FuzzyMatch,
  FuzzySuggestModal,
  MarkdownView,
  moment,
  normalizePath,
  Notice,
  Platform,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  TFolder,
  WorkspaceLeaf,
  type WorkspaceSplit,
} from "obsidian";

// Extend the Obsidian App type to include popout window API
declare module "obsidian" {
  interface Workspace {
    openPopoutLeaf(options?: { x?: number; y?: number; size?: { width: number; height: number } }): WorkspaceLeaf;
  }
}

interface FloatingNoteSettings {
  noteFolder: string;
  templatesFolder: string;
  noteTitleFormat: string;
  windowWidth: number;
  windowHeight: number;
  defaultNoteContent: string;
  alwaysOnTop: boolean;
  opacity: number;
  /** Opacity (%) a window gets when see-through is switched on from the window itself. */
  seeThroughLevel: number;
}

interface FloatingWindowHandle {
  id?: number;
  setAlwaysOnTop(flag: boolean, level?: string): void;
  setVisibleOnAllWorkspaces(flag: boolean): void;
  setOpacity(opacity: number): void;
  setTitle?(title: string): void;
}

interface ElectronRemoteModule {
  BrowserWindow: {
    getFocusedWindow(): FloatingWindowHandle | null;
    getAllWindows?(): FloatingWindowHandle[];
  };
}

/**
 * The floating note's window: the newest one (it was just created), else the focused one.
 * Opening from the Dock can leave no window focused, so focus alone isn't reliable.
 */
function pickFloatingWindow(browserWindow: ElectronRemoteModule["BrowserWindow"] | null | undefined): FloatingWindowHandle | null {
  if (!browserWindow) return null;
  const newest = (browserWindow.getAllWindows?.() ?? [])
    .reduce<FloatingWindowHandle | null>((best, win) => (best === null || (win.id ?? 0) > (best.id ?? 0) ? win : best), null);
  return newest ?? browserWindow.getFocusedWindow();
}

/** The Windows app ID of Obsidian's windows and taskbar icon (from its installer). */
const OBSIDIAN_APP_ID = "md.Obsidian";

/** The slice of Electron's main-process API used for the app-icon menu. */
interface UserTask {
  program: string;
  arguments: string;
  title: string;
  description: string;
  iconPath: string;
  iconIndex: number;
}
interface RemoteAppMenuApi {
  app: {
    dock?: { setMenu(menu: unknown): void };
    setUserTasks?(tasks: UserTask[]): boolean;
    setAppUserModelId?(id: string): void;
    setJumpList?(categories: null): string;
  };
  Menu: { buildFromTemplate(template: Array<{ label: string; click: () => void }>): unknown };
}

interface RemoteScreenApi {
  getCursorScreenPoint(): { x: number; y: number };
  getDisplayNearestPoint(point: { x: number; y: number }): { workArea: { x: number; y: number; width: number; height: number } };
}

type ElectronModuleWithRemote = {
  remote?: ElectronRemoteModule & Partial<RemoteAppMenuApi> & { screen?: RemoteScreenApi };
};

interface ElectronRemoteImport {
  BrowserWindow?: ElectronRemoteModule["BrowserWindow"];
  default?: {
    BrowserWindow?: ElectronRemoteModule["BrowserWindow"];
  };
}

// Only this runtime loader signature is needed; avoid depending on Node's
// ambient Require interface, which is absent in some review environments.
type RuntimeRequire = (id: string) => unknown;
const runtimeRequire: RuntimeRequire | null =
  typeof require === "function" ? require as RuntimeRequire : null;

// Obsidian supplies Moment at runtime. Describe the small callable surface we
// use independently of Moment's namespace/export-assignment interoperability.
const currentMoment = moment as unknown as () => { format(pattern: string): string };

export interface RenderContext {
  /** New note's file name without `.md`. */
  title: string;
  /** Format for a bare {{date}}. */
  dateFormat: string;
  /** Format for a bare {{time}}. */
  timeFormat: string;
  /** Formats "now" with a Moment pattern. */
  format: (pattern: string) => string;
}

const PLACEHOLDER = /\{\{\s*(date|time|title)(?::([^}]*))?\s*\}\}/g;

/** Fill {{date}}, {{time}}, {{title}} and {{date:FMT}} / {{time:FMT}}; leave anything else untouched. */
export function renderTemplate(content: string, ctx: RenderContext): string {
  return content.replace(PLACEHOLDER, (_match, name: string, custom: string | undefined) => {
    if (name === "title") return ctx.title;
    const fallback = name === "date" ? ctx.dateFormat : ctx.timeFormat;
    return ctx.format(custom?.trim() || fallback);
  });
}

export type TemplateChoice =
  | { kind: "default" }
  | { kind: "blank" }
  | { kind: "file"; path: string; name: string };

/** One possible entry in the app-icon menu (Dock / taskbar). */
export interface MenuEntry {
  /** "default" | "blank" | "today" | "file:<template name>" */
  key: string;
  label: string;
  enabled: boolean;
  open: () => void;
}

const DEFAULT_MENU_ITEMS = ["default", "blank"];

export const DEFAULT_TEMPLATE: TemplateChoice = { kind: "default" };
export const BLANK_TEMPLATE: TemplateChoice = { kind: "blank" };

export function templateId(choice: TemplateChoice): string {
  return choice.kind === "file" ? `file:${choice.path}` : choice.kind;
}

/** Display name; a folder template named like a built-in gets a "(template)" suffix. */
export function templateLabel(choice: TemplateChoice, all: TemplateChoice[]): string {
  if (choice.kind === "default") return "Default";
  if (choice.kind === "blank") return "Blank";
  const builtInNames = all.filter(c => c.kind !== "file").map(c => templateLabel(c, all).toLowerCase());
  return builtInNames.includes(choice.name.toLowerCase()) ? `${choice.name} (template)` : choice.name;
}

/** Normalized vault folder path; "" means the vault root / unset. */
function cleanFolder(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "";
  const normalized = normalizePath(trimmed);
  return normalized === "/" ? "" : normalized;
}

/** The link an app-icon menu entry opens (used for Windows taskbar tasks). */
export function menuLink(vault: string, key: string): string {
  const base = `obsidian://floating-quick-note?vault=${encodeURIComponent(vault)}`;
  if (key === "today") return `${base}&today`;
  if (key.startsWith("file:")) {
    // `file` marks a folder template, so one named "Default" or "Blank" isn't mistaken for a built-in.
    return `${base}&template=${encodeURIComponent(key.slice("file:".length))}&file`;
  }
  return `${base}&template=${encodeURIComponent(key)}`;
}

/** Short, stable base-36 hash, used to tell apart templates whose names slug the same. */
function shortHash(text: string): string {
  let hash = 5381;
  for (const ch of text) hash = ((hash * 33) ^ ch.charCodeAt(0)) >>> 0;
  return hash.toString(36).slice(0, 6);
}

const formatNow = (pattern: string) => currentMoment().format(pattern);

const SEE_THROUGH_DESC = "How see-through a floating window gets when you switch see-through on.";

/** The parts of an Electron window the in-window controls use. */
interface ControlledWindow {
  getOpacity?(): number;
  setOpacity?(opacity: number): void;
  isAlwaysOnTop?(): boolean;
  setAlwaysOnTop?(flag: boolean, level?: string): void;
}

const LEGACY_DEFAULT_SETTINGS = {
  noteFolder: "Call Notes",
  noteTitleFormat: "Call - YYYY-MM-DD HH[h]mm",
  defaultNoteContent: "# 📞 Call Notes\n\n**Date:** {{date}}\n\n---\n\n",
};

const DEFAULT_SETTINGS: FloatingNoteSettings = {
  noteFolder: "Quick Notes",
  templatesFolder: "",
  noteTitleFormat: "[Quick] - YYYY-MM-DD HH[h]mm",
  windowWidth: 480,
  windowHeight: 600,
  defaultNoteContent: "# Quick Notes\n\n**Date:** {{date}}\n\n---\n\n",
  alwaysOnTop: true,
  opacity: 100,
  seeThroughLevel: 50,
};

export default class FloatingNotePlugin extends Plugin {
  settings: FloatingNoteSettings;
  /** templateId of the template used most recently; persisted next to the settings. */
  lastTemplate: string | null = null;
  /** Keys of the app-icon menu entries the user switched on; persisted next to the settings. */
  menuItems: string[] = [...DEFAULT_MENU_ITEMS];
  private settingTab: FloatingNoteSettingTab | null = null;
  /** What the settings page last showed, so it only re-renders when that changes. */
  private settingsShape = "";

  async onload() {
    await this.loadSettings();

    // Command: Open a fresh floating quick note (new file each time)
    this.addCommand({
      id: "open-new-note",
      name: "Open new note",
      callback: () => this.startNewNote(),
    });

    // Command: Open today's quick note in a floating window (reuse same file)
    this.addCommand({
      id: "open-todays-note",
      name: "Open today's quick note (floating)",
      callback: () => this.openFloatingNote(false),
    });

    // Commands that skip the list: Default, Blank, and one per folder template
    this.addCommand({
      id: "new-default-note",
      name: "New Default note",
      callback: () => void this.openNoteFromTemplate(DEFAULT_TEMPLATE),
    });
    this.addCommand({
      id: "new-blank-note",
      name: "New Blank note",
      callback: () => void this.openNoteFromTemplate(BLANK_TEMPLATE),
    });
    // The vault index is only complete once the layout is ready.
    // Command: move the tab you're in out of the main window into a floating window
    this.addCommand({
      id: "float-current-note",
      name: "Open current note in floating window",
      checkCallback: (checking: boolean) => {
        const leaf = this.app.workspace.getActiveViewOfType(FileView)?.leaf;
        if (!this.canFloat(leaf)) return false;
        if (!checking) this.floatLeaf(leaf);
        return true;
      },
    });

    // Command: move the floating tab you're in back into the main window
    this.addCommand({
      id: "unfloat-current-note",
      name: "Move floating note to main window",
      checkCallback: (checking: boolean) => {
        const leaf = this.app.workspace.getActiveViewOfType(FileView)?.leaf;
        if (!this.canUnfloat(leaf)) return false;
        if (!checking) void this.unfloatLeaf(leaf);
        return true;
      },
    });

    // Commands for the floating window you're in
    const windowCommand = (id: string, name: string, toggle: (leaf: WorkspaceLeaf) => void) =>
      this.addCommand({
        id,
        name,
        checkCallback: (checking: boolean) => {
          const leaf = this.app.workspace.getActiveViewOfType(FileView)?.leaf;
          if (!this.canUnfloat(leaf)) return false;
          if (!checking) toggle(leaf);
          return true;
        },
      });
    windowCommand("toggle-see-through", "Toggle see-through", leaf => this.toggleSeeThrough(leaf));
    windowCommand("toggle-always-on-top", "Toggle always on top", leaf => this.toggleAlwaysOnTop(leaf));

    // Right-click a tab or a file → "Open in floating window" (or "Move to main window" in a separate window)
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, _source, leaf) => {
      if (!(file instanceof TFile)) return;
      // A leaf is "this tab" only when it shows the file: a local graph passes its own leaf
      // for the node you clicked, and that node's note is what should float.
      const tab = leaf && leaf.view instanceof FileView && leaf.view.file?.path === file.path ? leaf : null;
      if (tab && this.canUnfloat(tab)) {
        menu.addItem(item => item
          .setTitle("Move to main window")
          .setIcon("app-window")
          .onClick(() => this.unfloatLeaf(tab)));
        return;
      }
      if (tab && !this.canFloat(tab)) return;
      menu.addItem(item => item
        .setTitle("Open in floating window")
        .setIcon("sticky-note")
        .onClick(() => tab ? this.floatLeaf(tab) : this.floatFile(file)));
    }));

    // The see-through button follows notes into and out of separate windows.
    this.registerEvent(this.app.workspace.on("layout-change", () => this.syncWindowButtons()));

    this.app.workspace.onLayoutReady(() => {
      this.refreshTemplateCommands();
      this.syncWindowButtons();
    });
    const refreshIfTemplate = (...paths: string[]) => {
      if (paths.some(path => this.isInTemplatesFolder(path))) this.refreshTemplateCommands();
    };
    this.registerEvent(this.app.vault.on("create", file => refreshIfTemplate(file.path)));
    this.registerEvent(this.app.vault.on("delete", file => refreshIfTemplate(file.path)));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => refreshIfTemplate(file.path, oldPath)));

    // obsidian://floating-quick-note?template=<name> | ?today — for the taskbar menu and automation tools
    this.registerObsidianProtocolHandler("floating-quick-note", params => this.handleLink(params));

    // The menu is app-wide but each vault sets its own: the focused vault takes it back,
    // and a closing window clears it (plugins aren't always unloaded on quit).
    this.registerDomEvent(window, "focus", () => this.applyAppMenu());
    this.registerDomEvent(window, "beforeunload", () => this.clearAppMenu());

    // Ribbon icon for quick access
    this.addRibbonIcon("sticky-note", "Open new floating quick note", () => {
      this.startNewNote();
    });

    // Settings tab
    this.settingTab = new FloatingNoteSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
  }

  /** Folder-template command ids currently registered → the template path and command name. */
  private templateCommands = new Map<string, { path: string; name: string }>();

  private isInTemplatesFolder(path: string): boolean {
    const folder = this.getActiveTemplatesFolder();
    return folder !== null && path.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
  }

  /** Register a command per folder template and drop ones whose template is gone. Idempotent. */
  refreshTemplateCommands() {
    const all = this.listTemplates();
    const current = new Map<string, { path: string; name: string; label: string }>();
    for (const choice of all) {
      if (choice.kind !== "file") continue;
      // Ids come from the template's name (not its folder) so hotkeys survive moving the folder.
      const slug = choice.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-");
      let id = `new-template-${slug}`;
      if (current.has(id)) id = `${id}-${shortHash(choice.name)}`;
      current.set(id, { path: choice.path, name: choice.name, label: templateLabel(choice, all) });
    }
    const canRemove = typeof this.removeCommand === "function";
    // removeCommand exists from Obsidian 1.7.2; on older versions stale commands stay until restart.
    for (const [id, registered] of this.templateCommands) {
      const next = current.get(id);
      if (next && next.path === registered.path && next.label === registered.name) continue;
      if (canRemove) {
        this.removeCommand(id);
        this.templateCommands.delete(id);
      }
    }
    for (const [id, { path, name, label }] of current) {
      const registered = this.templateCommands.get(id);
      if (registered && registered.path === path && registered.name === label) continue;
      this.templateCommands.set(id, { path, name: label });
      this.addCommand({
        id,
        name: `New ${label} note`,
        callback: () => {
          if (this.isInTemplatesFolder(path) && this.app.vault.getAbstractFileByPath(path) instanceof TFile) {
            void this.openNoteFromTemplate({ kind: "file", path, name });
          } else {
            new Notice(`Template "${name}" no longer exists.`);
            this.startNewNote();
          }
        },
      });
    }
    this.applyAppMenu();
    this.refreshSettingsTab();
  }

  /** Obsidian 1.13+ renders settings from definitions; ask it to rebuild them when they change. */
  private refreshSettingsTab() {
    const tab = this.settingTab as (FloatingNoteSettingTab & { update?: () => void }) | null;
    if (!tab) return;
    const groups = tab.getSettingDefinitions() as Array<{ items: Array<{ name: string; desc?: string }> }>;
    const shape = JSON.stringify(groups.map(group =>
      group.items.map(item => [item.name, item.desc ?? ""])));
    if (shape === this.settingsShape) return;
    this.settingsShape = shape;
    if (typeof tab.update === "function") tab.update();
  }

  private appMenuErrorLogged = false;

  /** Electron's app + Menu through remote, or null when Obsidian doesn't expose them. */
  private getRemote(): RemoteAppMenuApi | null {
    const candidates: Array<() => unknown> = [
      () => (runtimeRequire?.("electron") as ElectronModuleWithRemote | undefined)?.remote,
      () => runtimeRequire?.("@electron/remote"),
    ];
    for (const load of candidates) {
      try {
        const mod = load() as Partial<RemoteAppMenuApi> | undefined;
        if (mod?.app && mod.Menu) return mod as RemoteAppMenuApi;
      } catch {
        // Try the next way of reaching Electron.
      }
    }
    return null;
  }

  /** Put the switched-on entries in the macOS Dock menu or the Windows taskbar menu. */
  applyAppMenu() {
    this.setAppMenu(this.listMenuEntries().filter(entry => entry.enabled));
  }

  private clearAppMenu() {
    this.setAppMenu([]);
  }

  private setAppMenu(entries: MenuEntry[]) {
    if (!Platform.isMacOS && !Platform.isWin) return;
    try {
      const remote = this.getRemote();
      if (!remote) throw new Error("Electron remote is not available.");
      if (Platform.isMacOS) {
        if (!remote.app.dock) throw new Error("app.dock is not available.");
        remote.app.dock.setMenu(remote.Menu.buildFromTemplate(
          entries.map(entry => ({ label: entry.label, click: () => entry.open() }))
        ));
      } else {
        if (!remote.app.setUserTasks) throw new Error("app.setUserTasks is not available.");
        // Obsidian's windows (and its taskbar icon) use this app ID, but the process keeps
        // Electron's default, so tasks would land on another icon (e.g. the DevTools window's).
        remote.app.setAppUserModelId?.(OBSIDIAN_APP_ID);
        // An empty task list leaves the old entries on the taskbar; deleting the list clears them.
        if (entries.length === 0 && remote.app.setJumpList) {
          remote.app.setJumpList(null);
          return;
        }
        const vault = this.app.vault.getName();
        remote.app.setUserTasks(entries.map(entry => ({
          program: process.execPath,
          arguments: menuLink(vault, entry.key),
          title: entry.label,
          description: entry.label,
          iconPath: process.execPath,
          iconIndex: 0,
        })));
      }
    } catch (err) {
      if (!this.appMenuErrorLogged) {
        this.appMenuErrorLogged = true;
        console.error("FloatingNote: could not update the Dock/taskbar menu", err);
      }
    }
  }

  onunload() {
    this.clearAppMenu();
    for (const button of this.windowButtons.values()) button.remove();
    this.windowButtons.clear();
  }

  /** Eye buttons this plugin added, by the view they sit on. */
  private windowButtons = new Map<FileView, HTMLElement>();

  /** Keep one eye button on every note in a separate window, and none anywhere else. */
  syncWindowButtons() {
    const floating = new Set<FileView>();
    this.app.workspace.iterateAllLeaves(leaf => {
      if (!this.canUnfloat(leaf)) return;
      const view = leaf.view as FileView;
      floating.add(view);
      if (!this.windowButtons.has(view)) {
        this.windowButtons.set(view, view.addAction("eye", "Toggle see-through", () => this.toggleSeeThrough(leaf)));
      }
    });
    for (const [view, button] of this.windowButtons) {
      if (floating.has(view)) continue;
      button.remove();
      this.windowButtons.delete(view);
    }
  }

  /** Handle obsidian://floating-quick-note links. `vault` is used by Obsidian itself for routing. */
  handleLink(params: Record<string, string>) {
    if ("today" in params) {
      void this.openFloatingNote(false);
      return;
    }
    const wanted = (params.template ?? "").trim();
    if (!wanted) {
      this.startNewNote();
      return;
    }
    const lower = wanted.toLowerCase();
    const fileOnly = "file" in params;
    const choice =
      !fileOnly && lower === "default" ? DEFAULT_TEMPLATE :
      !fileOnly && lower === "blank" ? BLANK_TEMPLATE :
      this.listTemplates().find(c => c.kind === "file" && c.name.toLowerCase() === lower);
    if (!choice) {
      new Notice(`Template "${wanted}" not found.`);
      return;
    }
    void this.openNoteFromTemplate(choice);
  }

  /** Ribbon / "Open new note": a Default note straight away, or the template list once a folder is set. */
  startNewNote() {
    const folder = this.getActiveTemplatesFolder();
    if (!folder) {
      void this.openNoteFromTemplate(DEFAULT_TEMPLATE);
      return;
    }
    if (!(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) {
      new Notice(`Templates folder "${folder}" not found.`);
    }
    new TemplatePickerModal(this.app, this).open();
  }

  /** true → a new Default note; false → today's quick note (reused all day). */
  async openFloatingNote(createNew: boolean) {
    if (createNew) {
      await this.openNoteFromTemplate(DEFAULT_TEMPLATE);
      return;
    }
    const file = await this.getOrCreateTodaysQuickNote();
    if (!file) {
      new Notice("Failed to create or find a quick note.");
      return;
    }
    await this.openFileInPopout(file);
  }

  /** Create a note from `choice`, remember it as last used, and float it. */
  async openNoteFromTemplate(choice: TemplateChoice) {
    if (choice.kind === "file" && !(this.app.vault.getAbstractFileByPath(choice.path) instanceof TFile)) {
      new Notice(`Template "${choice.name}" no longer exists.`);
      return;
    }
    const file = await this.createNoteFromTemplate(choice);
    if (!file) {
      new Notice("Failed to create or find a quick note.");
      return;
    }
    await this.openFileInPopout(file);
    // Remember the choice after the window is up, so a slow or failing save never delays or blocks it.
    const id = templateId(choice);
    if (id !== this.lastTemplate) {
      this.lastTemplate = id;
      try {
        await this.persist();
      } catch (err) {
        console.error("FloatingNote: could not save last used template", err);
      }
    }
  }

  /**
   * Where to put a new note: centered on the screen the mouse is on, so it opens where you're
   * working (Windows otherwise picks the main screen). Undefined leaves it to Obsidian.
   */
  private popoutPosition(width: number, height: number): { x: number; y: number } | undefined {
    try {
      const screen = (runtimeRequire?.("electron") as ElectronModuleWithRemote | undefined)?.remote?.screen;
      if (!screen) return undefined;
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      return {
        x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
        y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
      };
    } catch {
      return undefined;
    }
  }

  /** Size and screen position for a floating window, from the settings. */
  private floatingWindowData() {
    const width = this.settings.windowWidth;
    const height = this.settings.windowHeight;
    return { size: { width, height }, ...this.popoutPosition(width, height) };
  }

  private async openFileInPopout(file: TFile) {
    // Open a new popout (detached) window
    const leaf = this.app.workspace.openPopoutLeaf(this.floatingWindowData());
    await leaf.openFile(file, { active: true, state: { mode: "source" } });
    this.finishFloating(leaf, true);
  }

  /** True for a tab in the main window's main area that shows a file (not a sidebar or another window). */
  canFloat(leaf: WorkspaceLeaf | null | undefined): leaf is WorkspaceLeaf {
    if (!leaf || leaf.getRoot() !== this.app.workspace.rootSplit) return false;
    return leaf.view instanceof FileView && leaf.view.file !== null;
  }

  /** Move a main-window tab into a floating window. Returns whether it moved. */
  floatLeaf(leaf: WorkspaceLeaf): boolean {
    if (!this.canFloat(leaf)) return false;
    try {
      this.app.workspace.moveLeafToPopout(leaf, this.floatingWindowData());
    } catch (err) {
      new Notice("Could not open this note in a floating window.");
      console.error("FloatingNote: could not move the tab to a floating window", err);
      return false;
    }
    this.finishFloating(leaf, false);
    return true;
  }

  /** True for a tab that shows a file in a separate window (not the main area or a sidebar). */
  canUnfloat(leaf: WorkspaceLeaf | null | undefined): leaf is WorkspaceLeaf {
    if (!leaf) return false;
    const { rootSplit, leftSplit, rightSplit } = this.app.workspace;
    const root: unknown = leaf.getRoot();
    if (root === rootSplit || root === leftSplit || root === rightSplit) return false;
    return leaf.view instanceof FileView && leaf.view.file !== null;
  }

  /**
   * The Electron window a tab is in. Obsidian stores it on each window as `electronWindow`
   * (not public API), so this returns null when it isn't there.
   */
  private electronWindowOf(leaf: WorkspaceLeaf): ControlledWindow | null {
    const win = (leaf.view.containerEl as { win?: { electronWindow?: unknown } }).win;
    const electronWindow = win?.electronWindow;
    return electronWindow && typeof electronWindow === "object" ? electronWindow as ControlledWindow : null;
  }

  /** Flip the tab's window between solid and the see-through level. */
  toggleSeeThrough(leaf: WorkspaceLeaf) {
    const win = this.electronWindowOf(leaf);
    if (!win?.getOpacity || !win.setOpacity) return;
    win.setOpacity(win.getOpacity() < 1 ? 1 : this.settings.seeThroughLevel / 100);
  }

  /** Flip always-on-top for the tab's window. */
  toggleAlwaysOnTop(leaf: WorkspaceLeaf) {
    const win = this.electronWindowOf(leaf);
    if (!win?.isAlwaysOnTop || !win.setAlwaysOnTop) return;
    win.setAlwaysOnTop(!win.isAlwaysOnTop(), "floating");
  }

  /**
   * Move a tab from a separate window into the main window. Obsidian has no API for this, so the
   * same view opens in a new main-window tab first; the floating tab only closes once that worked.
   */
  async unfloatLeaf(leaf: WorkspaceLeaf): Promise<boolean> {
    if (!this.canUnfloat(leaf)) return false;
    const workspace = this.app.workspace;
    const viewState = leaf.getViewState();
    const ephemeral: unknown = leaf.getEphemeralState();
    const last = workspace.getMostRecentLeaf(workspace.rootSplit);
    // Floating the only note leaves an empty tab behind; reuse it like Obsidian's own new tabs do.
    const reuse = last?.view.getViewType() === "empty";
    let target: WorkspaceLeaf;
    if (last && reuse) {
      target = last;
    } else {
      // `children` isn't in the public types, but every split and tab group has it.
      const parent = (last?.parent ?? workspace.rootSplit) as unknown as WorkspaceSplit & { children?: unknown[] };
      const index = last ? (parent.children?.indexOf(last) ?? -1) + 1 : 0;
      target = workspace.createLeafInParent(parent, index);
    }
    try {
      await target.setViewState({ ...viewState, active: true }, ephemeral);
    } catch (err) {
      if (!reuse) target.detach();
      new Notice("Could not move this note to the main window.");
      console.error("FloatingNote: could not move the tab to the main window", err);
      return false;
    }
    leaf.detach();
    workspace.setActiveLeaf(target, { focus: true });
    await workspace.revealLeaf(target);
    window.focus?.();
    return true;
  }

  /**
   * File explorer: move the main-window tab showing `file` (the active one first), or open
   * the file in a new floating window when no main-window tab shows it.
   */
  async floatFile(file: TFile) {
    const shows = (leaf: WorkspaceLeaf | null | undefined): leaf is WorkspaceLeaf =>
      this.canFloat(leaf) && (leaf.view as FileView).file?.path === file.path;
    // Background tabs aren't loaded after a restart (Obsidian 1.7+); match them by their saved state.
    const waiting = (leaf: WorkspaceLeaf) =>
      leaf.getRoot() === this.app.workspace.rootSplit && !(leaf.view instanceof FileView) &&
      leaf.getViewState().state?.file === file.path;
    let target: WorkspaceLeaf | null = null;
    const active = this.app.workspace.getActiveViewOfType(FileView)?.leaf;
    if (shows(active)) target = active;
    else this.app.workspace.iterateRootLeaves(leaf => { if (!target && (shows(leaf) || waiting(leaf))) target = leaf; });
    const found = target as WorkspaceLeaf | null;
    if (found && !this.canFloat(found)) await (found as { loadIfDeferred?: () => Promise<void> }).loadIfDeferred?.();
    if (found && this.canFloat(found)) this.floatLeaf(found);
    else await this.openFileInPopout(file);
  }

  /**
   * Focus the floating note and, once Electron has the window, apply the window settings.
   * `cursorToEnd` is for new notes; a moved note keeps its cursor.
   */
  private finishFloating(leaf: WorkspaceLeaf, cursorToEnd: boolean) {
    const view = leaf.view;
    if (view instanceof MarkdownView) {
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      view.containerEl.ownerDocument.defaultView?.focus();
      if (cursorToEnd) {
        const line = view.editor.lastLine();
        view.editor.setCursor({ line, ch: view.editor.getLine(line).length });
      }
      view.editor.focus();
    }

    // Give Electron a moment to create and focus the new window
    window.setTimeout(() => {
      this.lightenPopoutHeaderBar(leaf);
      this.applyWindowSettings();
      // Restore focus after popout setup only if the user has not switched away.
      if (leaf.view === view && view instanceof MarkdownView &&
          view.containerEl.ownerDocument.hasFocus()) {
        view.editor.focus();
      }
    }, 200);
  }

  private lightenPopoutHeaderBar(leaf: WorkspaceLeaf) {
    const popoutDoc = leaf.view?.containerEl?.ownerDocument;
    if (!popoutDoc) return;

    const root = popoutDoc.documentElement;
    root.setCssProps({
      "--titlebar-background": "var(--background-secondary-alt)",
      "--titlebar-background-focused": "var(--background-secondary-alt)",
    });
  }

  private applyWindowSettings() {
    try {
      // Access Electron's remote API (available in Obsidian's Electron context)
      const electronModule = runtimeRequire?.("electron") as ElectronModuleWithRemote | undefined;
      const win = pickFloatingWindow(electronModule?.remote?.BrowserWindow);

      if (win) {
        if (this.settings.alwaysOnTop) {
          // 'floating' level keeps it above most windows but below system UI
          win.setAlwaysOnTop(true, "floating");
          // Visible on every macOS Space / virtual desktop. Not `visibleOnFullScreen`:
          // Electron then hides Obsidian's Dock icon (and menu bar) until restart.
          win.setVisibleOnAllWorkspaces(true);
        }

        if (this.settings.opacity < 100) {
          win.setOpacity(this.settings.opacity / 100);
        }

        win.setTitle?.("Quick notes");
      } else {
        // Fallback: try @electron/remote (Obsidian 1.x+)
        this.tryElectronRemote();
      }
    } catch {
      // Try the newer @electron/remote approach
      this.tryElectronRemote();
    }
  }

  private tryElectronRemote() {
    try {
      if (!runtimeRequire) {
        throw new Error("Runtime require is not available.");
      }

      const electronRemote = runtimeRequire("@electron/remote") as ElectronRemoteImport;
      const browserWindow =
        electronRemote.BrowserWindow ?? electronRemote.default?.BrowserWindow ?? null;
      const win = pickFloatingWindow(browserWindow);
      if (win) {
        if (this.settings.alwaysOnTop) {
          win.setAlwaysOnTop(true, "floating");
          win.setVisibleOnAllWorkspaces(true);
        }
        if (this.settings.opacity < 100) {
          win.setOpacity(this.settings.opacity / 100);
        }
      }
    } catch (err) {
      new Notice(
        "Could not set always on top. Your Obsidian version may not support this.",
        5000
      );
      console.error("FloatingNote: Electron remote error", err);
    }
  }

  private createNewQuickNote(): Promise<TFile | null> {
    return this.createNoteFromTemplate(DEFAULT_TEMPLATE);
  }

  private async createNoteFromTemplate(choice: TemplateChoice): Promise<TFile | null> {
    const folder = this.settings.noteFolder;
    let title: string;
    let body: string;
    let dateFormat = "YYYY-MM-DD";
    if (choice.kind === "file") {
      const templateFile = this.app.vault.getAbstractFileByPath(choice.path);
      if (!(templateFile instanceof TFile)) return null;
      title = `${choice.name} - ${currentMoment().format("YYYY-MM-DD HH[h]mm")}`;
      body = await this.app.vault.read(templateFile);
    } else {
      title = currentMoment().format(this.settings.noteTitleFormat);
      body = choice.kind === "default" ? this.settings.defaultNoteContent : "";
      if (choice.kind === "default") dateFormat = "YYYY-MM-DD HH:mm";
    }

    await this.ensureFolderExists(folder);

    // Try the base path first, then (2), (3), … until a free slot is found.
    const MAX_ATTEMPTS = 100;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const suffix = attempt === 1 ? "" : ` (${attempt})`;
      const name = `${title}${suffix}`;
      const candidate = folder ? `${folder}/${name}.md` : `${name}.md`;
      const content = renderTemplate(body, {
        title: name,
        dateFormat,
        timeFormat: "HH:mm",
        format: formatNow,
      });
      try {
        return await this.app.vault.create(candidate, content);
      } catch {
        // File already exists – try the next suffix.
      }
    }
    new Notice("Could not create a unique note file after several attempts.");
    return null;
  }

  private async getOrCreateTodaysQuickNote(): Promise<TFile | null> {
    const folder = this.settings.noteFolder;
    const title = currentMoment().format("YYYY-MM-DD") + " Quick Notes";
    const path = folder ? `${folder}/${title}.md` : `${title}.md`;

    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) {
      return existing;
    }

    const content = renderTemplate(this.settings.defaultNoteContent, {
      title,
      dateFormat: "YYYY-MM-DD",
      timeFormat: "HH:mm",
      format: formatNow,
    });

    await this.ensureFolderExists(folder);
    return await this.app.vault.create(path, content);
  }

  /** The templates folder in use, or null when unset or equal to the notes folder. */
  getActiveTemplatesFolder(): string | null {
    const folder = cleanFolder(this.settings.templatesFolder);
    if (!folder) return null;
    if (folder.toLowerCase() === cleanFolder(this.settings.noteFolder).toLowerCase()) return null;
    return folder;
  }

  /** Last used first, then Default, Blank, and the folder's top-level notes A–Z. */
  listTemplates(): TemplateChoice[] {
    const files: TemplateChoice[] = [];
    const folderPath = this.getActiveTemplatesFolder();
    const folder = folderPath ? this.app.vault.getAbstractFileByPath(folderPath) : null;
    if (folder instanceof TFolder) {
      for (const child of folder.children) {
        if (child instanceof TFile && child.extension === "md") {
          files.push({ kind: "file", path: child.path, name: child.basename });
        }
      }
      files.sort((a, b) => templateId(a).localeCompare(templateId(b)));
    }
    const all = [DEFAULT_TEMPLATE, BLANK_TEMPLATE, ...files];
    const lastIndex = all.findIndex(c => templateId(c) === this.lastTemplate);
    if (lastIndex > 0) all.unshift(...all.splice(lastIndex, 1));
    return all;
  }

  private async ensureFolderExists(folder: string) {
    if (!folder) return;
    const existing = this.app.vault.getAbstractFileByPath(folder);
    if (!existing) {
      await this.app.vault.createFolder(folder);
    }
  }

  async loadSettings() {
    const savedData: unknown = await this.loadData();
    this.settings = { ...DEFAULT_SETTINGS };
    if (savedData && typeof savedData === "object" && !Array.isArray(savedData)) {
      // Persisted JSON is untrusted: only restore known fields of the right type.
      const data = savedData as Record<string, unknown>;
      for (const key of ["noteFolder", "templatesFolder", "noteTitleFormat", "defaultNoteContent"] as const) {
        if (typeof data[key] === "string") this.settings[key] = data[key];
      }
      if (typeof data.lastTemplate === "string") this.lastTemplate = data.lastTemplate;
      if (Array.isArray(data.menuItems)) {
        this.menuItems = data.menuItems.filter((item): item is string => typeof item === "string");
      }
      if (typeof data.alwaysOnTop === "boolean") {
        this.settings.alwaysOnTop = data.alwaysOnTop;
      }
      for (const [key, min, max] of [
        ["windowWidth", 300, 1200],
        ["windowHeight", 200, 1000],
        ["opacity", 30, 100],
        ["seeThroughLevel", 30, 90],
      ] as const) {
        const value = data[key];
        if (typeof value === "number" && Number.isFinite(value)) {
          this.settings[key] = Math.min(max, Math.max(min, value));
        }
      }
    }

    let migrated = false;
    if (this.settings.noteFolder === LEGACY_DEFAULT_SETTINGS.noteFolder) {
      this.settings.noteFolder = DEFAULT_SETTINGS.noteFolder;
      migrated = true;
    }
    if (this.settings.noteTitleFormat === LEGACY_DEFAULT_SETTINGS.noteTitleFormat) {
      this.settings.noteTitleFormat = DEFAULT_SETTINGS.noteTitleFormat;
      migrated = true;
    }
    // Earlier quick-note default used an unescaped literal and produced odd filenames.
    if (this.settings.noteTitleFormat === "Quick - YYYY-MM-DD HH[h]mm") {
      this.settings.noteTitleFormat = DEFAULT_SETTINGS.noteTitleFormat;
      migrated = true;
    }
    // Common plain-text format that Moment mutates (e.g., "Note" -> "ADot2").
    if (this.settings.noteTitleFormat === "Note") {
      this.settings.noteTitleFormat = "[Note]";
      migrated = true;
    }
    if (this.settings.defaultNoteContent === LEGACY_DEFAULT_SETTINGS.defaultNoteContent) {
      this.settings.defaultNoteContent = DEFAULT_SETTINGS.defaultNoteContent;
      migrated = true;
    }

    if (migrated) {
      await this.saveSettings();
    }
  }

  /** The single write path: settings plus the state kept next to them. */
  private async persist() {
    await this.saveData({ ...this.settings, lastTemplate: this.lastTemplate, menuItems: this.menuItems });
  }

  /** Every possible app-icon menu entry, in fixed order: Default, Blank, templates A–Z, Today's. */
  listMenuEntries(): MenuEntry[] {
    const all = this.listTemplates();
    const chosen = new Set(this.menuItems.map(item => item.toLowerCase()));
    const files = all.filter((c): c is TemplateChoice & { kind: "file" } => c.kind === "file")
      .sort((a, b) => a.name.localeCompare(b.name));
    const entries: Array<Omit<MenuEntry, "enabled">> = [
      { key: "default", label: "New Default note", open: () => void this.openNoteFromTemplate(DEFAULT_TEMPLATE) },
      { key: "blank", label: "New Blank note", open: () => void this.openNoteFromTemplate(BLANK_TEMPLATE) },
      ...files.map(choice => ({
        key: `file:${choice.name}`,
        label: `New ${templateLabel(choice, all)} note`,
        open: () => void this.openNoteFromTemplate(choice),
      })),
      { key: "today", label: "Today's quick note", open: () => void this.openFloatingNote(false) },
    ];
    return entries.map(entry => ({ ...entry, enabled: chosen.has(entry.key.toLowerCase()) }));
  }

  async setMenuEntryEnabled(key: string, on: boolean) {
    this.menuItems = this.menuItems.filter(item => item.toLowerCase() !== key.toLowerCase());
    if (on) this.menuItems.push(key);
    await this.saveSettings();
  }

  async saveSettings() {
    await this.persist();
    // Folder settings may have changed; keep per-template commands in step.
    this.refreshTemplateCommands();
  }
}

export class TemplatePickerModal extends FuzzySuggestModal<TemplateChoice> {
  private readonly plugin: FloatingNotePlugin;
  private readonly choices: TemplateChoice[];

  constructor(app: App, plugin: FloatingNotePlugin) {
    super(app);
    this.plugin = plugin;
    this.choices = plugin.listTemplates();
    this.setPlaceholder("Choose a template…");
  }

  getItems(): TemplateChoice[] {
    return this.choices;
  }

  getItemText(item: TemplateChoice): string {
    return templateLabel(item, this.choices);
  }

  /** Name on the left; a muted "last used" on the right, like hotkeys in the command palette. */
  renderSuggestion(match: FuzzyMatch<TemplateChoice>, el: HTMLElement): void {
    if (templateId(match.item) !== this.plugin.lastTemplate) {
      super.renderSuggestion(match, el);
      return;
    }
    el.addClass("mod-complex");
    const title = el.createDiv({ cls: "suggestion-content" }).createDiv({ cls: "suggestion-title" });
    super.renderSuggestion(match, title);
    el.createDiv({ cls: "suggestion-aux" }).createSpan({ cls: "suggestion-flair", text: "last used" });
  }

  onChooseItem(item: TemplateChoice): void {
    void this.plugin.openNoteFromTemplate(item);
  }
}

const MENU_DESC = "Entries shown when you right-click the Obsidian icon (Mac and Windows).";
const TEMPLATES_FOLDER_DESC =
  "Folder with notes to use as templates. Leave blank to always open the default template.";
const TEMPLATES_FOLDER_CLASH =
  "Templates folder must differ from the notes folder; it's ignored until changed.";

export class FloatingNoteSettingTab extends PluginSettingTab {
  plugin: FloatingNotePlugin;

  constructor(app: App, plugin: FloatingNotePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  // Obsidian 1.13+ indexes these controls for search and persists their values.
  // Older versions continue to use display() below (minimum version: 1.4.0).
  getSettingDefinitions() {
    return [
      {
        type: "group" as const,
        heading: "Note preferences",
        items: [
          {
            name: "Notes folder",
            desc: "Folder where quick notes are saved. Leave blank for vault root.",
            control: { type: "text" as const, key: "noteFolder", placeholder: "Quick notes" },
          },
          {
            name: "Templates folder",
            desc: this.templatesFolderDesc(),
            control: { type: "text" as const, key: "templatesFolder", placeholder: "Templates/Floating" },
          },
          {
            name: "New note title format",
            desc: "Moment.js date format for new notes opened via 'Open new note'. Wrap plain text in square brackets (e.g. [Note]).",
            control: { type: "text" as const, key: "noteTitleFormat", placeholder: "[Quick] - YYYY-MM-DD HH[h]mm" },
          },
          {
            name: "Default note content",
            desc: "Template for new notes. Use {{date}} for the current date/time.",
            control: { type: "textarea" as const, key: "defaultNoteContent" },
          },
        ],
      },
      {
        type: "group" as const,
        heading: "Window",
        items: [
          {
            name: "Always on top",
            desc: "Keep the floating note window above other windows.",
            control: { type: "toggle" as const, key: "alwaysOnTop" },
          },
          {
            name: "Window width (px)",
            control: { type: "slider" as const, key: "windowWidth", min: 300, max: 1200, step: 20 },
          },
          {
            name: "Window height (px)",
            control: { type: "slider" as const, key: "windowHeight", min: 200, max: 1000, step: 20 },
          },
          {
            name: "Window opacity (%)",
            desc: "Make the window slightly transparent (100 = fully opaque).",
            control: { type: "slider" as const, key: "opacity", min: 30, max: 100, step: 5 },
          },
          {
            name: "See-through level (%)",
            desc: SEE_THROUGH_DESC,
            control: { type: "slider" as const, key: "seeThroughLevel", min: 30, max: 90, step: 5 },
          },
        ],
      },
      {
        type: "group" as const,
        heading: "Dock and taskbar menu",
        items: this.plugin.listMenuEntries().map((entry, index) => ({
          name: entry.label,
          ...(index === 0 ? { desc: MENU_DESC } : {}),
          control: { type: "toggle" as const, key: `menu:${entry.key}` },
        })),
      },
    ];
  }

  getControlValue(key: string): unknown {
    if (key.startsWith("menu:")) {
      const wanted = key.slice("menu:".length).toLowerCase();
      return this.plugin.listMenuEntries().find(entry => entry.key.toLowerCase() === wanted)?.enabled ?? false;
    }
    return (this.plugin.settings as unknown as Record<string, unknown>)[key];
  }

  /** Obsidian 1.13+ would save `settings` alone; route through the plugin so nothing is dropped. */
  async setControlValue(key: string, value: unknown): Promise<void> {
    if (key.startsWith("menu:")) {
      await this.plugin.setMenuEntryEnabled(key.slice("menu:".length), value === true);
      return;
    }
    (this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
    await this.plugin.saveSettings();
  }

  private templatesFolderDesc(): string {
    const { settings } = this.plugin;
    const clashes = cleanFolder(settings.templatesFolder) !== "" &&
      this.plugin.getActiveTemplatesFolder() === null;
    return clashes ? `${TEMPLATES_FOLDER_DESC} ${TEMPLATES_FOLDER_CLASH}` : TEMPLATES_FOLDER_DESC;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Note preferences").setHeading();

    // ── Note settings ──────────────────────────────────────────────────────

    new Setting(containerEl)
      .setName("Notes folder")
      .setDesc("Folder where quick notes are saved. Leave blank for vault root.")
      .addText((text) =>
        text
          .setPlaceholder("Quick notes")
          .setValue(this.plugin.settings.noteFolder)
          .onChange(async (value) => {
            this.plugin.settings.noteFolder = value;
            await this.plugin.saveSettings();
          })
      );

    const templatesSetting = new Setting(containerEl)
      .setName("Templates folder")
      .setDesc(this.templatesFolderDesc())
      .addText((text) =>
        text
          .setPlaceholder("Templates/Floating")
          .setValue(this.plugin.settings.templatesFolder)
          .onChange(async (value) => {
            this.plugin.settings.templatesFolder = value;
            templatesSetting.setDesc(this.templatesFolderDesc());
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("New note title format")
      .setDesc(
        "Moment.js date format for new notes opened via 'Open new note'. Wrap plain text in square brackets (e.g. [Note])."
      )
      .addText((text) =>
        text
          .setPlaceholder("[Quick] - YYYY-MM-DD HH[h]mm")
          .setValue(this.plugin.settings.noteTitleFormat)
          .onChange(async (value) => {
            this.plugin.settings.noteTitleFormat = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Default note content")
      .setDesc("Template for new notes. Use {{date}} for the current date/time.")
      .addTextArea((text) =>
        text
          .setValue(this.plugin.settings.defaultNoteContent)
          .onChange(async (value) => {
            this.plugin.settings.defaultNoteContent = value;
            await this.plugin.saveSettings();
          })
      );

    // ── Window settings ─────────────────────────────────────────────────────

    new Setting(containerEl).setName("Window").setHeading();

    new Setting(containerEl)
      .setName("Always on top")
      .setDesc("Keep the floating note window above other windows.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.alwaysOnTop)
          .onChange(async (value) => {
            this.plugin.settings.alwaysOnTop = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Window width (px)")
      .addSlider((slider) =>
        slider
          .setLimits(300, 1200, 20)
          .setValue(this.plugin.settings.windowWidth)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.windowWidth = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Window height (px)")
      .addSlider((slider) =>
        slider
          .setLimits(200, 1000, 20)
          .setValue(this.plugin.settings.windowHeight)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.windowHeight = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Window opacity (%)")
      .setDesc("Make the window slightly transparent (100 = fully opaque).")
      .addSlider((slider) =>
        slider
          .setLimits(30, 100, 5)
          .setValue(this.plugin.settings.opacity)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.opacity = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("See-through level (%)")
      .setDesc(SEE_THROUGH_DESC)
      .addSlider((slider) =>
        slider
          .setLimits(30, 90, 5)
          .setValue(this.plugin.settings.seeThroughLevel)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.seeThroughLevel = value;
            await this.plugin.saveSettings();
          })
      );

    // ── Dock / taskbar menu ─────────────────────────────────────────────────

    new Setting(containerEl).setName("Dock and taskbar menu").setHeading().setDesc(MENU_DESC);
    for (const entry of this.plugin.listMenuEntries()) {
      new Setting(containerEl)
        .setName(entry.label)
        .addToggle((toggle) =>
          toggle
            .setValue(entry.enabled)
            .onChange(async (value) => {
              await this.plugin.setMenuEntryEnabled(entry.key, value);
            })
        );
    }
  }
}
