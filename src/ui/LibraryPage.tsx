import { Search, FileText, Inbox, Trash2, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cardKindOptions, cardTitle, searchText, type Card, type Workspace } from '../domain/model';
import { defaultFilters, findCards, type LibraryView } from '../domain/library';
import { viewNames } from './WorkspaceSidebar';

export function LibraryPage({ workspace, view, currentCardId, onCard, onRestore, target }: {
  workspace: Workspace; view: LibraryView; currentCardId?: string; onCard(id: string): void; onRestore(id: string): void;
  target?: { tag?: string; source?: string; kind?: string };
}) {
  const [filters, setFilters] = useState({ ...defaultFilters, ...target });
  const results = useMemo(() => findCards(workspace, view, filters), [workspace, view, filters]);
  const kinds = useMemo(() => cardKindOptions(workspace.cardTypes), [workspace.cardTypes]);
  const empty = view === 'inbox' ? '未配置のカードはありません' : view === 'trash' ? 'ゴミ箱は空です' : 'カードがありません';
  const Icon = view === 'trash' ? Trash2 : view === 'inbox' ? Inbox : FileText;
  return <section className="library-page" aria-label={viewNames[view]}>
    <header className="library-heading"><h1>{viewNames[view]}</h1><span>{results.length} 件</span></header>
    <label className="library-search"><Search size={17} /><input aria-label="カードを検索" type="search"
      placeholder="タイトル、本文、タグ、出典などで検索" value={filters.query}
      onChange={event => setFilters({ ...filters, query: event.target.value })} /></label>
    <div className="library-filters">
      <Filter label="種別で絞り込み" all="すべての種別" value={filters.kind} onChange={kind => setFilters({ ...filters, kind })}
        options={Array.from(kinds, ([id, item]) => ({ id, text: item.label }))} />
      <Filter label="タグで絞り込み" all="すべてのタグ" value={filters.tag} onChange={tag => setFilters({ ...filters, tag })}
        options={workspace.tags.map(item => ({ id: item.id, text: item.name }))} />
      <Filter label="出典で絞り込み" all="すべての出典" value={filters.source} onChange={source => setFilters({ ...filters, source })}
        options={workspace.sources.map(item => ({ id: item.id, text: item.title }))} />
      {view !== 'inbox' && <Filter label="キャンバスで絞り込み" all="すべてのキャンバス" value={filters.canvas}
        onChange={canvas => setFilters({ ...filters, canvas })}
        options={workspace.canvases.map(item => ({ id: item.id, text: item.name }))} />}
      <select aria-label="カードの並び順" value={filters.sort}
        onChange={event => setFilters({ ...filters, sort: event.target.value as typeof filters.sort })}>
        <option value="updated">更新日時順</option><option value="created">作成日時順</option><option value="title">タイトル順</option>
      </select>
    </div>
    {results.length ? <ul className="library-results">
      {results.map(card => {
        const kind = kinds.get(card.kind);
        const tags = workspace.tags.filter(tag => card.tagIds?.includes(tag.id));
        return <li key={card.id} data-selected={currentCardId === card.id}>
          <button type="button" className="library-card" onClick={() => onCard(card.id)}
            aria-pressed={currentCardId === card.id}>
            <strong>{cardTitle(card)}</strong>
            <span className="library-excerpt">{excerpt(card, filters.query)}</span>
            <span className="library-card-meta">
              {kind && <span className="kind-pill" style={{ background: kind.tint }}><i style={{ background: kind.color }} />{kind.label}</span>}
              {tags.map(tag => <span key={tag.id} className="library-tag">#{tag.name}</span>)}
            </span>
          </button>
          {view === 'trash' && <button type="button" className="secondary-button" onClick={() => onRestore(card.id)}
            aria-label={`「${cardTitle(card)}」を復元`}><RotateCcw size={15} />復元</button>}
        </li>;
      })}
    </ul> : <div className="library-empty"><Icon size={27} /><p>{filters.query || filters.kind || filters.tag || filters.source || filters.canvas
      ? '条件に一致するカードがありません' : empty}</p></div>}
  </section>;
}

function Filter({ label, all, value, options, onChange }: {
  label: string; all: string; value: string; options: { id: string; text: string }[]; onChange(value: string): void;
}) {
  return <select aria-label={label} value={options.some(option => option.id === value) ? value : ''}
    onChange={event => onChange(event.target.value)}>
    <option value="">{all}</option>{options.map(item => <option key={item.id} value={item.id}>{item.text}</option>)}
  </select>;
}

function excerpt(card: Card, query: string) {
  const terms = searchText(query).split(/\s+/).filter(Boolean);
  const lines = card.body.split(/\r?\n/);
  const line = lines.find(text => terms.some(term => searchText(text).includes(term))) ?? (card.summary || card.body);
  return Array.from(line.replace(/\s+/g, ' ').trim()).slice(0, 125).join('');
}
