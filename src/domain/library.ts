import {
  cardKindOptions, cardKinds, cardTitle, searchText,
  type Canvas, type CanvasFolder, type Card, type Workspace,
} from './model.js';

type CanvasFields = Pick<Canvas, 'name' | 'purpose' | 'description' | 'folderId' | 'tagIds'>;
export type Catalog = 'tags' | 'sources' | 'cardTypes';

function upsert<T extends { id: string }>(items: T[], item: T) {
  return items.some(current => current.id === item.id)
    ? items.map(current => current.id === item.id ? item : current) : [...items, item];
}

export function saveCanvas(workspace: Workspace, id: string, fields: CanvasFields): Workspace {
  if (!fields.name.trim()) throw new Error('キャンバス名を入力してください。');
  const existing = workspace.canvases.find(item => item.id === id);
  const now = new Date().toISOString();
  return { ...workspace, canvases: upsert(workspace.canvases, {
    ...existing, ...fields, name: fields.name.trim(), id, createdAt: existing?.createdAt ?? now, updatedAt: now,
  }) };
}

export function removeCanvas(workspace: Workspace, id: string): Workspace {
  return {
    ...workspace, canvases: workspace.canvases.filter(item => item.id !== id),
    placements: workspace.placements.filter(item => item.canvasId !== id),
    connections: workspace.connections.filter(item => item.canvasId !== id),
  };
}

export function folderTrail(folders: CanvasFolder[], id: string | undefined): CanvasFolder[] {
  const trail: CanvasFolder[] = [];
  const index = new Map(folders.map(folder => [folder.id, folder]));
  let current = id ? index.get(id) : undefined;
  while (current) {
    trail.unshift(current);
    current = current.parentId ? index.get(current.parentId) : undefined;
  }
  return trail;
}

export function saveFolder(workspace: Workspace, folder: CanvasFolder): Workspace {
  if (!folder.name.trim()) throw new Error('フォルダー名を入力してください。');
  if (folderTrail(workspace.canvasFolders, folder.parentId).some(parent => parent.id === folder.id)) {
    throw new Error('自分自身や下位フォルダーには移動できません。');
  }
  return { ...workspace, canvasFolders: upsert(workspace.canvasFolders, { ...folder, name: folder.name.trim() }) };
}

export function removeFolder(workspace: Workspace, id: string): Workspace {
  const parentId = workspace.canvasFolders.find(item => item.id === id)?.parentId;
  return {
    ...workspace,
    canvasFolders: workspace.canvasFolders.filter(item => item.id !== id)
      .map(item => item.parentId === id ? { ...item, parentId } : item),
    canvases: workspace.canvases.map(item => item.folderId === id ? { ...item, folderId: parentId } : item),
  };
}

export function saveCatalogItem<K extends Catalog>(workspace: Workspace, catalog: K, item: Workspace[K][number]): Workspace {
  if ('name' in item && !item.name.trim()) throw new Error('名前を入力してください。');
  if ('title' in item && !item.title.trim()) throw new Error('出典名を入力してください。');
  if (catalog === 'tags' && 'name' in item && workspace.tags.some(tag =>
    tag.id !== item.id && searchText(tag.name) === searchText(item.name))) throw new Error('同じ名前のタグがあります。');
  const entry = 'name' in item ? { ...item, name: item.name.trim() } : { ...item, title: item.title.trim() };
  return { ...workspace, [catalog]: upsert<Workspace[K][number]>(workspace[catalog], entry) };
}

export function removeCatalogItem(workspace: Workspace, catalog: Catalog, id: string): Workspace {
  if (catalog === 'sources') return {
    ...workspace, sources: workspace.sources.filter(item => item.id !== id),
    cards: workspace.cards.map(card => card.sourceLinks?.some(item => item.sourceId === id)
      ? { ...card, sourceLinks: card.sourceLinks.filter(item => item.sourceId !== id) } : card),
  };
  if (catalog === 'cardTypes') return {
    ...workspace, cardTypes: workspace.cardTypes.filter(item => item.id !== id),
    cards: Object.hasOwn(cardKinds, id) ? workspace.cards :
      workspace.cards.map(card => card.kind === id ? { ...card, kind: 'note' } : card),
  };
  const stripTag = <T extends Canvas | Card>(item: T) => item.tagIds?.includes(id)
    ? { ...item, tagIds: item.tagIds.filter(tag => tag !== id) } : item;
  return {
    ...workspace, tags: workspace.tags.filter(tag => tag.id !== id),
    cards: workspace.cards.map(stripTag), canvases: workspace.canvases.map(stripTag),
  };
}

export function updateCardMetadata(workspace: Workspace, id: string, fields: Pick<Card, 'tagIds' | 'sourceLinks'>): Workspace {
  return { ...workspace, cards: workspace.cards.map(card => card.id === id
    ? { ...card, ...fields, updatedAt: new Date().toISOString() } : card) };
}

export type LibraryView = 'library' | 'inbox' | 'trash';
export type LibraryFilters = {
  query: string; kind: string; tag: string; source: string; canvas: string; sort: 'updated' | 'created' | 'title';
};
export const defaultFilters: LibraryFilters = { query: '', kind: '', tag: '', source: '', canvas: '', sort: 'updated' };

export function findCards(workspace: Workspace, view: LibraryView, filters: LibraryFilters) {
  const uses = new Map<string, Set<string>>();
  for (const placement of workspace.placements) {
    const canvases = uses.get(placement.cardId) ?? new Set<string>();
    canvases.add(placement.canvasId);
    uses.set(placement.cardId, canvases);
  }
  const terms = searchText(filters.query).split(/\s+/).filter(Boolean);
  const titles = new Map(workspace.canvases.map(canvas => [canvas.id, canvas.name]));
  const names = new Map(workspace.tags.map(tag => [tag.id, tag.name]));
  const sources = new Map(workspace.sources.map(source => [source.id, source]));
  const kinds = cardKindOptions(workspace.cardTypes);
  return workspace.cards.filter(card => {
    if (Boolean(card.deletedAt) !== (view === 'trash') || (view === 'inbox' && uses.has(card.id))) return false;
    const canvases = uses.get(card.id) ?? [];
    if ((filters.kind && card.kind !== filters.kind) || (filters.tag && !card.tagIds?.includes(filters.tag)) ||
        (filters.source && !card.sourceLinks?.some(link => link.sourceId === filters.source)) ||
        (filters.canvas && !uses.get(card.id)?.has(filters.canvas))) return false;
    if (!terms.length) return true;
    const haystack = searchText([
      card.title, card.body, card.summary, kinds.get(card.kind)?.label, ...(card.tagIds ?? []).map(id => names.get(id)),
      ...(card.sourceLinks ?? []).flatMap(link => [sources.get(link.sourceId)?.title, sources.get(link.sourceId)?.author, link.locator]),
      ...Array.from(canvases, id => titles.get(id)),
    ].join(' '));
    return terms.every(term => haystack.includes(term));
  }).sort((left, right) => {
    if (filters.sort === 'title') return cardTitle(left).localeCompare(cardTitle(right), 'ja');
    return filters.sort === 'created' ? right.createdAt.localeCompare(left.createdAt) : right.updatedAt.localeCompare(left.updatedAt);
  });
}
