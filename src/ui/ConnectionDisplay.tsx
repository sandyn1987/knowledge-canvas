import { useRef } from 'react';
import { BookOpen, ChevronDown, Tags, X } from 'lucide-react';
import { directions, relationTypes } from '../domain/model';

export function LabelVisibilityMenu({ disabled, onChange }: {
  disabled: boolean; onChange(visible: boolean): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  function choose(visible: boolean) {
    menu.current?.hidePopover();
    onChange(visible);
  }
  return <>
    <button type="button" className="secondary-button labels-menu-trigger" popoverTarget="connection-labels"
      title="キャンバスの接続ラベルを一括で切り替え" disabled={disabled}>
      <Tags size={16} />ラベル<ChevronDown size={13} />
    </button>
    <div id="connection-labels" className="labels-menu" ref={menu} popover="auto"
      role="group" aria-label="接続ラベルの一括表示">
      <button type="button" className="text-button" onClick={() => choose(true)}>すべて表示</button>
      <button type="button" className="text-button" onClick={() => choose(false)}>すべて非表示</button>
    </div>
  </>;
}

export function LegendToggle({ visible, disabled, onToggle }: {
  visible: boolean; disabled: boolean; onToggle(): void;
}) {
  return <button type="button" className="secondary-button legend-toggle"
    aria-pressed={visible} title="関係の凡例を切り替え" disabled={disabled} onClick={onToggle}>
    <BookOpen size={16} />凡例
  </button>;
}

export function RelationLegend({ onClose }: { onClose(): void }) {
  return <aside className="relation-legend" aria-label="関係の凡例">
    <header>
      <h2>関係の凡例</h2>
      <button type="button" className="icon-button" aria-label="関係の凡例を閉じる" onClick={onClose}><X size={15} /></button>
    </header>
    <ul>
      {Object.entries(relationTypes).map(([id, relation]) =>
        <li key={id}>
          <svg aria-hidden="true" viewBox="0 0 44 15" width="44" height="15" fill="none">
            <path d="M2 7.5h40" stroke={relation.color} strokeWidth="1.7" strokeDasharray={relation.dashed ? '6 5' : undefined} />
            {relation.direction === 'forward' && <path d="M36 3l7 4.5-7 4.5z" fill={relation.color} />}
            {relation.direction === 'opposing' && <path d="M2 3l7 4.5L2 12M42 3l-7 4.5 7 4.5"
              stroke={relation.color} strokeWidth="1.5" />}
          </svg>
          <strong>{relation.label}</strong>
          <span>{relation.direction === 'none' ? '矢印なし' : directions[relation.direction]}</span>
        </li>)}
    </ul>
  </aside>;
}
