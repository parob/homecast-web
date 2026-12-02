import { useState } from 'react';
import { useQuery, useMutation, useLazyQuery } from '@apollo/client/react';
import { Download, Loader2 } from 'lucide-react';
import { GET_HISTORY_STORAGE_STATS, EXPORT_HISTORY } from '@/lib/graphql/queries';
import {
  SET_HOME_HISTORY_ENABLED, SET_HOME_SHARED_ANALYTICS_ENABLED, PURGE_HISTORY,
} from '@/lib/graphql/mutations';
import { isCommunity } from '@/lib/config';
import { SettingsRow, SettingsSwitchRow, useSettingsLayout } from './kit';
import { saveTextFile } from '@/lib/saveFile';
import { toast } from 'sonner';
import type { HistoryStorageStatsData } from '@/lib/graphql/types';

/**
 * Per-home Analytics settings — ONE toggle, storage figures, export and the
 * delete-everything button the privacy story requires. These are rows in the
 * home's "Features for this home" card (Settings → Homes → home), where a
 * per-home switch belongs. "History" survives only in the API and storage
 * layer (get_history, historyStorageStats, history_sample) — everything a
 * person reads says Analytics.
 */

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function HomeHistorySettings({
  home, isAdmin = true,
}: {
  home: { id: string; name: string };
  /**
   * Both mutations here require home-admin server-side. The master toggle has
   * always been admin-only and the UI simply never said so; a member with
   * control rights got a switch that failed on click.
   */
  isAdmin?: boolean;
}) {
  const { phone } = useSettingsLayout();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data, refetch } = useQuery<{ historyStorageStats: HistoryStorageStatsData }>(
    GET_HISTORY_STORAGE_STATS,
    { variables: { homeId: home.id }, fetchPolicy: 'cache-and-network' },
  );
  const stats = data?.historyStorageStats;

  const [setEnabled] = useMutation(SET_HOME_HISTORY_ENABLED);
  const [setSharedAnalytics] = useMutation(SET_HOME_SHARED_ANALYTICS_ENABLED);
  const [purge] = useMutation(PURGE_HISTORY);
  const [exportHistory, { loading: exporting }] = useLazyQuery<{ exportHistory: string }>(EXPORT_HISTORY, {
    fetchPolicy: 'network-only',
  });

  const handleExport = async () => {
    try {
      const result = await exportHistory({ variables: { homeId: home.id } });
      const csv = result.data?.exportHistory;
      if (!csv) {
        toast('Nothing to export', { description: 'No data recorded for this home yet.' });
        return;
      }
      const filename = `homecast-analytics-${home.name.toLowerCase().replace(/\s+/g, '-')}.csv`;
      // A blob download silently does nothing in the Mac app's WebView —
      // the helper picks a path that actually works there.
      const outcome = await saveTextFile(filename, csv, 'text/csv');
      if (outcome === 'copied') {
        toast('Copied to clipboard', { description: 'This app build can\'t save files directly — paste into a spreadsheet or text file.' });
      } else if (outcome === 'failed') {
        toast.error('Export failed', { description: 'Could not save or copy the data.' });
      }
    } catch (e) {
      console.error('[HomeHistorySettings] export failed', e);
      toast.error('Export failed', { description: String(e) });
    }
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await refetch();
    } catch (e) {
      console.error('[HomeHistorySettings] mutation failed', e);
    } finally {
      setBusy(false);
    }
  };

  // Every row is this one home's, so the block carries the feature's id and
  // the page's Features card draws the rules between rows.
  const block = 'divide-y divide-border/70';

  if (!stats) {
    return (
      <div className={block} data-home-section="analytics">
        <SettingsRow
          title="Record history"
          info="Record how accessories change over time, to chart and analyse."
          control={<Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
        />
      </div>
    );
  }

  // Two quiet text actions, not two filled buttons: they are the occasional
  // thing to do with the data, not the point of the row.
  const action = 'whitespace-nowrap text-xs font-medium hover:underline disabled:opacity-50';
  const recordedDataActions = (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {confirmDelete ? (
        <>
          <button
            type="button"
            className={`${action} text-destructive`}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await purge({ variables: { homeId: home.id } });
                setConfirmDelete(false);
              })
            }
          >
            Delete all data
          </button>
          <button type="button" className={`${action} text-muted-foreground`} disabled={busy} onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <button type="button" className={`${action} inline-flex items-center gap-1 text-primary`} disabled={busy || exporting} onClick={handleExport}>
            <Download className="h-3 w-3" aria-hidden="true" />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
          <button type="button" className={`${action} text-destructive`} disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete…
          </button>
        </>
      )}
    </span>
  );

  return (
    <div className={block} data-home-section="analytics">
      <SettingsSwitchRow
        title="Record history"
        ariaLabel="Analytics"
        info={<>
          <p>Record how accessories change over time, to chart and analyse.</p>
          <p>{isCommunity ? 'Recordings stay on this Mac and never leave your home.' : 'Recordings are stored in your Homecast Cloud account.'}</p>
        </>}
        checked={stats.enabled}
        disabled={busy || !isAdmin}
        onChange={(checked) => run(() => setEnabled({ variables: { homeId: home.id, enabled: checked } }))}
      />

      {/*
        Shown only while recording is on, and nested under it, because
        there is nothing to share when nothing is being recorded — the
        same reason Export and Delete live inside this branch. Turning
        recording off does NOT clear this flag server-side: the two are
        ANDed at read time, so switching recording back on cannot silently
        re-publish, and a deliberate choice is not destroyed by an
        unrelated one.
      */}
      {stats.enabled && (
        <SettingsSwitchRow
          title="Show on shared links"
          ariaLabel="Analytics on shared links"
          info="Anyone with a share link for this home can open Analytics for what that link shows — nothing else. Off by default."
          checked={stats.sharedAnalyticsEnabled ?? false}
          disabled={busy || !isAdmin}
          onChange={(checked) => run(() => setSharedAnalytics({ variables: { homeId: home.id, enabled: checked } }))}
        />
      )}

      {stats.enabled && (
        <SettingsRow
          title="Recorded data"
          // What is recorded so far is a value, and stays in view.
          description={`${stats.seriesCount} characteristics · ${stats.sampleRows.toLocaleString()} readings · ~${formatBytes(stats.estBytes)}`}
          info={isCommunity
            ? 'Stays on this Mac and never leaves your home.'
            : 'Stored in your Homecast Cloud account.'}
          // Beside the words where there is room; under them on a phone, where
          // two buttons beside a sentence leave the sentence a word wide.
          control={phone ? undefined : recordedDataActions}
        >
          {phone && <div className="mt-1.5">{recordedDataActions}</div>}
        </SettingsRow>
      )}
    </div>
  );
}
