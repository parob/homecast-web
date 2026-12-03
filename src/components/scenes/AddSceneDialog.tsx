import { Camera, ChevronRight, Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { getIconColor } from '@/components/widgets/iconColors';
import type { HomeActionId } from '@/lib/summary-sections';
import { HOME_ACTION_ORDER } from '@/components/actions/catalog';
import { HOME_ACTION_TAB_ICONS } from '@/components/actions/icons';
import {
  HOME_ACTION_TITLES, HOME_ACTION_UNAVAILABLE, homeActionBlurb,
} from '@/components/actions/catalogue-copy';
import { InfoButton } from '@/components/settings/kit';

/** The service type whose palette each Homecast scene's chip borrows. */
const ACTION_SERVICE: Record<HomeActionId, string> = {
  lights: 'lightbulb',
  blinds: 'window_covering',
  locks: 'lock',
  fans: 'fan',
  switches: 'outlet',
  'climate-off': 'thermostat',
  security: 'security_system',
  'everything-off': 'switch',
};

/** One Homecast scene's row: whether this home can have it, and whether it is shown. */
export interface HomecastSceneRow {
  id: HomeActionId;
  /** How many accessories it would cover. Zero ⇒ this home cannot have it. */
  members: number;
  shown: boolean;
}

const Heading = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</p>
);

function RowChip({ Icon, className }: { Icon: LucideIcon; className: string }) {
  return (
    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', className)}>
      <Icon className="h-4 w-4" />
    </span>
  );
}

/**
 * Homecast's scenes as a catalogue: every one this build knows, what each
 * covers in this home, and a switch for whether it is on the home screen.
 *
 * It lists the ones a home *cannot* have as well, with what they are waiting
 * for. That is the only place the product says these scenes are derived — a
 * home with no thermostat otherwise has no way to learn a heating scene exists,
 * and a home that gains one has no way to learn why a tile appeared.
 *
 * Exported on its own because Settings shows the same list without the rest of
 * the sheet.
 */
export function HomecastSceneCatalogue({ rows, enabled, canWrite, onToggle, onEnable, onOpen }: {
  rows: HomecastSceneRow[];
  /** The per-home switch for the whole kind. */
  enabled: boolean;
  canWrite: boolean;
  onToggle: (id: HomeActionId, visible: boolean) => void;
  /** Turn the whole kind back on. */
  onEnable?: () => void;
  /** Open one scene's details. Absent ⇒ the rows are not buttons. */
  onOpen?: (id: HomeActionId) => void;
}) {
  const byId = new Map(rows.map(row => [row.id, row]));
  return (
    <div>
      {!enabled && (
        <div className="mt-2 flex items-center gap-3 rounded-lg bg-muted px-3 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-snug">Off for this home.</p>
          {canWrite && onEnable && <Button size="sm" variant="secondary" onClick={onEnable}>Turn on</Button>}
        </div>
      )}
      <ul className="divide-y divide-border">
        {HOME_ACTION_ORDER.map(id => {
          const row = byId.get(id);
          const available = !!row && row.members > 0;
          const colors = getIconColor(ACTION_SERVICE[id]);
          const words = (
            <>
              <p className="text-sm font-medium">{HOME_ACTION_TITLES[id]}</p>
              <p className="text-xs leading-snug text-muted-foreground">
                {available ? homeActionBlurb(id, row!.members) : HOME_ACTION_UNAVAILABLE[id]}
              </p>
            </>
          );
          return (
            <li key={id} data-testid={`catalogue-${id}`} className={cn('flex items-center gap-3 py-2.5', !available && 'opacity-60')}>
              <RowChip
                Icon={HOME_ACTION_TAB_ICONS[id]}
                className={available ? cn(colors.bg, colors.text) : 'bg-muted text-muted-foreground'}
              />
              {available && onOpen ? (
                <button type="button" onClick={() => onOpen(id)} className="min-w-0 flex-1 text-left">
                  {words}
                </button>
              ) : (
                <div className="min-w-0 flex-1">{words}</div>
              )}
              {available && (
                <Switch
                  checked={enabled && row!.shown}
                  disabled={!canWrite || !enabled}
                  onCheckedChange={(next) => onToggle(id, next)}
                  aria-label={`Show ${HOME_ACTION_TITLES[id]}`}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Add a scene — one sheet for both kinds.
 *
 * Creating a scene used to start from the menu at the top of the page, in a
 * list shared with four other things, and land on an empty form. Homecast's
 * scenes were not offered anywhere: the ones a home had simply appeared, and
 * one you hid could only be found again by revealing every hidden item on the
 * page.
 *
 * It held a catalogue of Homecast's own scenes, each with a switch, and the
 * hidden Apple Home scenes with Show — a second way to hide and unhide them.
 * Edit is that way now, for every kind of card, so this is only how a new
 * scene is made.
 */
export function AddSceneDialog({
  open, onOpenChange, canCreate, onNewScene, onFromNow, snapshotCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A view-only member cannot make an Apple Home scene. */
  canCreate: boolean;
  onNewScene: () => void;
  onFromNow: () => void;
  /** How many accessories are on right now — what "from now" would start with. */
  snapshotCount: number;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0">
        <div className="shrink-0 px-5 pt-5 pb-3 pr-12">
          <div className="flex items-center gap-1">
            <DialogTitle>Add a scene</DialogTitle>
            <InfoButton label="About scenes">
              <p>A scene sets several accessories with one tap.</p>
              <p>Yours are saved in Apple Home, so they also run from the Home app and Siri.</p>
              <p>Homecast also makes some from this home's accessories, such as Everything off, and keeps them up to date. Hide any you do not use in Edit.</p>
            </InfoButton>
          </div>
          {/* For a screen reader only: the words above are behind ⓘ. */}
          <DialogDescription className="sr-only">A scene sets several accessories with one tap.</DialogDescription>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 space-y-5">
          {canCreate && (
            <div>
              <Heading>Make your own</Heading>
              <ul className="divide-y divide-border">
                <li>
                  <button type="button" onClick={onNewScene} className="flex w-full items-center gap-3 py-2.5 text-left">
                    <RowChip Icon={Plus} className="bg-muted text-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">New scene</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onFromNow}
                    disabled={snapshotCount === 0}
                    className="flex w-full items-center gap-3 py-2.5 text-left disabled:opacity-50"
                  >
                    <RowChip Icon={Camera} className="bg-muted text-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">From how the home is now</span>
                      <span className="block text-xs leading-snug text-muted-foreground">
                        {snapshotCount === 0 ? 'Nothing is on' : `${snapshotCount} on now`}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              </ul>
            </div>
          )}

        </div>
      </DialogContent>
    </Dialog>
  );
}
