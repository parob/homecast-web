import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  TAB_BAR_MODES, TAB_BAR_MODE_LABELS, TAB_BAR_MODE_HINTS, type TabBarMode,
} from '@/lib/tab-bar-mode';

interface DisplaySectionProps {
  hideInfoDevices: boolean;
  toggleHideInfoDevices: (value: boolean) => void;
  hideAccessoryCounts: boolean;
  toggleHideAccessoryCounts: (value: boolean) => void;
  groupByRoom: boolean;
  toggleGroupByRoom: (value: boolean) => void;
  showHomeStatus: boolean;
  toggleShowHomeStatus: (value: boolean) => void;
  /** Null when the account has no Smart Deals at all. */
  smartDeals: {
    enabled: boolean;
    /** The free plan carries deals — shown on, and not switchable. */
    locked: boolean;
    onChange: (enabled: boolean) => void;
    onUpgrade: () => void;
  } | null;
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

/**
 * The settings behind "More display options", by the key their save error is
 * reported under. A failed save in there has to open the section — otherwise
 * the switch snaps back with its "Failed to save" hidden inside a closed fold.
 */
const MORE_SETTING_KEYS = new Set([
  'hideAccessoryCounts',
  'groupByRoom',
  'showHomeStatus',
  'fullWidth',
  'autoBackgrounds',
  'hideInfoDevices',
]);

function SaveError({ inline = false }: { inline?: boolean }) {
  return (
    <div className={cn(
      'whitespace-nowrap rounded bg-destructive px-2 py-1 text-xs text-destructive-foreground shadow-lg',
      !inline && 'absolute right-full mr-2',
    )}>
      Failed to save
    </div>
  );
}

/** One switch, with its name, a line on what it does, and its save error. */
function ToggleRow({ title, description, checked, onChange, failed, disabled, ariaLabel }: {
  title: string;
  description: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  failed?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="relative flex items-center">
        {failed && <SaveError />}
        <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={ariaLabel ?? title} />
      </div>
    </div>
  );
}

/**
 * Settings → Display.
 *
 * Three settings on top — the ones that change how the whole app reads on this
 * device — and the rest behind "More display options". It was one flat list of
 * ten switches of very different weight: text size sat eighth, under a switch
 * for range extenders. Nothing was removed, and nothing changes value; the
 * fold only decides what you read first.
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
  smartDeals,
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
  const [moreOpen, setMoreOpen] = useState(false);
  const moreHasError = settingSaveError !== null && MORE_SETTING_KEYS.has(settingSaveError);
  useEffect(() => {
    if (moreHasError) setMoreOpen(true);
  }, [moreHasError]);

  const showFullWidth = !isInMacApp && !isInMobileApp;
  // What is inside, said on the closed fold so nobody has to open it to find
  // out whether the thing they want is there.
  const moreSummary = [
    'Counts',
    'room grouping',
    'home status',
    ...(showFullWidth ? ['full width'] : []),
    'backgrounds',
    'info-only accessories',
    ...(smartDeals ? ['Smart Deals'] : []),
  ].join(', ');

  return (
    <div className="space-y-4" data-testid="display-settings">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Text size</p>
            <p className="text-xs text-muted-foreground">How large text is. Buttons and controls stay the same size.</p>
          </div>
          {settingSaveError === 'fontSize' && <SaveError inline />}
        </div>
        <div className="flex gap-2">
          {(['small', 'medium', 'large'] as const).map(size => (
            <Button
              key={size}
              variant={fontSize === size ? 'default' : 'outline'}
              size="sm"
              onClick={() => changeFontSize(size)}
              className="flex-1 capitalize"
            >
              {size}
            </Button>
          ))}
        </div>
      </div>

      <ToggleRow
        title="Compact view"
        description="Show smaller widget cards"
        checked={compactMode}
        onChange={toggleCompactMode}
        failed={settingSaveError === 'compactMode'}
      />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Tab bar</p>
            <p className="text-xs text-muted-foreground">
              How much of each pinned tab to show
            </p>
          </div>
          {settingSaveError === 'tabBarMode' && <SaveError inline />}
        </div>
        <div className="flex gap-2">
          {TAB_BAR_MODES.map(mode => (
            <Button
              key={mode}
              variant={tabBarMode === mode ? 'default' : 'outline'}
              size="sm"
              onClick={() => changeTabBarMode(mode)}
              className="flex-1"
            >
              {TAB_BAR_MODE_LABELS[mode]}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{TAB_BAR_MODE_HINTS[tabBarMode]}</p>
      </div>

      {/* The layout picker (always masonry for now) and icon style (always
          colourful) are not offered; their props are kept for when they are. */}

      <div className="rounded-lg border">
        <button
          type="button"
          onClick={() => setMoreOpen(open => !open)}
          aria-expanded={moreOpen}
          aria-controls="display-more-settings"
          data-testid="display-more-toggle"
          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted/40"
        >
          <span>
            <span className="block text-sm font-medium">More display options</span>
            {!moreOpen && <span className="block text-xs text-muted-foreground">{moreSummary}</span>}
          </span>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', moreOpen && 'rotate-180')} />
        </button>

        {moreOpen && (
          <div id="display-more-settings" className="space-y-4 border-t px-3 py-3" data-testid="display-more-settings">
            <ToggleRow
              title="Show counts"
              description="Show counts in the sidebar, room headers, collections, scenes and automations"
              checked={!hideAccessoryCounts}
              onChange={checked => toggleHideAccessoryCounts(!checked)}
              failed={settingSaveError === 'hideAccessoryCounts'}
            />
            <ToggleRow
              title="Group by room"
              description="Show room headers and group accessories by room"
              checked={groupByRoom}
              onChange={toggleGroupByRoom}
              failed={settingSaveError === 'groupByRoom'}
            />
            <ToggleRow
              title="Home status"
              description="Temperature, humidity and sensor readings under each home's name"
              checked={showHomeStatus}
              onChange={toggleShowHomeStatus}
              failed={settingSaveError === 'showHomeStatus'}
            />
            {showFullWidth && (
              <ToggleRow
                title="Full width"
                description="Expand the portal to fill the full browser width"
                checked={fullWidth}
                onChange={toggleFullWidth}
                failed={settingSaveError === 'fullWidth'}
              />
            )}
            <ToggleRow
              title="Auto backgrounds"
              description="Automatically assign backgrounds based on entity"
              checked={autoBackgrounds}
              onChange={toggleAutoBackgrounds}
              failed={settingSaveError === 'autoBackgrounds'}
            />
            <ToggleRow
              title="Hide info-only accessories"
              description="Hide bridges, range extenders and other accessories with nothing to control"
              checked={hideInfoDevices}
              onChange={toggleHideInfoDevices}
              failed={settingSaveError === 'hideInfoDevices'}
            />
            {smartDeals && (
              <ToggleRow
                title="Smart Deals"
                description={(
                  <>
                    Personalised deals on your accessories
                    {smartDeals.locked && (
                      <>
                        {' · '}
                        <button className="text-primary hover:underline" onClick={smartDeals.onUpgrade}>Upgrade to turn off</button>
                      </>
                    )}
                  </>
                )}
                checked={smartDeals.locked || smartDeals.enabled}
                disabled={smartDeals.locked}
                onChange={smartDeals.onChange}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
