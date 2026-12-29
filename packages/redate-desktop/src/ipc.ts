import { ipcMain, BrowserWindow, dialog, app } from "electron";
import { dropWindow, settingsWindow, previewWindow, createDropWindow, createPreviewWindow, createSettingsWindow } from "./electron.js";
import redate from "redate-cli";
import os from 'os';
import { config } from "redate-cli";

let filesState = [];


ipcMain.on('files:set', (_event, files) => {
    filesState = files;
    console.log("Files state updated: ", filesState);
    BrowserWindow.getAllWindows().forEach((win) => {
        win.webContents.send('files:updated', filesState);
    });
});


ipcMain.handle('files:get', () => {
    return filesState;
});

ipcMain.on('close-window', (_event, windowType: 'drop' | 'settings' | 'preview') => {
    switch (windowType) {
        case 'drop':
            if (dropWindow && !dropWindow.isDestroyed()) {
                dropWindow.close();
            }
            if (settingsWindow && !settingsWindow.isDestroyed()) {
                settingsWindow.close();
            }
            break;
        case 'settings':
            if (settingsWindow && !settingsWindow.isDestroyed()) {
                settingsWindow.close();
            }
            break;

        case 'preview':
            if (previewWindow && !previewWindow.isDestroyed()) {
                previewWindow.close();
            }
            break;

    }
});

ipcMain.on('minimize-window', (_event, windowType: 'drop' | 'settings' | 'preview') => {
    switch (windowType) {
        case 'drop':
            if (dropWindow && !dropWindow.isDestroyed()) {
                dropWindow.minimize();
            }
            break;
        case 'settings':
            if (settingsWindow && !settingsWindow.isDestroyed()) {
                settingsWindow.minimize();
            }
            break;
        case 'preview':
            if (previewWindow && !previewWindow.isDestroyed()) {
                previewWindow.minimize();
            }
            break;

    }
});
ipcMain.on('close', (event) => {
    app.quit();
});
ipcMain.on('minimize', (event) => {
    const window = BrowserWindow.getFocusedWindow();
    if (window) {
        window.minimize();
    }
});
ipcMain.on('settings', (event) => {
    createSettingsWindow();
});
ipcMain.on('preview', (event) => {
    createPreviewWindow();
});

ipcMain.handle("config:get", () => {
    return config.store;
});
ipcMain.handle("config:get-key", (_event, target: 'cli' | 'gui', key: string) => {
    return config.get(`${target}.${key}`);
});
ipcMain.handle("config:set-key", (_event, target: 'cli' | 'gui', key: string, value: any) => {
    config.set(`${target}.${key}`, value);

    // Every window keeps its own copy of the settings
    BrowserWindow.getAllWindows().forEach((win) => {
        if (win.webContents !== _event.sender) {
            win.webContents.send('config:updated', config.store);
        }
    });
});


ipcMain.handle('get-version', () => {
    return app.getVersion();
});
ipcMain.handle('is-mac', () => {
    return os.platform() === 'darwin';
});

ipcMain.handle('browse', async (_event) => {
    const result = await dialog.showOpenDialog({
        properties: ['openFile', 'multiSelections']
    });

    if (result.canceled) {
        return [];
    }

    return result.filePaths;
});


let currentRun: AbortController | null = null;

ipcMain.on('cancel-processing', () => {
    currentRun?.abort();
});

ipcMain.on('start-processing', async (event) => {
    if (currentRun) return;

    const run = new AbortController();
    currentRun = run;
    const startTime = Date.now();

    let result;
    try {
        result = await redate(filesState, { signal: run.signal });
    } catch (err) {
        result = { errors: [err.message] };
    }

    const elapsed = Date.now() - startTime;
    if (elapsed < 1000 && !result.cancelled) {
        await new Promise(resolve => setTimeout(resolve, 1000 - elapsed));
    }

    currentRun = null;
    const success = result.errors.length === 0;
    event.sender.send('processing-complete', { success, result });

    if (success && !result.cancelled && config.get('gui.quitWhenDone')) {
        // Leave the result visible for a moment
        setTimeout(() => app.quit(), 1000);
    }
});
