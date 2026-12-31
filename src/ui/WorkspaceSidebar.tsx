import {
  BookOpen, FolderOpen, Inbox, Layers3, LayoutDashboard, Library, PanelLeftClose, Pencil, Plus, Tag, Trash2,
} from 'lucide-react';
import type { CanvasFolder, Workspace } from '../domain/model';
import type { Catalog, LibraryView } from '../domain/library';

export type WorkspaceView = 'canvas' | LibraryView | Catalog;
export const viewNames = {
  canvas: 'キャンバス', library: 'カードライブラリ', inbox: '未整理ボックス', trash: 'ゴミ箱',
  tags: 'タグ', sources: '出典', cardTypes: 'カード種別',
} satisfies Record<WorkspaceView, string>;

type Props = {
  workspace: Workspace; view: WorkspaceView; canvasId?: string;
  onCanvas(id: string): void; onView(view: Exclude<WorkspaceView, 'canvas'>): void;
  onNewCanvas(): void; onFolder(id?: string): void; onClose(): void;
};

const views = { library: Library, inbox: Inbox, tags: Tag, sources: BookOpen, cardTypes: Layers3, trash: Trash2 } as const;

export function WorkspaceSidebar({ workspace, view, canvasId, onCanvas, onView, onNewCanvas, onFolder, onClose }: Props) {
  const placements = new Set(workspace.placements.map(item => item.cardId));
  const counts = {
    library: workspace.cards.filter(card => !card.deletedAt).length,
    inbox: workspace.cards.filter(card => !card.deletedAt && !placements.has(card.id)).length,
    tags: workspace.tags.length, sources: workspace.sources.length, cardTypes: undefined,
    trash: workspace.cards.filter(card => card.deletedAt).length,
  };

  function contents(folderId?: string) {
    return <>
      {workspace.canvasFolders.filter(folder => folder.parentId === folderId).map(folder =>
        <FolderRow key={folder.id} folder={folder} onEdit={() => onFolder(folder.id)}>{contents(folder.id)}</FolderRow>)}
      {workspace.canvases.filter(canvas => canvas.folderId === folderId).map(canvas =>
        <button type="button" key={canvas.id} className="workspace-link"
          aria-current={view === 'canvas' && canvas.id === canvasId ? 'page' : undefined}
          onClick={() => onCanvas(canvas.id)} title={canvas.name}><LayoutDashboard size={15} /><span>{canvas.name}</span></button>)}
    </>;
  }

  return <nav className="workspace-sidebar" aria-label="ワークスペース">
    <header className="workspace-sidebar-header">
      <strong>ワークスペース</strong>
      <button type="button" className="icon-button" aria-label="左サイドバーを閉じる" onClick={onClose}><PanelLeftClose size={16} /></button>
    </header>
    <div className="workspace-sidebar-content">
      <div className="workspace-section-header">
        <h2>キャンバス</h2>
        <button className="icon-button" type="button" aria-label="フォルダーを作成" title="フォルダーを作成" onClick={() => onFolder()}><FolderOpen size={15} /></button>
        <button className="icon-button" type="button" aria-label="キャンバスを作成" title="キャンバスを作成" onClick={onNewCanvas}><Plus size={17} /></button>
      </div>
      {contents()}
      <div className="workspace-nav-links">
        {(Object.keys(views) as (keyof typeof views)[]).map(id => {
          const Icon = views[id];
          return <button key={id} type="button" className="workspace-link" aria-current={view === id ? 'page' : undefined}
            onClick={() => onView(id)}><Icon size={15} /><span>{viewNames[id]}</span>
            {counts[id] !== undefined && <small aria-hidden="true">{counts[id]}</small>}
          </button>;
        })}
      </div>
    </div>
  </nav>;
}

function FolderRow({ folder, onEdit, children }: { folder: CanvasFolder; onEdit(): void; children: React.ReactNode }) {
  return <details className="workspace-folder" open>
    <summary><FolderOpen size={15} /><span title={folder.name}>{folder.name}</span></summary>
    <button type="button" className="icon-button folder-edit" aria-label={`「${folder.name}」のフォルダー設定`}
      title="フォルダー設定" onClick={onEdit}><Pencil size={13} /></button>
    <div className="workspace-folder-contents">{children}</div>
  </details>;
}
