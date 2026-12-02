import { useMemo, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { ChevronRight } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useHomeLayout } from '@/hooks/useEntityLayout';
import {
  isHomeActionVisible,
  isSummarySectionVisible,
  withHomeActionVisibility,
  withSummarySectionVisibility,
  type HomeActionId,
} from '@/lib/summary-sections';
import { describeError } from '@/lib/describe-error';
import { GET_ACCESSORIES } from '@/lib/graphql/queries';
import { HOME_ACTION_ORDER, homeActionMembers } from '@/components/actions/catalog';
import { HomecastSceneCatalogue } from '@/components/scenes/AddSceneDialog';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

/**
 * The per-home Home Screen settings: Homecast's own scenes.
 *
 * Apple Home scenes have no switch — the user made them, so they always show
 * unless hidden individually on their cards. Status readings are app-wide, on
 * Settings → Display.
 *
 * The switch turns the whole kind off. Under it, Choose scenes opens the same
 * catalogue the home screen's Add a scene sheet shows — what each one covers,
 * and a switch for each — so "which ones" has an answer here too, and the two
 * places cannot list different scenes. There was a page of per-scene switches
 * here once, removed when the cards learned to hide themselves; this is not
 * that page back, it is a door to the one list.
 */
export function HomeScreenSection({ home }: { home: { id: string; name: string } }) {
  const { layout, updateLayout, loading } = useHomeLayout(home.id);
  const [choosing, setChoosing] = useState(false);
  const enabled = isSummarySectionVisible(layout, 'actions');

  // The whole home's accessories, from cache: the dashboard has already
  // fetched them, and the catalogue is a function of nothing else.
  const { data } = useQuery<{ accessories: HomeKitAccessory[] }>(GET_ACCESSORIES, {
    variables: { homeId: home.id },
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
  });
  const rows = useMemo(() => {
    const accessories = data?.accessories ?? [];
    return HOME_ACTION_ORDER.map(id => ({
      id,
      members: homeActionMembers(id, accessories).length,
      shown: isHomeActionVisible(layout, id),
    }));
  }, [data?.accessories, layout]);
  const available = rows.filter(row => row.members > 0);
  const shown = available.filter(row => row.shown).length;

  const save = (updater: Parameters<typeof updateLayout>[0]) =>
    updateLayout(updater).catch(e => toast.error('Could not save', { description: describeError(e) }));

  const setVisible = (visible: boolean) => save(prev => ({
    ...prev,
    visibility: {
      ...prev?.visibility,
      hiddenSummarySections: withSummarySectionVisibility(prev?.visibility?.hiddenSummarySections, 'actions', visible),
    },
  }));

  const setSceneVisible = (id: HomeActionId, visible: boolean) => save(prev => ({
    ...prev,
    visibility: {
      ...prev?.visibility,
      hiddenActions: withHomeActionVisibility(HOME_ACTION_ORDER, prev?.visibility?.hiddenActions, id, visible),
    },
  }));

  return (
    <div className="space-y-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Home Screen</p>
      <div className="flex items-center justify-between gap-3 py-1">
        <div className="min-w-0">
          <p className="text-sm font-medium">Homecast scenes</p>
          <p className="text-xs text-muted-foreground">
            Scenes Homecast builds from this home's accessories, such as All lights and Lock up. They change as the home does.
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={loading}
          onCheckedChange={setVisible}
          aria-label="Homecast scenes"
        />
      </div>
      {available.length > 0 && (
        <button
          type="button"
          onClick={() => setChoosing(true)}
          className="flex w-full items-center gap-2 border-t py-2.5 text-left text-sm"
        >
          <span className="min-w-0 flex-1 font-medium">Choose scenes</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {enabled ? `${shown} of ${available.length} shown` : 'Off'}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      )}

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0">
          <div className="shrink-0 px-5 pt-5 pb-3 pr-12">
            <DialogTitle>Homecast scenes</DialogTitle>
            <DialogDescription className="mt-1 text-xs">
              Built from what {home.name} contains, and kept up to date as you add accessories.
            </DialogDescription>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
            <HomecastSceneCatalogue
              rows={rows}
              enabled={enabled}
              canWrite={!loading}
              onToggle={setSceneVisible}
              onEnable={() => setVisible(true)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
