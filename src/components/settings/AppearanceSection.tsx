import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import {
  TAB_BAR_MODES, TAB_BAR_MODE_HINTS, TAB_BAR_MODE_LABELS, type TabBarMode,
} from '@/lib/tab-bar-mode';
import { APP_THEMES, APP_THEME_LABELS, type AppTheme } from '@/lib/app-theme';
import {
  SaveError, SettingsGroup, SettingsPageHeader, SettingsRow, SettingsSegmented, SettingsSwitchRow, useSettingsLayout,
} from './kit';

type TextSize = 'small' | 'medium' | 'large';

interface AppearanceSectionProps {
  theme: AppTheme;
  changeTheme: (theme: AppTheme) => void;
  fontSize: TextSize;
  changeFontSize: (size: TextSize) => void;
  compactMode: boolean;
  toggleCompactMode: (value: boolean) => void;
  tabBarMode: TabBarMode;
  changeTabBarMode: (mode: TabBarMode) => void;
  groupByRoom: boolean;
  toggleGroupByRoom: (value: boolean) => void;
  hideAccessoryCounts: boolean;
  toggleHideAccessoryCounts: (value: boolean) => void;
  showHomeStatus: boolean;
  toggleShowHomeStatus: (value: boolean) => void;
  hideInfoDevices: boolean;
  toggleHideInfoDevices: (value: boolean) => void;
  autoBackgrounds: boolean;
  toggleAutoBackgrounds: (value: boolean) => void;
  fullWidth: boolean;
  toggleFullWidth: (value: boolean) => void;
  settingSaveError: string | null;
  isInMacApp: boolean;
  isInMobileApp: boolean;
}

const TEXT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
] as const;

const THEME_OPTIONS = APP_THEMES.map(theme => ({ value: theme, label: APP_THEME_LABELS[theme] }));

const TAB_BAR_OPTIONS = TAB_BAR_MODES.map(mode => ({ value: mode, label: TAB_BAR_MODE_LABELS[mode] }));

/**
 * Settings → Appearance: how this device draws Homecast.
 *
 * Two groups, by what a setting changes: how text and tiles are sized, and
 * what a home's screen shows. A row is a name and a control; what a name
 * means, where it needs saying, is behind its ⓘ.
 *
 * For a week this page was three rows, and the other six were held at their
 * defaults wherever stored settings were read. They are offered again, and a
 * choice made before then is read as it was saved.
 *
 * Two rows are only where they do something: the tab bar is a phone's, and
 * the page's width is a browser window's.
 */
export function AppearanceSection({
  theme,
  changeTheme,
  fontSize,
  changeFontSize,
  compactMode,
  toggleCompactMode,
  tabBarMode,
  changeTabBarMode,
  groupByRoom,
  toggleGroupByRoom,
  hideAccessoryCounts,
  toggleHideAccessoryCounts,
  showHomeStatus,
  toggleShowHomeStatus,
  hideInfoDevices,
  toggleHideInfoDevices,
  autoBackgrounds,
  toggleAutoBackgrounds,
  fullWidth,
  toggleFullWidth,
  settingSaveError,
  isInMacApp,
  isInMobileApp,
}: AppearanceSectionProps) {
  const { phone } = useSettingsLayout();
  const showFullWidth = !phone && !isInMacApp && !isInMobileApp;

  return (
    <div className="space-y-6" data-testid="appearance-settings">
      <SettingsPageHeader title={SETTINGS_PAGE_META.appearance.label} />
      <SettingsGroup id="appearance">
        <SettingsRow
          title="Theme"
          control={(
            <>
              {settingSaveError === 'theme' && <SaveError />}
              <SettingsSegmented ariaLabel="Theme" value={theme} options={THEME_OPTIONS} onChange={changeTheme} />
            </>
          )}
        />
        <SettingsRow
          title="Text size"
          control={(
            <>
              {settingSaveError === 'fontSize' && <SaveError />}
              <SettingsSegmented ariaLabel="Text size" value={fontSize} options={TEXT_SIZES} onChange={changeFontSize} />
            </>
          )}
        />
        {/* Apple Home has one size of tile, so there is nothing to choose. */}
        {theme !== 'apple-home' && (
          <SettingsSwitchRow
            title="Compact tiles"
            checked={compactMode}
            onChange={toggleCompactMode}
            failed={settingSaveError === 'compactMode'}
          />
        )}
        {phone && (
          <SettingsRow
            title="Tab bar"
            // What the chosen option draws is behind the ⓘ: beside three
            // segments there is no room on a phone for a line under the name.
            info={`${TAB_BAR_MODE_LABELS[tabBarMode]}: ${TAB_BAR_MODE_HINTS[tabBarMode].toLowerCase()}.`}
            testId="appearance-tab-bar"
            control={(
              <>
                {settingSaveError === 'tabBarMode' && <SaveError />}
                <SettingsSegmented ariaLabel="Tab bar" value={tabBarMode} options={TAB_BAR_OPTIONS} onChange={changeTabBarMode} />
              </>
            )}
          />
        )}
        {showFullWidth && (
          <SettingsSwitchRow
            title="Full width"
            info="Let Homecast fill the whole browser window."
            checked={fullWidth}
            onChange={toggleFullWidth}
            failed={settingSaveError === 'fullWidth'}
          />
        )}
      </SettingsGroup>

      <SettingsGroup title="Home screen" id="home-screen">
        <SettingsSwitchRow
          title="Group by room"
          info="A heading for each room, with its accessories under it."
          checked={groupByRoom}
          onChange={toggleGroupByRoom}
          failed={settingSaveError === 'groupByRoom'}
        />
        <SettingsSwitchRow
          title="Show counts"
          info="How many are in each room, collection and section, beside its name."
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
        <SettingsSwitchRow
          title="Hide info-only accessories"
          info="Bridges, range extenders and other accessories with nothing to control."
          checked={hideInfoDevices}
          onChange={toggleHideInfoDevices}
          failed={settingSaveError === 'hideInfoDevices'}
        />
        <SettingsSwitchRow
          // "Automatic backgrounds" needed a line under it to say what it
          // meant. Named for what you see, it needs none.
          title="Room pictures"
          info="A picture behind each room, until you choose one of your own."
          checked={autoBackgrounds}
          onChange={toggleAutoBackgrounds}
          failed={settingSaveError === 'autoBackgrounds'}
        />
      </SettingsGroup>
    </div>
  );
}
