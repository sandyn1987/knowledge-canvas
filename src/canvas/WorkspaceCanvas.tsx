import {
  BaseEdge, EdgeLabelRenderer, Handle, MarkerType, NodeResizeControl, Position, ReactFlow, SelectionMode,
  applyEdgeChanges, applyNodeChanges, getBezierPath, useOnViewportChange, useReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps, type OnSelectionChangeParams, type XYPosition,
} from '@xyflow/react';
import { ChevronsUpDown, Expand, Minus, Plus, RectangleHorizontal } from 'lucide-react';
import { createContext, memo, useCallback, useContext, useLayoutEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  MAX_WIDTH, MIN_WIDTH, cardKinds, cardSummary, cardTitle, relationTypes,
  type Card, type Connection, type DisplayMode, type Placement, type Workspace,
} from '../domain/model';
import { CardMarkdown } from '../ui/Markdown';
import { EmptyIllustration } from '../ui/Icons';

type CardNode = Node<{ card: Card; mode: DisplayMode }, 'knowledge-card'>;
type RelationEdge = Edge<{ connection: Connection; offset: number; reversed: boolean }, 'relation'>;
export type Selection = { cards: string[]; edges: string[] };
export const noSelection: Selection = { cards: [], edges: [] };
const minZoom = 0.05;
const maxZoom = 3;

type CanvasActions = {
  edit(id: string): void;
  showMode(id: string, mode: DisplayMode): void;
  resize(id: string, width: number): void;
  selectEdge(id: string): void;
};
const Actions = createContext<CanvasActions | null>(null);

const KnowledgeCard = memo(function KnowledgeCard({ id, data, selected }: NodeProps<CardNode>) {
  const actions = useContext(Actions)!;
  const { card, mode } = data;
  const kind = cardKinds[card.kind];
  // A body-only card has a derived heading in the collapsed modes.
  const showTitle = Boolean(card.title.trim()) || mode !== 'full';
  const body = mode === 'summary' ? cardSummary(card) : card.body;
  return <article className={`canvas-card${selected ? ' is-selected' : ''}`}
    aria-label={cardTitle(card)} data-display-mode={mode}>
    <div className="card-topline">
      <span className="kind-pill" style={{ color: kind.color, background: kind.tint }}><i />{kind.label}</span>
      <button type="button" className="card-toggle nodrag nopan"
        title={mode === 'title' ? '全文を表示' : 'タイトルに折り畳む'}
        aria-label={mode === 'title' ? '全文を表示' : 'タイトルに折り畳む'}
        onDoubleClick={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); actions.showMode(id, mode === 'title' ? 'full' : 'title'); }}>
        <ChevronsUpDown size={15} />
      </button>
    </div>
    {showTitle && <h3>{cardTitle(card)}</h3>}
    {mode !== 'title' && body && <CardMarkdown body={body} />}
    <Handle id="in" type="target" position={Position.Left} title="接続先" aria-label="接続先" />
    <Handle id="out" type="source" position={Position.Right} title="接続元" aria-label="接続元" />
    {selected && <NodeResizeControl className="width-grip" position="bottom-right" resizeDirection="horizontal"
      minWidth={MIN_WIDTH} maxWidth={MAX_WIDTH} onResizeEnd={(_, size) => actions.resize(id, size.width)}>
      <span title="ドラッグで横幅を変更" />
    </NodeResizeControl>}
  </article>;
});

const RelationLine = memo(function RelationLine({
  id, data, selected, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerStart, markerEnd, style,
}: EdgeProps<RelationEdge>) {
  const actions = useContext(Actions)!;
  if (!data) return null;
  const { connection, offset } = data;
  const [curve, centerX, centerY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const straight = connection.styleOverrides?.route === 'straight' && !offset;
  const arm = Math.max(42, Math.abs(targetX - sourceX) * 0.42);
  const path = straight ? `M ${sourceX},${sourceY} L ${targetX},${targetY}` :
    offset ? `M ${sourceX},${sourceY} C ${sourceX + arm},${sourceY + offset} ${targetX - arm},${targetY + offset} ${targetX},${targetY}` : curve;
  const labelX = straight || offset ? (sourceX + targetX) / 2 : centerX;
  const labelY = offset ? (sourceY + targetY) / 2 + offset * 0.75 : straight ? (sourceY + targetY) / 2 : centerY;
  const label = connection.label.trim() || (connection.relationTypeId === 'unclassified' ? '' : relationTypes[connection.relationTypeId].label);
  const opposing = connection.direction === 'opposing';
  return <>
    <BaseEdge id={id} path={path} style={style} markerStart={opposing ? 'url(#opposing-start)' : markerStart}
      markerEnd={opposing ? 'url(#opposing-end)' : markerEnd} interactionWidth={20} />
    {(label || opposing) && <EdgeLabelRenderer>
      <button type="button" className={`edge-label nodrag nopan${selected ? ' is-selected' : ''}`}
        title={label || '対立'} aria-label={label || '対立'}
        style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        onClick={event => { event.stopPropagation(); actions.selectEdge(id); }}>
        {opposing && <span className="opposing-label" aria-hidden="true">→←</span>}{label}
      </button>
    </EdgeLabelRenderer>}
  </>;
});

const nodeTypes = { 'knowledge-card': KnowledgeCard };
const edgeTypes = { relation: RelationLine };
const labels = {
  'node.a11yDescription.default': 'EnterまたはSpaceで選択します。',
  'node.a11yDescription.keyboardDisabled': 'EnterまたはSpaceで選択します。',
  'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }: {direction: string; x: number; y: number}) =>
    `${direction} に移動しました。座標 ${x}, ${y}`,
  'edge.a11yDescription.default': 'EnterまたはSpaceで選択します。',
  'handle.ariaLabel': 'カードの接続点',
} as const;

type Props = CanvasActions & {
  workspace: Workspace;
  selection: Selection;
  disabled: boolean;
  select(selection: Selection): void;
  create(position?: XYPosition): void;
  move(positions: ReadonlyMap<string, XYPosition>): void;
  connect(source: string, target: string): void;
};

export const WorkspaceCanvas = memo(function WorkspaceCanvas(props: Props) {
  const { workspace, selection, disabled, select, create, move, connect, edit, resize, selectEdge, showMode } = props;
  const flow = useReactFlow<CardNode, RelationEdge>();
  const [nodes, setNodes] = useState<CardNode[]>([]);
  const [edges, setEdges] = useState<RelationEdge[]>([]);
  const actions = useMemo(() => ({ edit, resize, selectEdge, showMode }), [edit, resize, selectEdge, showMode]);
  const canvas = workspace.canvases[0];
  const cardIndex = useMemo(() => new Map(workspace.cards.map(card => [card.id, card])), [workspace.cards]);
  const placements = useMemo(() => workspace.placements.filter(item => item.canvasId === canvas.id), [workspace.placements, canvas.id]);
  const connections = useMemo(() => workspace.connections.filter(item => item.canvasId === canvas.id), [workspace.connections, canvas.id]);

  useLayoutEffect(() => {
    const selected = new Set(selection.cards);
    setNodes(previous => {
      const old = new Map(previous.map(node => [node.id, node]));
      return placements.map(item => {
        const card = cardIndex.get(item.cardId)!;
        const node = old.get(item.id);
        const isSelected = selected.has(item.id);
        if (node?.data.card === card && node.data.mode === item.displayMode && node.selected === isSelected &&
            node.position.x === item.x && node.position.y === item.y && node.width === item.width && node.zIndex === item.zOrder) return node;
        return toNode(item, card, isSelected, node);
      });
    });
  }, [cardIndex, placements, selection.cards]);

  useLayoutEffect(() => {
    const selected = new Set(selection.edges);
    const centers = new Map(placements.map(item => [item.id, item.x + item.width / 2]));
    const groups = new Map<string, Connection[]>();
    for (const edge of connections) {
      const key = [edge.fromPlacementId, edge.toPlacementId].sort().join(':');
      const group = groups.get(key) ?? [];
      group.push(edge);
      groups.set(key, group);
    }
    const offsets = new Map<string, number>();
    for (const group of groups.values()) {
      group.forEach((edge, index) => offsets.set(edge.id, 54 * (index - (group.length - 1) / 2)));
    }
    setEdges(previous => {
      const old = new Map(previous.map(edge => [edge.id, edge]));
      return connections.map(edge => {
        const offset = offsets.get(edge.id) ?? 0;
        const existing = old.get(edge.id);
        const isSelected = selected.has(edge.id);
        const reversed = (centers.get(edge.fromPlacementId) ?? 0) > (centers.get(edge.toPlacementId) ?? 0);
        return existing?.data?.connection === edge && existing.data.offset === offset &&
          existing.data.reversed === reversed && existing.selected === isSelected
          ? existing : toEdge(edge, offset, isSelected, reversed);
      });
    });
  }, [connections, placements, selection.edges]);

  const selectChanged = useCallback(({ nodes, edges }: OnSelectionChangeParams<CardNode, RelationEdge>) => {
    select({ cards: nodes.map(node => node.id), edges: edges.map(edge => edge.id) });
  }, [select]);

  function paneDoubleClick(event: MouseEvent) {
    if (!disabled && event.target instanceof Element && event.target.classList.contains('react-flow__pane')) {
      create(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    }
  }

  return <section className="canvas-area" aria-label="キャンバス" onDoubleClick={paneDoubleClick}>
    <Actions.Provider value={actions}>
      <ReactFlow<CardNode, RelationEdge>
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        onNodesChange={changes => {
          setNodes(current => applyNodeChanges(changes, current));
          const settled = new Map<string, XYPosition>();
          for (const change of changes) {
            if (change.type === 'position' && change.dragging === false && change.position) settled.set(change.id, change.position);
          }
          if (settled.size) move(settled);
        }}
        onEdgesChange={changes => setEdges(current => applyEdgeChanges(changes, current))}
        onSelectionChange={selectChanged}
        onNodeDoubleClick={(_, node) => edit(node.id)}
        onConnect={({ source, target }) => connect(source, target)}
        isValidConnection={edge => edge.source !== edge.target}
        onContextMenu={event => event.preventDefault()}
        nodeDragThreshold={3} panOnDrag={[1, 2]} panActivationKeyCode="Space"
        selectionOnDrag selectionMode={SelectionMode.Partial} selectionKeyCode="Shift" multiSelectionKeyCode="Shift"
        zoomOnScroll={false} zoomActivationKeyCode="Control" zoomOnDoubleClick={false} panOnScroll
        onlyRenderVisibleElements={placements.length >= 500}
        minZoom={minZoom} maxZoom={maxZoom} deleteKeyCode={null}
        nodesDraggable={!disabled} nodesConnectable={!disabled} elementsSelectable={!disabled}
        connectionLineStyle={{ stroke: '#498879', strokeWidth: 2 }}
        ariaLabelConfig={labels} proOptions={{ hideAttribution: true }}
      />
    </Actions.Provider>
    <svg className="marker-defs" aria-hidden="true">
      <defs>
        <marker id="opposing-start" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M1 1 9 5 1 9" fill="none" stroke="#935471" strokeWidth="1.5" />
        </marker>
        <marker id="opposing-end" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M9 1 1 5 9 9" fill="none" stroke="#935471" strokeWidth="1.5" />
        </marker>
      </defs>
    </svg>
    {!placements.length && <div className="empty-state">
      <EmptyIllustration />
      <h1>最初のカードを作成</h1>
      <p>考えたことや学んだことを置いて、カード同士をつなげましょう。</p>
      <button type="button" className="primary-button" onClick={() => create()} disabled={disabled}><Plus size={17} /> カードを追加</button>
      <span className="empty-hint">空白をダブルクリックしても追加できます</span>
    </div>}
    <CanvasControls hasCards={placements.length > 0} />
  </section>;
});

function toNode(item: Placement, card: Card, selected: boolean, old?: CardNode): CardNode {
  return {
    id: item.id, type: 'knowledge-card', position: { x: item.x, y: item.y }, width: item.width,
    measured: old?.measured, selected, zIndex: item.zOrder, ariaLabel: cardTitle(card),
    data: old?.data.card === card && old.data.mode === item.displayMode ? old.data : { card, mode: item.displayMode },
  };
}

function toEdge(edge: Connection, offset: number, selected: boolean, reversed: boolean): RelationEdge {
  const relation = relationTypes[edge.relationTypeId];
  const color = edge.styleOverrides?.color ?? relation.color;
  const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 };
  return {
    id: edge.id, type: 'relation', source: reversed ? edge.toPlacementId : edge.fromPlacementId,
    target: reversed ? edge.fromPlacementId : edge.toPlacementId,
    sourceHandle: 'out', targetHandle: 'in', selected, ariaLabel: edge.label || relation.label,
    markerStart: edge.direction === 'both' || (reversed && edge.direction === 'forward') ? marker : undefined,
    markerEnd: edge.direction === 'both' || (!reversed && edge.direction === 'forward') ? marker : undefined,
    style: { stroke: color, strokeWidth: edge.styleOverrides?.width ?? (selected ? 2.6 : 1.7),
      strokeDasharray: (edge.styleOverrides?.dashed ?? relation.dashed) ? '6 5' : undefined },
    data: { connection: edge, offset, reversed },
  };
}

function CanvasControls({ hasCards }: { hasCards: boolean }) {
  const flow = useReactFlow();
  const [zoom, setZoom] = useState(flow.getZoom());
  const capture = useCallback(({ zoom }: { zoom: number }) => setZoom(zoom), []);
  useOnViewportChange({ onChange: capture });
  return <div className="canvas-controls" aria-label="表示操作">
    <button type="button" className="icon-button" aria-label="縮小" title="縮小"
      disabled={zoom <= minZoom} onClick={() => void flow.zoomOut({ duration: 130 })}><Minus size={17} /></button>
    <button type="button" className="zoom-value" title="100%に戻す" aria-label="倍率を100%に戻す"
      onClick={() => void flow.zoomTo(1, { duration: 150 })}>{Math.round(zoom * 100)}%</button>
    <button type="button" className="icon-button" aria-label="拡大" title="拡大"
      disabled={zoom >= maxZoom} onClick={() => void flow.zoomIn({ duration: 130 })}><Plus size={17} /></button>
    <span className="control-divider" />
    <button type="button" className="icon-button" aria-label="全体表示" title="全体表示" disabled={!hasCards}
      onClick={() => void flow.fitView({ padding: 0.16, maxZoom: 1, duration: 220 })}><Expand size={16} /></button>
    <button type="button" className="icon-button" aria-label="原点に戻る" title="原点に戻る"
      onClick={() => void flow.setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 180 })}><RectangleHorizontal size={16} /></button>
  </div>;
}
