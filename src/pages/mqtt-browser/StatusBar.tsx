import { cn } from '@/lib/utils';
import { formatUptime } from './helpers';
import { MQTT_BROKER_HOST, MQTT_BROKER_WS_PORT, useNow } from './util';

/**
 * The connection's vital signs, along the bottom edge where they can be read
 * without taking a row from the topics. The right-hand count opens the session
 * details, which is where each of these figures is spelled out.
 */
export function StatusBar({ connected, connecting, statusLabel, clientId, connectedAt, totalMessages, msgRate, topicCount, publishedCount, onShowSession }: {
  connected: boolean;
  connecting: boolean;
  statusLabel: string;
  clientId: string;
  connectedAt: number;
  totalMessages: number;
  msgRate: number;
  topicCount: number;
  publishedCount: number;
  onShowSession: () => void;
}) {
  const now = useNow(1000, connected && connectedAt > 0);
  return (
    <footer className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-0.5 border-t bg-muted/20 px-3 py-1.5 pb-[max(0.375rem,var(--safe-area-bottom))] font-mono text-[11px] text-muted-foreground sm:px-4">
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', connected ? 'bg-green-500' : 'bg-muted-foreground/50', connecting && 'animate-pulse')} />
        {connected ? `${MQTT_BROKER_HOST}:${MQTT_BROKER_WS_PORT}` : statusLabel}
      </span>
      {connected && <>
        <span className="hidden sm:inline">client {clientId}</span>
        <span className="hidden tabular-nums sm:inline">{totalMessages.toLocaleString()} messages</span>
        <span className="tabular-nums">{msgRate} msg/s</span>
        {connectedAt > 0 && <span className="tabular-nums">up {formatUptime(now - connectedAt)}</span>}
      </>}
      <button type="button" onClick={onShowSession} title="Session details" className="ml-auto rounded px-1 tabular-nums hover:bg-muted hover:text-foreground">
        {topicCount} {topicCount === 1 ? 'topic' : 'topics'}{publishedCount > 0 ? ` · ${publishedCount} published` : ''}
      </button>
    </footer>
  );
}
