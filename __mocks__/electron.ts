// Mock for the 'electron' module used by applyWindowSettings()

export const mockWin = {
    setAlwaysOnTop: jest.fn(),
    setVisibleOnAllWorkspaces: jest.fn(),
    setOpacity: jest.fn(),
    setTitle: jest.fn(),
};

export const remote: {
    BrowserWindow: { getFocusedWindow: jest.Mock };
    app?: { dock?: { setMenu: jest.Mock }; setUserTasks: jest.Mock };
    Menu: { buildFromTemplate: jest.Mock };
} = {
    BrowserWindow: {
        getFocusedWindow: jest.fn().mockReturnValue(mockWin),
    },
    app: {
        dock: { setMenu: jest.fn() },
        setUserTasks: jest.fn(),
    },
    Menu: {
        buildFromTemplate: jest.fn((template: unknown[]) => ({ items: template })),
    },
};

// Also export as default so `require('electron')` works
module.exports = { remote, mockWin };
