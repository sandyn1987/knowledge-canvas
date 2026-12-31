import { useState } from 'react';
import { ArrowUpRight, RotateCcw, Trash2, X } from 'lucide-react';
import { cardTitle, relationTypes, type Card, type Placement, type Workspace } from '../domain/model';

export function CardMetadata({ workspace, card, canvasId, onPlace, onJump, onMetadata, onTrash, onRestore }: {
  workspace: Workspace; card: Card; canvasId?: string;
  onPlace(canvas: string, duplicate?: boolean): void; onJump(placement: Placement): void;
  onMetadata(fields: Pick<Card, 'tagIds' | 'sourceLinks'>): void; onTrash(): void; onRestore(): void;
}) {
  const [requestedCanvas, setRequestedCanvas] = useState<string | undefined>();
  const target = workspace.canvases.find(item => item.id === requestedCanvas)?.id ?? canvasId ?? workspace.canvases[0]?.id;
  const uses = workspace.placements.filter(item => item.cardId === card.id);
  const current = uses.find(item => item.canvasId === target);
  const links = card.sourceLinks ?? [];
  const tagIds = card.tagIds ?? [];
  const placementIds = new Set(uses.map(item => item.id));
  const related = workspace.connections.flatMap(edge => {
    const otherId = placementIds.has(edge.fromPlacementId) ? edge.toPlacementId :
      placementIds.has(edge.toPlacementId) ? edge.fromPlacementId : undefined;
    if (!otherId) return [];
    const placement = workspace.placements.find(item => item.id === otherId);
    const other = workspace.cards.find(item => item.id === placement?.cardId);
    const canvas = workspace.canvases.find(item => item.id === edge.canvasId);
    return placement && other && !other.deletedAt && canvas
      ? [{ id: edge.id, title: cardTitle(other), placement, canvas: canvas.name, label: edge.label.trim() || relationTypes[edge.relationTypeId].label }]
      : [];
  });

  if (card.deletedAt) return <button type="button" className="secondary-button" onClick={onRestore}>
    <RotateCcw size={15} />カードを復元
  </button>;

  return <>
    <section className="metadata-section" aria-label="配置と利用先">
      <h4>配置と利用先</h4>
      {target && <>
        <label className="field"><span className="field-label">配置先キャンバス</span>
          <select aria-label="配置先キャンバス" value={target} onChange={event => setRequestedCanvas(event.target.value)}>
            {workspace.canvases.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="metadata-actions">
          <button type="button" className="secondary-button" onClick={() => onPlace(target)}>{current ? '配置へ移動' : 'カードを配置'}</button>
          {current && <button type="button" className="text-button" onClick={() => onPlace(target, true)}>もう一度配置</button>}
        </div>
      </>}
      {uses.length > 0 && <ul className="metadata-links" aria-label="利用先">
        {uses.map(item => {
          const canvas = workspace.canvases.find(canvas => canvas.id === item.canvasId)!;
          const siblings = uses.filter(placement => placement.canvasId === item.canvasId);
          const label = siblings.length > 1 ? `${canvas.name}（${siblings.indexOf(item) + 1}）` : canvas.name;
          return <li key={item.id}><button type="button" onClick={() => onJump(item)}><span>{label}</span><ArrowUpRight size={13} /></button></li>;
        })}
      </ul>}
    </section>
    <section className="metadata-section" aria-label="カードのタグ">
      <h4>タグ</h4>
      <div className="metadata-tags">
        {workspace.tags.filter(item => tagIds.includes(item.id)).map(item =>
          <span key={item.id} className="library-tag">#{item.name}
            <button type="button" aria-label={`タグ「${item.name}」を外す`}
              onClick={() => onMetadata({ tagIds: tagIds.filter(id => id !== item.id) })}><X size={13} /></button>
          </span>)}
      </div>
      <label className="field"><select aria-label="カードにタグを追加" value=""
        disabled={workspace.tags.every(item => tagIds.includes(item.id))}
        onChange={event => onMetadata({ tagIds: [...tagIds, event.target.value] })}>
        <option value="" disabled>{workspace.tags.length ? 'タグを追加' : 'タグは左サイドバーから作成'}</option>
        {workspace.tags.filter(item => !tagIds.includes(item.id)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
    </section>
    <section className="metadata-section" aria-label="カードの出典">
      <h4>出典</h4>
      {links.map(link => {
        const source = workspace.sources.find(item => item.id === link.sourceId)!;
        return <div className="metadata-source" key={source.id}>
          <div><strong>{source.title}</strong>
            <button type="button" className="icon-button" aria-label={`出典「${source.title}」を外す`}
              onClick={() => onMetadata({ sourceLinks: links.filter(item => item.sourceId !== link.sourceId) })}><X size={14} /></button></div>
          <label className="field"><span className="field-label">掲載箇所</span>
            <input aria-label={`「${source.title}」の掲載箇所`} key={link.locator} defaultValue={link.locator} placeholder="ページ・章・時刻など"
              onBlur={event => {
                const locator = event.currentTarget.value;
                if (locator !== link.locator) onMetadata({
                  sourceLinks: links.map(item => item.sourceId === link.sourceId ? { ...item, locator } : item),
                });
              }}
              onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
          </label>
        </div>;
      })}
      <label className="field"><select aria-label="カードに出典を追加" value=""
        disabled={workspace.sources.every(source => links.some(link => link.sourceId === source.id))}
        onChange={event => onMetadata({ sourceLinks: [...links, { sourceId: event.target.value, locator: '' }] })}>
        <option value="" disabled>{workspace.sources.length ? '出典を追加' : '出典は左サイドバーから作成'}</option>
        {workspace.sources.filter(source => !links.some(link => link.sourceId === source.id))
          .map(source => <option key={source.id} value={source.id}>{source.title}</option>)}
      </select></label>
    </section>
    {related.length > 0 && <section className="metadata-section" aria-label="関連カード">
      <h4>関連カード</h4>
      <ul className="metadata-links">{related.map(item => <li key={item.id}>
        <button type="button" onClick={() => onJump(item.placement)}>
          <span>{item.title}<small>{item.canvas} · {item.label}</small></span><ArrowUpRight size={13} />
        </button>
      </li>)}</ul>
    </section>}
    <button type="button" className="text-button destructive-link card-trash" onClick={onTrash}>
      <Trash2 size={15} />カードをゴミ箱へ
    </button>
  </>;
}
