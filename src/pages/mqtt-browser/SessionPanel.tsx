import { Home as HomeIcon, Key, Radio, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SectionLabel, formatUptime, type PublishEntry } from './helpers';
import { PublishLog } from './PublishLog';
import { MQTT_BROKER_HOST, MQTT_BROKER_WS_URL, MQTT_SUBSCRIPTION, useNow } from './util';
import type { TreeHome } from './TreePane';

/**
 * What the inspector shows with nothing selected: this browser's connection
 * to the broker, the homes it covers, and everything it has published. These
 * used to be four separate strips above the topic list.
 */
export function SessionPanel({
  connected, connecting, statusLabel, onConnect, onDisconnect, onOpenConnectionDetails,
  clientId, connectedAt, totalMessages, msgRate, topicCount,
  homes, onSelectHome, history, onRepublish, hint, onClose,
}: {
  connected: boolean;
  connecting: boolean;
  statusLabel: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onOpenConnectionDetails: () => void;
  clientId: string;
  connectedAt: number;
  totalMessages: number;
  msgRate: number;
  topicCount: number;
  homes: TreeHome[];
  onSelectHome: (id: string) => void;
  history: PublishEntry[];
  onRepublish: (entry: PublishEntry) => void;
  /** Say what selecting does — the pane, where the tree is beside it. */
  hint?: boolean;
  onClose?: () => void;
}) {
  const now = useNow(1000, connected && connectedAt > 0);
  return (
    <div data-mqtt-session className="flex min-w-0 flex-col">
      <div className="space-y-3 border-b px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[9px] bg-muted">
            <Radio aria-hidden="true" className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-mono text-[15px] font-semibold">{MQTT_BROKER_HOST}</h2>
            <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', connected ? 'bg-green-500' : 'bg-muted-foreground/50', connecting && 'animate-pulse')} />
              <span className={connected ? 'text-foreground' : undefined}>{statusLabel}</span>
              {connected && connectedAt > 0 && <span>for {formatUptime(now - connectedAt)}</span>}
            </p>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close session details" className="-mr-1.5 shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {connected ? (
            <button type="button" onClick={onDisconnect} className="rounded-md border px-2.5 py-1 text-[12px] hover:bg-muted">Disconnect</button>
          ) : (
            <button type="button" onClick={onConnect} disabled={connecting} className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {connecting ? 'Connecting...' : 'Connect'}
            </button>
          )}
          <button type="button" onClick={onOpenConnectionDetails} className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] hover:bg-muted">
            <Key aria-hidden="true" className="h-3 w-3" /> Connection details
          </button>
        </div>
      </div>

      <section className="border-b px-4 py-3.5">
        <SectionLabel className="mb-2.5">Session</SectionLabel>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 font-mono text-[12px]">
          <dt className="text-muted-foreground">Broker</dt><dd className="truncate" title={MQTT_BROKER_WS_URL}>{MQTT_BROKER_WS_URL}</dd>
          <dt className="text-muted-foreground">Client ID</dt><dd className="truncate">{clientId || '—'}</dd>
          <dt className="text-muted-foreground">Subscribed</dt><dd>{MQTT_SUBSCRIPTION}</dd>
          <dt className="text-muted-foreground">Topics</dt><dd className="tabular-nums">{topicCount}</dd>
          <dt className="text-muted-foreground">Messages</dt><dd className="tabular-nums">{totalMessages.toLocaleString()}</dd>
          <dt className="text-muted-foreground">Rate</dt><dd className="tabular-nums">{msgRate} msg/s</dd>
        </dl>
      </section>

      {homes.length > 0 && (
        <section className="border-b px-4 py-3.5">
          <SectionLabel className="mb-1.5">Homes</SectionLabel>
          <ul className="-mx-2">
            {homes.map(home => (
              <li key={home.id}>
                <button type="button" onClick={() => onSelectHome(home.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-muted">
                  <HomeIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{home.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                    {home.mqttEnabled
                      ? <><span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', home.relay.dotClass, home.relay.pulse && 'animate-pulse')} />{home.relay.label}</>
                      : 'MQTT off'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="border-b px-4 py-3.5">
        <div className="mb-1 flex items-baseline justify-between gap-3">
          <SectionLabel>Published from here</SectionLabel>
          {history.length > 0 && <span className="text-[11px] text-muted-foreground">{history.length} · keeps the last 20</span>}
        </div>
        {history.length > 0
          ? <PublishLog entries={history} showTopic onRepublish={onRepublish} />
          : <p className="py-1 text-[12px] text-muted-foreground">Nothing yet. Changes you send from a topic's controls or payload are listed here.</p>}
      </section>

      {hint && (
        <p className="px-4 py-3.5 text-[12px] text-muted-foreground">
          Select a topic to control it, read its payload and publish to it. Select a home's status for its relay and MQTT details.
        </p>
      )}
    </div>
  );
}
