import { localIdentity } from '@/server/local-identity';
import { useState, type ComponentType, type ReactNode } from 'react';
import {
  ChevronDown, ChevronRight, Gauge, LayoutGrid, List, ListChecks, MessageSquare, MoreHorizontal, Radar, SlidersHorizontal, Timer,
  ToggleLeft,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AppleHomeChooser } from '@/components/apple-home/AppleHomeChooser';
import { characteristicLabel } from '@/components/automation-editor/entity-labels';
import { AppleHomeConnectDialog } from '@/components/apple-home/AppleHomeConnectDialog';
import {
  canAnnounceFromThisDevice, useAppleHome, useAppleHomeAnnouncer, useAppleHomeThings,
} from '@/components/apple-home/useAppleHome';
import { useAccessories } from '@/hooks/useHomeKitData';
import { eventLabel, stateLabel, stateTone } from '@/lib/apple-home/info';
import { shownAccessoryRow, shownTileRow, type ShownRow } from '@/lib/apple-home/shown';
import type { HomeKitHome } from '@/lib/graphql/types';
import { SettingsGroup, SettingsNotice, SettingsPageHeader, SettingsRow } from '../kit';

interface Props {
  home: HomeKitHome;
  /** The way back to the home, for the page's header. */
  breadcrumb?: ReactNode;
}

const KIND_ICON: Record<ShownRow['kind'], ComponentType<{ className?: string }>> = {
  reading: Gauge,
  readings: LayoutGrid,
  list: List,
  timer: Timer,
  message: MessageSquare,
  switch: ToggleLeft,
  sensor: Radar,
  mode: ListChecks,
  number: SlidersHorizontal,
};

const DOT: Record<'good' | 'attention' | 'quiet', string> = {
  good: 'bg-emerald-500',
  attention: 'bg-amber-500',
  quiet: 'bg-muted-foreground/50',
};

function when(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date().toDateString() === date.toDateString();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return today ? time : `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * A home's Apple Home page: what Apple Home shows, and the connection to it.
 *
 * The page is the list. It used to open on a card that said "Connected", then
 * the list, then a log of every connect and disconnect as rows of their own —
 * which was half the page, and matters only when something is wrong. So:
 *
 *  - While it is connected, that is one word beside the title.
 *  - While there is something to do (add it, carry on, reconnect), the state
 *    is a row with the button on it, as before.
 *  - The log is behind one row, "Connection history", which says the latest
 *    thing and opens the rest.
 *
 * Renders nothing where Apple Home is not offered for the home; the home's
 * menu does not list the page in that case either (`useHomePages`).
 */
export function HomeAppleHomeSection({ home, breadcrumb }: Props) {
  const { info, begin, remove } = useAppleHome(home.id);
  const things = useAppleHomeThings(home.id, { skip: !info.available });
  const { announce } = useAppleHomeAnnouncer(info);
  const [connecting, setConnecting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const shownTiles = things.tiles.filter((tile) => tile.appleHome);
  const shownAccessories = things.accessories.filter((accessory) => accessory.appleHome);
  // A reading tile is named from the accessory it reads, so the home's
  // accessories are asked for — from the dashboard's own cache — only when
  // there is such a tile to name.
  const { data: accessories } = useAccessories(home.id, {
    skip: !shownTiles.some((tile) => tile.kind === 'reading' && tile.accessoryId),
  });

  if (!info.available) return null;

  const added = info.state !== 'not_added' && info.state !== 'adding';
  const connected = info.state === 'connected';
  const tone = stateTone(info.state);
  const rows: { id: string; row: ShownRow }[] = [
    ...shownTiles.map((tile) => ({ id: tile.id, row: shownTileRow(tile, accessories ?? [], characteristicLabel) })),
    ...shownAccessories.flatMap((accessory) => {
      const row = shownAccessoryRow(accessory);
      return row ? [{ id: accessory.id, row }] : [];
    }),
  ];
  const events = info.events.flatMap((event) => {
    const label = eventLabel(event);
    return label ? [{ label, at: event.at }] : [];
  });
  const latest = events[0];
  const HistoryChevron = historyOpen ? ChevronDown : ChevronRight;

  const reconnect = async () => {
    setReconnecting(true);
    const whyNot = await announce();
    setReconnecting(false);
    if (whyNot) toast.error(whyNot);
    else toast.success('Told your home hub where to look');
  };

  const doRemove = async () => {
    setConfirmingRemove(false);
    const whyNot = await remove();
    if (whyNot) toast.error(whyNot);
  };

  let detail = '';
  if (info.state === 'disconnected') detail = info.since ? `Since ${when(info.since)}` : '';
  else if (info.state === 'waiting_for_hub') detail = 'Open Homecast at home';
  else if (info.state === 'not_added') detail = 'Tiles, switches and sensors in the Home app';

  let action = null;
  if (info.state === 'not_added' && info.canManage) {
    action = <Button size="sm" onClick={() => setConnecting(true)}>Add to Apple Home</Button>;
  } else if (info.state === 'adding' && info.canManage) {
    action = <Button size="sm" onClick={() => setConnecting(true)}>Continue</Button>;
  } else if ((info.state === 'disconnected' || info.state === 'waiting_for_hub') && info.hosted === 'front_door') {
    action = (
      <Button size="sm" variant="outline" disabled={reconnecting || !canAnnounceFromThisDevice()} onClick={() => void reconnect()}>
        {reconnecting ? 'Reconnecting…' : 'Reconnect'}
      </Button>
    );
  }

  const menu = added && info.canManage ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="More for Apple Home">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem className="text-red-500 focus:text-red-500" onSelect={() => setConfirmingRemove(true)}>
          Remove from Apple Home
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  return (
    <div data-home-section="apple-home" className="space-y-6">
      <SettingsPageHeader
        title="Apple Home"
        breadcrumb={breadcrumb}
        description="Show Homecast’s own tiles and virtual accessories in the Apple Home app, beside your real accessories. It needs a home hub: an Apple TV or HomePod. Adding it is done once, from your iPhone at home."
        actions={(connected || menu) ? (
          <>
            {/* Connected is the usual state and there is nothing to do about
                it, so it is a word here and not a card of its own. */}
            {connected && (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="apple-home-state">
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[tone]}`} />
                {stateLabel(info.state)}
              </span>
            )}
            {menu}
          </>
        ) : undefined}
      />

      {/* Any other state has something to say or to do, and says it in a row. */}
      {!connected && (
        <SettingsGroup>
          <SettingsRow
            testId="apple-home-state"
            leading={<span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${DOT[tone]}`} />}
            title={stateLabel(info.state)}
            description={detail}
            control={action}
          />
        </SettingsGroup>
      )}

      {info.state === 'disconnected' && (
        <SettingsNotice tone="amber">
          Your tiles say No Response in Apple Home. It usually comes back by itself. If it doesn’t, open Homecast at home.
        </SettingsNotice>
      )}

      {added && (
        <SettingsGroup
          title="Shown in Apple Home"
          action={<button type="button" className="font-medium text-primary hover:underline" onClick={() => setChoosing(true)}>Choose</button>}
        >
          {rows.length === 0 && (
            <SettingsRow title={<span className="font-normal text-muted-foreground">Nothing yet</span>} />
          )}
          {rows.map(({ id, row }) => {
            const Icon = KIND_ICON[row.kind];
            return (
              <SettingsRow
                key={id}
                testId="apple-home-shown"
                leading={<Icon className="h-[1.125rem] w-[1.125rem] text-muted-foreground" aria-hidden="true" />}
                title={row.title}
                description={row.detail}
              />
            );
          })}
        </SettingsGroup>
      )}

      {added && latest && (
        <SettingsGroup>
          <SettingsRow
            testId="apple-home-history"
            title="Connection history"
            description={connected ? 'Through your home hub' : undefined}
            onClick={() => setHistoryOpen(open => !open)}
            control={(
              <>
                <span className="text-xs text-muted-foreground" data-testid="apple-home-latest">
                  {latest.label} · {when(latest.at)}
                </span>
                <HistoryChevron className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </>
            )}
          />
          {historyOpen && events.map((event, index) => (
            <SettingsRow
              key={`${event.at}-${index}`}
              indent
              testId="apple-home-event"
              title={<span className="font-normal">{event.label}</span>}
              control={<span className="text-xs text-muted-foreground">{when(event.at)}</span>}
            />
          ))}
        </SettingsGroup>
      )}

      <AppleHomeConnectDialog
        open={connecting}
        onOpenChange={setConnecting}
        info={info}
        begin={begin}
        // Apple's sheet opens on this home, by the id this device knows it
        // by. A device that has not matched the home yet passes Homecast's
        // id, which Apple does not know, and the sheet then asks which home.
        homeKitHomeId={localIdentity.toLive(home.id)}
        onChoose={() => setChoosing(true)}
      />
      <AppleHomeChooser
        open={choosing}
        onOpenChange={setChoosing}
        tiles={things.tiles}
        accessories={things.accessories}
        canManage={info.canManage}
        onTile={(tile, shown) => void things.setTileShown(tile, shown)}
        onAccessory={(accessory, shown) => void things.setAccessoryShown(accessory, shown)}
      />
      <AlertDialog open={confirmingRemove} onOpenChange={setConfirmingRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove from Apple Home?</AlertDialogTitle>
            <AlertDialogDescription>
              Homecast’s tiles and accessories leave Apple Home, and Apple Home automations that use them stop working.
              Nothing in Homecast is deleted. Remove Homecast in the Apple Home app as well.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void doRemove()}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
