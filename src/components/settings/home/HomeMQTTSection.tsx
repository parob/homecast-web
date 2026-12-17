import { useState, useEffect, useCallback } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Plus, Pencil, Trash2, ExternalLink } from 'lucide-react';
import { isCommunity } from '@/lib/config';
import { formatRelativeAgo } from '@/lib/relay-last-seen';
import { useQuery, useMutation } from '@apollo/client/react';
import { GET_HOME_MQTT_ENABLED, GET_HOME_MQTT_BROKERS, GET_HOME_MQTT_STATUS } from '@/lib/graphql/queries';
import { SET_HOME_MQTT_ENABLED, REMOVE_HOME_MQTT_BROKER } from '@/lib/graphql/mutations';
import { isMQTTAvailable, getMQTTBrokers, removeMQTTBroker } from '@/lib/mqtt-bridge';
import type { MQTTBrokerConfig } from '@/lib/mqtt-bridge';
import { AddBrokerDialog } from '../AddBrokerDialog';
import { toast } from 'sonner';
import { useHomeServing } from '@/hooks/useHomeServing';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { shortHomeStatus, useHomeConnection } from '@/components/layout/status/HomeConnectionSummary';
import { useStatusLog } from '@/hooks/useStatusLog';
import type { HomeKitHome } from '@/lib/graphql/types';
import { SettingsRow, useSettingsLayout } from '../kit';

/**
 * Per-home MQTT — the managed broker toggle (Cloud) and custom brokers
 * (Cloud over GraphQL, Community over the native bridge).
 *
 * Rows in the home's MQTT group, mounted only with
 * Developer Mode on — which is what keeps its three queries (one a 15s status
 * poll, and a 5s bridge poll in Community) from running for everyone who opens
 * a home.
 */

/**
 * These three fields are JSON scalars on the schema — they have no selection
 * set, so there is no generated shape to import. Declared here so the queries
 * are typed at their only call site rather than read off `unknown`.
 */
interface HomeMqttStatus {
  enabled: boolean;
  brokerConnected: boolean;
  serving: boolean;
  subscribed: boolean;
  lastPublishAt: number | null;
}
interface HomeMqttEnabledResponse { homeMqttEnabled: boolean | null }
interface HomeMqttStatusResponse { homeMqttStatus: HomeMqttStatus | null }
interface HomeMqttBrokersResponse { homeMqttBrokers: MQTTBrokerConfig[] | null }

function statusBadge(status: string | undefined) {
  switch (status) {
    case 'connected':
      return <Badge variant="default" className="text-[10px] px-1.5 py-0 bg-green-600">Connected</Badge>;
    case 'connecting':
      return <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-yellow-500/20 text-yellow-700 dark:text-yellow-400">Connecting</Badge>;
    case 'disconnected':
      return <Badge variant="outline" className="text-[10px] px-1.5 py-0">Disconnected</Badge>;
    default:
      if (status?.startsWith('error')) {
        return <Badge variant="destructive" className="text-[10px] px-1.5 py-0">Error</Badge>;
      }
      return <Badge variant="outline" className="text-[10px] px-1.5 py-0">{status || 'Unknown'}</Badge>;
  }
}

function BrokerRow({ broker, homeId, onRefresh, onRemove }: { broker: MQTTBrokerConfig; homeId: string; onRefresh: () => void; onRemove: (id: string) => void }) {
  const { phone } = useSettingsLayout();
  const [editOpen, setEditOpen] = useState(false);

  const actions = (
    <>
      <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => setEditOpen(true)}>
        <Pencil className="h-3 w-3" /> Edit
      </Button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 gap-1 text-xs text-destructive hover:text-destructive">
            <Trash2 className="h-3 w-3" /> Remove
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent style={{ zIndex: 10060 }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove broker?</AlertDialogTitle>
            <AlertDialogDescription>
              This will disconnect from {broker.name} and stop publishing state for this home.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => onRemove(broker.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return (
    <>
      <SettingsRow
        indent
        testId="mqtt-broker-row"
        title={(
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 break-words font-medium">{broker.name}</span>
            {statusBadge(broker.status)}
          </span>
        )}
        description={(
          <span className="break-all font-mono text-[11px]">
            {broker.host}:{broker.port}{broker.useTLS ? ' (TLS)' : ''}
            {broker.haDiscovery ? ' · HA Discovery' : ''}
          </span>
        )}
        control={phone ? undefined : actions}
      >
        {phone && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
      </SettingsRow>

      <AddBrokerDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        homeId={homeId}
        editBroker={broker}
        onSaved={onRefresh}
      />
    </>
  );
}

export function HomeMQTTSection({
  home,
  isAdmin,
}: {
  home: { id: string; name: string };
  isAdmin: boolean;
}) {
  const serving = useHomeServing(home.id, 'cloud');
  const { quality } = useWebSocket();
  const routeAvailable = serving?.state === 'served' && quality !== 'offline' && quality !== 'connecting';
  const [addOpen, setAddOpen] = useState(false);
  const [mqttToggling, setMqttToggling] = useState(false);
  const [setHomeMqttEnabledMut] = useMutation(SET_HOME_MQTT_ENABLED);
  const [removeHomeMqttBrokerMut] = useMutation(REMOVE_HOME_MQTT_BROKER);

  // Load mqtt_enabled state from server (cloud only)
  const { data: mqttData, refetch: refetchMqtt } = useQuery<HomeMqttEnabledResponse>(GET_HOME_MQTT_ENABLED, {
    variables: { homeId: home.id },
    skip: isCommunity,
    fetchPolicy: 'network-only',
  });
  const mqttEnabled = mqttData?.homeMqttEnabled ?? false;

  // Live managed-broker status (cloud only). Polls while the section is open so
  // the pill reflects current publishing state. Only meaningful when enabled.
  const { data: mqttStatusData } = useQuery<HomeMqttStatusResponse>(GET_HOME_MQTT_STATUS, {
    variables: { homeId: home.id },
    skip: isCommunity || !mqttEnabled,
    fetchPolicy: 'network-only',
    pollInterval: 15000,
  });
  const mqttStatus = mqttStatusData?.homeMqttStatus ?? undefined;

  // Load custom brokers — server (Cloud) or native bridge (Community).
  const { data: brokersData, refetch: refetchBrokers, loading: cloudBrokersLoading } = useQuery<HomeMqttBrokersResponse>(GET_HOME_MQTT_BROKERS, {
    variables: { homeId: home.id },
    skip: isCommunity,
    fetchPolicy: 'network-only',
  });
  const [communityBrokers, setCommunityBrokers] = useState<MQTTBrokerConfig[]>([]);
  const [communityBrokersLoaded, setCommunityBrokersLoaded] = useState(false);
  const [communityBrokersError, setCommunityBrokersError] = useState<string | null>(null);

  const refetchCommunityBrokers = useCallback(async () => {
    if (!isCommunity || !isMQTTAvailable()) {
      setCommunityBrokersLoaded(true);
      return;
    }
    try {
      const all = await getMQTTBrokers();
      setCommunityBrokers((all && all[home.id]) ?? []);
      setCommunityBrokersError(null);
    } catch (e: any) {
      // A failed read is not an empty one. Reporting "no custom brokers" for a
      // bridge that never answered hides the fault behind the right-looking
      // empty state, and hands the user a list they can add to but that will
      // never save.
      console.warn('[HomeMQTTSection] getMQTTBrokers failed', e);
      setCommunityBrokersError(e?.message || 'Could not reach the MQTT bridge');
    } finally {
      setCommunityBrokersLoaded(true);
    }
  }, [home.id]);

  useEffect(() => {
    if (isCommunity) {
      refetchCommunityBrokers();
      const id = setInterval(refetchCommunityBrokers, 5_000);
      return () => clearInterval(id);
    }
  }, [refetchCommunityBrokers]);

  const communityBrokersLoading = isCommunity && !communityBrokersLoaded;

  const brokers: MQTTBrokerConfig[] = isCommunity ? communityBrokers : (brokersData?.homeMqttBrokers ?? []);
  const brokersLoading = isCommunity ? communityBrokersLoading : cloudBrokersLoading;
  const brokersError = isCommunity ? communityBrokersError : null;
  const refetchBrokersAny = isCommunity ? refetchCommunityBrokers : refetchBrokers;

  const handleToggleMqtt = async (enabled: boolean) => {
    setMqttToggling(true);
    try {
      await setHomeMqttEnabledMut({ variables: { homeId: home.id, enabled } });
      await refetchMqtt();
      toast.success(enabled ? 'MQTT broker enabled' : 'MQTT broker disabled');
    } catch (e: any) {
      const msg = e?.graphQLErrors?.[0]?.message || e?.message || 'Failed to update MQTT broker';
      toast.error(msg);
    }
    finally { setMqttToggling(false); }
  };

  const handleRemoveBroker = async (brokerId: string) => {
    try {
      if (isCommunity) {
        await removeMQTTBroker(home.id, brokerId);
        await refetchCommunityBrokers();
      } else {
        await removeHomeMqttBrokerMut({ variables: { homeId: home.id, brokerId } });
        await refetchBrokers();
      }
      toast.success('Broker removed');
    } catch (e: any) {
      const msg = e?.graphQLErrors?.[0]?.message || e?.message || 'Failed to remove broker';
      toast.error(msg);
    }
  };

  const mqttUrl = `https://${location.hostname.includes('staging') ? 'staging.mqtt.homecast.cloud' : 'mqtt.homecast.cloud'}`;
  const openMqttBrowser = (e: React.MouseEvent) => {
    const w = window as any;
    if (w.webkit?.messageHandlers?.homecast) {
      e.preventDefault();
      w.webkit.messageHandlers.homecast.postMessage({ action: 'openUrl', url: mqttUrl });
    }
  };

  // The summary under the row explains routing. This pill describes MQTT's own
  // publishing state, and only while that cloud route exists.
  const publishing = mqttEnabled && routeAvailable ? (() => {
    const active = !!(mqttStatus?.serving && mqttStatus?.brokerConnected);
    const last = mqttStatus?.lastPublishAt;
    const tone = active
      ? { cls: 'bg-green-500/10 text-green-600 dark:text-green-400', dot: 'bg-green-500',
          label: 'Active',
          tip: last ? `Last published ${formatRelativeAgo(new Date(last * 1000).toISOString())}` : 'Publishing accessory state' }
      : { cls: 'bg-sky-500/10 text-sky-600 dark:text-sky-400', dot: 'bg-sky-500 animate-pulse',
          label: mqttStatus ? 'Awaiting publishing' : 'Checking MQTT…',
          tip: 'Broker enabled — waiting for the relay to start publishing (up to a minute)' };
    return (
      <span className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${tone.cls}`} title={tone.tip}>
        <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
        {tone.label}
      </span>
    );
  })() : null;

  const brokersAvailable = !isCommunity || isMQTTAvailable();

  return (
    <div className="divide-y divide-border/70" data-home-section="mqtt">
      {/* Cloud has two things under MQTT — the broker Homecast runs, and any of
          your own — so the managed one leads and yours follow. Community has
          only its own brokers, and they are simply the brokers. */}
      {!isCommunity && (
        <SettingsRow
          title={(
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              Homecast broker
              {publishing}
            </span>
          )}
          info="Publish this home's accessory state to Homecast's managed MQTT broker."
          description={(
            <a
              href={mqttUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openMqttBrowser}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Open MQTT Browser
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          control={(
            <Switch
              checked={mqttEnabled}
              disabled={mqttToggling || !isAdmin}
              onCheckedChange={handleToggleMqtt}
              aria-label="Homecast MQTT broker"
            />
          )}
        >
          <MqttRouteNote home={home} />
        </SettingsRow>
      )}

      {/* Your own brokers: one row that says how many and offers to add one,
          then each broker. It was a heading row, a "none yet" row and an
          "add" row — three rows to say there was nothing here. */}
      {brokersAvailable && (
        <SettingsRow
          title={isCommunity ? 'Brokers' : 'Your own brokers'}
          info={isCommunity
            ? "Publish this home's accessory state to your own MQTT brokers."
            : "Publish this home's accessory state to MQTT brokers you run, as well as or instead of Homecast's."}
          description={brokersLoading
            ? 'Loading…'
            : brokersError
              ? <span className="text-destructive">{brokersError}</span>
              : brokers.length === 0
                ? 'None yet'
                : `${brokers.length} ${brokers.length === 1 ? 'broker' : 'brokers'}`}
          control={isAdmin ? (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              data-testid="mqtt-add-broker"
              aria-label={isCommunity ? 'Add an MQTT broker' : 'Add a custom MQTT broker'}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add
            </button>
          ) : undefined}
        />
      )}

      {brokersAvailable && !brokersLoading && !brokersError && brokers.map((broker) => (
        <BrokerRow key={broker.id} broker={broker} homeId={home.id} onRefresh={() => refetchBrokersAny()} onRemove={handleRemoveBroker} />
      ))}

      <AddBrokerDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        homeId={home.id}
        onSaved={() => refetchBrokersAny()}
      />
    </div>
  );
}

/**
 * Whether the cloud route MQTT publishes through is up — said only when it is
 * not. The home's own Connection group already says it is working; repeating
 * "County Hall is working, via Cloud relay" under the MQTT switch was a second
 * copy of the page's first fact. Still logged every time, as before, so a
 * report about MQTT carries what this row was showing.
 */
function MqttRouteNote({ home }: { home: Pick<HomeKitHome, 'id' | 'name' | 'isCloudManaged'> }) {
  const { presentation, answer, input, serving, scope } = useHomeConnection(home, 'cloud');
  useStatusLog('mqtt_relay', {
    homeId: home.id, scope, quality: input.quality, serving,
    relayServing: input.relayServing, localReason: input.localReason,
    label: presentation.label, verdict: answer.verdict, because: answer.because, colour: presentation.dotClass,
  });
  if (answer.tone === 'ok') return null;
  return (
    <p className={answer.tone === 'idle' ? 'mt-1 text-xs text-muted-foreground' : 'mt-1 text-xs text-amber-700 dark:text-amber-400'}>
      <span className="font-medium">{shortHomeStatus(presentation, answer)}</span>
      {answer.because && <> — {answer.because}</>}
    </p>
  );
}
