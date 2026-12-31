import { Pencil, Plus } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { folderTrail, type Catalog } from '../domain/library';
import { cardKinds, cardKindOptions, sourceStates, sourceTypes, type Canvas, type CanvasFolder, type Source, type Workspace } from '../domain/model';
import { Dialog } from './Dialog';
import { viewNames } from './WorkspaceSidebar';

export type SettingsTarget = { type: 'canvas' | 'folder' | Catalog; id?: string };
type CanvasSettingsFields = Pick<Canvas, 'name' | 'description' | 'purpose' | 'folderId' | 'tagIds'>;

export function CatalogPage({ workspace, catalog, onEdit, onBrowse }: {
  workspace: Workspace; catalog: Catalog; onEdit(id?: string): void; onBrowse(id: string): void;
}) {
  const records = catalog === 'cardTypes'
    ? Array.from(cardKindOptions(workspace.cardTypes).values(), item => ({ id: item.id, title: item.label, detail: '', color: item.color }))
    : catalog === 'sources' ? workspace.sources.map(item => ({
      id: item.id, title: item.title, detail: [sourceTypes[item.type], item.author, item.state && sourceStates[item.state]].filter(Boolean).join(' · '),
      color: undefined,
    })) : workspace.tags.map(item => ({ id: item.id, title: item.name, detail: '', color: undefined }));
  return <section className="library-page" aria-label={viewNames[catalog]}>
    <header className="library-heading"><h1>{viewNames[catalog]}</h1><span>{records.length} 件</span>
      <button type="button" className="primary-button" onClick={() => onEdit()}><Plus size={16} />{viewNames[catalog]}を追加</button>
    </header>
    {records.length ? <ul className="catalog-list">
      {records.map(item => <li key={item.id}>
        <div><strong>{item.color && <i style={{ background: item.color }} />}{item.title}</strong>
          {item.detail && <small>{item.detail}</small>}</div>
        <button type="button" className="text-button" onClick={() => onBrowse(item.id)}
          aria-label={`「${item.title}」のカードを検索`}>カードを検索</button>
        <button type="button" className="icon-button" aria-label={`「${item.title}」を編集`} onClick={() => onEdit(item.id)}><Pencil size={15} /></button>
      </li>)}
    </ul> : <div className="library-empty"><p>{viewNames[catalog]}がありません</p></div>}
  </section>;
}

type SettingsProps = {
  workspace: Workspace; target: SettingsTarget; onClose(): void;
  onSaveCanvas(id: string, fields: CanvasSettingsFields): void;
  onSaveFolder(folder: CanvasFolder): void;
  onSaveCatalog(catalog: Catalog, item: Workspace[Catalog][number]): void;
  onDelete(target: SettingsTarget): void;
};

export function WorkspaceSettings({ workspace, target, onClose, onSaveCanvas, onSaveFolder, onSaveCatalog, onDelete }: SettingsProps) {
  const [id] = useState(() => target.id ?? crypto.randomUUID());
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const type = target.type;
  const name = type === 'folder' ? 'フォルダー' : viewNames[type];
  const title = target.id ? `${name}の設定` : `${name}を追加`;
  const builtIn = type === 'cardTypes' && Object.hasOwn(cardKinds, id);
  const canReset = builtIn && workspace.cardTypes.some(item => item.id === id);

  function submit(work: () => void) {
    try { work(); onClose(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
  }

  return <Dialog title={confirm ? (builtIn ? '種別を標準に戻す' : `${name}を削除`) : title} onClose={onClose}>
    {confirm ? <>
      <p>{impactText(workspace, target, builtIn)}</p>
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={() => setConfirm(false)}>戻る</button>
        <button type="button" className="danger-button" onClick={() => submit(() => onDelete(target))}>{builtIn ? '標準に戻す' : '削除する'}</button>
      </div>
    </> : <>
      {type === 'canvas'
        ? <CanvasForm workspace={workspace} id={id} save={fields => submit(() => onSaveCanvas(id, fields))} />
        : type === 'folder'
          ? <FolderForm workspace={workspace} id={id} save={fields => submit(() => onSaveFolder({ ...fields, id }))} />
          : <CatalogForm workspace={workspace} catalog={type} id={id} save={item => submit(() => onSaveCatalog(type, item))} />}
      {target.id && (!builtIn || canReset) && <button type="button" className="text-button destructive-link" onClick={() => {
        setError(''); setConfirm(true);
      }}>{builtIn ? '種別を標準に戻す' : `${name}を削除`}</button>}
    </>}
    {error && <p className="inline-error" role="alert">{error}</p>}
  </Dialog>;
}

function Form({ onSubmit, children }: { onSubmit(): void; children: ReactNode }) {
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }
  return <form className="settings-form" onSubmit={submit}>{children}
    <div className="form-actions"><button type="submit" className="primary-button">保存する</button></div>
  </form>;
}

function TextField({ label, value, onChange, multiline, required }: {
  label: string; value: string; onChange(value: string): void; multiline?: boolean; required?: boolean;
}) {
  return <label className="field"><span className="field-label">{label}</span>
    {multiline ? <textarea value={value} onChange={event => onChange(event.target.value)} rows={3} />
      : <input value={value} onChange={event => onChange(event.target.value)} required={required} />}
  </label>;
}

function CanvasForm({ workspace, id, save }: { workspace: Workspace; id: string; save(fields: CanvasSettingsFields): void }) {
  const canvas = workspace.canvases.find(item => item.id === id);
  const [name, setName] = useState(canvas?.name ?? '');
  const [purpose, setPurpose] = useState(canvas?.purpose ?? '');
  const [description, setDescription] = useState(canvas?.description ?? '');
  const [folderId, setFolder] = useState(canvas?.folderId ?? '');
  const [tagIds, setTags] = useState(canvas?.tagIds ?? []);
  return <Form onSubmit={() => save({ name, purpose, description, folderId: folderId || undefined, tagIds })}>
    <TextField label="キャンバス名" value={name} onChange={setName} required />
    <TextField label="目的" value={purpose} onChange={setPurpose} />
    <TextField label="説明" value={description} onChange={setDescription} multiline />
    <FolderSelect workspace={workspace} value={folderId} onChange={setFolder} label="フォルダー" />
    {workspace.tags.length > 0 && <fieldset className="metadata-checks">
      <legend>キャンバスのタグ</legend>
      {workspace.tags.map(tag => <label key={tag.id} className="checkbox-field">
        <input type="checkbox" checked={tagIds.includes(tag.id)} onChange={event =>
          setTags(event.target.checked ? [...tagIds, tag.id] : tagIds.filter(id => id !== tag.id))} />{tag.name}
      </label>)}
    </fieldset>}
  </Form>;
}

function FolderSelect({ workspace, value, onChange, label, exclude }: {
  workspace: Workspace; value: string; onChange(value: string): void; label: string; exclude?: string;
}) {
  return <label className="field"><span className="field-label">{label}</span>
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">ルート</option>
      {workspace.canvasFolders.map(item => folderTrail(workspace.canvasFolders, item.id))
        .filter(trail => !trail.some(item => item.id === exclude))
        .map(trail => <option key={trail.at(-1)!.id} value={trail.at(-1)!.id}>{trail.map(item => item.name).join(' / ')}</option>)}
    </select>
  </label>;
}

function FolderForm({ workspace, id, save }: { workspace: Workspace; id: string; save(fields: Omit<CanvasFolder, 'id'>): void }) {
  const folder = workspace.canvasFolders.find(item => item.id === id);
  const [name, setName] = useState(folder?.name ?? '');
  const [parent, setParent] = useState(folder?.parentId ?? '');
  return <Form onSubmit={() => save({ name, parentId: parent || undefined })}>
    <TextField label="フォルダー名" value={name} onChange={setName} required />
    <FolderSelect workspace={workspace} value={parent} onChange={setParent} label="親フォルダー" exclude={id} />
  </Form>;
}

function CatalogForm({ workspace, catalog, id, save }: {
  workspace: Workspace; catalog: Catalog; id: string; save(item: Workspace[Catalog][number]): void;
}) {
  const kind = cardKindOptions(workspace.cardTypes).get(id);
  const [name, setName] = useState(catalog === 'tags' ? workspace.tags.find(item => item.id === id)?.name ?? '' : kind?.label ?? '');
  const [color, setColor] = useState(kind?.color ?? '#437064');
  const [source, setSource] = useState<Source>(() => workspace.sources.find(item => item.id === id) ?? {
    id, type: 'book', title: '', author: '', url: '', state: '', note: '',
  });
  if (catalog === 'sources') return <Form onSubmit={() => save(source)}>
    <TextField label="出典名" value={source.title} onChange={title => setSource({ ...source, title })} required />
    <label className="field"><span className="field-label">出典の種類</span>
      <select aria-label="出典の種類" value={source.type} onChange={event => setSource({ ...source, type: event.target.value as Source['type'] })}>
        {Object.entries(sourceTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <TextField label="著者" value={source.author} onChange={author => setSource({ ...source, author })} />
    <TextField label="URL" value={source.url} onChange={url => setSource({ ...source, url })} />
    <label className="field"><span className="field-label">状態</span>
      <select aria-label="状態" value={source.state} onChange={event => setSource({ ...source, state: event.target.value as Source['state'] })}>
        <option value="">指定なし</option>
        {Object.entries(sourceStates).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <TextField label="メモ" value={source.note} onChange={note => setSource({ ...source, note })} multiline />
  </Form>;
  return <Form onSubmit={() => save(catalog === 'tags' ? { id, name } : { id, name, color })}>
    <TextField label={catalog === 'tags' ? 'タグ名' : 'カード種別名'} value={name} onChange={setName} required />
    {catalog === 'cardTypes' && <label className="field"><span className="field-label">色</span>
      <input type="color" value={color} onChange={event => setColor(event.target.value)} />
    </label>}
  </Form>;
}

function impactText(workspace: Workspace, { type, id }: SettingsTarget, builtIn: boolean) {
  if (builtIn) return 'この種別の名前と色を初期設定に戻します。';
  if (type === 'canvas') return `このキャンバスの配置 ${workspace.placements.filter(item => item.canvasId === id).length} 件と接続 ${workspace.connections.filter(item => item.canvasId === id).length} 本を削除します。カードはライブラリに残ります。`;
  if (type === 'folder') return '中のキャンバスと下位フォルダーは、削除するフォルダーの親へ移します。';
  if (type === 'sources') return `カード ${workspace.cards.filter(card => card.sourceLinks?.some(link => link.sourceId === id)).length} 枚から、この出典と掲載箇所を外します。`;
  if (type === 'cardTypes') return `カード ${workspace.cards.filter(card => card.kind === id).length} 枚の種別を「知識・説明」に変更します。`;
  return `カードとキャンバスからこのタグを外します。使用先は ${[...workspace.cards, ...workspace.canvases].filter(item => id && item.tagIds?.includes(id)).length} 件です。`;
}
