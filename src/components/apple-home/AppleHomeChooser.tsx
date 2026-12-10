import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { appleHomeKind } from '@/lib/apple-home/things';
import { partsOf } from '@/lib/apple-home/tiles';
import type { TileDefinition } from '@/lib/apple-home/types';
import { InfoButton } from '@/components/settings/kit';

/** What Apple Home shows a virtual accessory as, in a word. */
export function appleHomeKindLabel(accessory: VirtualAccessoryDefinition): string {
  switch (appleHomeKind(accessory)) {
    case 'switch': return 'Switch';
    case 'sensor': return 'Sensor';
    case 'mode': return 'Mode';
    case 'number': return 'Slider';
    default: return '';
  }
}

/** How much is on a tile, in a few words. */
function shows(tile: TileDefinition): string {
  const count = partsOf(tile).length;
  return count === 1 ? 'Shows 1 thing' : `Shows ${count} things`;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tiles: TileDefinition[];
  accessories: VirtualAccessoryDefinition[];
  /** Whether this person may change what is shown. */
  canManage: boolean;
  onTile: (tile: TileDefinition, shown: boolean) => void;
  onAccessory: (accessory: VirtualAccessoryDefinition, shown: boolean) => void;
}

function Row({ name, what, checked, disabled, onChange }: {
  name: string; what: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{name}</div>
        {what && <div className="text-xs text-muted-foreground">{what}</div>}
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={`Show ${name} in Apple Home`} />
    </div>
  );
}

/**
 * Every tile and virtual accessory in the home, each with its switch.
 *
 * The switch is the thing's own: it works before the home has been added to
 * Apple Home (the thing then waits) and after. Nothing here adds or removes
 * the connection.
 */
export function AppleHomeChooser({ open, onOpenChange, tiles, accessories, canManage, onTile, onAccessory }: Props) {
  const nothing = tiles.length === 0 && accessories.length === 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-4" data-testid="apple-home-chooser">
        <div className="flex items-center gap-1.5">
          <DialogTitle>Show in Apple Home</DialogTitle>
          <InfoButton label="About showing things in Apple Home">
            Tiles and virtual accessories are made in Homecast. Switch one on here and it also appears in the Apple Home
            app, for everyone in your Apple Home. Apple Home has no accessory for text, dates, timers or counts, so those
            are not listed.
          </InfoButton>
        </div>
        <DialogDescription className="sr-only">Choose which tiles and virtual accessories appear in Apple Home.</DialogDescription>

        {nothing && (
          <p className="rounded-xl border bg-card px-4 py-6 text-center text-sm text-muted-foreground">Nothing to show yet</p>
        )}

        {tiles.length > 0 && (
          <section className="space-y-2">
            <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tiles</h3>
            <div className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
              {tiles.map((tile) => (
                <Row
                  key={tile.id}
                  name={tile.name}
                  what={shows(tile)}
                  checked={tile.appleHome === true}
                  disabled={!canManage}
                  onChange={(shown) => onTile(tile, shown)}
                />
              ))}
            </div>
          </section>
        )}

        {accessories.length > 0 && (
          <section className="space-y-2">
            <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Accessories</h3>
            <div className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
              {accessories.map((accessory) => (
                <Row
                  key={accessory.id}
                  name={accessory.name}
                  what={appleHomeKindLabel(accessory)}
                  checked={accessory.appleHome === true}
                  disabled={!canManage}
                  onChange={(shown) => onAccessory(accessory, shown)}
                />
              ))}
            </div>
          </section>
        )}

        {!nothing && <p className="text-center text-xs text-muted-foreground">Everyone in your Apple Home sees these</p>}
      </DialogContent>
    </Dialog>
  );
}
