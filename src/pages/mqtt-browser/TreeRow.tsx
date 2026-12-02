import { cn } from '@/lib/utils';
import { TopicPath, StateSummary, AccessoryTypeIcon, FreshTime, type PathContext } from './helpers';
import type { TopicMessage } from './topic-tree';
import type { DeviceInfo } from './widget-adapter';

/**
 * Every row in the pane sits on this one grid, so topic, state, update count
 * and time line up down the whole tree — headers included. Below `sm` there
 * is no room for four columns: the state drops to a second line under the
 * topic and the update count is left to the inspector.
 */
export const ROW_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)_56px_84px] content-center items-center gap-x-4 '
  + 'min-h-[48px] sm:min-h-[34px] border-b border-border/60 pr-3 sm:pr-4';
export const CELL_TOPIC = 'col-start-1 row-start-1 flex items-center gap-2 min-w-0 pl-[var(--indent)]';
export const CELL_STATE = 'col-start-1 row-start-2 sm:col-start-2 sm:row-start-1 min-w-0 truncate font-mono text-[12px] empty:hidden pl-[calc(var(--indent)+40px)] sm:pl-0';
export const CELL_UPDATES = 'hidden sm:block sm:col-start-3 sm:row-start-1 text-right font-mono text-[11px] tabular-nums text-muted-foreground';
export const CELL_LAST = 'col-start-2 row-start-1 sm:col-start-4 text-right font-mono text-[11px] text-muted-foreground';
export const SELECTED_ROW = 'bg-primary/10 shadow-[inset_2px_0_0_0_hsl(var(--primary))]';

/** Left padding for a row `depth` levels into the tree. */
export const indentStyle = (depth: number) => ({ '--indent': `${12 + depth * 22}px` }) as React.CSSProperties;

/** Filled when the accessory reports online, hollow when offline, and an
 *  empty slot when it has said neither — so names stay in one column. */
export function AvailabilityDot({ availability }: { availability?: string }) {
  if (!availability) return <span aria-hidden="true" className="w-1.5 shrink-0" />;
  const offline = availability === 'offline';
  return (
    <span
      role="img"
      aria-label={offline ? 'Offline' : 'Online'}
      className={cn('h-1.5 w-1.5 shrink-0 rounded-full', offline ? 'border border-muted-foreground' : 'bg-green-500')}
    />
  );
}

interface TreeRowProps {
  topic: string;
  message: TopicMessage;
  effectivePayload: string;
  availability?: string; // 'online' | 'offline' | undefined
  info?: DeviceInfo | null;
  depth: number;
  /** Home and room already shown by headers above this row. */
  known?: PathContext;
  /** The whole topic, `homecast/` included — the ungrouped plain list. */
  full?: boolean;
  selected: boolean;
  onSelect: (topic: string) => void;
}

// Read-only leaf row. Clicking anywhere on it selects the topic for the
// inspector — rows never expand in place. The name is the real button, so the
// row is reachable and announced without the whole row being one.
export function TreeRow({ topic, message, effectivePayload, availability, info, depth, known, full, selected, onSelect }: TreeRowProps) {
  const isOffline = availability === 'offline';
  return (
    <div
      data-mqtt-row
      onClick={() => onSelect(topic)}
      className={cn(ROW_GRID, 'cursor-pointer hover:bg-muted/50', selected && SELECTED_ROW, isOffline && 'text-muted-foreground')}
      style={indentStyle(depth)}
    >
      <div className={CELL_TOPIC}>
        <AvailabilityDot availability={availability} />
        <AccessoryTypeIcon payload={effectivePayload} info={info} />
        <button
          type="button"
          data-mqtt-topic-name
          aria-current={selected ? 'true' : undefined}
          title={topic}
          className={cn('min-w-0 truncate text-left font-mono text-[12px]', selected && 'font-semibold')}
        >
          <TopicPath topic={topic} known={known} full={full} />
        </button>
        {isOffline && <span className="shrink-0 text-[11px]">offline</span>}
      </div>
      <div className={CELL_STATE}><StateSummary payload={effectivePayload} /></div>
      <div className={CELL_UPDATES}>{message.updates > 0 ? message.updates : '—'}</div>
      <div className={CELL_LAST}><FreshTime timestamp={message.timestamp} /></div>
    </div>
  );
}
