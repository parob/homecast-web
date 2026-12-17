import { useMemo } from 'react';
import { useQuery } from '@apollo/client/react';
import { Switch } from '@/components/ui/switch';
import { HC_AUTOMATIONS } from '@/lib/graphql/queries';
import { isCommunity } from '@/lib/config';
import { thisDeviceNoun } from '@/lib/platform';
import { useNotificationMutes } from '@/hooks/useNotificationMutes';
import { automationContainsActionType } from '@/automation/utils/actionWalker';
import type { Automation } from '@/automation/types/automation';
import { SettingsRow, useSettingsLayout } from '../kit';

/**
 * Whether this home may notify the device the screen is open on.
 *
 * One switch, on the home's own page, because "should County Hall be allowed
 * to bother this phone" is a question about County Hall. The switches for the
 * automations inside it are not here: they sit under this same home on
 * Settings → Notifications, where every home's are listed together, and this
 * row counts them and links there rather than repeating the list.
 *
 * Mutes are per-device (a `NotificationMute` row means muted, absence means
 * on), and both screens read them through `useNotificationMutes`, so a change
 * on either shows on the other.
 */
export function HomeNotificationsSection({ home }: { home: { id: string; name: string } }) {
  const { navigate } = useSettingsLayout();
  const { deviceMuted, isSaving, setMute, isMuted } = useNotificationMutes();

  const { data: hcData } = useQuery(HC_AUTOMATIONS, {
    variables: { homeId: home.id },
    skip: isCommunity,
    fetchPolicy: 'cache-first',
    errorPolicy: 'all',
  });

  // Automations that can actually notify — detected by walking each
  // automation's action tree for a Notify action.
  const notifyAutomations = useMemo(() => {
    const entities = (hcData as { hcAutomations?: { entityId: string; dataJson: string }[] } | undefined)?.hcAutomations ?? [];
    const automations: Automation[] = [];
    for (const e of entities) {
      try {
        const automation = JSON.parse(e.dataJson) as Automation;
        if (automationContainsActionType(automation, 'notify')) automations.push(automation);
      } catch {
        // Unparseable definitions can't be shown; they also can't notify meaningfully.
      }
    }
    return automations;
  }, [hcData]);

  if (isCommunity) return null;

  const device = thisDeviceNoun();
  const homeMuted = isMuted('home', home.id);
  const count = notifyAutomations.length;
  const silenced = notifyAutomations.filter(a => isMuted('automation', a.id)).length;

  return (
    <div data-home-section="notifications">
      <SettingsRow
        title={`From ${home.name} on this ${device}`}
        // The switch looks like the ones on the Automations page, where a
        // switch means something else. So the row says what this one silences
        // and what it leaves alone — and that it is this device's answer, not
        // the account's — one tap away rather than always on the page.
        info={`Applies to this ${device} only. Turning it off silences this home's notifications here — its automations keep running.`}
        description={(
          <>
            {count > 0 ? (
              <span>
                {count} {count === 1 ? 'automation' : 'automations'} in this home can notify
                {silenced > 0 && <> · {silenced} silenced</>}.{' '}
                <button
                  type="button"
                  className="font-medium text-primary hover:underline"
                  onClick={() => navigate('notifications', { anchor: 'homes' })}
                >
                  Choose automations
                </button>
              </span>
            ) : (
              <span>No automations in this home send notifications yet.</span>
            )}
            {/* The device-wide switch lives on another page, so say why this
                one is inert rather than leaving it a mystery. */}
            {deviceMuted && (
              <span className="mt-1 block">
                Notifications are turned off for this {device} entirely, so nothing from this home
                is delivered.{' '}
                <button
                  type="button"
                  className="font-medium text-primary hover:underline"
                  onClick={() => navigate('notifications', { anchor: 'this-device' })}
                >
                  Turn them back on in Notifications
                </button>
              </span>
            )}
          </>
        )}
        control={(
          <Switch
            checked={!homeMuted}
            onCheckedChange={(on) => setMute('home', home.id, !on)}
            disabled={isSaving || deviceMuted}
            aria-label={`Notifications from ${home.name} on this ${device}`}
          />
        )}
      />
    </div>
  );
}
