import { useState } from 'react';
import { isCommunity } from '@/lib/config';
import { RelayFullAccessDialog } from './RelayFullAccessDialog';
import type { HomeKitHome } from '@/lib/graphql/types';
import { UptimeSectionView, useHomeUptime } from '../UptimeSection';
import { ReliabilityCheck, ReliabilityHistory, ReliabilityWindows } from '../HomeReliabilityView';
import { useCloudEnrollment } from './RemoveFromCloudRelay';
import { HomeConnectionSummary } from '@/components/layout/status/HomeConnectionSummary';
import { useHomeServing } from '@/hooks/useHomeServing';
import { DevBadge, SettingsFact, SettingsGroup } from '../kit';

/**
 * The top of a home's page: the one optional prompt a home can carry, then its
 * Connection group — is this home working, and how well has it been.
 *
 * Connection is one card because its halves answer one question. The home's
 * live standing and the facts about it sit on the left; what the server has
 * measured sits beside them (under them, where there is no room for two
 * columns); the last seven days run across the bottom.
 */
export function HomeOverviewSection({
  home,
  developerMode,
}: {
  home: HomeKitHome;
  developerMode?: boolean;
}) {
  const serving = useHomeServing(home.id);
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
          <div className="min-w-0 bg-card py-1.5">
            {!isCommunity && (
              <div className="px-4 py-2">
                <HomeConnectionSummary home={home} surface="home_settings_detail" />
              </div>
            )}

            {/* What the relay may do in Apple Home (reported by relay 1.1.2+;
                hidden when unknown). Said as what it means, not as Apple's
                permission name — "View-only" read as "can't control anything".

                Control only is the one value with something to do about it,
                and the way to do it sits beside it. That replaced an amber
                banner above the whole page, for a permission the home works
                perfectly well without. */}
            {typeof home.isAdmin === 'boolean' && (
              <SettingsFact
                label="Apple Home access"
                value={home.isAdmin ? 'Control and edit' : (
                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                    Control only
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

            {!isCommunity && roleLabel && <SettingsFact label="Your access" value={roleLabel} />}

            {!isCommunity && isShared && home.ownerEmail && (
              <SettingsFact label="Home owner" value={<span className="break-all">{home.ownerEmail}</span>} />
            )}

            {!isCommunity && home.relayOwnerEmail && home.relayOwnerEmail !== home.ownerEmail && (
              <SettingsFact label="Relay operator" value={<span className="break-all">{home.relayOwnerEmail}</span>} />
            )}

            <SettingsFact label="Accessories" value={home.accessoryCount ?? 0} />
            <SettingsFact label="Rooms" value={home.roomCount ?? 0} />

            {!isCommunity && serving?.by && (
              <SettingsFact label="Serving device" value={<span className="break-all">{serving.by}</span>} mono />
            )}

            {developerMode && (
              <SettingsFact
                label={<span className="inline-flex items-center gap-1.5">Home ID <DevBadge /></span>}
                value={<span className="break-all">{home.id}</span>}
                mono
              />
            )}
          </div>

          {!isCommunity && (evidence || uptimeLoading) && (
            <div className="min-w-0 space-y-4 bg-card p-4" data-testid="home-reliability-summary">
              {evidence ? (
                <>
                  <ReliabilityCheck evidence={evidence} />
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
