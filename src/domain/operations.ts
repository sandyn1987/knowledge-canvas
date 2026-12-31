import {
  DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH, type Card, type CardFields, type Connection, type ConnectionFields, type ConnectionSides,
  type DisplayMode, type Placement, type Workspace,
} from './model.js';

export const emptyCard: CardFields = { title: '', body: '', summary: '', kind: 'note' };

export function hasCardContent(card: CardFields) {
  return Boolean(card.title.trim() || card.body.trim());
}

export function addCard(workspace: Workspace, cardId: string, placementId: string, canvasId: string | undefined,
  position: { x: number; y: number }, fields: CardFields): Workspace {
  if (!hasCardContent(fields) || (canvasId && !workspace.canvases.some(canvas => canvas.id === canvasId)) ||
      workspace.cards.some(card => card.id === cardId) || workspace.placements.some(item => item.id === placementId)) {
    return workspace;
  }
  const now = new Date().toISOString();
  const card: Card = { ...fields, id: cardId, createdAt: now, updatedAt: now };
  const next = { ...workspace, cards: [...workspace.cards, card] };
  return canvasId ? placeCard(next, placementId, canvasId, cardId, position) : next;
}

export function placeCard(workspace: Workspace, id: string, canvasId: string, cardId: string,
  position: { x: number; y: number }, duplicate = false): Workspace {
  if (!workspace.canvases.some(canvas => canvas.id === canvasId) ||
      !workspace.cards.some(card => card.id === cardId && !card.deletedAt) ||
      workspace.placements.some(item => item.id === id || (!duplicate && item.canvasId === canvasId && item.cardId === cardId))) return workspace;
  const zOrder = workspace.placements.reduce((max, item) => item.canvasId === canvasId ? Math.max(max, item.zOrder) : max, 0) + 1;
  const placement: Placement = {
    ...position, id, canvasId, cardId, width: DEFAULT_WIDTH, displayMode: 'full', zOrder,
  };
  return { ...workspace, placements: [...workspace.placements, placement] };
}

export function editCard(workspace: Workspace, id: string, fields: CardFields): Workspace {
  const original = workspace.cards.find(card => card.id === id);
  if (!original || !hasCardContent(fields) ||
      (Object.keys(fields) as (keyof CardFields)[]).every(key => fields[key] === original[key])) return workspace;
  const card = { ...original, ...fields, updatedAt: new Date().toISOString() };
  return { ...workspace, cards: workspace.cards.map(item => item.id === id ? card : item) };
}

type PlacementChange = Partial<Pick<Placement, 'x' | 'y' | 'width' | 'displayMode'>>;

export function changePlacements(workspace: Workspace, changes: ReadonlyMap<string, PlacementChange>): Workspace {
  let changed = false;
  const placements = workspace.placements.map(item => {
    const patch = changes.get(item.id);
    if (!patch) return item;
    const x = Number.isFinite(patch.x) ? patch.x! : item.x;
    const y = Number.isFinite(patch.y) ? patch.y! : item.y;
    const width = Number.isFinite(patch.width) ? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, patch.width!)) : item.width;
    const displayMode = patch.displayMode ?? item.displayMode;
    if (x === item.x && y === item.y && width === item.width && displayMode === item.displayMode) return item;
    changed = true;
    return { ...item, x, y, width, displayMode };
  });
  return changed ? { ...workspace, placements } : workspace;
}

export function setDisplayMode(workspace: Workspace, ids: string[], displayMode: DisplayMode) {
  return changePlacements(workspace, new Map(ids.map(id => [id, { displayMode }])));
}

export function addConnection(workspace: Workspace, id: string, fromPlacementId: string,
  toPlacementId: string, sides?: ConnectionSides): Workspace {
  const from = workspace.placements.find(item => item.id === fromPlacementId);
  const to = workspace.placements.find(item => item.id === toPlacementId);
  if (!from || !to || from.id === to.id || from.canvasId !== to.canvasId ||
      workspace.connections.some(item => item.id === id)) return workspace;
  const edge: Connection = {
    id, canvasId: from.canvasId, fromPlacementId, toPlacementId, ...sides,
    relationTypeId: 'unclassified', direction: 'none', label: '', description: '',
  };
  return { ...workspace, connections: [...workspace.connections, edge] };
}

export function editConnection(workspace: Workspace, id: string, fields: ConnectionFields, reverse = false): Workspace {
  const original = workspace.connections.find(item => item.id === id);
  if (!original || (!reverse &&
      (Object.keys(fields) as (keyof ConnectionFields)[]).every(key => fields[key] === original[key]))) return workspace;
  const edge = { ...original, ...fields };
  if (reverse) {
    [edge.fromPlacementId, edge.toPlacementId] = [edge.toPlacementId, edge.fromPlacementId];
    if (edge.fromSide || edge.toSide) [edge.fromSide, edge.toSide] = [edge.toSide, edge.fromSide];
  }
  return { ...workspace, connections: workspace.connections.map(item => item.id === id ? edge : item) };
}

export function setConnectionLabelsVisible(workspace: Workspace, canvasId: string, visible: boolean, edgeId?: string): Workspace {
  let changed = false;
  const connections = workspace.connections.map(edge => {
    if (edge.canvasId !== canvasId || (edgeId && edge.id !== edgeId) || (edge.labelVisible ?? true) === visible) return edge;
    changed = true;
    return { ...edge, labelVisible: visible };
  });
  return changed ? { ...workspace, connections } : workspace;
}

export function setRelationLegendVisible(workspace: Workspace, canvasId: string, visible: boolean): Workspace {
  const canvas = workspace.canvases.find(item => item.id === canvasId);
  if (!canvas || (canvas.showRelationLegend ?? false) === visible) return workspace;
  return {
    ...workspace, canvases: workspace.canvases.map(item => item.id === canvasId ? { ...item, showRelationLegend: visible } : item),
  };
}

export function deletionImpact(workspace: Workspace, placementIds: string[], edgeIds: string[]) {
  const selectedPlacements = new Set(placementIds);
  const selectedEdges = new Set(edgeIds);
  const placements = workspace.placements.filter(item => selectedPlacements.has(item.id));
  const edges = workspace.connections.filter(edge => selectedEdges.has(edge.id) ||
    selectedPlacements.has(edge.fromPlacementId) || selectedPlacements.has(edge.toPlacementId));
  return { placements: new Set(placements.map(item => item.id)), edges: new Set(edges.map(edge => edge.id)) };
}

export function deleteSelection(workspace: Workspace, placementIds: string[], edgeIds: string[]): Workspace {
  const impact = deletionImpact(workspace, placementIds, edgeIds);
  if (!impact.placements.size && !impact.edges.size) return workspace;
  return {
    ...workspace, placements: workspace.placements.filter(item => !impact.placements.has(item.id)),
    connections: workspace.connections.filter(item => !impact.edges.has(item.id)),
  };
}

export function setCardTrashed(workspace: Workspace, id: string, trashed: boolean): Workspace {
  const card = workspace.cards.find(item => item.id === id);
  if (!card || Boolean(card.deletedAt) === trashed) return workspace;
  const updatedAt = new Date().toISOString();
  const { deletedAt: _previous, ...rest } = card;
  return {
    ...workspace, cards: workspace.cards.map(item => item.id === id
      ? { ...rest, updatedAt, ...(trashed ? { deletedAt: updatedAt } : {}) }
      : item),
  };
}
