import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import {
  SaveError, SettingsGroup, SettingsPageHeader, SettingsRow, SettingsSegmented, SettingsSwitchRow,
} from './kit';

type TextSize = 'small' | 'medium' | 'large';

interface AppearanceSectionProps {
  fontSize: TextSize;
  changeFontSize: (size: TextSize) => void;
  compactMode: boolean;
  toggleCompactMode: (value: boolean) => void;
  autoBackgrounds: boolean;
  toggleAutoBackgrounds: (value: boolean) => void;
  settingSaveError: string | null;
}

const TEXT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
] as const;

/**
 * Settings → Appearance: the three switches that change how everything looks.
 *
 * It was Display, with ten controls in three groups. Of the people who had
 * saved display settings, almost nobody had moved most of them, so the rest
 * are fixed at the value nearly everyone had (`FIXED_DEVICE_SETTINGS`, where
 * stored settings are read) and only these three are offered — one card, no
 * headings and no lines of explanation, because three plainly named rows need
 * neither.
 */
export function AppearanceSection({
  fontSize,
  changeFontSize,
  compactMode,
  toggleCompactMode,
  autoBackgrounds,
  toggleAutoBackgrounds,
  settingSaveError,
}: AppearanceSectionProps) {
  return (
    <div className="space-y-6" data-testid="appearance-settings">
      <SettingsPageHeader title={SETTINGS_PAGE_META.appearance.label} />
      <SettingsGroup id="appearance">
        <SettingsRow
          title="Text size"
          control={(
            <>
              {settingSaveError === 'fontSize' && <SaveError />}
              <SettingsSegmented ariaLabel="Text size" value={fontSize} options={TEXT_SIZES} onChange={changeFontSize} />
            </>
          )}
        />
        <SettingsSwitchRow
          title="Compact tiles"
          checked={compactMode}
          onChange={toggleCompactMode}
          failed={settingSaveError === 'compactMode'}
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
