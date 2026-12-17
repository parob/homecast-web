import { RotateCw } from 'lucide-react';
import { formatClock, type PublishEntry } from './helpers';

/**
 * What this browser has sent, newest first. Sending one again is always an
 * explicit press of its own button — a publish actuates a real accessory, so
 * the row itself is not a target.
 */
export function PublishLog({ entries, showTopic, onRepublish }: {
  entries: PublishEntry[];
  /** Name the topic on each line — the session-wide list. Left out where every
   *  entry is for the one topic already on screen. */
  showTopic?: boolean;
  onRepublish: (entry: PublishEntry) => void;
}) {
  return (
    <ul className="divide-y divide-border/60">
      {entries.map((entry, i) => (
        <li key={`${entry.timestamp}-${i}`} className="flex items-center gap-3 py-1.5 font-mono text-[12px]">
          <span className="shrink-0 tabular-nums text-muted-foreground">{formatClock(entry.timestamp)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate" title={entry.payload}>{entry.payload}</span>
            {showTopic && (
              <span className="block truncate text-[11px] text-muted-foreground" title={entry.topic}>
                {entry.topic.replace(/^homecast\//, '')}
              </span>
            )}
          </span>
          <button
            type="button"
            aria-label={`Publish ${entry.payload} again`}
            title="Publish again"
            onClick={() => onRepublish(entry)}
            className="shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RotateCw aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}
