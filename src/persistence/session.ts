import { createStore } from 'zustand/vanilla';
import { createWorkspace, type Workspace } from '../domain/model.js';
import { makeSample } from '../domain/sample.js';
import type { DesktopRepository, StoredWorkspace } from './contract.js';

declare global {
  interface Window {
    knowledgeCanvas?: DesktopRepository;
  }
}

type SaveState = 'loading' | 'saved' | 'saving' | 'error' | 'preview';
type State = {
  workspace: Workspace | null;
  past: Workspace[];
  future: Workspace[];
  location: string;
  status: SaveState;
  error: string;
};

export const desktop = window.knowledgeCanvas;
export const session = createStore<State>(() => ({
  workspace: null, past: [], future: [], location: '', status: 'loading', error: '',
}));

let persisted: Workspace | null = null;
let revision = 0;
let saveTask: Promise<boolean> | undefined;
let scheduled: ReturnType<typeof setTimeout> | undefined;
let lastEdit: string | undefined;

export function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

function accept(stored: StoredWorkspace) {
  persisted = stored.workspace;
  revision = stored.revision;
  lastEdit = undefined;
  session.setState({
    workspace: stored.workspace, location: stored.location, status: 'saved', past: [], future: [], error: '',
  });
}

export async function loadWorkspace() {
  session.setState({ status: 'loading', error: '' });
  try {
    if (desktop) accept(await desktop.load());
    else {
      if (!import.meta.env.DEV) throw new Error('デスクトップの保存機能に接続できません。アプリを起動し直してください。');
      const count = Number(new URLSearchParams(location.search).get('sample'));
      session.setState({ workspace: [100, 500, 1_000].includes(count) ? makeSample(count) : createWorkspace(), status: 'preview' });
    }
  } catch (error) {
    session.setState({ status: 'error', error: errorMessage(error) });
  }
}

async function saveChanges(): Promise<boolean> {
  if (!desktop) return true;
  try {
    let current = session.getState().workspace;
    while (current && current !== persisted) {
      revision = await desktop.save(current, revision);
      persisted = current;
      current = session.getState().workspace;
    }
    session.setState({ status: 'saved', error: '' });
    return true;
  } catch (error) {
    session.setState({ status: 'error', error: errorMessage(error) });
    return false;
  }
}

export function flushSave() {
  clearTimeout(scheduled);
  if (desktop && session.getState().workspace !== persisted) session.setState({ status: 'saving' });
  saveTask ??= saveChanges().finally(() => { saveTask = undefined; });
  return saveTask;
}

function queueSave() {
  if (!desktop) return;
  session.setState({ status: 'saving', error: '' });
  clearTimeout(scheduled);
  scheduled = setTimeout(() => { void flushSave(); }, 130);
}

const HISTORY_LIMIT = 60;

export function commit(action: (workspace: Workspace) => Workspace, edit?: string) {
  const { workspace, past } = session.getState();
  if (!workspace) return;
  const next = action(workspace);
  if (next === workspace) return;
  session.setState({
    workspace: { ...next, updatedAt: new Date().toISOString() },
    past: edit && edit === lastEdit ? past : [...past.slice(1 - HISTORY_LIMIT), workspace],
    future: [],
  });
  lastEdit = edit;
  queueSave();
}

export function undo() {
  const { workspace, past, future } = session.getState();
  if (!workspace || !past.length) return;
  lastEdit = undefined;
  session.setState({ workspace: past[past.length - 1], past: past.slice(0, -1), future: [workspace, ...future] });
  queueSave();
}

export function redo() {
  const { workspace, past, future } = session.getState();
  if (!workspace || !future.length) return;
  lastEdit = undefined;
  session.setState({ workspace: future[0], past: [...past, workspace], future: future.slice(1) });
  queueSave();
}

export async function restoreWorkspace(workspace: Workspace) {
  if (!desktop || !(await flushSave())) throw new Error('現在の変更を保存してから復元してください。');
  const result = await desktop.restore(workspace, revision);
  accept(result.stored);
  return result.recoveryPath;
}
