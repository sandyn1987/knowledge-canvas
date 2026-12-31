import { z } from 'zod';

export const SCHEMA_VERSION = 2;
export const DEFAULT_WIDTH = 320;
export const MIN_WIDTH = 160;
export const MAX_WIDTH = 1_200;
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;

export const cardKinds = {
  concept: { label: '概念・見出し', color: '#395d91', tint: '#edf3fb' },
  note: { label: '知識・説明', color: '#4b625b', tint: '#eaf0ec' },
  quote: { label: '引用', color: '#704d85', tint: '#f4ecf7' },
  example: { label: '具体例・経験', color: '#3d6e4b', tint: '#e9f3e8' },
  thought: { label: '自分の考え・仮説', color: '#815617', tint: '#f9efdc' },
  question: { label: '問い・疑問', color: '#8c4466', tint: '#faedf3' },
  practice: { label: '実践・応用', color: '#237070', tint: '#e5f4f1' },
} as const;

export const displayModes = { title: 'タイトル', summary: '要約', full: '全文' } as const;
export const directions = { none: 'なし', forward: '片方向', both: '双方向', opposing: '対立' } as const;
export const connectionSides = ['left', 'right', 'top', 'bottom'] as const;
type Direction = keyof typeof directions;

export const relationTypes = {
  unclassified: { label: '未分類', direction: 'none', color: '#697971', dashed: false },
  related: { label: '関連', direction: 'none', color: '#437064', dashed: false },
  causal: { label: '因果', direction: 'forward', color: '#95672c', dashed: false },
  hierarchy: { label: '上下関係', direction: 'forward', color: '#416891', dashed: false },
  contrast: { label: '対比', direction: 'opposing', color: '#935471', dashed: true },
} satisfies Record<string, {label: string; direction: Direction; color: string; dashed: boolean}>;

const id = z.uuid();
const utc = z.iso.datetime();
const text = z.string();
const nonBlank = text.refine(value => Boolean(value.trim()));
const builtInKinds = Object.keys(cardKinds) as (keyof typeof cardKinds)[];
const kindId = z.union([z.enum(builtInKinds), id]);
const color = z.string().regex(/^#[\da-f]{6}$/i);
export const sourceTypes = { book: '書籍', article: '記事', paper: '論文', video: '動画', other: 'その他' } as const;
export const sourceStates = { unread: '未読', reading: '進行中', finished: '完了' } as const;

const tag = z.strictObject({ id, name: nonBlank });
const folder = z.strictObject({ id, name: nonBlank, parentId: id.optional() });
const source = z.strictObject({
  id, type: z.enum(['book', 'article', 'paper', 'video', 'other']), title: nonBlank, author: text, url: text,
  state: z.enum(['', 'unread', 'reading', 'finished']), note: text,
});
const cardType = z.strictObject({ id: kindId, name: nonBlank, color });
const sourceLink = z.strictObject({ sourceId: id, locator: text });

const cardShape = z.strictObject({
  id, title: text, body: text, summary: text, kind: kindId,
  createdAt: utc, updatedAt: utc,
});
const hasContent = ({ title, body }: { title: string; body: string }) => Boolean(title.trim() || body.trim());
const card = cardShape.extend({
  tagIds: z.array(id).optional(), sourceLinks: z.array(sourceLink).optional(), deletedAt: utc.optional(),
}).refine(hasContent, 'カードにはタイトルか本文が必要です。');

const canvasShape = z.strictObject({
  id, name: nonBlank, description: text, purpose: text, createdAt: utc, updatedAt: utc,
  showRelationLegend: z.boolean().optional(),
});
const canvas = canvasShape.extend({ folderId: id.optional(), tagIds: z.array(id).optional() });
const placement = z.strictObject({
  id, canvasId: id, cardId: id, x: z.number(), y: z.number(),
  width: z.number().min(MIN_WIDTH).max(MAX_WIDTH),
  displayMode: z.enum(['title', 'summary', 'full']),
  zOrder: z.number().int().nonnegative(),
});
const connection = z.strictObject({
  id, canvasId: id, fromPlacementId: id, toPlacementId: id,
  fromSide: z.enum(connectionSides).optional(), toSide: z.enum(connectionSides).optional(),
  relationTypeId: z.enum(['unclassified', 'related', 'causal', 'hierarchy', 'contrast']),
  direction: z.enum(['none', 'forward', 'both', 'opposing']),
  label: text, description: text, labelVisible: z.boolean().optional(),
  styleOverrides: z.strictObject({
    color: color.optional(),
    dashed: z.boolean().optional(), width: z.number().min(1).max(8).optional(),
    route: z.enum(['curve', 'straight']).optional(),
  }).optional(),
});
const workspaceShape = z.strictObject({
  id, name: nonBlank, createdAt: utc, updatedAt: utc,
  placements: z.array(placement), connections: z.array(connection),
});
const legacyWorkspace = workspaceShape.extend({
  schemaVersion: z.literal(1), canvases: z.array(canvasShape).min(1),
  cards: z.array(cardShape.extend({ kind: z.enum(builtInKinds) }).refine(hasContent)),
});
const workspace = workspaceShape.extend({
  schemaVersion: z.literal(SCHEMA_VERSION), canvases: z.array(canvas), cards: z.array(card),
  canvasFolders: z.array(folder), tags: z.array(tag), sources: z.array(source), cardTypes: z.array(cardType),
});

export type Card = z.infer<typeof card>;
export type Canvas = z.infer<typeof canvas>;
export type Placement = z.infer<typeof placement>;
export type Connection = z.infer<typeof connection>;
export type ConnectionSide = typeof connectionSides[number];
export type ConnectionSides = Pick<Connection, 'fromSide' | 'toSide'>;
export type Workspace = z.infer<typeof workspace>;
export type CanvasFolder = z.infer<typeof folder>;
export type Tag = z.infer<typeof tag>;
export type Source = z.infer<typeof source>;
export type CardType = z.infer<typeof cardType>;
export type SourceLink = z.infer<typeof sourceLink>;
export type DisplayMode = Placement['displayMode'];
export type CardFields = Pick<Card, 'title' | 'body' | 'summary' | 'kind'>;
export type ConnectionFields = Pick<Connection, 'relationTypeId' | 'direction' | 'label' | 'description' | 'styleOverrides'>;

export function validateWorkspace(value: unknown): Workspace {
  const version = typeof value === 'object' && value !== null && 'schemaVersion' in value ? value.schemaVersion : undefined;
  if (version !== undefined && version !== 1 && version !== SCHEMA_VERSION) {
    throw new Error('このデータ形式のバージョンには対応していません。');
  }
  if (version === 1) {
    const previous = legacyWorkspace.safeParse(value);
    if (!previous.success) throw new Error('Ver.0.1のデータ形式が不正です。');
    value = { ...previous.data, schemaVersion: SCHEMA_VERSION, canvasFolders: [], tags: [], sources: [], cardTypes: [] };
  }
  const result = workspace.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`データ形式が不正です（${issue.path.join('.') || 'ワークスペース'}）。`);
  }
  const data = result.data;
  for (const records of [data.canvases, data.cards, data.placements, data.connections,
    data.canvasFolders, data.tags, data.sources, data.cardTypes]) {
    if (new Set(records.map(({ id }) => id)).size !== records.length) throw new Error('重複するIDがあります。');
  }
  const canvases = new Set(data.canvases.map(({ id }) => id));
  const cards = new Set(data.cards.map(({ id }) => id));
  const placements = new Map(data.placements.map(item => [item.id, item]));
  const folders = new Map(data.canvasFolders.map(item => [item.id, item]));
  const tags = new Set(data.tags.map(item => item.id));
  const sources = new Set(data.sources.map(item => item.id));
  const kinds = new Set([...builtInKinds, ...data.cardTypes.map(item => item.id)]);
  if (new Set(data.tags.map(item => searchText(item.name))).size !== data.tags.length) throw new Error('同じ名前のタグがあります。');
  for (const item of data.canvasFolders) {
    const parents = new Set([item.id]);
    let parent = item.parentId;
    while (parent) {
      if (!folders.has(parent) || parents.has(parent)) throw new Error('フォルダー階層の参照が無効です。');
      parents.add(parent);
      parent = folders.get(parent)?.parentId;
    }
  }
  function validReferences(ids: string[] = [], available: Set<string>) {
    return new Set(ids).size === ids.length && ids.every(item => available.has(item));
  }
  for (const item of data.canvases) {
    if ((item.folderId && !folders.has(item.folderId)) || !validReferences(item.tagIds, tags)) {
      throw new Error('キャンバスのフォルダーまたはタグの参照が無効です。');
    }
  }
  for (const item of data.cards) {
    if (!kinds.has(item.kind) || !validReferences(item.tagIds, tags) ||
        !validReferences(item.sourceLinks?.map(link => link.sourceId), sources)) {
      throw new Error('カードの種別、タグ、または出典の参照が無効です。');
    }
  }
  for (const item of data.placements) {
    if (!canvases.has(item.canvasId) || !cards.has(item.cardId)) throw new Error('カード配置の参照が無効です。');
  }
  for (const edge of data.connections) {
    if (edge.fromPlacementId === edge.toPlacementId ||
        placements.get(edge.fromPlacementId)?.canvasId !== edge.canvasId ||
        placements.get(edge.toPlacementId)?.canvasId !== edge.canvasId) throw new Error('接続線の参照が無効です。');
  }
  return data;
}

export function createWorkspace(): Workspace {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION, id: crypto.randomUUID(), name: 'ローカルワークスペース',
    createdAt: now, updatedAt: now, cards: [], placements: [], connections: [],
    canvasFolders: [], tags: [], sources: [], cardTypes: [],
    canvases: [{ id: crypto.randomUUID(), name: 'マイキャンバス', description: '', purpose: '', createdAt: now, updatedAt: now }],
  };
}

export function searchText(text: string) {
  return text.normalize('NFKC').trim().toLocaleLowerCase('ja');
}

export function cardKindOptions(overrides: CardType[]) {
  const entries = new Map<string, { id: string; label: string; color: string; tint: string }>(
    Object.entries(cardKinds).map(([id, theme]) => [id, { ...theme, id }]),
  );
  for (const item of overrides) entries.set(item.id, {
    id: item.id, label: item.name, color: item.color, tint: `color-mix(in srgb, ${item.color} 13%, #fff)`,
  });
  return entries;
}

export function cardTitle(card: Card) {
  if (card.title.trim()) return card.title.trim();
  const firstLine = card.body.trim().split(/\r?\n/, 1)[0].replace(/^(?:#{1,6}\s+|[-*+]\s+|>\s*|\d+\.\s+)/, '');
  const letters = Array.from(firstLine || card.body.trim());
  return letters.length > 44 ? `${letters.slice(0, 44).join('')}…` : letters.join('');
}

export function cardSummary(card: Card) {
  if (card.summary.trim()) return card.summary;
  const lines = card.body.trim().split(/\r?\n/);
  const excerpt = Array.from(lines.slice(0, 3).join('\n'));
  return excerpt.slice(0, 180).join('') + (lines.length > 3 || excerpt.length > 180 ? '…' : '');
}
