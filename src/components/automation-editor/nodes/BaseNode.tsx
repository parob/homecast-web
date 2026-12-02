// Automation Editor - Base Node Component
// Clean card style with colored icon circle

import { memo } from 'react';
import { Handle, Position, useReactFlow, useStore, type NodeProps, type Node } from '@xyflow/react';
import { AlertTriangle, Check, Plus, X, Loader2, Trash2 } from 'lucide-react';
import { getNodeIcon } from '../icons';
import { getNotificationIcon } from '../notificationIcons';
import { cn } from '@/lib/utils';
import { CATEGORY_STYLES, NODE_WIDTH, NODE_HEIGHT, nodeInputHandles, nodeOutputHandles, type FlowNodeData } from '../constants';
import { stepText } from '../step-text';
import { useStepNames } from '../step-names-context';
import { useFlowActions } from '../flow-actions-context';

/**
 * A Notify node wears the icon it will send, so a canvas full of them reads as
 * "leak", "door", "battery" rather than as five identical bells. Falls back to
 * the palette glyph when no icon is chosen or it's a custom URL.
 */
export function getDisplayIcon(data: FlowNodeData): React.ElementType {
  if (data.nodeType === 'notify') {
    const chosen = getNotificationIcon(data.config?.icon as string | undefined);
    if (chosen) return chosen.Icon;
  }
  return getNodeIcon(data.icon);
}

export const BaseNode = memo(function BaseNode({ id, data, selected }: NodeProps<Node<FlowNodeData>>) {
  const nodeData = data as FlowNodeData;
  const styles = CATEGORY_STYLES[nodeData.category] ?? CATEGORY_STYLES.action;
  const Icon = getDisplayIcon(nodeData);
  const isTrigger = nodeData.category === 'trigger';
  const inputs = nodeInputHandles(nodeData.nodeType);
  const outputs = nodeOutputHandles(nodeData.nodeType);
  const { deleteElements } = useReactFlow();
  const text = stepText(nodeData, useStepNames());
  // An output nothing follows gets a "+" under it, so the next step can be
  // added where it goes instead of dropped on the canvas to be wired in.
  const { appendAfter } = useFlowActions();
  const used = useStore((state) => state.edges
    .filter((e) => e.source === id)
    .map((e) => e.sourceHandle ?? outputs[0]?.id ?? '')
    .sort()
    .join('|'));
  const usedHandles = new Set(used ? used.split('|') : []);
  const terminal = nodeData.nodeType === 'stop';

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    deleteElements({ nodes: [{ id }] });
  };

  const execRing =
    nodeData.executionState === 'completed' ? 'ring-2 ring-emerald-400' :
    nodeData.executionState === 'failed' ? 'ring-2 ring-red-400' :
    nodeData.executionState === 'running' ? 'ring-2 ring-blue-400 animate-pulse' :
    nodeData.executionState === 'skipped' ? 'opacity-40' : '';

  return (
    <div
      className="relative group"
      style={{ width: NODE_WIDTH }}
      data-testid={`node-${nodeData.nodeType}`}
    >
      {/* Delete button — visible on hover or when selected */}
      <button
        type="button"
        onClick={handleDelete}
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(
          'absolute -top-2 -right-2 w-5 h-5 rounded-full bg-background border shadow-sm items-center justify-center text-muted-foreground hover:text-destructive hover:border-destructive z-10 transition-opacity',
          selected ? 'flex' : 'hidden group-hover:flex',
        )}
        aria-label="Delete node"
        data-testid={`delete-node-${nodeData.nodeType}`}
      >
        <Trash2 className="w-2.5 h-2.5" />
      </button>

      {/* Input handle(s) */}
      {!isTrigger && inputs.length === 1 && (
        <Handle
          type="target"
          position={Position.Top}
          id={inputs[0].id}
          className="!w-2.5 !h-2.5 !rounded-full !border-2 !border-background !bg-muted-foreground/40 !-top-1.5"
          style={{ left: '50%', transform: 'translateX(-50%)' }}
        />
      )}
      {!isTrigger && inputs.length > 1 && inputs.map((inp, i) => {
        const pct = i === 0 ? 35 : 65;
        return (
          <Handle
            key={inp.id}
            type="target"
            position={Position.Top}
            id={inp.id}
            className="!w-2.5 !h-2.5 !rounded-full !border-2 !border-background !bg-purple-400 !-top-1.5"
            style={{ left: `${pct}%` }}
          />
        );
      })}

      {/* Node body. The sentence is the title; the kind of step is the small
          label above it. A step that cannot run says why, in amber, where the
          second line would be. */}
      <div
        className={cn(
          'flex items-center gap-2.5 px-3 rounded-2xl border bg-card text-card-foreground shadow-sm transition-shadow',
          selected && 'ring-2 ring-primary/60 shadow-md',
          text.problem && !selected && 'ring-1 ring-amber-500/70 border-amber-500/60',
          execRing,
          !nodeData.enabled && 'opacity-40 grayscale',
          !nodeData.isConfigured && !text.problem && 'border-dashed border-muted-foreground/30',
        )}
        style={{ width: NODE_WIDTH, minHeight: NODE_HEIGHT }}
      >
        <div
          className={cn(
            'w-8 h-8 rounded-xl flex items-center justify-center shrink-0',
            text.problem ? 'bg-amber-500/15' : styles.iconBg,
          )}
        >
          {text.problem
            ? <AlertTriangle className="w-4 h-4 text-amber-500" />
            : <Icon className={cn('w-4 h-4', styles.iconColor)} />}
        </div>

        <div className="min-w-0 flex-1 py-2">
          {text.kind && (
            <div className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground leading-tight" data-testid="node-kind">
              {text.kind}
            </div>
          )}
          <div
            className={cn('text-xs font-semibold leading-tight break-words', text.empty && 'text-muted-foreground font-medium')}
            data-testid="node-title"
          >
            {text.title}
          </div>
          {text.problem ? (
            <div className="text-[10px] text-amber-600 dark:text-amber-400 leading-tight mt-0.5" data-testid="node-problem">{text.problem}</div>
          ) : text.detail ? (
            <div className="text-[10px] text-muted-foreground line-clamp-2 leading-tight mt-0.5" data-testid="node-detail">{text.detail}</div>
          ) : null}
        </div>
      </div>

      {/* Execution duration chip (run view / live view) */}
      {nodeData.executionTime != null && nodeData.executionState && nodeData.executionState !== 'idle' && nodeData.executionState !== 'skipped' && (
        <div className="absolute -bottom-1.5 left-2 text-[8px] px-1 rounded-full bg-background border text-muted-foreground tabular-nums leading-[14px]">
          {nodeData.executionTime < 1000 ? `${Math.round(nodeData.executionTime)}ms` : `${(nodeData.executionTime / 1000).toFixed(1)}s`}
        </div>
      )}

      {/* Execution status badge */}
      {nodeData.executionState === 'completed' && (
        <div className="absolute -bottom-1.5 -right-1.5 w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center">
          <Check className="w-2.5 h-2.5 text-white" />
        </div>
      )}
      {nodeData.executionState === 'failed' && (
        <div className="absolute -bottom-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 flex items-center justify-center" title={nodeData.executionError}>
          <X className="w-2.5 h-2.5 text-white" />
        </div>
      )}
      {nodeData.executionState === 'running' && (
        <div className="absolute -bottom-1.5 -right-1.5 w-4 h-4 rounded-full bg-blue-500 flex items-center justify-center">
          <Loader2 className="w-2.5 h-2.5 text-white animate-spin" />
        </div>
      )}

      {/* Output handles */}
      {outputs.length === 1 ? (
        <Handle
          type="source"
          position={Position.Bottom}
          id={outputs[0].id}
          className="!w-2.5 !h-2.5 !rounded-full !border-2 !border-background !bg-muted-foreground/40 !-bottom-1.5"
          style={{ left: '50%', transform: 'translateX(-50%)' }}
        />
      ) : (
        outputs.map((out, i) => {
          const pct = i === 0 ? 35 : 65;
          return (
            <Handle
              key={out.id}
              type="source"
              position={Position.Bottom}
              id={out.id}
              className={cn(
                '!w-2.5 !h-2.5 !rounded-full !border-2 !border-background !-bottom-1.5',
                i === 0 ? '!bg-emerald-500' : '!bg-red-400',
              )}
              style={{ left: `${pct}%` }}
            />
          );
        })
      )}

      {appendAfter && !terminal && outputs.map((out, i) => {
        if (usedHandles.has(out.id)) return null;
        const pct = outputs.length === 1 ? 50 : (i === 0 ? 35 : 65);
        return (
          <button
            key={`add-${out.id}`}
            type="button"
            aria-label="Add a step after this"
            title="Add a step after this"
            onClick={(e) => { e.stopPropagation(); appendAfter(id, out.id); }}
            onMouseDown={(e) => e.stopPropagation()}
            className="nodrag nopan absolute z-10 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 bg-background text-muted-foreground hover:border-primary hover:text-primary"
            style={{ left: `${pct}%`, top: 'calc(100% + 14px)' }}
            data-testid="node-add-step"
          >
            <Plus className="h-3 w-3" strokeWidth={2.4} />
          </button>
        );
      })}

      {/* Output labels for multi-output nodes */}
      {outputs.length > 1 && (
        <div className="flex justify-between px-6 mt-0.5" style={{ width: NODE_WIDTH }}>
          {outputs.map((out, i) => (
            <span
              key={out.id}
              className={cn(
                'text-[8px] font-medium',
                i === 0 ? 'text-emerald-600' : 'text-red-400',
              )}
            >
              {out.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});
