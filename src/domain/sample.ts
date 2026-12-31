import { cardKinds, createWorkspace, type Card, type Connection, type Placement, type Workspace } from './model.js';

export function makeSample(count: number): Workspace {
  const workspace = createWorkspace();
  const canvas = { ...workspace.canvases[0], name: `動作確認用キャンバス（${count}枚）` };
  const kinds = Object.keys(cardKinds) as Card['kind'][];
  const cards: Card[] = [];
  const placements: Placement[] = [];
  const connections: Connection[] = [];
  const columns = Math.ceil(Math.sqrt(count));
  for (let index = 0; index < count; index++) {
    const id = crypto.randomUUID();
    const kind = kinds[index % kinds.length];
    const topics = ['観察から問いを立てる', '事例と概念を比べる', '読書メモを整理する', '仮説を試して振り返る'];
    const topic = topics[index % topics.length];
    cards.push({
      id, kind, title: `${topic} ${index + 1}`,
      body: '気付いたことを記録し、関連する内容を自分の言葉で説明する。'.repeat(1 + index % 6),
      summary: '', createdAt: workspace.createdAt, updatedAt: workspace.updatedAt,
    });
    placements.push({
      id: crypto.randomUUID(), canvasId: canvas.id, cardId: id,
      x: (index % columns - 2) * 370, y: (Math.floor(index / columns) - 2) * 310,
      width: 250 + (index % 3) * 25, displayMode: index % 10 === 5 ? 'summary' : 'full', zOrder: index,
    });
    if (index % columns > 0) {
      connections.push({
        id: crypto.randomUUID(), canvasId: canvas.id, fromPlacementId: placements[index - 1].id,
        toPlacementId: placements[index].id, relationTypeId: 'related', direction: 'none',
        label: index % 6 === 2 ? '検討に使う例' : '', description: '',
      });
    }
    if (index >= columns && index % 3 === 0) {
      connections.push({
        id: crypto.randomUUID(), canvasId: canvas.id, fromPlacementId: placements[index - columns].id,
        toPlacementId: placements[index].id, relationTypeId: 'hierarchy', direction: 'forward', label: '', description: '',
      });
    }
  }
  return { ...workspace, canvases: [canvas], cards, placements, connections };
}
