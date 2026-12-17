/**
 * The decisions the Notifications page makes, without the page.
 *
 * Which automations get a switch, what a home's row says about them, what a
 * delivery reads as, and how a time is written — pure, so each is tested
 * without Apollo, a device fingerprint or a clock.
 */
import { automationContainsActionType } from '@/automation/utils/actionWalker';
import type { Automation } from '@/automation/types/automation';

export interface NotifyAutomation {
  id: string;
  name: string;
}

/**
 * The automations in a home that can notify, by name.
 *
 * Found by walking each automation's action tree for a Notify action — a
 * top-level look misses one nested in a branch. A definition that does not
 * parse is skipped: it cannot be shown, and it cannot notify either.
 */
export function notifyAutomations(
  entities: readonly { entityId?: string; dataJson: string }[] | null | undefined,
): NotifyAutomation[] {
  const found: NotifyAutomation[] = [];
  for (const entity of entities ?? []) {
    try {
      const automation = JSON.parse(entity.dataJson) as Automation;
      if (!automationContainsActionType(automation, 'notify')) continue;
      const id = automation.id || entity.entityId;
      if (!id) continue;
      found.push({ id, name: automation.name || 'Unnamed automation' });
    } catch {
      /* unreadable definition */
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The line under a home's name.
 *
 * `count` is null until that home's automations have been read, which only
 * happens once its row is opened — so null says nothing rather than guessing.
 */
export function homeNotificationSummary(count: number | null, silenced: number): string | null {
  if (count === null) return null;
  if (count === 0) return 'No automations in this home send notifications yet.';
  const can = `${count} ${count === 1 ? 'automation' : 'automations'} can notify`;
  return silenced > 0 ? `${can} · ${silenced} silenced` : can;
}

export type DeliveryTone = 'sent' | 'limited' | 'failed' | 'none';

export interface DeliveryBadge {
  key: string;
  label: string;
  tone: DeliveryTone;
}

/**
 * The server's own names for what went wrong (`notifications.py`), as words.
 * Anything it starts reporting later is shown as it arrives rather than hidden.
 */
const FAILURE_LABELS: Record<string, string> = {
  delivery_failed: 'push failed',
  push_rate_limited: 'push rate limited',
};

/**
 * What became of one notification: the channels it went out on, whether it was
 * held back by the rate limit, and what failed.
 *
 * A rate-limited send is logged twice — as the `rateLimited` flag and as a
 * `push_rate_limited` failure — and is one fact, so it is one badge.
 */
export function deliveryBadges(log: {
  channelsSent: string;
  channelsFailed: string | null;
  rateLimited: boolean;
}): DeliveryBadge[] {
  const badges: DeliveryBadge[] = [];
  const sent = log.channelsSent.split(',').map(c => c.trim()).filter(c => c && c !== 'none');
  for (const channel of sent) badges.push({ key: `sent:${channel}`, label: channel, tone: 'sent' });
  if (log.rateLimited) badges.push({ key: 'rate-limited', label: 'rate limited', tone: 'limited' });
  for (const code of (log.channelsFailed ?? '').split(',').map(c => c.trim()).filter(Boolean)) {
    if (code === 'push_rate_limited' && log.rateLimited) continue;
    badges.push({ key: `failed:${code}`, label: FAILURE_LABELS[code] ?? code.split('_').join(' '), tone: 'failed' });
  }
  if (sent.length === 0 && !log.rateLimited) badges.push({ key: 'none', label: 'none sent', tone: 'none' });
  return badges;
}

/** "Today, 14:02", "Yesterday, 22:10", then the date — in this device's time. */
export function formatNotificationTime(iso: string, now: Date = new Date(), locale?: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(at)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  const sameYear = at.getFullYear() === now.getFullYear();
  const date = at.toLocaleDateString(locale, {
    day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `${date}, ${time}`;
}
