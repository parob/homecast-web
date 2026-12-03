import { useState } from 'react';
import { isCommunity } from '@/lib/config';
import { canEditAccessories } from '@/lib/home-connection-words';
import { cn } from '@/lib/utils';
import { RelayFullAccessDialog } from './RelayFullAccessDialog';
import type { HomeKitHome } from '@/lib/graphql/types';
import { UptimeSectionView, useHomeUptime } from '../UptimeSection';
import { ReliabilityCheck, ReliabilityHistory, ReliabilityWindows } from '../HomeReliabilityView';
import { useCloudEnrollment } from './RemoveFromCloudRelay';
import { TONE_TEXT, useHomeConnectionWords } from '@/components/layout/status/HomeConnectionSummary';
import { useStatusLog } from '@/hooks/useStatusLog';
import { DevBadge, SettingsFact, SettingsGroup, SettingsRow } from '../kit';

/**
 * "Connected through — Your Mac · Online": what the home goes through, and
 * whether that is online, in plain words (`lib/home-connection-words`). A line
 * under it says what is going on when it is not the usual way.
 */
function ConnectedThroughRow({ home }: { home: HomeKitHome }) {
  const { words, tone, presentation, answer, input, serving, scope } = useHomeConnectionWords(home);
  useStatusLog('home_settings_detail', {
    homeId: home.id, scope, quality: input.quality, serving,
    relayServing: input.relayServing, localReason: input.localReason,
    label: words.status, verdict: answer.verdict, because: words.note, colour: presentation.dotClass,
  });
  return (
    <SettingsRow
      title="Connected through"
      description={(words.through || words.note) && (
        <>
          {words.through && <span className="block" data-testid="home-connected-through">{words.through}</span>}
          {words.note && <span className="mt-0.5 block" data-testid="home-connection-note">{words.note}</span>}
        </>
      )}
      control={(
        <span className={cn('text-sm font-semibold', TONE_TEXT[tone])} data-testid="home-connection-status">
          {words.status}
        </span>
      )}
    />
  );
}

/**
 * The top of a home's page: its Connection group — is this home working, and
 * how well has it been.
 *
 * Connection is one card because its halves answer one question. What the
 * home goes through and whether Homecast can change it sit on the left, with
 * the facts about the home under them; what the server has measured sits
 * beside them (under them, where there is no room for two columns); the last
 * seven days run across the bottom.
 *
 * In plain words throughout. It used to say "Relay operator", "Serving device"
 * and "Apple Home access: Control only"; the word "relay" is for Settings →
 * Advanced now, where the relay is set up.
 */
export function HomeOverviewSection({
  home,
  developerMode,
}: {
  home: HomeKitHome;
  developerMode?: boolean;
}) {
  const [accessDialogOpen, setAccessDialogOpen] = useState(false);

  const isOwner = !home.role || home.role === 'owner';
  const isShared = !isOwner;
  const isCloudManaged = home.isCloudManaged === true;

  const cloudEnrollment = useCloudEnrollment(home);
  // Reliability — uptime samples are recorded server-side, so CE has none.
  const { summary: uptime, loading: uptimeLoading } = useHomeUptime(home.id, isCommunity);
  const evidence = uptime?.reliability ?? null;

  const roleLabel = isShared
    ? (home.role === 'admin' ? 'Admin'
       : home.role === 'view' ? 'View'
       : home.role === 'control' ? 'Control'
       : 'Shared')
    : null;

  // Whether Homecast may add and edit accessories in Apple Home (reported by
  // relay 1.1.2+; the row is left out when unknown). "No" is the one answer
  // with something to do about it, and the way to do it sits beside it — the
  // home works perfectly well without, so it is not a warning.
  const canEdit = canEditAccessories(home.isAdmin);

  return (
    <div className="space-y-6">
      {accessDialogOpen && (
        <RelayFullAccessDialog
          open={accessDialogOpen}
          onOpenChange={setAccessDialogOpen}
          relayKind={isCloudManaged ? 'cloud' : 'self-hosted'}
          relayEmail={cloudEnrollment?.inviteEmail}
        />
      )}

      <SettingsGroup
        id="connection"
        title={isCommunity ? 'About this home' : 'Connection'}
        description={isCommunity ? undefined : 'Is this home working, and how well has it been.'}
        cardClassName="text-xs"
      >
        {/* Two columns where they fit, one where they do not — decided by the
            room the card actually has, not the window's: the same page sits
            beside a rail on a desktop and fills a phone. The hairline between
            them is the grid's own gap showing through, so it is a rule down the
            middle in one case and across in the other. */}
        <div
          className="grid gap-px bg-border/70"
          // Two columns only when each can hold a fact and its value on one
          // line, and the three uptime tiles side by side; narrower than that
          // the second column broke emails mid-word and stacked every tile's
          // caption a word a line.
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 21rem), 1fr))' }}
        >
          <div className="min-w-0 bg-card">
            <div className="divide-y divide-border/70 border-b border-border/70" data-testid="home-connection-rows">
              {!isCommunity && <ConnectedThroughRow home={home} />}
              {canEdit && (
                <SettingsRow
                  title="Can add and edit accessories"
                  control={canEdit === 'Yes' ? (
                    <span className={cn('text-sm font-semibold', TONE_TEXT.ok)} data-testid="home-can-edit">Yes</span>
                  ) : (
                    <span className="inline-flex flex-wrap items-center justify-end gap-2">
                      <span className="text-sm font-semibold text-muted-foreground" data-testid="home-can-edit">No</span>
                      <button
                        type="button"
                        onClick={() => setAccessDialogOpen(true)}
                        className="inline-flex h-6 items-center rounded-full border border-primary/30 bg-primary/5 px-2.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
                      >
                        Allow editing
                      </button>
                    </span>
                  )}
                />
              )}
            </div>

            <div className="py-1.5">
              {!isCommunity && roleLabel && <SettingsFact label="Your access" value={roleLabel} />}

              {!isCommunity && isShared && home.ownerEmail && (
                <SettingsFact label="Home owner" value={<span className="break-all">{home.ownerEmail}</span>} />
              )}

              <SettingsFact label="Accessories" value={home.accessoryCount ?? 0} />
              <SettingsFact label="Rooms" value={home.roomCount ?? 0} />

              {developerMode && (
                <SettingsFact
                  label={<span className="inline-flex items-center gap-1.5">Home ID <DevBadge /></span>}
                  value={<span className="break-all">{home.id}</span>}
                  mono
                />
              )}
            </div>
          </div>

          {!isCommunity && (evidence || uptimeLoading) && (
            <div className="min-w-0 space-y-4 bg-card p-4" data-testid="home-reliability-summary">
              {evidence ? (
                <>
                  {/* No badge: the row on the left already says whether the
                      home is online, live rather than as last recorded. */}
                  <ReliabilityCheck evidence={evidence} badge={false} />
                  <ReliabilityWindows evidence={evidence} />
                </>
              ) : (
                <p className="text-muted-foreground">Loading reliability…</p>
              )}
            </div>
          )}
        </div>

        {!isCommunity && evidence && (
          <div className="p-4" data-testid="home-reliability-history">
            <ReliabilityHistory evidence={evidence} />
          </div>
        )}

        {/* A server from before the evidence model answers with the older
            summary; it has no parts to lay out, so it is shown whole. */}
        {!isCommunity && uptime && !evidence && (
          <div className="p-4">
            <UptimeSectionView summary={uptime} embedded />
          </div>
        )}
      </SettingsGroup>
    </div>
  );
}
