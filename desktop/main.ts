import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorkspace } from '../src/domain/model.js';
import { readBackup, writeBackup } from './backup.js';
import { WorkspaceDb } from './workspace-db.js';

app.setName('Knowledge Canvas');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-sync');
const profile = app.commandLine.getSwitchValue('user-data-dir');
if (profile) app.setPath('userData', resolve(profile));
const here = dirname(fileURLToPath(import.meta.url));
const dbPath = join(app.getPath('userData'), 'knowledge-canvas.sqlite');
let repository: WorkspaceDb | undefined;
let mainWindow: BrowserWindow | undefined;
let closeApproved = false;

function database() {
  mkdirSync(dirname(dbPath), { recursive: true });
  repository ??= new WorkspaceDb(dbPath);
  return repository;
}

function host(event: IpcMainInvokeEvent) {
  const window = mainWindow;
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error('この画面からは操作できません。');
  }
  return window;
}

const jsonFilter = [{ name: 'Knowledge Canvas JSON', extensions: ['json'] }];

ipcMain.handle('workspace:load', event => { host(event); return database().load(); });
ipcMain.handle('workspace:save', (event, value: unknown, revision: number) => {
  host(event);
  return database().save(value, revision);
});
ipcMain.handle('workspace:backup', async (event, value: unknown) => {
  const window = host(event);
  const data = validateWorkspace(value);
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'ワークスペースをJSONに退避',
    defaultPath: join(app.getPath('documents'), `backup-${stamp}.knowledge-canvas.json`),
    filters: jsonFilter,
  });
  if (canceled || !filePath) return null;
  const output = filePath.toLowerCase().endsWith('.json') ? filePath : `${filePath}.json`;
  await writeBackup(output, data);
  return output;
});
ipcMain.handle('workspace:choose-backup', async event => {
  const window = host(event);
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: '復元するバックアップを選択', filters: jsonFilter, properties: ['openFile'],
  });
  return canceled || !filePaths[0] ? null : readBackup(filePaths[0]);
});
ipcMain.handle('workspace:restore', async (event, value: unknown, revision: number) => {
  host(event);
  const restored = validateWorkspace(value);
  const db = database();
  db.assertRevision(revision);
  const recoveryPath = join(dirname(dbPath), 'backups', `before-restore-${crypto.randomUUID()}.knowledge-canvas.json`);
  await writeBackup(recoveryPath, db.load().workspace);
  db.save(restored, revision);
  return { stored: db.load(), recoveryPath };
});
ipcMain.handle('workspace:show-folder', async event => {
  host(event);
  const message = await shell.openPath(dirname(dbPath));
  if (message) throw new Error('保存フォルダーを開けませんでした。');
});
ipcMain.handle('workspace:open-link', async (event, value: string) => {
  host(event);
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('このリンクは開けません。');
  }
  await shell.openExternal(url.href);
});
ipcMain.on('workspace:close-approved', (event) => {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) return;
  closeApproved = true;
  mainWindow.close();
});

function createWindow() {
  closeApproved = false;
  const window = new BrowserWindow({
    width: 1380, height: 900, minWidth: 870, minHeight: 610, show: false, title: 'Knowledge Canvas',
    backgroundColor: '#f6f7f1', autoHideMenuBar: true,
    webPreferences: { preload: join(here, 'preload.cjs'), sandbox: true, contextIsolation: true },
  });
  mainWindow = window;
  const contents = window.webContents;
  contents.on('before-input-event', (_event, input) => {
    // Let the renderer or the focused text field handle the history shortcuts.
    const historyKey = ['z', 'y'].includes(input.key.toLowerCase());
    contents.setIgnoreMenuShortcuts((input.control || input.meta) && !input.alt && historyKey);
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, callback) => callback({ cancel: true }));
  window.on('close', event => {
    if (closeApproved || contents.isCrashed() || contents.isLoadingMainFrame()) return;
    event.preventDefault();
    contents.send('workspace:close-requested');
  });
  window.on('closed', () => { mainWindow = undefined; });
  window.once('ready-to-show', () => window.show());
  void window.loadFile(resolve(here, '../../dist/index.html')).catch(error => {
    dialog.showErrorBox('Knowledge Canvas', String(error));
    app.exit(1);
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  void app.whenReady().then(createWindow);
}
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => repository?.close());
