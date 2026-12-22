import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation } from '@apollo/client/react';
import { toast } from 'sonner';
import { serverConnection, invalidateCommunityAccessories } from '@/server/connection';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { VIRTUAL_ACCESSORIES } from '@/lib/graphql/queries';
import { SAVE_VIRTUAL_ACCESSORY, DELETE_VIRTUAL_ACCESSORY } from '@/lib/graphql/mutations';
import { invalidateHomeKitCache } from '@/hooks/useHomeKitData';
import { isCreatableVirtualType } from '@/automation/virtual-accessories/catalogue';
import type { VirtualAccessoryDefinition, VirtualOperation } from '@/automation/types/automation';

/**
 * How often to re-read live values while they are on screen.
 *
 * A change somebody makes arrives as a broadcast, so for most homes the poll
 * only catches one that was missed. A timer is different: an automation can
 * start it and it runs out by itself, and neither is broadcast, so a home with
 * a timer still asks as often as it did.
 */
const TIMER_POLL_MS = 10_000;
const FALLBACK_POLL_MS = 60_000;

interface StoredHelperEntity {
  entityId: string;
  dataJson: string;
  updatedAt: string;
}

/**
 * Parse stored rows into definitions.
 *
 * A row whose type the engine can't run is dropped rather than rendered — it
 * would be a tile with a control that does nothing. That can only happen if the
 * helper was created by a newer build, so it's a forwards-compatibility guard.
 */
function parseHelpers(entities: StoredHelperEntity[]): VirtualAccessoryDefinition[] {
  const out: VirtualAccessoryDefinition[] = [];
  for (const e of entities) {
    try {
      const parsed = JSON.parse(e.dataJson) as VirtualAccessoryDefinition;
      if (!parsed?.type || !isCreatableVirtualType(parsed.type)) continue;
      out.push({ ...parsed, id: parsed.id || e.entityId });
    } catch {
      // A row we can't read is not a row we can safely show a control for.
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Everything the dashboard needs to show and operate helper accessories.
 *
 * One hook rather than per-surface wiring: helper accessories now appear in the
 * room grid, in the home-level folder, and from four different create menus. If
 * each owned its own query and mutations they would hold different ideas of the
 * same helper's value, and a change made in one place would leave the others
 * showing the old one until something happened to refetch.
 */
/**
 * A timer's countdown, as the relay reports it.
 *
 * Polled alongside the values rather than read off the accessory, because it
 * changes at the same moments and the accessory list is fetched minutes apart —
 * a tile reading the accessory saw a timer go idle and had nothing to say about
 * when it ran out.
 */
export interface VirtualTimerInfo {
  state: 'idle' | 'active' | 'paused';
  durationMs: number;
  startedAt?: number;
  endsAt?: number;
  remainingMs?: number;
  finishedAt?: number;
}

export function useVirtualAccessories(homeId: string | null, options: { active?: boolean } = {}) {
  const active = options.active ?? true;
  const { isConnected } = useWebSocket();
  const [states, setStates] = useState<Record<string, unknown>>({});
  const [timers, setTimers] = useState<Record<string, VirtualTimerInfo>>({});
  /** Null while unknown; false once we know the engine isn't reachable. */
  const [engineLive, setEngineLive] = useState<boolean | null>(null);

  const { data, refetch } = useQuery<{ virtualAccessories: StoredHelperEntity[] }>(VIRTUAL_ACCESSORIES, {
    variables: { homeId },
    skip: !homeId,
    fetchPolicy: 'cache-first',
    errorPolicy: 'all',
  });

  const [saveMutation] = useMutation(SAVE_VIRTUAL_ACCESSORY);
  const [deleteMutation] = useMutation(DELETE_VIRTUAL_ACCESSORY);

  /**
   * Virtual accessories are published through `accessories.list`, so the tiles
   * on screen come from the HomeKit data cache — not from this query. Refetching
   * here alone updated the definitions and left the cache holding the old list:
   * a new accessory didn't appear, a deleted one didn't go away, and a moved one
   * stayed in its old room until the page was reloaded.
   *
   * Safe to do the moment a mutation resolves: the server acknowledges the
   * relay's `virtual_sync`/`virtual_unload` before returning, so by then the
   * relay is already answering `accessories.list` with the new set.
   *
   * Both caches, because they stack. Dropping only the HomeKit data cache made
   * it re-read `accessories.list` — which in Community mode and Local Mode is
   * answered from `communityCache`, a five-minute map that no virtual accessory
   * write has ever touched. It handed back the identical pre-delete array, so
   * the refetch changed nothing and a reload was the only cure.
   *
   * Deliberately unscoped: Local Mode translates the home id to this device's
   * live HomeKit id before the request reaches that cache, so the id we hold
   * here would match none of its keys. See invalidateCommunityAccessories.
   */
  const refreshAccessories = useCallback(() => {
    invalidateCommunityAccessories();
    invalidateHomeKitCache('accessories', { prefix: true });
  }, []);

  const helpers = useMemo(() => parseHelpers(data?.virtualAccessories ?? []), [data]);

  /** roomId → helpers. The home-level folder is keyed by the empty string. */
  const byRoom = useMemo(() => {
    const map = new Map<string, VirtualAccessoryDefinition[]>();
    for (const h of helpers) {
      const key = h.roomId ?? '';
      const list = map.get(key);
      if (list) list.push(h); else map.set(key, [h]);
    }
    return map;
  }, [helpers]);

  const refreshStates = useCallback(async () => {
    try {
      // homeId is required for ROUTING, not for filtering. Without it the
      // server falls back to resolving the relay from the caller's user id,
      // which finds nothing for a cloud-managed customer — the relay belongs to
      // the operator's service account, not to them. The request then fails and
      // the dashboard concludes the engine is unreachable, disabling every
      // control. Resolving by home is the only lookup that works for everyone.
      const res = await serverConnection.request<{
        states: Record<string, unknown>;
        timers?: Record<string, VirtualTimerInfo>;
      }>('automation.virtual_states', { homeId });
      setStates(res?.states ?? {});
      // Absent on a relay too old to send them — leave what we have rather
      // than blanking a countdown that is still running.
      if (res?.timers) setTimers(res.timers);
      setEngineLive(true);
    } catch (err) {
      // "The transport is not up yet" is not "the engine is gone".
      //
      // This poll fires as soon as a home and its helpers are known, which on a
      // cold launch is before the socket has finished connecting — and the
      // server's affinity redirect can kill the first socket underneath it a
      // moment later. Both surfaced here as an exception, and calling that
      // engine-is-dead disabled every virtual control for a full poll interval
      // after every single launch. Leave the previous verdict alone and wait
      // for the retry the connection change triggers below.
      const code = (err as { code?: string } | null)?.code;
      const message = (err as { message?: string } | null)?.message ?? '';
      if (code === 'DISCONNECTED' || /not connected|not active/i.test(message)) return;

      // Relay offline, or running a build without helper support. Values stay
      // unknown and controls disable themselves — better than showing a stale
      // value beside a control that would act on it.
      setEngineLive(false);
    }
  }, [homeId]);

  const pollMs = helpers.some((h) => h.type === 'timer') ? TIMER_POLL_MS : FALLBACK_POLL_MS;

  // Only while something is actually showing them: not on another page, and not
  // in a tab or window nobody can see. Coming back asks at once.
  useEffect(() => {
    if (!active || !homeId || helpers.length === 0) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => { clearInterval(timer); timer = undefined; };
    const update = () => {
      stop();
      if (document.hidden) return;
      void refreshStates();
      timer = setInterval(() => { void refreshStates(); }, pollMs);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', update);
    };
    // `isConnected` is a trigger, not a gate: it re-polls the moment the socket
    // becomes usable, instead of leaving the values blank for the rest of the
    // interval. Deliberately not a precondition — community mode and Local Mode
    // serve this request without a cloud socket at all.
  }, [active, homeId, helpers.length, pollMs, refreshStates, isConnected]);

  // Somebody changed one: the broadcast every other accessory's changes come by.
  useEffect(() => {
    if (!active || !homeId || helpers.length === 0) return;
    // Ids are UUIDs, and the relay and the cloud do not agree on their case.
    const byId = new Map(helpers.map((h) => [h.id.toLowerCase(), h]));
    return serverConnection.subscribeToBroadcasts((message) => {
      if (message.type !== 'characteristic_update') return;
      const helper = byId.get(String(message.accessoryId).toLowerCase());
      if (!helper) return;
      // A timer's value is only its state. When it ends has to be asked for.
      if (helper.type === 'timer') {
        if (!document.hidden) void refreshStates();
        return;
      }
      setStates((s) => ({ ...s, [helper.id]: message.value }));
    });
  }, [active, homeId, helpers, refreshStates]);

  const operate = useCallback(async (
    accessoryId: string,
    operation: VirtualOperation,
    opts: { value?: unknown } = {},
  ) => {
    try {
      const res = await serverConnection.request<{ accessoryId: string; state: unknown }>(
        'automation.virtual_operate', { homeId, accessoryId, operation, ...opts },
      );
      setStates(s => ({ ...s, [accessoryId]: res?.state }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not change that virtual accessory');
      void refreshStates();
    }
  }, [homeId, refreshStates]);

  const save = useCallback(async (helper: VirtualAccessoryDefinition) => {
    if (!homeId) return;
    try {
      await saveMutation({
        variables: {
          homeId,
          accessoryId: helper.id || null,
          // id is stripped on create: the store mints it, and writing an empty
          // one into the blob would leave the definition disagreeing with its row.
          data: JSON.stringify(helper.id ? helper : { ...helper, id: undefined }),
        },
      });
      await refetch();
      refreshAccessories();
      void refreshStates();
      toast.success(helper.id ? 'Virtual accessory saved' : 'Virtual accessory created');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the virtual accessory');
      throw e;
    }
  }, [homeId, saveMutation, refetch, refreshStates, refreshAccessories]);

  const remove = useCallback(async (accessoryId: string) => {
    try {
      await deleteMutation({ variables: { accessoryId } });
      await refetch();
      refreshAccessories();
      toast.success('Virtual accessory deleted');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the virtual accessory');
    }
  }, [deleteMutation, refetch, refreshAccessories]);

  return {
    helpers,
    byRoom,
    states,
    timers,
    live: engineLive === true,
    engineUnreachable: engineLive === false,
    refetch,
    refreshStates,
    operate,
    save,
    remove,
  };
}
