import { localIdentity } from '@/server/local-identity';
import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AppleHomeChooser, appleHomeKindLabel } from '@/components/apple-home/AppleHomeChooser';
import { AppleHomeConnectDialog } from '@/components/apple-home/AppleHomeConnectDialog';
import {
  canAnnounceFromThisDevice, useAppleHome, useAppleHomeAnnouncer, useAppleHomeThings,
} from '@/components/apple-home/useAppleHome';
import { eventLabel, stateLabel, stateTone } from '@/lib/apple-home/info';
import type { HomeKitHome } from '@/lib/graphql/types';
import { SettingsGroup, SettingsNotice, SettingsRow } from '../kit';

interface Props {
  home: HomeKitHome;
}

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
 * A home's Apple Home connection, and what it shows.
 *
 * Renders nothing where Apple Home is not offered for the home, so the whole
 * group, heading included, is absent on an older server or with the feature
 * off. The three ideas stay separate on the page as they do underneath: the
 * connection (a state, and adding or removing it), and beneath it the things
 * switched on to show, which are Homecast's own and are only listed here.
 */
export function HomeAppleHomeSection({ home }: Props) {
  const { info, begin, remove } = useAppleHome(home.id);
  const things = useAppleHomeThings(home.id, { skip: !info.available });
  const { announce } = useAppleHomeAnnouncer(info);
  const [connecting, setConnecting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);

  if (!info.available) return null;

  const added = info.state !== 'not_added' && info.state !== 'adding';
  const tone = stateTone(info.state);
  const shownTiles = things.tiles.filter((tile) => tile.appleHome);
  const shownAccessories = things.accessories.filter((accessory) => accessory.appleHome);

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
  if (info.state === 'connected') detail = `Through your home hub${info.since ? ` · since ${when(info.since)}` : ''}`;
  else if (info.state === 'disconnected') detail = info.since ? `Since ${when(info.since)}` : '';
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

  return (
    <div data-home-section="apple-home" className="space-y-3">
      <SettingsGroup
        title="Apple Home"
        description="Show Homecast’s own tiles and virtual accessories in the Apple Home app, beside your real accessories. It needs a home hub: an Apple TV or HomePod. Adding it is done once, from your iPhone at home."
        action={added && info.canManage ? (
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
        ) : undefined}
      >
        <SettingsRow
          testId="apple-home-state"
          leading={<span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${DOT[tone]}`} />}
          title={stateLabel(info.state)}
          description={detail}
          control={action}
        />
      </SettingsGroup>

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
          {shownTiles.length === 0 && shownAccessories.length === 0 && (
            <SettingsRow title={<span className="font-normal text-muted-foreground">Nothing yet</span>} />
          )}
          {shownTiles.map((tile) => (
            <SettingsRow key={tile.id} title={tile.name} description="Tile" />
          ))}
          {shownAccessories.map((accessory) => (
            <SettingsRow key={accessory.id} title={accessory.name} description={appleHomeKindLabel(accessory)} />
          ))}
        </SettingsGroup>
      )}

      {added && info.events.length > 0 && (
        <SettingsGroup title="Recently">
          {info.events.slice(0, 4).map((event, index) => {
            const label = eventLabel(event);
            if (!label) return null;
            return <SettingsRow key={`${event.at}-${index}`} title={<span className="font-normal">{label}</span>} description={when(event.at)} />;
          })}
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
