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
}

/**
 * Settings → Integrations: everything that is software reaching your homes.
 *
 * It gathers three things that were in three places — the apps you signed in
 * to (a tab of Sharing), the API's addresses and tokens (API Access), and
 * webhooks (their own pane). The first is for anyone; the other two stay
 * behind Developer Mode, as they were, and the page says so rather than
 * looking as if it had nothing else to offer.
 */
export function IntegrationsSection({ homes, copyToClipboard, accountType, developerMode }: IntegrationsSectionProps) {
  const { navigate } = useSettingsLayout();
  // One webhook's detail replaces the list it was opened from. While it is
  // open the other groups step aside: it is a screen about that webhook, and
  // three unrelated groups stacked above it would bury it.
  const [webhookOpen, setWebhookOpen] = useState(false);
  const showWebhookOnly = developerMode && webhookOpen;

  return (
    <div className="space-y-6" data-testid="integrations-settings">
      {!showWebhookOnly && (
        <>
          <SettingsPageHeader
            title={SETTINGS_PAGE_META.integrations.label}
            description={SETTINGS_PAGE_META.integrations.description}
          />
          <ConnectedAppsGroup />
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
            onClick={() => navigate('advanced', { anchor: 'developer' })}
          >
            Turn it on
          </button>
        </SettingsNotice>
      )}
    </div>
  );
}
