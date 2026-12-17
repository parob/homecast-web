/**
 * A share link's page: the gate, then the real dashboard.
 *
 * Everything before the dashboard is here — asking the server what the link
 * is, the passcode it may want, and each way that can fail. Once the server
 * has answered with what the link grants, the share is opened
 * (`share/backend.ts`) and the same `Dashboard` a signed-in customer has is
 * mounted on it. Nothing below this file knows how to draw a share: it draws
 * a home, and the home happens to be the one the link grants.
 *
 * The page is the only thing that talks to the server about the share. The
 * dashboard's own requests are answered from what it read here; reading the
 * accessories again and setting something go back through the three functions
 * handed to `openShare`.
 */
import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense, type FormEvent, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useApolloClient } from '@apollo/client/react';
import { AlertCircle, Lock, PackageX, RefreshCw, WifiOff } from 'lucide-react';
import {
  GET_PUBLIC_ENTITY, GET_PUBLIC_ENTITY_ACCESSORIES, GET_PUBLIC_ENTITY_AUTOMATIONS, GET_PUBLIC_ENTITY_HC_AUTOMATIONS,
} from '@/lib/graphql/queries';
import { PUBLIC_ENTITY_SET_CHARACTERISTIC, PUBLIC_ENTITY_SET_SERVICE_GROUP } from '@/lib/graphql/mutations';
import type {
  SharedEntityData, GetPublicEntityResponse, GetPublicEntityAccessoriesResponse, PublicEntityAccessoriesData,
  HomeKitAutomation,
  PublicEntitySetCharacteristicResponse, PublicEntitySetServiceGroupResponse,
} from '@/lib/graphql/types';
import { isRetiredEntityType } from '@/lib/graphql/types';
import type { RequestTrace } from '@/lib/types/trace';
import { isTransportError } from '@/lib/graphql-errors';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AppBootFallback } from '@/components/LoadingSkeletons';
import { ErrorWithTrace } from '@/components/shared/ErrorWithTrace';
import { HomecastMark } from '@/components/HomecastMark';
import { WebSocketProvider } from '@/contexts/WebSocketContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { clearPersistedHomeKitCache } from '@/hooks/useHomeKitData';
import { useSharedWebSocket } from '@/hooks/useSharedWebSocket';
import type { ConnectionQuality } from '@/server/connection-quality';
import { isShare, shareUnavailable } from '@/share/mode';
import { openShare, shareBroadcast, type ShareTransport, type SharedHcAutomationRow } from '@/share/backend';
import type { ShareHousehold } from '@/share/household';
import { ShareSessionProvider, type ShareSession, type UnlockResult } from '@/share/ShareSession';

const Dashboard = lazy(() => import('./Dashboard'));

const KIND_NAME: Record<string, string> = {
  collection: 'Collection',
  room: 'Room',
  accessory_group: 'Accessory Group',
  home: 'Home',
  accessory: 'Accessory',
};

type Stage =
  | { at: 'loading' }
  | { at: 'passcode'; entity: SharedEntityData }
  /** The server was not reached. Says nothing about the link. */
  | { at: 'unreachable' }
  /** The server answered, and there is nothing here for this visitor. */
  | { at: 'missing'; denied: boolean }
  /** The link is good; the thing it shared has since been removed. */
  | { at: 'gone'; entity: SharedEntityData }
  /** The link is good; the home behind it did not answer. */
  | { at: 'unanswered'; entity: SharedEntityData; message?: string; trace?: RequestTrace }
  | { at: 'open'; entity: SharedEntityData; household: ShareHousehold; passcode: string | null; epoch: number };

function Footer() {
  return (
    <footer className="mx-auto max-w-6xl px-4 py-8 text-center">
      <a
        href="https://homecast.cloud"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <span>Shared via</span>
        <span className="flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded bg-primary">
            <HomecastMark className="h-3 w-3 text-primary-foreground" />
          </span>
          <span className="font-medium">Homecast</span>
        </span>
      </a>
    </footer>
  );
}

/** One card in the middle of the page: everything the gate says when it is not the dashboard. */
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md">{children}</div>
      </div>
      <Footer />
    </div>
  );
}

function Verdict({ icon: Icon, title, children, action }: {
  icon: typeof AlertCircle; title: string; children: ReactNode; action?: ReactNode;
}) {
  return (
    <Notice>
      <Card>
        <CardContent className="pt-6">
          <div className="text-center">
            <Icon className="mx-auto h-12 w-12 text-muted-foreground" />
            <h2 className="mt-4 text-xl font-semibold">{title}</h2>
            <p className="mt-2 text-muted-foreground">{children}</p>
            {action && <div className="mt-6">{action}</div>}
          </div>
        </CardContent>
      </Card>
    </Notice>
  );
}

function TryAgain({ onClick, label = 'Try again' }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="outline" onClick={onClick}>
      <RefreshCw className="mr-2 h-4 w-4" />
      {label}
    </Button>
  );
}

/** The first GraphQL error's trace, when the server sent one: where a request to the relay stopped. */
function failure(error: unknown): { message?: string; trace?: RequestTrace } {
  const first = (error as { errors?: Array<{ message?: string; extensions?: { trace?: RequestTrace } }> } | null)?.errors?.[0];
  if (first) return { message: first.message, trace: first.extensions?.trace };
  return { message: error instanceof Error ? error.message : undefined };
}

/**
 * The share, open: its own socket, the session the label reads, and the dashboard.
 *
 * The socket lives here rather than in the gate because it subscribes with the
 * passcode — there is nothing to subscribe to until the link has been opened.
 */
function OpenShare({ hash, stage, unlock }: {
  hash: string;
  stage: Extract<Stage, { at: 'open' }>;
  unlock: (passcode: string) => Promise<UnlockResult>;
}) {
  const { entity, household, passcode, epoch } = stage;
  const {
    quality, isSubscribed, setOnCharacteristicUpdate, setOnReachabilityUpdate, setOnServiceGroupUpdate,
  } = useSharedWebSocket(hash, passcode);

  // What the share's socket hears is passed on as a relay would have sent it,
  // so the dashboard's own handling of live updates is the one that runs.
  useEffect(() => {
    setOnCharacteristicUpdate((accessoryId, characteristicType, value) => {
      shareBroadcast({ type: 'characteristic_update', accessoryId, characteristicType, value });
    });
    setOnReachabilityUpdate((accessoryId, isReachable) => {
      shareBroadcast({ type: 'reachability_update', accessoryId, isReachable });
    });
    setOnServiceGroupUpdate((groupId, _homeId, characteristicType, value, affectedCount) => {
      shareBroadcast({ type: 'service_group_update', groupId, characteristicType, value, affectedCount });
    });
    return () => {
      setOnCharacteristicUpdate(null);
      setOnReachabilityUpdate(null);
      setOnServiceGroupUpdate(null);
    };
  }, [setOnCharacteristicUpdate, setOnReachabilityUpdate, setOnServiceGroupUpdate]);

  // A healthy socket that has not subscribed yet is not carrying updates, so
  // "Live" would be a promise not yet kept.
  const effective: ConnectionQuality = quality === 'good' && !isSubscribed ? 'unknown' : quality;

  const session = useMemo<ShareSession>(() => ({
    hash,
    passcode,
    kind: household.kind,
    name: household.name,
    role: household.role,
    homeId: household.homeId,
    analyticsEnabled: !!entity.analyticsEnabled,
    accessoryCount: household.accessories.length,
    roomCount: household.rooms.length,
    quality: effective,
    canUnlock: !!entity.canUpgradeWithPasscode && household.role === 'view',
    unlock,
  }), [hash, passcode, household, entity, effective, unlock]);

  return (
    <ShareSessionProvider value={session}>
      <WebSocketProvider>
        <AuthProvider>
          <Suspense fallback={<AppBootFallback status="Opening shared link…" />}>
            {/* Keyed on the opening: a passcode that upgrades the link changes
                what every control on the page may do, so the dashboard starts
                again on it. Only the dashboard — the providers above hold the
                connection, and one that is unmounted closes it a moment later,
                after its replacement has already decided it was open. */}
            <Dashboard key={epoch} />
          </Suspense>
        </AuthProvider>
      </WebSocketProvider>
    </ShareSessionProvider>
  );
}

function ShareGate({ hash }: { hash: string }) {
  const client = useApolloClient();
  const [stage, setStage] = useState<Stage>({ at: 'loading' });
  const [typed, setTyped] = useState('');
  /** Each load supersedes the one before it; a late answer from an earlier one is dropped. */
  const turn = useRef(0);
  const epoch = useRef(0);

  const readEntity = useCallback(async (passcode: string | null): Promise<SharedEntityData | null> => {
    const result = await client.query<GetPublicEntityResponse>({
      query: GET_PUBLIC_ENTITY, variables: { shareHash: hash, passcode }, fetchPolicy: 'no-cache',
    });
    return result.data?.publicEntity ?? null;
  }, [client, hash]);

  const readAccessories = useCallback(async (passcode: string | null): Promise<PublicEntityAccessoriesData> => {
    const result = await client.query<GetPublicEntityAccessoriesResponse>({
      query: GET_PUBLIC_ENTITY_ACCESSORIES, variables: { shareHash: hash, passcode }, fetchPolicy: 'no-cache',
    });
    const raw = result.data?.publicEntityAccessories;
    if (!raw) throw new Error('The home did not answer');
    return JSON.parse(raw) as PublicEntityAccessoriesData;
  }, [client, hash]);

  /** The three things an open share asks of the server, each carrying the hash and the passcode it was opened with. */
  const transportFor = useCallback((passcode: string | null): ShareTransport => ({
    readAccessories: () => readAccessories(passcode),
    setCharacteristic: async (accessoryId, characteristicType, value) => {
      const result = await client.mutate<PublicEntitySetCharacteristicResponse>({
        mutation: PUBLIC_ENTITY_SET_CHARACTERISTIC,
        variables: { shareHash: hash, accessoryId, characteristicType, value: JSON.stringify(value), passcode },
      });
      return { success: !!result.data?.publicEntitySetCharacteristic?.success };
    },
    setServiceGroup: async (groupId, characteristicType, value) => {
      const result = await client.mutate<PublicEntitySetServiceGroupResponse>({
        mutation: PUBLIC_ENTITY_SET_SERVICE_GROUP,
        variables: { shareHash: hash, groupId, characteristicType, value: JSON.stringify(value), passcode },
      });
      return { success: !!result.data?.publicEntitySetServiceGroup?.success };
    },
    readAutomations: async () => {
      const result = await client.query<{ publicEntityAutomations: HomeKitAutomation[] }>({
        query: GET_PUBLIC_ENTITY_AUTOMATIONS, variables: { shareHash: hash, passcode }, fetchPolicy: 'no-cache',
      });
      return result.data?.publicEntityAutomations ?? [];
    },
    readHcAutomations: async () => {
      const result = await client.query<{ publicEntityHcAutomations: SharedHcAutomationRow[] }>({
        query: GET_PUBLIC_ENTITY_HC_AUTOMATIONS, variables: { shareHash: hash, passcode }, fetchPolicy: 'no-cache',
      });
      return result.data?.publicEntityHcAutomations ?? [];
    },
  }), [client, hash, readAccessories]);

  /** Read what the link grants and open it. Returns the stage reached, without setting it. */
  const opened = useCallback(async (entity: SharedEntityData, passcode: string | null): Promise<Stage> => {
    // A room group, or a group inside a collection: both were retired with
    // the things they named. Gone, whatever an older server would answer.
    if (isRetiredEntityType(entity.entityType)) return { at: 'gone', entity };
    let payload: PublicEntityAccessoriesData;
    try {
      payload = await readAccessories(passcode);
    } catch (error) {
      return { at: 'unanswered', entity, ...failure(error) };
    }
    if (payload.entityMissing) return { at: 'gone', entity };
    // An answer with nothing in it is what a relay that could not be asked
    // looks like from here; a page of nothing would say the home is empty.
    if (!payload.accessories?.length) return { at: 'unanswered', entity };
    const household = openShare(entity, payload, transportFor(passcode));
    // Whatever an earlier opening left behind was read with different access.
    clearPersistedHomeKitCache();
    await client.clearStore();
    epoch.current += 1;
    return { at: 'open', entity, household, passcode, epoch: epoch.current };
  }, [client, readAccessories, transportFor]);

  const load = useCallback(async (passcode: string | null) => {
    const mine = ++turn.current;
    setStage({ at: 'loading' });
    let next: Stage;
    try {
      const entity = await readEntity(passcode);
      if (!entity) next = { at: 'missing', denied: passcode !== null };
      else if (entity.requiresPasscode && passcode === null) next = { at: 'passcode', entity };
      else next = await opened(entity, passcode);
    } catch (error) {
      // A failed request is not evidence about the share (lib/graphql-errors.ts):
      // saying "invalid link" about someone else's link, to a visitor with no
      // way to check, has to be something the server actually said.
      next = isTransportError(error) ? { at: 'unreachable' } : { at: 'missing', denied: passcode !== null };
    }
    if (mine === turn.current) setStage(next);
  }, [readEntity, opened]);

  useEffect(() => { void load(null); }, [load]);

  const unlock = useCallback(async (passcode: string): Promise<UnlockResult> => {
    const mine = ++turn.current;
    try {
      const entity = await readEntity(passcode);
      if (entity?.role !== 'control') return 'refused';
      const next = await opened(entity, passcode);
      if (next.at !== 'open') return 'unreachable';
      if (mine === turn.current) setStage(next);
      return 'granted';
    } catch (error) {
      return isTransportError(error) ? 'unreachable' : 'refused';
    }
  }, [readEntity, opened]);

  // Say something during the long middle of a slow load: Apollo aborts at 15s
  // and retries, so on weak mobile data this can run to most of a minute.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (stage.at !== 'loading') { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, [stage.at]);

  switch (stage.at) {
    case 'loading':
      return <AppBootFallback status={slow ? 'Still loading. Your connection seems slow.' : 'Opening shared link…'} />;

    case 'passcode': {
      const kind = KIND_NAME[stage.entity.entityType] ?? 'Item';
      const submit = (event: FormEvent) => {
        event.preventDefault();
        if (typed.trim()) void load(typed);
      };
      return (
        <Notice>
          <Card>
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                <Lock className="h-6 w-6 text-primary" />
              </div>
              <CardTitle>Protected {kind}</CardTitle>
              <CardDescription>This {kind.toLowerCase()} requires a passcode to access.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="passcode">Passcode</Label>
                  <Input
                    id="passcode" type="password" placeholder="Enter passcode" autoFocus
                    value={typed} onChange={(event) => setTyped(event.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={!typed.trim()}>Continue</Button>
              </form>
            </CardContent>
          </Card>
        </Notice>
      );
    }

    case 'unreachable':
      return (
        <Verdict icon={WifiOff} title="Can't connect" action={<TryAgain onClick={() => { void load(typed.trim() ? typed : null); }} />}>
          This shared page couldn't be loaded. Check your connection and try again. The link itself is fine.
        </Verdict>
      );

    case 'missing':
      return stage.denied ? (
        <Verdict
          icon={AlertCircle} title="Access Denied"
          action={<Button variant="outline" onClick={() => { setTyped(''); void load(null); }}>Try Again</Button>}
        >
          The passcode is incorrect or you do not have access.
        </Verdict>
      ) : (
        // A safety net, not a promise: a share can be outside its access
        // schedule now and inside it later, and an error thrown during a
        // deploy lands here too. Either way the visitor gets a button.
        <Verdict icon={AlertCircle} title="Not Found" action={<TryAgain onClick={() => { void load(null); }} />}>
          This shared link is invalid or the item is no longer being shared.
        </Verdict>
      );

    case 'gone':
      return (
        <Verdict icon={PackageX} title="No Longer Available">
          {isRetiredEntityType(stage.entity.entityType)
            ? 'Ask the owner to share it again.'
            : 'What this link shared has been removed from Apple Home. Ask the owner to share it again.'}
        </Verdict>
      );

    case 'unanswered':
      return (
        <Notice>
          <ErrorWithTrace
            title={`Unable to Load ${KIND_NAME[stage.entity.entityType] ?? 'Item'}`}
            message="The relay may be offline or unavailable."
            errorMessage={stage.message}
            trace={stage.trace}
            actions={<TryAgain onClick={() => { void load(typed.trim() ? typed : null); }} />}
          />
        </Notice>
      );

    case 'open':
      return <OpenShare hash={hash} stage={stage} unlock={unlock} />;
  }
}

export default function SharedEntityPage() {
  const { hash } = useParams<{ hash: string }>();

  // Share mode is decided for the whole document before the app starts
  // (share/mode.ts). Arriving here any other way — a link followed inside the
  // app — means this document was booted as something else, so it is loaded
  // again as the share's.
  const needsBoot = !isShare && !shareUnavailable;
  useEffect(() => {
    if (needsBoot) window.location.reload();
  }, [needsBoot]);

  if (shareUnavailable) {
    return (
      <Verdict icon={AlertCircle} title="Can't open this link here">
        This browser wouldn't give the page storage of its own, which a shared link needs. Try another browser.
      </Verdict>
    );
  }
  if (needsBoot || !hash) return <AppBootFallback status="Opening shared link…" />;
  return <ShareGate hash={hash} />;
}
