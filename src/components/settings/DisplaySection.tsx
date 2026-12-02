import { toast } from 'sonner';
import { useHomeLayout } from '@/hooks/useEntityLayout';
import {
  SUMMARY_SECTION_META,
  isSummarySectionVisible,
  withSummarySectionVisibility,
} from '@/lib/summary-sections';
import { describeError } from '@/lib/describe-error';
import {
  TAB_BAR_MODES, TAB_BAR_MODE_LABELS, TAB_BAR_MODE_HINTS, type TabBarMode,
} from '@/lib/tab-bar-mode';
import {
  SaveError, SettingsGroup, SettingsRow, SettingsSegmented, SettingsSwitchRow,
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
 * One home's Homecast scenes switch.
 *
 * A component of its own because the value lives in that home's layout, read
 * through a hook — and a hook per home cannot be called in a loop.
 */
function HomecastScenesSwitch({ home, solo }: { home: { id: string; name: string }; solo: boolean }) {
  const { layout, updateLayout, loading } = useHomeLayout(home.id);
  const meta = SUMMARY_SECTION_META.actions;

  const setVisible = (visible: boolean) =>
    updateLayout(prev => ({
      ...prev,
      visibility: {
        ...prev?.visibility,
        hiddenSummarySections: withSummarySectionVisibility(prev?.visibility?.hiddenSummarySections, 'actions', visible),
      },
    })).catch(e => toast.error('Could not save', { description: describeError(e) }));

  return (
    <SettingsSwitchRow
      title={solo ? meta.label : home.name}
      info={solo ? meta.description : undefined}
      indent={!solo}
      checked={isSummarySectionVisible(layout, 'actions')}
      disabled={loading}
      onChange={setVisible}
      ariaLabel={`${meta.label} in ${home.name}`}
      testId="homecast-scenes-switch"
    />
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
          <SettingsRow title={scenesMeta.label} description="Chosen per home" info={`${scenesMeta.description}.`} />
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
