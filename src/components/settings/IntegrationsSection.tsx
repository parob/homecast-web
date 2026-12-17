import { useState } from 'react';
import type { HomeKitHome } from '@/lib/graphql/types';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import { WebhookListView } from '@/components/webhooks/WebhookListView';
import { AccessTokensGroup, EndpointsGroup } from './ApiAccessSection';
import { ConnectedAppsGroup } from './ConnectedAppsGroup';
import { SettingsNotice, SettingsPageHeader, useSettingsLayout } from './kit';

interface IntegrationsSectionProps {
  homes: HomeKitHome[];
  copyToClipboard: (text: string) => boolean;
  accountType: string;
  developerMode: boolean;
  /**
   * The connected app whose own page is open, and the ways to open and leave
   * one — held by the shell, so a phone's bar steps back to this page and
   * names it. Left out (a test, a standalone render), the page keeps it itself.
   */
  openApp?: { key: string; title: string } | null;
  onOpenApp?: (clientId: string, name: string) => void;
  onCloseApp?: () => void;
}

/**
 * Settings → Connected apps: everything that is software reaching your homes.
 *
 * It gathers three things that were in three places — the apps you signed in
 * to (a tab of Sharing), the API's addresses and tokens (API Access), and
 * webhooks (their own pane). The first is for anyone; the other two stay
 * behind Developer Mode, as they were, and the page says so rather than
 * looking as if it had nothing else to offer.
 */
export function IntegrationsSection({ homes, copyToClipboard, accountType, developerMode, openApp: shellApp, onOpenApp: shellOpen, onCloseApp: shellClose }: IntegrationsSectionProps) {
  const { navigate } = useSettingsLayout();
  const [ownApp, setOwnApp] = useState<{ key: string; title: string } | null>(null);
  const openApp = shellOpen ? shellApp ?? null : ownApp;
  const onOpenApp = shellOpen ?? ((key: string, title: string) => setOwnApp({ key, title }));
  const onCloseApp = shellClose ?? (() => setOwnApp(null));
  // One webhook's detail replaces the list it was opened from. While it is
  // open the other groups step aside: it is a screen about that webhook, and
  // three unrelated groups stacked above it would bury it.
  const [webhookOpen, setWebhookOpen] = useState(false);
  const showWebhookOnly = developerMode && webhookOpen;

  // One app's own page, like one webhook's: a screen about that app, with the
  // page's other groups stepped aside.
  if (openApp) {
    return (
      <div className="space-y-6" data-testid="integrations-settings">
        <ConnectedAppsGroup openAppId={openApp.key} onOpenApp={onOpenApp} onCloseApp={onCloseApp} />
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="integrations-settings">
      {!showWebhookOnly && (
        <>
          <SettingsPageHeader
            title={SETTINGS_PAGE_META.integrations.label}
            description={SETTINGS_PAGE_META.integrations.description}
          />
          <ConnectedAppsGroup openAppId={null} onOpenApp={onOpenApp} onCloseApp={onCloseApp} />
        </>
      )}

      {developerMode ? (
        <>
          {!showWebhookOnly && (
            <>
              <EndpointsGroup copyToClipboard={copyToClipboard} accountType={accountType} />
              <AccessTokensGroup homes={homes} copyToClipboard={copyToClipboard} />
            </>
          )}
          <WebhookListView onDetailOpenChange={setWebhookOpen} />
        </>
      ) : (
        <SettingsNotice>
          Endpoints, access tokens and webhooks need Developer Mode.{' '}
          <button
            type="button"
            className="font-medium text-primary hover:underline"
            onClick={() => navigate('help', { anchor: 'developer' })}
          >
            Turn it on
          </button>
        </SettingsNotice>
      )}
    </div>
  );
}
