import { useContext } from 'react';
import { getApolloContext, useQuery } from '@apollo/client/react';
import { Check, House } from 'lucide-react';
import { toast } from 'sonner';
import { readTile } from '@/lib/apple-home/info';
import { TILES } from '@/lib/graphql/queries';
import { useAppleHome, useTileWriter } from './useAppleHome';

interface Props {
  homeId: string;
  /** What the tile is called: the reading and where it is, as the chart says it. */
  name: string;
  accessoryId: string;
  characteristicType: string;
  unit?: string | null;
  className: string;
  pressedClassName: string;
}

/**
 * "Show in Apple Home" on a reading: makes a tile of it, switched on.
 *
 * A tile is Homecast's own, so this saves one whether or not the home has been
 * added to Apple Home yet; if it has not, the tile simply waits. Pressed again
 * it switches the tile off, and the tile stays for next time.
 *
 * Rendered wherever a reading is shown, including places with no server
 * behind them (a test, a share link), where it draws nothing.
 */
export function ShowInAppleHomeChip(props: Props) {
  const apollo = useContext(getApolloContext());
  if (!apollo.client) return null;
  return <Chip {...props} />;
}

function Chip({ homeId, name, accessoryId, characteristicType, unit, className, pressedClassName }: Props) {
  const { info } = useAppleHome(homeId);
  const offered = info.available && info.canManage;
  const { data, refetch } = useQuery<{ tiles: Array<{ entityId: string; dataJson: string; updatedAt?: string }> }>(TILES, {
    variables: { homeId }, skip: !offered, fetchPolicy: 'cache-and-network', errorPolicy: 'ignore',
  });
  const { writeTile, loading } = useTileWriter(homeId, refetch);
  if (!offered) return null;

  const existing = (data?.tiles ?? [])
    .map((row) => {
      const tile = readTile(row.dataJson, row.entityId);
      return tile && { ...tile, updatedAt: row.updatedAt };
    })
    .find((tile) => tile?.kind === 'reading'
      && tile.accessoryId?.toUpperCase() === accessoryId.toUpperCase()
      && tile.characteristicType === characteristicType);
  const shown = existing?.appleHome === true;

  const flip = async () => {
    const tile = existing
      ? { ...existing, appleHome: !shown }
      : { name, homeId, kind: 'reading' as const, accessoryId, characteristicType, unit: unit ?? undefined, appleHome: true };
    try {
      const problem = await writeTile(tile);
      if (problem) return toast.error(problem);
      if (shown) toast.success('Saved. Removing from Apple Home…');
      else toast.success(info.state === 'not_added' || info.state === 'adding' ? 'Saved. It appears once Apple Home is added.' : 'Saved for Apple Home');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not change it');
    }
  };

  return (
    <button type="button" aria-pressed={shown} disabled={loading} onClick={() => void flip()} className={shown ? pressedClassName : className}>
      {shown ? <Check className="h-3.5 w-3.5" /> : <House className="h-3.5 w-3.5" />}
      {shown ? 'In Apple Home' : 'Show in Apple Home'}
    </button>
  );
}
