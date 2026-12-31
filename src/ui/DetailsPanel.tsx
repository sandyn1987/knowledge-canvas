import {
  ArrowDownUp, ChevronDown, FileText, Layers3, Link2, PanelRightClose, Pencil, SquareDashedMousePointer,
} from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  cardKindOptions, cardTitle, directions, displayModes, relationTypes,
  type Card, type CardFields, type Connection, type ConnectionFields, type DisplayMode, type Placement,
} from '../domain/model';
import { hasCardContent } from '../domain/operations';
import { CardMarkdown } from './Markdown';

export function DetailsPanel({ onClose, onBlur, children }: {
  onClose(): void; onBlur(): void; children: ReactNode;
}) {
  return <aside className="details-panel" aria-label="詳細パネル" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) onBlur();
  }}>
    <header className="details-header">
      <h2>詳細</h2>
      <button type="button" className="icon-button" aria-label="詳細パネルを閉じる" title="詳細パネルを閉じる"
        onClick={onClose}><PanelRightClose size={17} /></button>
    </header>
    <div className="details-content">{children}</div>
  </aside>;
}

export function NoDetails() {
  return <div className="no-details">
    <div className="detail-symbol"><SquareDashedMousePointer size={21} strokeWidth={1.55} /></div>
    <h3>項目を選択</h3>
    <p>カードや接続線を選ぶと、ここで内容や表示を変更できます。</p>
    <div className="key-guide">
      <h4>基本操作</h4>
      <dl>
        <div><dt>複数選択</dt><dd><kbd>Shift</kbd> + クリック</dd></div>
        <div><dt>パン</dt><dd><kbd>Space</kbd> + ドラッグ</dd></div>
        <div><dt>ズーム</dt><dd><kbd>Ctrl</kbd> + ホイール</dd></div>
      </dl>
    </div>
  </div>;
}

function Label({ children }: { children: ReactNode }) {
  return <span className="field-label">{children}</span>;
}

type CardKinds = ReturnType<typeof cardKindOptions>;

export function DisplayChooser({ mode, onChange }: { mode?: DisplayMode; onChange(mode: DisplayMode): void }) {
  return <div className="display-field">
    <Label>表示レベル</Label>
    <div className="segmented" role="group" aria-label="表示レベル">
      {(Object.keys(displayModes) as DisplayMode[]).map(value =>
        <button type="button" key={value} aria-pressed={value === mode} onClick={() => onChange(value)}>{displayModes[value]}</button>)}
    </div>
  </div>;
}

export function CardDetails({ card, placement, kinds, onEdit, onMode, onWidth, children }: {
  card: Card; placement?: Placement; kinds: CardKinds; onEdit?(): void;
  onMode(mode: DisplayMode): void; onWidth(width: number): void; children?: ReactNode;
}) {
  const kind = kinds.get(card.kind)!;
  return <div className="detail-form">
    <div className="selection-heading"><FileText size={17} /><h3>カード</h3></div>
    <div className="selected-card-info">
      <span className="kind-pill" style={{ background: kind.tint }}><i style={{ background: kind.color }} />{kind.label}</span>
      <p>{cardTitle(card)}</p>
    </div>
    {onEdit && <button type="button" className="secondary-button edit-action" onClick={onEdit}><Pencil size={15} />カードを編集</button>}
    {!placement && card.body.trim() && <details className="stroke-options"><summary>本文<ChevronDown size={15} /></summary>
      <CardMarkdown body={card.body} />
    </details>}
    {placement && <><DisplayChooser mode={placement.displayMode} onChange={onMode} />
    <label className="field">
      <Label>横幅（px）</Label>
      <input key={`${placement.id}:${placement.width}`} defaultValue={Math.round(placement.width)} type="number" min={160} max={1200} step={1}
        onBlur={event => {
          const number = event.currentTarget.valueAsNumber;
          if (Number.isFinite(number)) onWidth(number);
          event.currentTarget.value = String(Math.min(1200, Math.max(160, Number.isFinite(number) ? number : placement.width)));
        }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
    </label></>}
    {children}
  </div>;
}

export function MultipleDetails({ cards, edges, mode, onMode, onConnect }: {
  cards: number; edges: number; mode?: DisplayMode; onMode(mode: DisplayMode): void; onConnect?: () => void;
}) {
  return <div className="detail-form">
    <div className="selection-heading"><Layers3 size={18} /><h3>複数選択</h3></div>
    <p className="muted">{cards > 0 && `カード ${cards} 枚`}{cards > 0 && edges > 0 && '、'}{edges > 0 && `接続 ${edges} 本`}</p>
    {cards > 0 && <DisplayChooser mode={mode} onChange={onMode} />}
    {onConnect && <button type="button" className="secondary-button edit-action" onClick={onConnect}><Link2 size={16} />カードを接続</button>}
  </div>;
}

export function CardEditor({ draft, isNew, kinds, onChange, onDone, onDiscard, onComposing }: {
  draft: CardFields; isNew: boolean; onChange(fields: CardFields): void; onDone(): void;
  onDiscard(): void; onComposing(composing: boolean): void; kinds: CardKinds;
}) {
  const body = useRef<HTMLTextAreaElement>(null);
  useEffect(() => body.current?.focus(), []);
  const valid = hasCardContent(draft);
  return <form className="detail-form" onSubmit={event => { event.preventDefault(); if (valid) onDone(); }}
    onCompositionStart={() => onComposing(true)} onCompositionEnd={() => onComposing(false)}
    onKeyDown={event => {
      if (event.key === 'Enter' && event.ctrlKey && !event.nativeEvent.isComposing && valid) {
        event.preventDefault(); onDone();
      }
    }}>
    <div className="selection-heading"><Pencil size={17} /><h3>{isNew ? '新しいカード' : 'カードを編集'}</h3></div>
    <label className="field"><Label>タイトル</Label><input value={draft.title} placeholder="任意"
      onChange={event => onChange({ ...draft, title: event.target.value })} /></label>
    <label className="field"><Label>本文</Label><textarea aria-label="本文" ref={body} value={draft.body} rows={9} placeholder="Markdownで記入"
      onChange={event => onChange({ ...draft, body: event.target.value })} /></label>
    <label className="field"><Label>種別</Label><select aria-label="種別" value={draft.kind}
      onChange={event => onChange({ ...draft, kind: event.target.value as Card['kind'] })}>
      {Array.from(kinds, ([key, item]) => <option key={key} value={key}>{item.label}</option>)}
    </select></label>
    <label className="field"><Label>要約</Label><textarea aria-label="要約" rows={2} value={draft.summary} placeholder="任意"
      onChange={event => onChange({ ...draft, summary: event.target.value })} /></label>
    {!valid && <p className="field-hint">タイトルか本文を入力してください。</p>}
    <div className="form-actions">
      <button type="button" className="text-button" onClick={onDiscard}>{valid ? '閉じる' : '入力を破棄'}</button>
      <button type="submit" className="primary-button" disabled={!valid}>保存して閉じる</button>
    </div>
  </form>;
}

export function ConnectionEditor({ edge, fields, from, to, onChange, onLabelVisibility, onReverse, onComposing }: {
  edge: Connection; fields: ConnectionFields; from: string; to: string;
  onChange(fields: ConnectionFields, immediate?: boolean): void;
  onLabelVisibility(visible: boolean): void;
  onReverse(): void; onComposing(composing: boolean): void;
}) {
  const style = fields.styleOverrides;
  const relation = relationTypes[fields.relationTypeId];
  return <div className="detail-form" onCompositionStart={() => onComposing(true)} onCompositionEnd={() => onComposing(false)}>
    <div className="selection-heading"><Link2 size={18} /><h3>接続</h3></div>
    <div className="endpoint-list">
      <div><span>接続元</span><strong title={from}>{from}</strong></div>
      <div><span>接続先</span><strong title={to}>{to}</strong></div>
      <button type="button" className="icon-button" aria-label="接続方向を反転" title="接続元と接続先を入れ替える"
        onClick={onReverse}><ArrowDownUp size={16} /></button>
    </div>
    <label className="field"><Label>関係の種類</Label><select aria-label="関係の種類" value={fields.relationTypeId}
      onChange={event => {
        const relationTypeId = event.target.value as Connection['relationTypeId'];
        onChange({ ...fields, relationTypeId, direction: relationTypes[relationTypeId].direction, styleOverrides: undefined }, true);
      }}>
      {Object.entries(relationTypes).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
    </select></label>
    <label className="field"><Label>方向</Label><select aria-label="方向" value={fields.direction}
      onChange={event => onChange({ ...fields, direction: event.target.value as Connection['direction'] }, true)}>
      {Object.entries(directions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label className="field"><Label>ラベル</Label><input value={fields.label} placeholder="線の上に表示"
      onChange={event => onChange({ ...fields, label: event.target.value })} /></label>
    <label className="checkbox-field"><input type="checkbox" checked={edge.labelVisible !== false}
      onChange={event => onLabelVisibility(event.target.checked)} />ラベルを表示</label>
    <label className="field"><Label>詳細説明</Label><textarea aria-label="詳細説明" value={fields.description} rows={4} placeholder="任意"
      onChange={event => onChange({ ...fields, description: event.target.value })} /></label>
    <details className="stroke-options" key={edge.id}>
      <summary>線の見た目<ChevronDown size={15} /></summary>
      <div className="stroke-fields">
        <label className="field"><Label>色</Label><input type="color" value={style?.color ?? relation.color}
          onChange={event => onChange({ ...fields, styleOverrides: { ...style, color: event.target.value } }, true)} /></label>
        <label className="field"><Label>太さ</Label><select aria-label="太さ" value={style?.width ?? ''}
          onChange={event => onChange({ ...fields, styleOverrides: { ...style, width: Number(event.target.value) || undefined } }, true)}>
          <option value="">標準</option><option value="1">細い</option><option value="3">太い</option><option value="5">極太</option>
        </select></label>
        <label className="field"><Label>線種</Label><select aria-label="線種" value={(style?.dashed ?? relation.dashed) ? 'dash' : 'solid'}
          onChange={event => onChange({ ...fields, styleOverrides: { ...style, dashed: event.target.value === 'dash' } }, true)}>
          <option value="solid">実線</option><option value="dash">破線</option>
        </select></label>
        <label className="field"><Label>経路</Label><select aria-label="経路" value={style?.route ?? 'curve'}
          onChange={event => onChange({ ...fields, styleOverrides: { ...style, route: event.target.value as 'curve' | 'straight' } }, true)}>
          <option value="curve">曲線</option><option value="straight">直線</option>
        </select></label>
      </div>
      <button type="button" className="text-button" disabled={!style}
        onClick={() => onChange({ ...fields, styleOverrides: undefined }, true)}>標準に戻す</button>
    </details>
  </div>;
}
