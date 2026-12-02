import { Home as HomeIcon, X } from 'lucide-react';
import { useHomeServing } from '@/hooks/useHomeServing';
import { homeRelayStatus } from './home-relay-status';
import { cn } from '@/lib/utils';
import { SectionLabel } from './helpers';

type Home = {
  id: string;
  name: string;
  role?: string;
  mqttEnabled?: boolean;
  ownerEmail?: string | null;
};

/**
 * A home in the inspector: whether MQTT is on for it, whether the cloud can
 * reach its relay, and what it has published. Opened from the home's status
 * in the tree — it is the same place a topic's detail goes, so a home is
 * inspected the way everything under it is.
 */
export function HomePanel({ home, slug, topicCount, roomCount, managed = false, onClose }: {
  home: Home;
  slug: string | null;
  topicCount: number;
  roomCount: number;
  managed?: boolean;
  onClose?: () => void;
}) {
  const serving = useHomeServing(home.id, 'cloud');
  const relay = homeRelayStatus(home.name, serving, managed);
  const role = home.role || 'owner';
  return (
    <div data-mqtt-home-panel className="flex min-w-0 flex-col">
      <div className="flex items-center gap-2.5 border-b px-4 py-3.5">
        <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[9px] bg-muted">
          <HomeIcon aria-hidden="true" className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold">{home.name}</h2>
          <p className="truncate font-mono text-[12px] text-muted-foreground">{slug ?? '—'}</p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} title="Close (Esc)" aria-label="Close home details" className="-mr-1.5 shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
      <section className="px-4 py-3.5">
        <SectionLabel className="mb-2.5">Home</SectionLabel>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-[12px]">
          <dt className="text-muted-foreground">Role</dt>
          <dd>{role}{home.ownerEmail ? ` (shared by ${home.ownerEmail})` : ''}</dd>
          <dt className="text-muted-foreground">MQTT</dt>
          <dd className={home.mqttEnabled ? undefined : 'text-muted-foreground'}>{home.mqttEnabled ? 'On' : 'Off'}</dd>
          <dt className="text-muted-foreground">Relay</dt>
          <dd>
            <span className="inline-flex items-center gap-1.5"><span className={cn('h-1.5 w-1.5 rounded-full', relay.dotClass, relay.pulse && 'animate-pulse')} />{relay.label}</span>
            {relay.explanation && <p className="mt-1 text-muted-foreground">{relay.explanation}</p>}
          </dd>
          <dt className="text-muted-foreground">Topics</dt>
          <dd className="font-mono tabular-nums">{topicCount}</dd>
          <dt className="text-muted-foreground">Rooms</dt>
          <dd className="font-mono tabular-nums">{roomCount || '—'}</dd>
        </dl>
        {!home.mqttEnabled && (
          <p className="mt-3 border-t pt-3 text-[12px] text-muted-foreground">
            Turn it on in Settings → Homes → <span className="font-medium text-foreground">{home.name}</span> → MQTT (requires Developer Mode).
          </p>
        )}
      </section>
    </div>
  );
}
