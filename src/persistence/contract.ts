import type { Workspace } from '../domain/model.js';

export type StoredWorkspace = { workspace: Workspace; revision: number; location: string };
export type RestoreResult = { stored: StoredWorkspace; recoveryPath: string };

export interface DesktopRepository {
  load(): Promise<StoredWorkspace>;
  save(workspace: Workspace, revision: number): Promise<number>;
  backup(workspace: Workspace): Promise<string | null>;
  chooseBackup(): Promise<Workspace | null>;
  restore(workspace: Workspace, revision: number): Promise<RestoreResult>;
  openLink(url: string): Promise<void>;
  showDataFolder(): Promise<void>;
  onCloseRequested(handler: () => void): () => void;
  closeWindow(): void;
}
