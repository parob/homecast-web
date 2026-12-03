import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useHasCloudRelayHome } from '@/hooks/useHasCloudRelayHome';
import { useHomeServing } from '@/hooks/useHomeServing';
import { useLocalMode } from '@/hooks/useLocalMode';
import { useStatusLog } from '@/hooks/useStatusLog';
import { buildAnswerCard, type CardTone } from '@/lib/answer-card';
import { isCommunity } from '@/lib/config';
import { connectionWords } from '@/lib/home-connection-words';
import { thisDeviceNoun } from '@/lib/platform';
import { statusPresentation } from '@/lib/status-badge';
import { cn } from '@/lib/utils';
import { isRelayCapable, isRelayEnabled } from '@/native/homekit-bridge';
import { getHomeServing, getThisDevice } from '@/server/home-serving';

type SummaryHome = { id: string; name: string; isCloudManaged?: boolean };

/**
 * One home's standing, by the dashboard's own status model.
 *
 * A hook rather than only a component because Settings shows the same fact at
 * three sizes — a dot in the rail, a dot and a few words in the homes list, the
 * full answer on the home's page — and three places that each work it out
 * would be three places free to disagree about whether a home is up.
 */
export function useHomeConnection(home: SummaryHome, scope: 'device' | 'cloud' = 'device') {
  const { user } = useAuth();
  const { quality } = useWebSocket();
  const hasCloudRelayHome = useHasCloudRelayHome(user?.accountType);
  const serving = useHomeServing(home.id, scope);
  const local = useLocalMode(home.id);
  const [, tick] = useState(0);
  const deadline = serving?.state === 'waiting' ? serving.graceEndsAt : null;
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  const community = scope === 'device' && isCommunity && isRelayCapable();
  const input = {
    quality: community ? 'good' as const : quality, serving,
    relayServing: getHomeServing(home.id), thisDevice: getThisDevice(),
    localReason: scope === 'device' ? local.reason : null, unmapped: scope === 'device' && local.identityState === 'unmapped',
    managed: hasCloudRelayHome || user?.accountType === 'managed' || home.isCloudManaged === true,
    community, relayEnabled: isRelayEnabled(), homeSelected: true, reconnected: false,
  };
  const presentation = statusPresentation(input);
  const answer = buildAnswerCard({ ...input, homeName: home.name, deviceNoun: thisDeviceNoun(), rtt: null });
  return { presentation, answer, input, serving, scope };
}

type WordsHome = SummaryHome & {
  role?: string | null;
  ownerEmail?: string | null;
  relayOwnerEmail?: string | null;
};

/**
 * The same standing in plain words, for Settings: what the home is connected
 * through, a word for whether that is online, and a line when it is not the
 * usual way (`lib/home-connection-words`). The colour is still the answer
 * card's, so the words cannot disagree with the dot about how bad it is.
 */
export function useHomeConnectionWords(home: WordsHome) {
  const { user } = useAuth();
  const connection = useHomeConnection(home);
  const { input, answer } = connection;
  const words = connectionWords({
    serving: connection.serving,
    quality: input.quality,
    thisDevice: input.thisDevice,
    deviceNoun: thisDeviceNoun(),
    managed: input.managed,
    cloudHome: home.isCloudManaged === true,
    relayOwnerEmail: home.relayOwnerEmail ?? null,
    ownerEmail: home.ownerEmail ?? null,
    selfEmail: user?.email ?? null,
    shared: !!home.role && home.role !== 'owner',
    community: input.community,
  });
  return { ...connection, words, tone: answer.tone };
}

/** The text colour for a status word, by the answer card's tone. */
export const TONE_TEXT: Record<CardTone, string> = {
  ok: 'text-green-700 dark:text-green-400',
  warn: 'text-amber-700 dark:text-amber-400',
  bad: 'text-red-700 dark:text-red-400',
  idle: 'text-muted-foreground',
};

/**
 * A home's standing in a word or two, for a list row or an index.
 *
 * The status model's own label when it has one ("Relay offline", "Local
 * Mode"); it has none for a home that is fine, because the dashboard shows a
 * bare dot then. A list cannot: a row of names with nothing beside the healthy
 * ones reads as "unknown". The verdict is not used here — it names the home
 * ("County Hall is working"), and a row already says which home it is.
 */
export function shortHomeStatus(
  presentation: { label: string | null },
  answer: { tone: 'ok' | 'warn' | 'bad' | 'idle'; verdict: string },
): string {
  if (presentation.label) return presentation.label;
  switch (answer.tone) {
    case 'ok': return 'Working';
    case 'idle': return 'Checking…';
    default: return answer.verdict;
  }
}

/** The dashboard's status model, rendered as a readable row on other screens. */
export function HomeConnectionSummary({ home, surface = 'home_summary', scope = 'device' }: {
  home: SummaryHome;
  surface?: string;
  scope?: 'device' | 'cloud';
}) {
  const { presentation, answer, input, serving } = useHomeConnection(home, scope);
  useStatusLog(surface, { homeId: home.id, scope, quality: input.quality, serving,
    relayServing: input.relayServing, localReason: input.localReason,
    label: presentation.label, verdict: answer.verdict, because: answer.because, colour: presentation.dotClass });
  return <div className="flex items-start gap-2 text-xs text-muted-foreground">
    <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', presentation.dotClass, presentation.pulse && 'animate-pulse')} />
    <div>
      <p className="font-medium text-foreground">{presentation.label ?? answer.verdict}</p>
      {answer.because && <p>{answer.because}</p>}
      {answer.via && <p>{answer.via}</p>}
      {answer.caveat && <p>{answer.caveat}</p>}
      {answer.note && <p>{answer.note}</p>}
    </div>
  </div>;
}

/**
 * The same standing as a dot, with the words for a screen reader.
 *
 * Settings' own: the rail and the phone's index. `withLabel` adds the word
 * beside it — "Online", "Offline" — for a list row that has the room. Neither
 * form logs: these sit beside a surface that already does, and a rail of dots
 * would otherwise write a status line per home per change.
 */
export function HomeStatusDot({ home, withLabel = false, className }: {
  home: WordsHome;
  withLabel?: boolean;
  className?: string;
}) {
  const { presentation, words } = useHomeConnectionWords(home);
  const spoken = words.note ? `${words.status}. ${words.note}` : words.status;
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)} data-testid="home-status-dot" title={spoken}>
      <span
        className={cn('h-1.5 w-1.5 shrink-0 rounded-full', presentation.dotClass, presentation.pulse && 'animate-pulse')}
        aria-hidden="true"
      />
      {withLabel
        ? <span className="min-w-0 truncate">{words.status}</span>
        : <span className="sr-only">{spoken}</span>}
    </span>
  );
}
