import { useState, type ComponentType, type ReactNode } from 'react';
import { BookOpen, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { appVersionLabel } from '@/lib/app-version';
import { config, isCommunity } from '@/lib/config';
import { thisDeviceNoun } from '@/lib/platform';
import { isRequestPanelEnabled, setRequestPanelEnabled } from '@/lib/request-log';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import HomeKit, { isRelayCapable } from '@/native/homekit-bridge';
import { ExternalAnchor } from './ExternalAnchor';
import { LocalModeGroup } from './LocalModeSection';
import {
  SettingsFact, SettingsGroup, SettingsPageHeader, SettingsRow, SettingsSwitchRow,
} from './kit';

/** A page that opens from Advanced: Integrations, Agent, the relay page. */
export interface AdvancedPageLink {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** A few words or a value beside the name. */
  value?: ReactNode;
  onOpen: () => void;
}

interface AdvancedSectionProps {
  /** The pages that open from here, in order. */
  pages: AdvancedPageLink[];
  developerMode: boolean;
  toggleDeveloperMode: (value: boolean) => void;
  sendActivityLogs: boolean;
  toggleSendActivityLogs: (value: boolean) => void;
  settingSaveError: string | null;
  serverVersion: string | undefined;
  onReplayTutorial?: () => void;
  onReplaySetup?: () => void;
  showLaunchAtLogin: boolean;
  launchAtLogin: boolean;
  setLaunchAtLogin: (value: boolean) => void;
  /** Local Mode's controls: Developer Mode, on a device that can serve its own Apple Home, in Cloud. */
  showLocalMode: boolean;
  resetAndUninstall?: () => Promise<void>;
}

/**
 * Settings → Advanced: what most people never need, in one place.
 *
 * Two kinds of thing, laid out differently on purpose:
 *
 *  - **Whole pages** — Integrations, Agent, and the relay page ("This Mac").
 *    Each is a page of several groups, two of them drawn by the cloud package,
 *    so they are rows here that open their page rather than being stacked
 *    into one very long one.
 *  - **Small things**, which are groups on this page: Developer Mode and the
 *    tools it reveals, Local Mode, startup, the tutorial and setup replays, and
 *    the version and legal links that were the App page.
 *
 * "Relay" is a word for this page and the ones it opens; nothing else in
 * Settings needs it.
 */
export function AdvancedSection({
  pages,
  developerMode,
  toggleDeveloperMode,
  sendActivityLogs,
  toggleSendActivityLogs,
  settingSaveError,
  serverVersion,
  onReplayTutorial,
  onReplaySetup,
  showLaunchAtLogin,
  launchAtLogin,
  setLaunchAtLogin,
  showLocalMode,
  resetAndUninstall,
}: AdvancedSectionProps) {
  // Local rather than an account setting: the log has to be on before the app
  // starts fetching, and account settings arrive long after that — so it lives
  // in localStorage and is read synchronously at boot. See request-log.ts.
  const [requestLogOpen, setRequestLogOpen] = useState(() => isRequestPanelEnabled());

  const noun = thisDeviceNoun();
  const appVersion = appVersionLabel(window);
  const webVersion = config.version !== 'dev' ? config.version : null;
  const server = serverVersion && serverVersion !== 'dev' ? serverVersion : null;

  return (
    <div className="space-y-6" data-testid="advanced-settings">
      <SettingsPageHeader
        title={SETTINGS_PAGE_META.advanced.label}
        description={SETTINGS_PAGE_META.advanced.description}
      />

      {pages.length > 0 && (
        <SettingsGroup id="pages">
          {pages.map(page => {
            const Icon = page.icon;
            return (
              <SettingsRow
                key={page.id}
                leading={(
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </span>
                )}
                title={page.label}
                control={(
                  <>
                    {page.value != null && <span className="text-xs text-muted-foreground">{page.value}</span>}
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </>
                )}
                onClick={page.onOpen}
                testId={`advanced-page-${page.id}`}
              />
            );
          })}
        </SettingsGroup>
      )}

      <SettingsGroup title="Developer" id="developer">
        <SettingsSwitchRow
          title="Developer Mode"
          info={isCommunity
            ? 'Show API access and developer tools. Adds endpoints and access tokens to Integrations, and MQTT to each home.'
            : 'Show API access, webhooks and developer tools. Adds endpoints, access tokens and webhooks to Integrations, MQTT to each home, and Local Mode below.'}
          checked={developerMode}
          onChange={toggleDeveloperMode}
          failed={settingSaveError === 'developerMode'}
        />
        {/* Only meaningful with the developer tools on, and hidden otherwise so
            they can't be switched on by someone who has no use for them. */}
        {developerMode && (
          <SettingsSwitchRow
            indent
            title="Send activity logs"
            info="Report each step a request takes through the system, so its full journey shows in the trace visualiser. Off by default — this is per-request detail, and only useful while you are debugging."
            checked={sendActivityLogs}
            onChange={toggleSendActivityLogs}
            failed={settingSaveError === 'sendActivityLogs'}
          />
        )}
        {developerMode && (
          <SettingsSwitchRow
            indent
            title="Request Log"
            info="Dock a live log of every relay request under the app. Reload with it open to see what happens at startup."
            checked={requestLogOpen}
            onChange={(checked) => {
              setRequestPanelEnabled(checked);
              setRequestLogOpen(checked);
            }}
          />
        )}
      </SettingsGroup>

      {showLocalMode && <LocalModeGroup />}

      {showLaunchAtLogin && (
        <SettingsGroup title="Startup" id="startup">
          <SettingsSwitchRow
            title="Open at Login"
            info="Start Homecast when you log in to your Mac."
            checked={launchAtLogin}
            onChange={async (checked) => {
              setLaunchAtLogin(checked);
              try {
                const result = await HomeKit.setLaunchAtLogin(checked);
                setLaunchAtLogin(result.launchAtLogin);
              } catch {
                setLaunchAtLogin(!checked);
              }
            }}
          />
        </SettingsGroup>
      )}

      {(onReplayTutorial || onReplaySetup) && (
        <SettingsGroup title="Help" id="help">
          {onReplayTutorial && (
            <SettingsRow
              title="App Tutorial"
              description="Learn how to use Homecast"
              control={(
                <Button variant="outline" size="sm" onClick={onReplayTutorial}>
                  <BookOpen className="h-3.5 w-3.5 mr-1.5" />
                  Replay
                </Button>
              )}
            />
          )}
          {/* The setup chooser normally only appears to a brand-new account with
              no homes, which makes it the one screen nobody who could change it
              can ever see. This is how you look at it again. */}
          {onReplaySetup && (
            <SettingsRow
              title="Connection Setup"
              description="Choose how Homecast connects to your homes"
              control={(
                <Button variant="outline" size="sm" onClick={onReplaySetup}>
                  <BookOpen className="h-3.5 w-3.5 mr-1.5" />
                  Show
                </Button>
              )}
            />
          )}
        </SettingsGroup>
      )}


      <SettingsGroup title="About" id="about">
        {isCommunity && (
          <SettingsRow
            title="Homecast Community"
            description="Fully local · unlimited accessories"
            info="You're running the Community edition — fully local, with no cloud dependency and unlimited accessories."
          />
        )}
        {(appVersion || webVersion || server) && (
          <div className="py-1.5" data-testid="app-versions">
            {appVersion && <SettingsFact label="App" value={appVersion} mono />}
            {webVersion && <SettingsFact label="Web" value={webVersion} mono />}
            {server && <SettingsFact label="Server" value={server} mono />}
          </div>
        )}
        {isCommunity && <CommunityAbout noun={noun} resetAndUninstall={resetAndUninstall} />}
        <SettingsRow
          title="Legal"
          control={(
            <span className="text-xs text-muted-foreground">
              <ExternalAnchor href="https://homecast.cloud/terms">Terms of Use</ExternalAnchor>
              {' · '}
              <ExternalAnchor href="https://homecast.cloud/privacy">Privacy Policy</ExternalAnchor>
            </span>
          )}
        />
      </SettingsGroup>
    </div>
  );
}

/** What Community's old "Community" pane said about the project and the way to Cloud. */
function CommunityAbout({ noun, resetAndUninstall }: {
  noun: ReturnType<typeof thisDeviceNoun>;
  resetAndUninstall?: () => Promise<void>;
}) {
  // "Want remote access?" was the old pitch, and it stopped being true:
  // Community reaches a home from anywhere over a VPN or a tunnel. Cloud's case
  // is that you do not have to set any of it up — and the things a relay on its
  // own cannot do.
  //
  // It was also ungated once, so a phone was being told to reset "this Mac",
  // and offered to stop a relay server it is not running.
  const onRelay = isRelayCapable();
  const thisOne = onRelay ? 'this Mac' : noun === 'device' ? 'this device' : `this ${noun}`;
  // Inside the App Store build → link to the repo (anti-steering safe).
  // In a regular browser → keep the GitHub Sponsors call-to-action.
  const inApp = !!(window as Window & { isHomecastApp?: boolean }).isHomecastApp;

  return (
    <>
      {inApp ? (
        <SettingsRow
          title="Open source"
          info="Homecast Community is open source under the MIT licence. View the source, file issues, and follow development on GitHub."
          control={(
            <ExternalAnchor href="https://github.com/parob/homecast" className="text-xs font-medium">
              View on GitHub →
            </ExternalAnchor>
          )}
        />
      ) : (
        <SettingsRow
          title="Support Homecast"
          info="Homecast Community is free and open. If you find it useful, consider supporting the project."
          control={(
            <ExternalAnchor href="https://github.com/sponsors/parob" className="text-xs font-medium">
              Sponsor on GitHub →
            </ExternalAnchor>
          )}
        />
      )}
      <SettingsRow
        title="Homecast Cloud"
        info="Community reaches your home from anywhere once you have set up a VPN or a tunnel. Cloud needs none of that, and adds sharing with other people, push notifications and webhooks."
        control={(
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button type="button" className="text-xs font-medium text-primary hover:underline">
                Switch {thisOne} to Cloud →
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Switch {thisOne} to Homecast Cloud?</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-2 text-sm">
                    <p>This will:</p>
                    <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                      {onRelay ? (
                        <>
                          <li>Sign you out of the Community account on this Mac</li>
                          <li>Erase all local Community data (homes, settings, automations, accessory layouts)</li>
                          <li>Stop the local relay server and clear cached web content</li>
                        </>
                      ) : (
                        <>
                          <li>Disconnect this device from your relay</li>
                          <li>Erase this device's local Community data (settings and accessory layouts)</li>
                          <li>Leave the relay itself untouched — other devices keep working</li>
                        </>
                      )}
                      <li>Return to the mode-selector screen, where you can pick Homecast Cloud</li>
                    </ul>
                    <p className="text-foreground font-medium pt-1">This cannot be undone.</p>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => resetAndUninstall?.()}>
                  Switch to Cloud
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      />
    </>
  );
}
