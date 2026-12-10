/**
 * Settings → Notifications: what Homecast may send to the device this screen
 * is open on.
 *
 * One page, top to bottom in the order the server decides a delivery: this
 * device at all (one switch, named in full), then the home, then the
 * automation. Muting writes a NotificationMute row keyed by this device's
 * fingerprint; the server drops the device from the fan-out. There are no
 * account-wide preferences — other devices configure themselves.
 *
 * The two things that are not settings are out of the way: sending a test is a
 * link beside the page's title, and what was actually sent is behind one row,
 * "Recent", which says the latest and opens the rest.
 *
 * A home's automations are read only when its row is opened: the list once
 * ran an automations query for every home on open.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Bell, BellOff, Loader2, ChevronDown, ChevronRight, Apple, AppWindow, Laptop, Smartphone, Tablet,
} from 'lucide-react';
import { isCommunity } from '@/lib/config';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useApolloClient, useQuery, useMutation } from '@apollo/client/react';
import { GET_NOTIFICATION_HISTORY, HC_AUTOMATIONS } from '@/lib/graphql/queries';
import { SEND_TEST_NOTIFICATION, CLEAR_NOTIFICATION_HISTORY } from '@/lib/graphql/mutations';
import type {
  GetNotificationHistoryResponse,
  HomeKitHome,
  NotificationLogInfo,
  SendTestNotificationResponse,
} from '@/lib/graphql/types';
import { useNotificationMutes, type NotificationMutesState } from '@/hooks/useNotificationMutes';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import {
  deliveryBadges, formatNotificationTime, homeNotificationSummary, notifyAutomations,
  type DeliveryBadge, type DeliveryTone,
} from '@/lib/notification-settings';
import {
  SettingsCard, SettingsGroup, SettingsNotice, SettingsPageHeader, SettingsRow, SettingsSwitchRow, useSettingsLayout,
} from './kit';

type NotificationHome = Pick<HomeKitHome, 'id' | 'name' | 'role'>;

/** The square an icon sits in at the head of a row. */
function IconTile({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
      {children}
    </span>
  );
}

export function NotificationsSection({ homes = [] }: { homes?: NotificationHome[] }) {
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const { phone } = useSettingsLayout();

  const mutes = useNotificationMutes();
  const { platform, fingerprint, deviceMuted, isSaving: isSavingMute, setMute } = mutes;

  const [sendTestMutation] = useMutation<SendTestNotificationResponse>(SEND_TEST_NOTIFICATION);

  const handleTestNotification = useCallback(async () => {
    setIsSendingTest(true);
    try {
      const { data } = await sendTestMutation({
        variables: { deviceFingerprint: fingerprint },
      });
      setHistoryRefresh((n) => n + 1);
      if (data?.sendTestNotification) {
        toast.success('Test notification sent to this device');
      } else {
        toast.error('Not delivered — this device may not be registered for push yet');
      }
    } catch {
      toast.error('Failed to send test notification');
    } finally {
      setIsSendingTest(false);
    }
  }, [sendTestMutation, fingerprint]);

  if (isCommunity) {
    return (
      <div className="text-sm text-muted-foreground p-4">
        Push notifications are available in Homecast Cloud.
      </div>
    );
  }

  const w = window as unknown as {
    isHomecastMacApp?: boolean;
    isHomecastIOSApp?: boolean;
    isHomecastAndroidApp?: boolean;
    isHomecastTauriApp?: boolean;
    isHomecastDesktopApp?: boolean;
    homecastDeviceModel?: string;
  };
  // Tauri desktop shells (Windows/Linux/macOS) are native apps with no push path
  // of their own — they belong in the "not available here" branch, not the
  // "install the app" one.
  const isNativeApp = !!w.isHomecastMacApp || !!w.isHomecastIOSApp || !!w.isHomecastAndroidApp
    || !!w.isHomecastTauriApp || !!w.isHomecastDesktopApp;
  const isIpad = !!w.homecastDeviceModel?.startsWith('iPad') || /iPad/.test(navigator.userAgent);
  const deviceLabel = platform === 'android' ? 'phone'
    : platform === 'ios' ? (isIpad ? 'iPad' : 'iPhone')
    : 'Mac';
  const DeviceIcon = platform === 'android' ? Smartphone
    : platform === 'ios' ? (isIpad ? Tablet : Smartphone)
    : Laptop;

  const installLinks = (
    <>
      <Button size="sm" variant="outline" asChild>
        <a href="https://apps.apple.com/us/app/homecast-app/id6759559232" target="_blank" rel="noreferrer">
          <Apple className="h-3.5 w-3.5 mr-1.5" />
          Mac and iOS
        </a>
      </Button>
      <Button size="sm" variant="outline" asChild>
        <a href="https://play.google.com/store/apps/details?id=cloud.homecast.app" target="_blank" rel="noreferrer">
          <AppWindow className="h-3.5 w-3.5 mr-1.5" />
          Android
        </a>
      </Button>
    </>
  );

  return (
    <div className="space-y-6" data-testid="notifications-settings">
      <SettingsPageHeader
        title={SETTINGS_PAGE_META.notifications.label}
        description={SETTINGS_PAGE_META.notifications.description}
        // A test is the once-in-a-while thing here, so it is a link beside the
        // title rather than a row of its own under the switch. A phone's page
        // has no title to sit beside (the bar carries it), so there it is the
        // last row, in the accent colour, where iOS puts an action.
        actions={fingerprint && !phone ? (
          <button
            type="button"
            onClick={handleTestNotification}
            disabled={isSendingTest}
            title="Always delivered, even while notifications are off."
            data-testid="notifications-send-test"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline disabled:opacity-60"
          >
            {isSendingTest && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {isSendingTest ? 'Sending…' : 'Send a test'}
          </button>
        ) : undefined}
      />

      {/* A regular browser: push has nowhere to land, so the page says where it does. */}
      {!isNativeApp && !fingerprint && (
        <SettingsGroup title="This browser" id="this-device">
          <SettingsRow
            leading={<IconTile><Bell className="h-4 w-4" /></IconTile>}
            title="Get push notifications"
            description="Needs the Homecast app"
            info="Push isn't supported in the browser. Install the Homecast app on your Mac, iPhone or Android phone to receive it."
            control={phone ? undefined : installLinks}
          >
            {phone && <div className="mt-2.5 flex flex-wrap gap-2">{installLinks}</div>}
          </SettingsRow>
        </SettingsGroup>
      )}

      {/* A native app without a push path: an iOS build older than the push
          release, or a Tauri desktop shell which has none at all. */}
      {isNativeApp && !fingerprint && (
        <SettingsGroup title={w.isHomecastIOSApp ? `This ${isIpad ? 'iPad' : 'iPhone'}` : 'This app'} id="this-device">
          <SettingsRow
            leading={<IconTile><BellOff className="h-4 w-4" /></IconTile>}
            title={w.isHomecastIOSApp
              ? `Update the Homecast app to receive push notifications on this ${isIpad ? 'iPad' : 'iPhone'}.`
              : 'Push isn’t available here. Notifications go to your other Homecast apps.'}
          />
        </SettingsGroup>
      )}

      {/* One switch, said in full: "Notifications on this Mac". It had a group
          heading naming the device and a row under it for the test; the row
          names the device now and the test is beside the page's title. */}
      {fingerprint && (
        <SettingsGroup id="this-device">
          <SettingsSwitchRow
            leading={<IconTile><DeviceIcon className="h-4 w-4" /></IconTile>}
            title={`Notifications on this ${deviceLabel}`}
            info="Push from automations that have a Notify action."
            checked={!deviceMuted}
            onChange={(on) => { void setMute('device', null, !on); }}
            disabled={isSavingMute}
            testId="notifications-device-switch"
          />
        </SettingsGroup>
      )}

      {/* Without a fingerprint there is no device to mute for, so there is
          nothing these switches could write. */}
      {fingerprint && homes.length > 0 && (
        <div className="space-y-2">
          <SettingsGroup
            title="Homes"
            id="homes"
            description={`Turning one off silences it on this ${deviceLabel}. The automation keeps running.`}
          >
            {homes.map(home => (
              <HomeNotificationRows
                key={home.id}
                home={home}
                mutes={mutes}
                deviceLabel={deviceLabel}
                startOpen={homes.length === 1}
              />
            ))}
          </SettingsGroup>
          {/* Every switch above is inert while the device itself is off — say
              so, rather than leave a card of greyed switches unexplained. */}
          {deviceMuted && (
            <SettingsNotice icon={<BellOff className="h-3.5 w-3.5" />}>
              Notifications are off for this {deviceLabel}, so nothing above is delivered. Turn them back on at the top
              of this page.
            </SettingsNotice>
          )}
        </div>
      )}

      <NotificationHistory refreshTrigger={historyRefresh} />

      {fingerprint && phone && (
        <SettingsCard>
          <button
            type="button"
            onClick={handleTestNotification}
            disabled={isSendingTest}
            data-testid="notifications-send-test"
            className="flex min-h-[3.125rem] w-full items-center gap-2 px-4 py-2 text-left text-[0.9375rem] text-primary transition-colors active:bg-muted/60 disabled:opacity-60"
          >
            {isSendingTest && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isSendingTest ? 'Sending…' : 'Send a test'}
          </button>
        </SettingsCard>
      )}
    </div>
  );
}

/**
 * One home's switch, and under it a switch for each of its automations that
 * can notify.
 *
 * A component per home because each reads that home's automations — and reads
 * them only once the row is opened. Closed, it asks the cache and nothing
 * else, so a home whose automations are already loaded (the Automations dialog
 * was open, or the row was opened earlier) still says how many can notify.
 */
function HomeNotificationRows({ home, mutes, deviceLabel, startOpen }: {
  home: NotificationHome;
  mutes: NotificationMutesState;
  deviceLabel: string;
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const { deviceMuted, isSaving, setMute, isMuted } = mutes;

  type Stored = { hcAutomations?: { entityId: string; dataJson: string }[] };
  const { data, loading, error } = useQuery<Stored>(HC_AUTOMATIONS, {
    variables: { homeId: home.id },
    skip: !open,
    fetchPolicy: 'cache-first',
    errorPolicy: 'all',
  });
  // Closed, the row asks the cache and never the network. (Swapping the
  // query's fetch policy on open would be one hook instead of two reads, but
  // Apollo does not start a fetch when only the policy changes.)
  const client = useApolloClient();
  const cached = useMemo(() => {
    if (open) return undefined;
    try {
      return client.readQuery<Stored>({ query: HC_AUTOMATIONS, variables: { homeId: home.id } })?.hcAutomations;
    } catch {
      return undefined;
    }
  }, [client, home.id, open]);

  const entities = data?.hcAutomations ?? cached;
  const known = !!entities;
  const automations = useMemo(() => notifyAutomations(entities), [entities]);
  const homeMuted = isMuted('home', home.id);
  const silenced = automations.filter(a => isMuted('automation', a.id)).length;
  const summary = homeMuted
    ? `Silenced on this ${deviceLabel}.`
    : homeNotificationSummary(known ? automations.length : null, silenced);
  // Nothing to open once a home is known to have no automations that notify;
  // the line under its name already says so.
  const expandable = !known || automations.length > 0;
  const shared = !!home.role && home.role !== 'owner';
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <>
      <SettingsSwitchRow
        testId="notifications-home-row"
        leading={expandable ? (
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} automations in ${home.name}`}
            className="-m-2 flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Chevron className="h-4 w-4" />
          </button>
        ) : <span className="w-5" aria-hidden="true" />}
        title={(
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="min-w-0 break-words">{home.name}</span>
            {shared && <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">Shared</Badge>}
          </span>
        )}
        description={summary ?? undefined}
        checked={!homeMuted}
        onChange={(on) => { void setMute('home', home.id, !on); }}
        disabled={isSaving || deviceMuted}
        ariaLabel={`Notifications from ${home.name}`}
      />
      {open && expandable && !known && (
        <SettingsRow
          indent
          description={loading
            ? <span className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading automations…</span>
            : error ? 'Couldn’t load this home’s automations. Close and open it to try again.' : null}
        />
      )}
      {open && automations.map(automation => (
        <SettingsSwitchRow
          key={automation.id}
          indent
          testId="notifications-automation-row"
          title={<span className="break-words">{automation.name}</span>}
          ariaLabel={`Notifications from ${automation.name}`}
          checked={!isMuted('automation', automation.id)}
          onChange={(on) => { void setMute('automation', automation.id, !on); }}
          disabled={isSaving || deviceMuted || homeMuted}
        />
      ))}
    </>
  );
}

const TONE_CLASS: Record<DeliveryTone, string> = {
  sent: 'border-transparent bg-green-500/15 text-green-700 dark:text-green-400',
  limited: 'border-transparent bg-amber-500/15 text-amber-700 dark:text-amber-400',
  failed: 'border-transparent bg-destructive/15 text-destructive dark:text-red-400',
  none: 'border-transparent bg-muted text-muted-foreground',
};

function DeliveryBadges({ badges }: { badges: DeliveryBadge[] }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {badges.map(badge => (
        <Badge key={badge.key} variant="outline" className={cn('px-1.5 py-0 text-[10px] font-medium', TONE_CLASS[badge.tone])}>
          {badge.label}
        </Badge>
      ))}
    </span>
  );
}

function NotificationHistory({ refreshTrigger }: { refreshTrigger: number }) {
  const [limit, setLimit] = useState(10);
  const { phone } = useSettingsLayout();
  const { data, previousData, loading, refetch } = useQuery<GetNotificationHistoryResponse>(GET_NOTIFICATION_HISTORY, {
    variables: { limit },
    fetchPolicy: 'cache-and-network',
  });
  const [clearHistory] = useMutation(CLEAR_NOTIFICATION_HISTORY);

  // Refetch when triggered (e.g., after sending a test notification)
  useEffect(() => {
    if (refreshTrigger > 0) {
      const timer = setTimeout(() => refetch(), 500);
      return () => clearTimeout(timer);
    }
  }, [refreshTrigger, refetch]);

  // "Load more" asks again with a longer limit, and for that moment there is
  // no answer for the new variables. What was showing stays until it arrives,
  // rather than the open list vanishing and coming back.
  const logs = (data ?? previousData)?.notificationHistory ?? [];
  // Closed by default: what was sent matters when something did not arrive,
  // and until then it was the longest thing on the page.
  const [open, setOpen] = useState(false);
  const latest = logs[0];
  const Chevron = open ? ChevronDown : ChevronRight;

  const handleClear = async () => {
    await clearHistory();
    setOpen(false);
    refetch();
  };

  return (
    <SettingsGroup id="recent">
      <SettingsRow
        testId="notifications-recent-row"
        title="Recent"
        onClick={logs.length > 0 ? () => setOpen(o => !o) : undefined}
        control={(
          <>
            <span className={cn('truncate text-xs text-muted-foreground', phone ? 'max-w-[11rem]' : 'max-w-[22rem]')} data-testid="notifications-recent-latest">
              {latest
                ? `${latest.title || latest.message} · ${formatNotificationTime(latest.createdAt)}`
                : loading ? 'Loading…' : 'None yet'}
            </span>
            {logs.length > 0 && <Chevron className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          </>
        )}
      />
      {open && logs.length > 0 && (phone ? (
        logs.map(log => <NotificationLogRow key={log.id} log={log} />)
      ) : (
        <table className="w-full table-fixed text-left text-xs" data-testid="notification-history-table">
          <thead>
            <tr className="border-b bg-muted/40 text-muted-foreground">
              <th scope="col" className="w-36 px-4 py-2 font-medium">When</th>
              <th scope="col" className="px-4 py-2 font-medium">Notification</th>
              <th scope="col" className="w-44 px-4 py-2 font-medium">Delivery</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {logs.map(log => (
              <tr key={log.id} data-testid="notification-log">
                <td className="px-4 py-2.5 align-top text-muted-foreground">{formatNotificationTime(log.createdAt)}</td>
                <td className="truncate px-4 py-2.5 align-top" title={logFullText(log)}><LogText log={log} /></td>
                <td className="px-4 py-2.5 align-top"><DeliveryBadges badges={deliveryBadges(log)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {open && logs.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-4 py-2 text-xs text-muted-foreground">
          <span>Sent to any of your devices.</span>
          <span className="flex items-center gap-4">
            {logs.length >= limit && (
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => setLimit((l) => l + 20)}>
                Load more
              </button>
            )}
            <button type="button" className="font-medium text-primary hover:underline" onClick={handleClear}>Clear</button>
          </span>
        </div>
      )}
    </SettingsGroup>
  );
}

/**
 * A notification's title and message — or one of them, when there is only
 * one, or when the message just repeats the title ("Kitchen Lights On ·
 * Kitchen Lights On" is what an automation that names itself sends).
 */
function LogText({ log }: { log: NotificationLogInfo }) {
  const message = log.message && log.message !== log.title ? log.message : null;
  if (!log.title) return <span className="font-medium">{log.message}</span>;
  return (
    <>
      <span className="font-medium">{log.title}</span>
      {message && <span className="text-muted-foreground"> · {message}</span>}
    </>
  );
}

/** The whole text, for the tooltip of a row that cuts it to one line. */
function logFullText(log: NotificationLogInfo): string {
  return [log.title, log.message && log.message !== log.title ? log.message : null].filter(Boolean).join(' · ');
}

/** One notification as a stacked row, where a three-column table has no room. */
function NotificationLogRow({ log }: { log: NotificationLogInfo }) {
  return (
    <div className="space-y-1 px-4 py-2.5 text-xs" data-testid="notification-log">
      {/* One line: wrapped, every row was two (Rob, 2026-12-04). The rest is
          in the tooltip. */}
      <p className="truncate" title={logFullText(log)}><LogText log={log} /></p>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <DeliveryBadges badges={deliveryBadges(log)} />
        <span className="text-muted-foreground">{formatNotificationTime(log.createdAt)}</span>
      </div>
    </div>
  );
}
