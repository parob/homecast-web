import { useMemo, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useHomeLayout } from '@/hooks/useEntityLayout';
import {
  SUMMARY_SECTION_META,
  isHomeActionVisible,
  isSummarySectionVisible,
  withHomeActionVisibility,
  withSummarySectionVisibility,
  type HomeActionId,
} from '@/lib/summary-sections';
import { GET_ACCESSORIES } from '@/lib/graphql/queries';
import { HOME_ACTION_ORDER, homeActionMembers } from '@/components/actions/catalog';
import { HomecastSceneCatalogue } from '@/components/scenes/AddSceneDialog';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { describeError } from '@/lib/describe-error';
import {
  TAB_BAR_MODES, TAB_BAR_MODE_LABELS, TAB_BAR_MODE_HINTS, type TabBarMode,
} from '@/lib/tab-bar-mode';
import {
  InfoButton, SaveError, SettingsGroup, SettingsRow, SettingsSegmented, SettingsSwitchRow,
} from './kit';

interface DisplaySectionProps {
  hideInfoDevices: boolean;
  toggleHideInfoDevices: (value: boolean) => void;
  hideAccessoryCounts: boolean;
  toggleHideAccessoryCounts: (value: boolean) => void;
  groupByRoom: boolean;
  toggleGroupByRoom: (value: boolean) => void;
  showHomeStatus: boolean;
  toggleShowHomeStatus: (value: boolean) => void;
  /**
   * The homes Homecast scenes can be shown for. The switch is per home — it
   * lives in that home's layout — but it is a display preference, so it is
   * set here beside the others rather than on a page of its own per home.
   */
  homes?: { id: string; name: string }[];
  layoutMode: 'grid' | 'masonry';
  changeLayoutMode: (mode: 'grid' | 'masonry') => void;
  fullWidth: boolean;
  toggleFullWidth: (value: boolean) => void;
  compactMode: boolean;
  toggleCompactMode: (value: boolean) => void;
  tabBarMode: TabBarMode;
  changeTabBarMode: (mode: TabBarMode) => void;
  fontSize: 'small' | 'medium' | 'large';
  changeFontSize: (size: 'small' | 'medium' | 'large') => void;
  iconStyle: 'standard' | 'colourful';
  changeIconStyle: (style: 'standard' | 'colourful') => void;
  autoBackgrounds: boolean;
  toggleAutoBackgrounds: (value: boolean) => void;
  settingSaveError: string | null;
  isInMacApp: boolean;
  isInMobileApp: boolean;
}

const TEXT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
] as const;

const TAB_BAR_OPTIONS = TAB_BAR_MODES.map(mode => ({ value: mode, label: TAB_BAR_MODE_LABELS[mode] }));

/**
 * One home's Homecast scenes: the switch for the whole kind, and Choose — the
 * same catalogue the home screen's Add a scene sheet shows, with a switch per
 * scene — so "which ones" is answered here too, and the two places cannot
 * list different scenes.
 *
 * A component of its own because the value lives in that home's layout, read
 * through a hook — and a hook per home cannot be called in a loop.
 */
function HomecastScenesSwitch({ home, solo }: { home: { id: string; name: string }; solo: boolean }) {
  const { layout, updateLayout, loading } = useHomeLayout(home.id);
  const meta = SUMMARY_SECTION_META.actions;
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
    <>
      <SettingsRow
        title={solo ? meta.label : home.name}
        info={solo ? `${meta.description}. They change as the home does.` : undefined}
        indent={!solo}
        // How many are showing is a value, so it stays in view.
        description={available.length > 0 ? (enabled ? `${shown} of ${available.length} shown` : 'Off') : undefined}
        testId="homecast-scenes-switch"
        control={(
          <>
            {available.length > 0 && (
              <button
                type="button"
                onClick={() => setChoosing(true)}
                className="text-xs font-medium text-primary hover:underline"
                aria-label={`Choose Homecast scenes for ${home.name}`}
              >
                Choose
              </button>
            )}
            <Switch
              checked={enabled}
              disabled={loading}
              onCheckedChange={setVisible}
              aria-label={`${meta.label} in ${home.name}`}
            />
          </>
        )}
      />

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0" style={{ zIndex: 10030 }}>
          <div className="shrink-0 px-5 pt-5 pb-3 pr-12">
            <div className="flex items-center gap-1">
              <DialogTitle>Homecast scenes</DialogTitle>
              <InfoButton label="About Homecast scenes">
                Built from what {home.name} contains, and kept up to date as you add accessories.
              </InfoButton>
            </div>
            <DialogDescription className="mt-1 text-xs">{home.name}</DialogDescription>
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
    </>
  );
}

/**
 * Settings → Display.
 *
 * Three groups, by what a setting changes: how text and tiles are sized, what
 * a home's screen shows, and the browser window. It was one list with the
 * heavier half folded behind "More display options", which ordered the
 * settings but hid seven of them; headed groups order them just as well and
 * leave every one in view.
 */
export function DisplaySection({
  hideInfoDevices,
  toggleHideInfoDevices,
  hideAccessoryCounts,
  toggleHideAccessoryCounts,
  groupByRoom,
  toggleGroupByRoom,
  showHomeStatus,
  toggleShowHomeStatus,
  homes = [],
  fullWidth,
  toggleFullWidth,
  compactMode,
  toggleCompactMode,
  tabBarMode,
  changeTabBarMode,
  fontSize,
  changeFontSize,
  autoBackgrounds,
  toggleAutoBackgrounds,
  settingSaveError,
  isInMacApp,
  isInMobileApp,
}: DisplaySectionProps) {
  const showFullWidth = !isInMacApp && !isInMobileApp;
  const scenesMeta = SUMMARY_SECTION_META.actions;

  return (
    <div className="space-y-6" data-testid="display-settings">
      <SettingsGroup title="Text and density" id="text">
        <SettingsRow
          title="Text size"
          info="How large text is. Buttons and controls stay the same size."
          control={(
            <>
              {settingSaveError === 'fontSize' && <SaveError />}
              <SettingsSegmented ariaLabel="Text size" value={fontSize} options={TEXT_SIZES} onChange={changeFontSize} />
            </>
          )}
        />
        <SettingsSwitchRow
          title="Compact view"
          description="Show smaller widget cards"
          checked={compactMode}
          onChange={toggleCompactMode}
          failed={settingSaveError === 'compactMode'}
        />
        <SettingsRow
          title="Tab bar"
          // The chosen option in a few words — a value, so it stays in view.
          description={TAB_BAR_MODE_HINTS[tabBarMode]}
          info="How much of each pinned tab to show."
          control={(
            <>
              {settingSaveError === 'tabBarMode' && <SaveError />}
              <SettingsSegmented ariaLabel="Tab bar" value={tabBarMode} options={TAB_BAR_OPTIONS} onChange={changeTabBarMode} />
            </>
          )}
        />
      </SettingsGroup>

      {/* The layout picker (always masonry for now) and icon style (always
          colourful) are not offered; their props are kept for when they are. */}

      <SettingsGroup title="Home screen" id="home-screen" description="What every home's dashboard shows.">
        <SettingsSwitchRow
          title="Group by room"
          info="Show room headers and group accessories by room."
          checked={groupByRoom}
          onChange={toggleGroupByRoom}
          failed={settingSaveError === 'groupByRoom'}
        />
        <SettingsSwitchRow
          title="Show counts"
          info="Counts in the sidebar, room headers, collections, scenes and automations."
          checked={!hideAccessoryCounts}
          onChange={checked => toggleHideAccessoryCounts(!checked)}
          failed={settingSaveError === 'hideAccessoryCounts'}
        />
        <SettingsSwitchRow
          title="Home status"
          info="Temperature, humidity and sensor readings under each home's name."
          checked={showHomeStatus}
          onChange={toggleShowHomeStatus}
          failed={settingSaveError === 'showHomeStatus'}
        />
        {homes.length === 1 && <HomecastScenesSwitch home={homes[0]} solo />}
        {homes.length > 1 && (
          <SettingsRow title={scenesMeta.label} description="Chosen per home" info={`${scenesMeta.description}. They change as the home does.`} />
        )}
        {homes.length > 1 && homes.map(home => <HomecastScenesSwitch key={home.id} home={home} solo={false} />)}
        <SettingsSwitchRow
          title="Hide info-only accessories"
          info="Bridges, range extenders and other accessories with nothing to control."
          checked={hideInfoDevices}
          onChange={toggleHideInfoDevices}
          failed={settingSaveError === 'hideInfoDevices'}
        />
        <SettingsSwitchRow
          title="Auto backgrounds"
          info="Give rooms and accessories a background automatically, based on what they are."
          checked={autoBackgrounds}
          onChange={toggleAutoBackgrounds}
          failed={settingSaveError === 'autoBackgrounds'}
        />
      </SettingsGroup>

      {showFullWidth && (
        <SettingsGroup title="Browser window" id="window">
          <SettingsSwitchRow
            title="Full width"
            info="Let Homecast fill the whole browser window."
            checked={fullWidth}
            onChange={toggleFullWidth}
            failed={settingSaveError === 'fullWidth'}
          />
        </SettingsGroup>
      )}
    </div>
  );
}
