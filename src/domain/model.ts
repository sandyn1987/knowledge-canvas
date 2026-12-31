import { z } from 'zod';

export const SCHEMA_VERSION = 1;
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

const card = z.strictObject({
  id, title: text, body: text, summary: text, kind: z.enum(Object.keys(cardKinds) as (keyof typeof cardKinds)[]),
  createdAt: utc, updatedAt: utc,
}).refine(({ title, body }) => Boolean(title.trim() || body.trim()), 'カードにはタイトルか本文が必要です。');

const canvas = z.strictObject({
  id, name: nonBlank, description: text, purpose: text, createdAt: utc, updatedAt: utc,
  showRelationLegend: z.boolean().optional(),
});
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
    color: z.string().regex(/^#[\da-f]{6}$/i).optional(),
    dashed: z.boolean().optional(), width: z.number().min(1).max(8).optional(),
    route: z.enum(['curve', 'straight']).optional(),
  }).optional(),
});
const workspace = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION), id, name: nonBlank, createdAt: utc, updatedAt: utc,
  canvases: z.array(canvas).min(1), cards: z.array(card),
  placements: z.array(placement), connections: z.array(connection),
});

export type Card = z.infer<typeof card>;
export type Canvas = z.infer<typeof canvas>;
export type Placement = z.infer<typeof placement>;
export type Connection = z.infer<typeof connection>;
export type ConnectionSide = typeof connectionSides[number];
export type ConnectionSides = Pick<Connection, 'fromSide' | 'toSide'>;
export type Workspace = z.infer<typeof workspace>;
export type DisplayMode = Placement['displayMode'];
export type CardFields = Pick<Card, 'title' | 'body' | 'summary' | 'kind'>;
export type ConnectionFields = Pick<Connection, 'relationTypeId' | 'direction' | 'label' | 'description' | 'styleOverrides'>;

export function validateWorkspace(value: unknown): Workspace {
  if (typeof value === 'object' && value !== null && 'schemaVersion' in value && value.schemaVersion !== SCHEMA_VERSION) {
    throw new Error('このデータ形式のバージョンには対応していません。');
  }
  const result = workspace.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`データ形式が不正です（${issue.path.join('.') || 'ワークスペース'}）。`);
  }
  const data = result.data;
  for (const records of [data.canvases, data.cards, data.placements, data.connections]) {
    if (new Set(records.map(({ id }) => id)).size !== records.length) throw new Error('重複するIDがあります。');
  }
  const canvases = new Set(data.canvases.map(({ id }) => id));
  const cards = new Set(data.cards.map(({ id }) => id));
  const placements = new Map(data.placements.map(item => [item.id, item]));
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
    canvases: [{ id: crypto.randomUUID(), name: 'マイキャンバス', description: '', purpose: '', createdAt: now, updatedAt: now }],
  };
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
