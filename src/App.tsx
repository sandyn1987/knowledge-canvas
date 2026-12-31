import { ReactFlowProvider, useReactFlow, type XYPosition } from '@xyflow/react';
import {
  AlertCircle, Check, ChevronRight, CircleHelp, Database, FileDown, FileUp, FolderOpen, HardDrive,
  Link2, LoaderCircle, PanelLeftOpen, PanelRightOpen, Plus, Redo2, Settings, Trash2, Undo2, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { noSelection, WorkspaceCanvas, type Selection } from './canvas/WorkspaceCanvas';
import { cardKindOptions, cardTitle, type CardFields, type Connection, type ConnectionFields, type ConnectionSides,
  type DisplayMode, type Placement, type Workspace } from './domain/model';
import {
  addCard, addConnection, changePlacements, deleteSelection, deletionImpact, editCard, editConnection,
  emptyCard, hasCardContent, placeCard, setCardTrashed, setConnectionLabelsVisible, setDisplayMode, setRelationLegendVisible,
} from './domain/operations';
import { removeCanvas, removeCatalogItem, removeFolder, saveCanvas, saveCatalogItem, saveFolder,
  updateCardMetadata, type Catalog } from './domain/library';
import { commit, desktop, errorMessage, flushSave, loadWorkspace, redo, restoreWorkspace, session, undo } from './persistence/session';
import { CardDetails, CardEditor, ConnectionEditor, DetailsPanel, MultipleDetails, NoDetails } from './ui/DetailsPanel';
import { Dialog } from './ui/Dialog';
import { CanvasMark } from './ui/Icons';
import { LabelVisibilityMenu, LegendToggle } from './ui/ConnectionDisplay';
import { WorkspaceSidebar, type WorkspaceView } from './ui/WorkspaceSidebar';
import { CatalogPage, WorkspaceSettings, type SettingsTarget } from './ui/WorkspaceSettings';
import { LibraryPage } from './ui/LibraryPage';
import { CardMetadata } from './ui/CardMetadata';

type CardDraft = {
  type: 'card'; id: string; canvasId?: string; placementId: string; position: XYPosition; key: string; fields: CardFields;
};
type EdgeDraft = { type: 'edge'; id: string; key: string; fields: ConnectionFields };
type Draft = CardDraft | EdgeDraft;
type Modal = 'storage' | 'help' | 'delete' | 'restore' | 'close' | 'trash-card';

function edgeFields(edge: Connection): ConnectionFields {
  const { relationTypeId, direction, label, description, styleOverrides } = edge;
  return { relationTypeId, direction, label, description, styleOverrides };
}

function sameIds(left: string[], right: string[]) {
  return left.length === right.length && left.every(id => right.includes(id));
}

function CanvasApp() {
  const { workspace, past, future, location, status, error } = useStore(session);
  const flow = useReactFlow();
  const [view, setView] = useState<WorkspaceView>('canvas');
  const [requestedCanvasId, setRequestedCanvasId] = useState<string>();
  const activeCanvas = workspace?.canvases.find(item => item.id === requestedCanvasId) ?? workspace?.canvases[0];
  const canvasId = activeCanvas?.id;
  const [libraryCardId, setLibraryCardId] = useState<string>();
  const [libraryTarget, setLibraryTarget] = useState<{ tag?: string; source?: string; kind?: string }>();
  const [sidebar, setSidebar] = useState(true);
  const [focusPlacementId, setFocusPlacementId] = useState<string>();
  const [settings, setSettings] = useState<SettingsTarget | null>(null);
  const [trashTargetId, setTrashTargetId] = useState<string>();
  const [selection, setSelection] = useState<Selection>(noSelection);
  const selectionRef = useRef<Selection>(noSelection);
  const [panel, setPanel] = useState(true);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const [modal, setModal] = useState<Modal | null>(null);
  const [restoreData, setRestoreData] = useState<Workspace | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [fileError, setFileError] = useState('');
  const [restorePath, setRestorePath] = useState('');

  const setDraft = useCallback((draft: Draft | null) => {
    draftRef.current = draft;
    setDraftState(draft);
  }, []);

  const applySelection = useCallback((next: Selection) => {
    const previous = selectionRef.current;
    if (sameIds(previous.cards, next.cards) && sameIds(previous.edges, next.edges)) return;
    selectionRef.current = next;
    setSelection(next);
  }, []);

  const flushDraft = useCallback((finish = false, discardInvalid = false) => {
    if (composing.current) return false;
    clearTimeout(draftTimer.current);
    const current = draftRef.current;
    if (!current) return true;
    if (current.type === 'edge') {
      commit(workspace => editConnection(workspace, current.id, current.fields), current.key);
    } else {
      const stored = session.getState().workspace;
      const existing = stored?.cards.some(card => card.id === current.id);
      if (!hasCardContent(current.fields)) {
        if (existing && !discardInvalid) return false;
      } else if (existing) {
        commit(workspace => editCard(workspace, current.id, current.fields), current.key);
      } else if (stored) {
        commit(workspace => addCard(workspace, current.id, current.placementId,
          current.canvasId, current.position, current.fields), current.key);
        if (current.canvasId) applySelection({ cards: [current.placementId], edges: [] });
        else setLibraryCardId(current.id);
      }
    }
    if (finish) setDraft(null);
    return true;
  }, [applySelection, setDraft]);

  const scheduleDraft = useCallback(() => {
    clearTimeout(draftTimer.current);
    if (!composing.current) draftTimer.current = setTimeout(() => { flushDraft(); }, 720);
  }, [flushDraft]);

  const onComposing = useCallback((active: boolean) => {
    composing.current = active;
    if (active) clearTimeout(draftTimer.current);
    else scheduleDraft();
  }, [scheduleDraft]);

  const select = useCallback((next: Selection) => {
    const previous = selectionRef.current;
    if (sameIds(previous.cards, next.cards) && sameIds(previous.edges, next.edges)) return;
    const editing = draftRef.current;
    if (editing?.type === 'card' && next.cards.length === 1 && next.cards[0] === editing.placementId && !next.edges.length) {
      applySelection(next);
      return;
    }
    flushDraft(true);
    applySelection(next);
  }, [applySelection, flushDraft]);

  const selectEdge = useCallback((id: string) => {
    select({ cards: [], edges: [id] });
    setPanel(true);
  }, [select]);

  const navigate = useCallback((next: WorkspaceView, canvas?: string) => {
    if (!flushDraft(true)) return false;
    applySelection(noSelection);
    setLibraryCardId(undefined);
    setLibraryTarget(undefined);
    setFocusPlacementId(undefined);
    if (canvas) setRequestedCanvasId(canvas);
    setView(next);
    return true;
  }, [applySelection, flushDraft]);

  function jumpTo(placement: Placement) {
    if (!navigate('canvas', placement.canvasId)) return;
    applySelection({ cards: [placement.id], edges: [] });
    setFocusPlacementId(placement.id);
    setPanel(true);
  }

  const finishFocus = useCallback(() => setFocusPlacementId(undefined), []);

  const create = useCallback((position?: XYPosition) => {
    if (!flushDraft(true)) return;
    const state = session.getState().workspace;
    if (!state) return;
    const target = view === 'canvas' ? canvasId : undefined;
    const bounds = document.querySelector('.canvas-area')?.getBoundingClientRect();
    const point = position ?? (target && bounds ? flow.screenToFlowPosition({
      x: bounds.left + Math.max(40, bounds.width / 2 - 140), y: bounds.top + bounds.height * 0.39,
    }) : { x: 0, y: 0 });
    if (target && !position) {
      for (let attempt = 0; attempt < 12 && state.placements.some(item =>
        item.canvasId === target && Math.abs(item.x - point.x) < 100 && Math.abs(item.y - point.y) < 100); attempt++) {
        point.x += 44;
        point.y += 46;
      }
    }
    applySelection(noSelection);
    if (!target) {
      setView('inbox');
      setLibraryTarget(undefined);
      setLibraryCardId(undefined);
    }
    setDraft({ type: 'card', id: crypto.randomUUID(), canvasId: target, placementId: crypto.randomUUID(), position: point,
      key: crypto.randomUUID(), fields: emptyCard });
    setPanel(true);
  }, [applySelection, canvasId, flow, flushDraft, setDraft, view]);

  const beginEdit = useCallback((cardId: string, placement?: Placement) => {
    if (draftRef.current?.type === 'card' && draftRef.current.id === cardId) {
      document.querySelector<HTMLTextAreaElement>('.details-panel textarea')?.focus();
      return;
    }
    if (!flushDraft(true)) return;
    const state = session.getState().workspace;
    const card = state?.cards.find(item => item.id === cardId && !item.deletedAt);
    if (!card) return;
    if (placement) applySelection({ cards: [placement.id], edges: [] });
    const { title, body, summary, kind } = card;
    setDraft({ type: 'card', id: card.id, canvasId: placement?.canvasId, placementId: placement?.id ?? '',
      position: placement ?? { x: 0, y: 0 }, key: crypto.randomUUID(),
      fields: { title, body, summary, kind } });
    setPanel(true);
  }, [applySelection, flushDraft, setDraft]);

  const edit = useCallback((id: string) => {
    const placement = session.getState().workspace?.placements.find(item => item.id === id);
    if (placement) beginEdit(placement.cardId, placement);
  }, [beginEdit]);

  const showMode = useCallback((id: string, mode: DisplayMode) => {
    flushDraft();
    commit(state => setDisplayMode(state, [id], mode));
  }, [flushDraft]);

  const resize = useCallback((id: string, width: number) => {
    flushDraft();
    commit(state => changePlacements(state, new Map([[id, { width }]])));
  }, [flushDraft]);

  const move = useCallback((positions: ReadonlyMap<string, XYPosition>) => {
    flushDraft();
    commit(state => changePlacements(state, positions));
  }, [flushDraft]);

  const connect = useCallback((from: string, to: string, sides?: ConnectionSides) => {
    if (!flushDraft(true) || from === to) return;
    const id = crypto.randomUUID();
    commit(state => addConnection(state, id, from, to, sides));
    if (session.getState().workspace?.connections.some(edge => edge.id === id)) selectEdge(id);
  }, [flushDraft, selectEdge]);

  const showLegend = useCallback((visible: boolean) => {
    if (canvasId) commit(state => setRelationLegendVisible(state, canvasId, visible));
  }, [canvasId]);

  const closeLegend = useCallback(() => showLegend(false), [showLegend]);

  const remove = useCallback(() => {
    if (view !== 'canvas' || !flushDraft(true)) return;
    const { cards, edges } = selectionRef.current;
    if (!cards.length && !edges.length) return;
    if (cards.length) setModal('delete');
    else {
      commit(state => deleteSelection(state, cards, edges));
      applySelection(noSelection);
    }
  }, [applySelection, flushDraft, view]);

  const travelHistory = useCallback((forward: boolean) => {
    if (!flushDraft(true)) return;
    if (forward) redo();
    else undo();
    const state = session.getState().workspace;
    if (!state) return;
    const selected = selectionRef.current;
    const activeId = state.canvases.find(item => item.id === requestedCanvasId)?.id ?? state.canvases[0]?.id;
    const live = new Set(state.cards.filter(card => !card.deletedAt).map(card => card.id));
    const displayed = new Set(state.placements.filter(item => item.canvasId === activeId && live.has(item.cardId)).map(item => item.id));
    applySelection({
      cards: selected.cards.filter(id => displayed.has(id)),
      edges: selected.edges.filter(id => state.connections.some(item =>
        item.id === id && displayed.has(item.fromPlacementId) && displayed.has(item.toPlacementId))),
    });
  }, [applySelection, flushDraft, requestedCanvasId]);

  useEffect(() => { void loadWorkspace(); }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || composing.current || modal || settings || busy || !session.getState().workspace) return;
      const key = event.key.toLowerCase();
      const control = event.ctrlKey || event.metaKey;
      if (control && key === 's' && desktop) {
        event.preventDefault();
        if (flushDraft()) void flushSave();
        return;
      }
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (control && !event.shiftKey && !event.altKey && (key === 'z' || key === 'y')) {
        event.preventDefault();
        travelHistory(key === 'y');
      } else if (key === 'delete') {
        event.preventDefault(); remove();
      } else if (key === 'escape') {
        select(noSelection);
      } else if (!control && !event.altKey && key === 'n') {
        event.preventDefault(); create();
      } else if (key === 'f2' && selectionRef.current.cards.length === 1) {
        event.preventDefault(); edit(selectionRef.current.cards[0]);
      } else if (key === 'f' && event.shiftKey && !control) {
        event.preventDefault(); void flow.fitView({ padding: 0.16, maxZoom: 1, duration: 220 });
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [busy, create, edit, flow, flushDraft, modal, remove, select, settings, travelHistory]);

  const requestClose = useCallback(async () => {
    if (!desktop || busy) return;
    if (!session.getState().workspace || (flushDraft() && await flushSave())) desktop.closeWindow();
    else setModal('close');
  }, [busy, flushDraft]);

  useEffect(() => desktop?.onCloseRequested(() => { void requestClose(); }), [requestClose]);

  async function fileAction(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFileError('');
    setNotice('');
    try { await action(); }
    catch (failure) { setFileError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  function exportBackup() {
    const repository = desktop;
    if (!repository) return;
    void fileAction(async () => {
      if (!flushDraft()) throw new Error('退避の前に、空のカード入力を修正するか破棄してください。');
      const state = session.getState().workspace;
      if (!state) throw new Error('退避するデータがありません。');
      const output = await repository.backup(state);
      if (output) setNotice(`JSONを保存しました。 ${output}`);
    });
  }

  function chooseBackup() {
    const repository = desktop;
    if (!repository) return;
    void fileAction(async () => {
      if (!flushDraft(true) || !(await flushSave())) throw new Error('現在の変更を保存してから復元してください。');
      const data = await repository.chooseBackup();
      if (data) { setRestoreData(data); setModal('restore'); }
    });
  }

  function doRestore() {
    if (!restoreData) return;
    void fileAction(async () => {
      const path = await restoreWorkspace(restoreData);
      applySelection(noSelection);
      setDraft(null);
      setRequestedCanvasId(undefined);
      setView('canvas');
      setLibraryCardId(undefined);
      setFocusPlacementId(undefined);
      setRestoreData(null);
      setRestorePath(path);
      setNotice('ワークスペースを復元しました。');
      setModal('storage');
      void flow.setViewport({ x: 0, y: 0, zoom: 1 });
      requestAnimationFrame(() => { void flow.fitView({ padding: 0.16, maxZoom: 1 }); });
    });
  }

  const kinds = useMemo(() => cardKindOptions(workspace?.cardTypes ?? []), [workspace?.cardTypes]);
  const liveCards = useMemo(() => new Set(workspace?.cards.filter(item => !item.deletedAt).map(item => item.id)), [workspace?.cards]);
  const shownPlacements = useMemo(() => workspace?.placements.filter(item => item.canvasId === canvasId && liveCards.has(item.cardId)) ?? [],
    [workspace?.placements, canvasId, liveCards]);
  const shownEdges = useMemo(() => {
    const ids = new Set(shownPlacements.map(item => item.id));
    return workspace?.connections.filter(item => item.canvasId === canvasId &&
      ids.has(item.fromPlacementId) && ids.has(item.toPlacementId)) ?? [];
  }, [workspace?.connections, canvasId, shownPlacements]);
  const connectionCount = shownEdges.length;
  const placement = view === 'canvas' && selection.cards.length === 1 ? shownPlacements.find(item => item.id === selection.cards[0]) : undefined;
  const card = workspace?.cards.find(item => item.id === (view === 'canvas' ? placement?.cardId : libraryCardId));
  const edge = view === 'canvas' && selection.edges.length === 1 ? shownEdges.find(item => item.id === selection.edges[0]) : undefined;
  const canConnect = selection.cards.length === 2 && selection.edges.length === 0;
  const impact = modal === 'delete' && workspace ? deletionImpact(workspace, selection.cards, selection.edges) : undefined;
  const cardDraft = draft?.type === 'card' ? draft : undefined;
  const edgeDraft = draft?.type === 'edge' ? draft : undefined;
  const draftCard = cardDraft && workspace?.cards.find(item => item.id === cardDraft.id);
  const trashCard = modal === 'trash-card' && workspace?.cards.find(item => item.id === trashTargetId);
  const trashUses = trashCard ? workspace?.placements.filter(item => item.cardId === trashCard.id) ?? [] : [];
  const trashCanvases = new Set(trashUses.map(item => item.canvasId));
  const trashPlacements = new Set(trashUses.map(item => item.id));
  const trashConnections = workspace?.connections.filter(item =>
    trashPlacements.has(item.fromPlacementId) || trashPlacements.has(item.toPlacementId)).length ?? 0;
  const dirtyDraft = cardDraft ? Boolean(draftCard
    ? ['title', 'body', 'summary', 'kind'].some(key => cardDraft.fields[key as keyof CardFields] !== draftCard[key as keyof CardFields])
    : hasCardContent(cardDraft.fields))
    : Boolean(edgeDraft && edge && JSON.stringify(edgeDraft.fields) !== JSON.stringify(edgeFields(edge)));

  function modeForSelection(mode: DisplayMode) {
    flushDraft();
    commit(state => setDisplayMode(state, selection.cards, mode));
  }

  function showLabels(visible: boolean, edgeId?: string) {
    flushDraft();
    if (canvasId) commit(state => setConnectionLabelsVisible(state, canvasId, visible, edgeId));
  }

  function openSettings(target: SettingsTarget) {
    if (flushDraft(true)) setSettings(target);
  }

  function openCard(id: string) {
    if (!flushDraft(true)) return;
    setLibraryCardId(id);
    setPanel(true);
  }

  function restoreCard(id: string) {
    commit(state => setCardTrashed(state, id, false));
    if (view === 'trash') setLibraryCardId(undefined);
  }

  function placeFromLibrary(cardId: string, target: string, duplicate = false) {
    if (!flushDraft(true)) return;
    const state = session.getState().workspace;
    if (!state) return;
    const existing = state.placements.find(item => item.canvasId === target && item.cardId === cardId);
    if (existing && !duplicate) { jumpTo(existing); return; }
    const x = state.placements.reduce((right, item) =>
      item.canvasId === target ? Math.max(right, item.x + item.width + 72) : right, 64);
    const id = crypto.randomUUID();
    commit(current => placeCard(current, id, target, cardId, { x, y: 110 }, duplicate));
    const added = session.getState().workspace?.placements.find(item => item.id === id);
    if (added) jumpTo(added);
  }

  function browseCatalog(catalog: Catalog, id: string) {
    if (!navigate('library')) return;
    setLibraryTarget(catalog === 'tags' ? { tag: id } : catalog === 'sources' ? { source: id } : { kind: id });
  }

  function onEdgeFields(edge: Connection, fields: ConnectionFields, immediate?: boolean) {
    const current = draftRef.current;
    const key = !immediate && current?.type === 'edge' && edge.id === current.id ? current.key : crypto.randomUUID();
    setDraft({ type: 'edge', id: edge.id, key, fields });
    if (immediate) flushDraft(true);
    else scheduleDraft();
  }

  function nameForPlacement(id: string) {
    const item = workspace?.placements.find(item => item.id === id);
    const value = workspace?.cards.find(card => card.id === item?.cardId);
    return value ? cardTitle(value) : 'カード';
  }

  const closeModal = () => {
    if (busy) return;
    setModal(null);
    setFileError('');
    setNotice('');
    setRestoreData(null);
    setTrashTargetId(undefined);
  };
  const saveLabel = status === 'error' ? '保存失敗' : status === 'preview' ? 'プレビュー・保存なし'
    : dirtyDraft ? '編集中' : status === 'saving' ? '保存中' : status === 'loading' ? '読み込み中' : '保存済み';

  return <div className="app-shell">
    <header className="app-header">
      <div className="app-identity"><CanvasMark /><span>Knowledge Canvas</span></div>
      <div className="header-actions">
        <span className={`save-state state-${status}`} role="status">
          {status === 'error' ? <AlertCircle size={15} /> : status === 'saved' && !dirtyDraft ? <Check size={15} />
            : status === 'saving' || status === 'loading' ? <LoaderCircle size={15} className="spinning" /> : <span className="status-dot" />}
          {saveLabel}
        </span>
        {desktop && <button type="button" className="secondary-button storage-button" disabled={!workspace}
          onClick={() => { flushDraft(); setModal('storage'); }}><HardDrive size={16} />保存と復元</button>}
        <button type="button" className="icon-button help-button" aria-label="操作ガイド" title="操作ガイド"
          onClick={() => setModal('help')}><CircleHelp size={19} /></button>
      </div>
    </header>
    <div className="toolbar">
      {!sidebar && <button type="button" className="icon-button" aria-label="左サイドバーを開く" title="左サイドバーを開く"
        onClick={() => setSidebar(true)}><PanelLeftOpen size={18} /></button>}
      {view === 'canvas' && <div className="canvas-name">
        <span className="canvas-section-label">キャンバス</span>{activeCanvas &&
          <><ChevronRight size={14} /><strong>{activeCanvas.name}</strong>
            <button type="button" className="icon-button" aria-label="キャンバスの設定" title="キャンバスの設定"
              onClick={() => openSettings({ type: 'canvas', id: activeCanvas.id })}><Settings size={15} /></button></>}
      </div>}
      <div className="toolbar-actions" aria-label="キャンバス操作">
        <button type="button" className="primary-button" disabled={!workspace || busy} onClick={() => create()}><Plus size={17} />カードを追加</button>
        {view === 'canvas' && <><button type="button" className="secondary-button" disabled={!canConnect || busy}
          title="カードを2枚選んで接続" onClick={() => connect(selection.cards[0], selection.cards[1])}><Link2 size={16} />接続</button>
        <LabelVisibilityMenu disabled={!connectionCount || busy} onChange={showLabels} />
        <LegendToggle visible={activeCanvas?.showRelationLegend ?? false} disabled={!activeCanvas || busy}
          onToggle={() => showLegend(!activeCanvas?.showRelationLegend)} /></>}
        <span className="control-divider" />
        <button type="button" className="icon-button" aria-label="元に戻す" title="元に戻す (Ctrl+Z)" disabled={!past.length || busy}
          onClick={() => travelHistory(false)}><Undo2 size={18} /></button>
        <button type="button" className="icon-button" aria-label="やり直す" title="やり直す (Ctrl+Y)" disabled={!future.length || busy}
          onClick={() => travelHistory(true)}><Redo2 size={18} /></button>
        {view === 'canvas' && <button type="button" className="icon-button delete-button" aria-label="選択項目を削除" title="選択項目を削除 (Delete)"
          disabled={(!selection.cards.length && !selection.edges.length) || busy} onClick={remove}><Trash2 size={17} /></button>
        }
      </div>
      {!panel && <button type="button" className="icon-button show-panel" aria-label="詳細パネルを開く" title="詳細パネルを開く"
        onClick={() => setPanel(true)}><PanelRightOpen size={18} /></button>}
    </div>
    {status === 'error' && <div className="error-banner" role="alert">
      <AlertCircle size={17} /><span><strong>{workspace ? '変更を保存できませんでした。' : 'データを読み込めませんでした。'}</strong> {error}</span>
      <button type="button" className="secondary-button" disabled={busy}
        onClick={() => { if (workspace) { flushDraft(); void flushSave(); } else void loadWorkspace(); }}>再試行</button>
      {workspace && desktop && <button type="button" className="secondary-button" disabled={busy} onClick={exportBackup}>JSONに退避</button>}
    </div>}
    {modal === null && (notice || fileError) && <div className={`toast${fileError ? ' toast-error' : ''}`} role={fileError ? 'alert' : 'status'}>
      <span>{fileError || notice}</span><button type="button" className="icon-button" aria-label="通知を閉じる"
        onClick={() => { setFileError(''); setNotice(''); }}><X size={16} /></button>
    </div>}
    <main className="main-layout">
      {workspace && sidebar && <WorkspaceSidebar workspace={workspace} view={view} canvasId={canvasId}
        onCanvas={id => navigate('canvas', id)} onView={next => navigate(next)}
        onNewCanvas={() => openSettings({ type: 'canvas' })} onFolder={id => openSettings({ type: 'folder', id })}
        onClose={() => setSidebar(false)} />}
      {workspace ? view === 'canvas'
        ? activeCanvas ? <WorkspaceCanvas key={activeCanvas.id} workspace={workspace} canvasId={activeCanvas.id}
          focusPlacementId={focusPlacementId} onFocused={finishFocus} selection={selection} disabled={busy}
          select={select} create={create} move={move} connect={connect} edit={edit}
          showMode={showMode} resize={resize} selectEdge={selectEdge} onCloseLegend={closeLegend} />
          : <section className="canvas-area loading-state"><h1>キャンバスがありません</h1>
            <button type="button" className="primary-button" onClick={() => openSettings({ type: 'canvas' })}><Plus size={16} />新しいキャンバス</button>
          </section>
        : view === 'tags' || view === 'sources' || view === 'cardTypes'
          ? <CatalogPage workspace={workspace} catalog={view} onBrowse={id => browseCatalog(view, id)}
            onEdit={id => openSettings({ type: view, id })} />
          : <LibraryPage key={`${view}:${JSON.stringify(libraryTarget)}`} workspace={workspace} view={view} currentCardId={libraryCardId}
            onCard={openCard} onRestore={restoreCard} target={libraryTarget} />
        : <section className="canvas-area loading-state">{status === 'loading' && <><LoaderCircle className="spinning" />読み込み中</>}</section>}
      {panel && <DetailsPanel onClose={() => { if (flushDraft(true)) setPanel(false); }} onBlur={() => { flushDraft(); }}>
        {cardDraft ? <CardEditor key={cardDraft.key} draft={cardDraft.fields} isNew={!draftCard} kinds={kinds} onComposing={onComposing}
          onChange={fields => { setDraft({ ...cardDraft, fields }); scheduleDraft(); }}
          onDone={() => { if (flushDraft(true)) void flushSave(); }} onDiscard={() => { flushDraft(true, true); }} />
          : workspace && card && !selection.edges.length
            ? <CardDetails card={card} kinds={kinds} placement={placement} onEdit={card.deletedAt ? undefined : () => beginEdit(card.id, placement)}
              onWidth={width => { if (placement) resize(placement.id, width); }} onMode={modeForSelection}>
              <CardMetadata key={card.id} workspace={workspace} card={card} canvasId={canvasId} onJump={jumpTo}
                onPlace={(target, duplicate) => placeFromLibrary(card.id, target, duplicate)}
                onMetadata={fields => commit(state => updateCardMetadata(state, card.id, fields))}
                onTrash={() => { setTrashTargetId(card.id); setModal('trash-card'); }}
                onRestore={() => restoreCard(card.id)} />
            </CardDetails>
            : edge && !selection.cards.length
              ? <ConnectionEditor key={edge.id} edge={edge} fields={edgeDraft?.id === edge.id ? edgeDraft.fields : edgeFields(edge)}
                from={nameForPlacement(edge.fromPlacementId)} to={nameForPlacement(edge.toPlacementId)}
                onChange={(fields, immediate) => onEdgeFields(edge, fields, immediate)} onComposing={onComposing}
                onLabelVisibility={visible => showLabels(visible, edge.id)}
                onReverse={() => {
                  if (flushDraft(true)) commit(state => {
                    const current = state.connections.find(item => item.id === edge.id);
                    return current ? editConnection(state, edge.id, edgeFields(current), true) : state;
                  });
                }} />
              : selection.cards.length || selection.edges.length
                ? <MultipleDetails cards={selection.cards.length} edges={selection.edges.length}
                  mode={(() => {
                    const modes = new Set(workspace?.placements.filter(item => selection.cards.includes(item.id)).map(item => item.displayMode));
                    return modes.size === 1 ? modes.values().next().value : undefined;
                  })()}
                  onMode={modeForSelection} onConnect={canConnect ? () => connect(selection.cards[0], selection.cards[1]) : undefined} />
                : <NoDetails />}
      </DetailsPanel>}
    </main>
    <footer className="status-bar">
      <div>
        <span>{view === 'canvas' ? shownPlacements.length : liveCards.size} 枚のカード</span>
        {view === 'canvas' && <><span className="status-separator" /><span>{connectionCount} 本の接続</span></>}
        {(selection.cards.length + selection.edges.length > 0) &&
          <span className="selected-count">{selection.cards.length + selection.edges.length} 件を選択中</span>}
      </div>
      <span className="local-status"><Database size={13} />{desktop ? 'ローカルワークスペース' : '開発プレビュー'}</span>
    </footer>
    {modal === 'delete' && impact && <Dialog title="選択項目を削除" onClose={closeModal}>
      <p>このキャンバスの配置 {impact.placements.size} 件と接続 {impact.edges.size} 本を削除します。カードはライブラリに残ります。</p>
      <p className="muted">この操作は「元に戻す」で取り消せます。</p>
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={closeModal}>キャンセル</button>
        <button type="button" className="danger-button" onClick={() => {
          commit(state => deleteSelection(state, selection.cards, selection.edges));
          applySelection(noSelection); closeModal();
        }}>削除する</button>
      </div>
    </Dialog>}
    {trashCard && <Dialog title="カードをゴミ箱へ移動" onClose={closeModal}>
      <p>「{cardTitle(trashCard)}」をゴミ箱に移動します。{trashCanvases.size} 件のキャンバスにある配置 {trashUses.length} 件と接続 {trashConnections} 本が非表示になります。</p>
      {trashCanvases.size > 0 && <p className="muted">{workspace?.canvases.filter(item => trashCanvases.has(item.id)).map(item => item.name).join('、')}</p>}
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={closeModal}>キャンセル</button>
        <button type="button" className="danger-button" onClick={() => {
          commit(state => setCardTrashed(state, trashCard.id, true));
          applySelection(noSelection);
          setLibraryCardId(undefined);
          closeModal();
        }}>ゴミ箱へ移動</button>
      </div>
    </Dialog>}
    {settings && workspace && <WorkspaceSettings workspace={workspace} target={settings} onClose={() => setSettings(null)}
      onSaveCanvas={(id, fields) => {
        commit(state => saveCanvas(state, id, fields));
        if (!settings.id) navigate('canvas', id);
      }}
      onSaveFolder={folder => commit(state => saveFolder(state, folder))}
      onSaveCatalog={(catalog, item) => commit(state => saveCatalogItem(state, catalog, item))}
      onDelete={target => {
        const id = target.id;
        if (!id) return;
        if (target.type === 'canvas') {
          commit(state => removeCanvas(state, id));
          navigate('canvas');
        } else if (target.type === 'folder') commit(state => removeFolder(state, id));
        else commit(state => removeCatalogItem(state, target.type as Catalog, id));
      }} />}
    {(modal === 'storage' || modal === 'restore' || modal === 'close') && desktop && <Dialog
      title={modal === 'restore' ? 'バックアップから復元' : modal === 'close' ? '未保存の変更があります' : '保存と復元'} onClose={closeModal}>
      {modal === 'storage' && <>
        <div className="storage-location"><span>SQLiteの保存場所</span><code>{location}</code>
          <button type="button" className="text-button" disabled={busy} onClick={() => void fileAction(async () => { await desktop?.showDataFolder(); })}>
            <FolderOpen size={16} />保存フォルダーを開く</button>
        </div>
        <p>カード、配置、接続をまとめてJSONに退避し、必要に応じて復元できます。</p>
        {restorePath && <p className="path-note">復元前の退避先 <code>{restorePath}</code></p>}
        <div className="form-actions storage-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={chooseBackup}><FileUp size={16} />JSONから復元</button>
          <button type="button" className="primary-button" disabled={busy} onClick={exportBackup}><FileDown size={16} />JSONに退避</button>
        </div>
      </>}
      {modal === 'restore' && restoreData && <>
        <p>「{restoreData.name}」のデータに置き換えます。現在のデータは復元前に自動で退避します。</p>
        <p className="muted">キャンバス {restoreData.canvases.length} 件、カード {restoreData.cards.length} 枚、接続 {restoreData.connections.length} 本</p>
        <div className="form-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={closeModal}>キャンセル</button>
          <button type="button" className="primary-button" disabled={busy} onClick={doRestore}>復元する</button>
        </div>
      </>}
      {modal === 'close' && <>
        <p>{error || 'タイトルか本文を入力するか、未確定の入力を破棄してください。'}</p>
        <div className="form-actions close-actions">
          <button type="button" className="danger-button" disabled={busy} onClick={() => desktop?.closeWindow()}>保存せずに終了</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={exportBackup}>JSONに退避</button>
          <button type="button" className="primary-button" disabled={busy} onClick={closeModal}>編集に戻る</button>
        </div>
      </>}
      {busy && <p className="field-hint" role="status">処理中…</p>}
      {fileError && <p className="inline-error" role="alert">{fileError}</p>}
      {notice && <p className="inline-notice" role="status">{notice}</p>}
    </Dialog>}
    {modal === 'help' && <Dialog title="操作ガイド" onClose={closeModal}>
      <dl className="help-list">
        <div><dt>カードを追加</dt><dd>空白をダブルクリック、または <kbd>N</kbd></dd></div>
        <div><dt>カードを編集</dt><dd>カードをダブルクリック、または <kbd>F2</kbd></dd></div>
        <div><dt>接続</dt><dd>上下左右の接続点から別カードの接続点へドラッグ</dd></div>
        <div><dt>接続ラベル</dt><dd>詳細で個別表示、上部の「ラベル」で一括表示</dd></div>
        <div><dt>関係の凡例</dt><dd>上部の「凡例」で表示・非表示</dd></div>
        <div><dt>複数選択</dt><dd><kbd>Shift</kbd> + クリック、または空白から範囲選択</dd></div>
        <div><dt>パンとズーム</dt><dd><kbd>Space</kbd> + ドラッグ、<kbd>Ctrl</kbd> + ホイール</dd></div>
        <div><dt>元に戻す</dt><dd><kbd>Ctrl</kbd> + <kbd>Z</kbd></dd></div>
        <div><dt>やり直す</dt><dd><kbd>Ctrl</kbd> + <kbd>Y</kbd></dd></div>
        <div><dt>全体表示</dt><dd><kbd>Shift</kbd> + <kbd>F</kbd></dd></div>
      </dl>
    </Dialog>}
  </div>;
}

export function App() {
  return <ReactFlowProvider><CanvasApp /></ReactFlowProvider>;
}
