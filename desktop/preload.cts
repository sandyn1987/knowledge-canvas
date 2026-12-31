import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopRepository } from '../src/persistence/contract.js';

const repository: DesktopRepository = {
  load: () => ipcRenderer.invoke('workspace:load'),
  save: (workspace, revision) => ipcRenderer.invoke('workspace:save', workspace, revision),
  backup: workspace => ipcRenderer.invoke('workspace:backup', workspace),
  chooseBackup: () => ipcRenderer.invoke('workspace:choose-backup'),
  restore: (workspace, revision) => ipcRenderer.invoke('workspace:restore', workspace, revision),
  openLink: url => ipcRenderer.invoke('workspace:open-link', url),
  showDataFolder: () => ipcRenderer.invoke('workspace:show-folder'),
  onCloseRequested(handler) {
    const listener = () => handler();
    ipcRenderer.on('workspace:close-requested', listener);
    return () => { ipcRenderer.removeListener('workspace:close-requested', listener); };
  },
  closeWindow: () => ipcRenderer.send('workspace:close-approved'),
};

contextBridge.exposeInMainWorld('knowledgeCanvas', repository);
