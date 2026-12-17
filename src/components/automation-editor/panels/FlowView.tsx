// The outline drawn as a flow. A view of the same automation, laid out for
// you: no dragging, no wiring. A step is changed by selecting it, and added
// with a "+" — on a connector, under a path, or at the end — exactly as in
// the outline. See outline/layout.ts.

import { createContext, memo, useContext, useMemo, useRef } from 'react';
import {
  BaseEdge, Controls, EdgeLabelRenderer, Handle, Position, ReactFlow, Background, BackgroundVariant,
  getSmoothStepPath, type EdgeProps, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react';
import { AlertTriangle, Check, Loader2, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CATEGORY_STYLES } from '../constants';
import { getDisplayIcon } from '../icons';
import { stepText } from '../step-text';
import { useStepNames } from '../step-names-context';
import type { NodeRunState } from '../run-view';
import { EdgeMarkerDefs } from '../edges/EdgeMarkers';
import { CARD_HEIGHT, CARD_WIDTH, layoutOutline, type AddFlowNode, type FlowEdgeData, type StepFlowNode } from '../outline/layout';
import { pathLabel, type LabelContext } from '../outline/labels';
import type { Outline, Place } from '../outline/model';

interface FlowViewContextValue {
  onAdd?: (place: Place) => void;
  selectedId?: string | null;
  run?: Map<string, NodeRunState> | null;
}

const FlowViewContext = createContext<FlowViewContextValue>({});

const hidden = '!h-1 !w-1 !min-h-0 !min-w-0 !border-0 !bg-transparent';

const StepCard = memo(function StepCard({ data }: NodeProps<StepFlowNode>) {
  const names = useStepNames();
  const { selectedId, run } = useContext(FlowViewContext);
  const step = data.step;
  const text = stepText(step.data, names);
  const Icon = getDisplayIcon(step.data);
  const styles = CATEGORY_STYLES[step.data.category] ?? CATEGORY_STYLES.action;
  const state = run?.get(step.id);
  const selected = selectedId === step.id;
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-xl bg-background px-3 shadow-sm ring-1 ring-border transition-shadow',
        selected && 'ring-2 ring-primary',
        state?.executionState === 'failed' && 'ring-2 ring-red-500',
        (step.data.enabled === false || (run && !state)) && 'opacity-50',
        'cursor-pointer hover:shadow-md',
      )}
      style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}
      data-testid={`flow-step-${step.id}`}
    >
      <Handle type="target" position={Position.Top} className={hidden} isConnectable={false} />
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', text.problem ? 'bg-amber-500/15' : styles.iconBg)}>
        {text.problem ? <AlertTriangle className="h-4 w-4 text-amber-500" /> : <Icon className={cn('h-4 w-4', styles.iconColor)} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{text.kind}</span>
        <span className={cn('block truncate text-[13px] font-semibold leading-tight', text.empty && 'font-medium text-muted-foreground')}>{text.title}</span>
      </span>
      {state?.executionState === 'completed' && <Check className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2.8} />}
      {state?.executionState === 'running' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />}
      <Handle type="source" position={Position.Bottom} className={hidden} isConnectable={false} />
    </div>
  );
});

const AddNode = memo(function AddNode({ data }: NodeProps<AddFlowNode>) {
  const { onAdd, run } = useContext(FlowViewContext);
  return (
    <div className="flex h-9 w-9 items-center justify-center">
      <Handle type="target" position={Position.Top} className={hidden} isConnectable={false} />
      {!run && onAdd && (
        <button
          type="button"
          aria-label={data.label === 'Add step' ? 'Add a step at the end' : `Add a step to ${data.label}`}
          onClick={(e) => { e.stopPropagation(); onAdd(data.place); }}
          className="nodrag flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm hover:opacity-90"
          data-testid="flow-add"
        >
          <Plus className="h-4 w-4" strokeWidth={2.6} />
        </button>
      )}
      <Handle type="source" position={Position.Bottom} className={hidden} isConnectable={false} />
    </div>
  );
});

const JoinNode = memo(function JoinNode() {
  return (
    <div className="h-3 w-3 rounded-full bg-muted-foreground/40">
      <Handle type="target" position={Position.Top} className={hidden} isConnectable={false} />
      <Handle type="source" position={Position.Bottom} className={hidden} isConnectable={false} />
    </div>
  );
});

const FlowEdge = memo(function FlowEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps) {
  const { onAdd, run } = useContext(FlowViewContext);
  const edge = data as FlowEdgeData | undefined;
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12 });
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: 'hsl(var(--muted-foreground) / 0.45)', strokeWidth: 2 }} markerEnd="url(#hc-edge-arrow)" />
      <EdgeLabelRenderer>
        {edge?.label && (
          <span
            className="nodrag nopan pointer-events-none absolute max-w-[12rem] truncate rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-200"
            style={{ transform: `translate(-50%, -50%) translate(${targetX}px, ${targetY - 22}px)` }}
          >
            {edge.label}
          </span>
        )}
        {edge?.place && onAdd && !run && !edge.label && (
          <button
            type="button"
            aria-label="Add a step here"
            onClick={(e) => { e.stopPropagation(); onAdd(edge.place!); }}
            className="nodrag nopan absolute flex h-5 w-5 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:border-primary hover:text-primary"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: 'all' }}
            data-testid="edge-add-step"
          >
            <Plus className="h-3 w-3" strokeWidth={2.4} />
          </button>
        )}
      </EdgeLabelRenderer>
    </>
  );
});

const nodeTypes = { step: StepCard, add: AddNode, join: JoinNode };
const edgeTypes = { flow: FlowEdge };

interface FlowViewProps {
  outline: Outline;
  labels: LabelContext;
  selectedId?: string | null;
  run?: Map<string, NodeRunState> | null;
  onOpenStep: (id: string) => void;
  onAdd: (place: Place) => void;
}

export function FlowView({ outline, labels, selectedId, run, onOpenStep, onAdd }: FlowViewProps) {
  const layout = useMemo(
    () => layoutOutline(outline, (path, index, block) => pathLabel(path, index, block, labels)),
    [outline, labels],
  );
  const context = useMemo(() => ({ onAdd, selectedId, run }), [onAdd, selectedId, run]);
  const box = useRef<HTMLDivElement>(null);

  /**
   * Open at a size that can be read, from the top. Fitting a long automation
   * whole made every step too small to read; this fits its width, no smaller
   * than a readable size, and starts at the trigger.
   */
  const onInit = (instance: ReactFlowInstance) => {
    const el = box.current;
    if (!el || layout.nodes.length === 0) return;
    const xs = layout.nodes.map((n) => n.position.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs) + CARD_WIDTH;
    const minY = Math.min(...layout.nodes.map((n) => n.position.y));
    const width = el.clientWidth;
    const zoom = Math.max(0.6, Math.min(1, width / (maxX - minX + 96)));
    void instance.setViewport({ x: (width - (maxX - minX) * zoom) / 2 - minX * zoom, y: 32 - minY * zoom, zoom });
  };

  return (
    <FlowViewContext.Provider value={context}>
      <div ref={box} className="absolute inset-0" data-testid="flow-view">
        <ReactFlow
          nodes={layout.nodes}
          edges={layout.edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeClick={(_, node) => { if (node.type === 'step') onOpenStep(node.id); }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          onInit={onInit}
          minZoom={0.2}
          maxZoom={1.5}
          proOptions={{ hideAttribution: true }}
          className="bg-muted/30"
        >
          <EdgeMarkerDefs />
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} className="opacity-40" />
          <Controls showInteractive={false} className="!rounded-xl !border !bg-background !shadow-sm" />
        </ReactFlow>
        <p className="pointer-events-none absolute bottom-4 right-4 hidden rounded-full bg-background/90 px-3 py-1.5 text-xs text-muted-foreground shadow-sm ring-1 ring-border sm:block">
          Laid out for you. Select a step to change it, or use + to add one.
        </p>
      </div>
    </FlowViewContext.Provider>
  );
}
