import { useMemo } from 'react';
import { useTransitFeed } from '@/hooks/useTransit';
import { useHomeServing } from '@/hooks/useHomeServing';
import { homeRelayStatus } from './home-relay-status';
import { Loader2, Send, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AccessoryWidget } from '@/components/widgets/AccessoryWidget';
import { PropertyEditor, AccessoryTypeIcon, CopyButton, SectionLabel, formatClock, type PublishEntry } from './helpers';
import { AvailabilityDot } from './TreeRow';
import { PublishLog } from './PublishLog';
import { mqttToAccessory, mqttPublishFor, type DeviceInfo } from './widget-adapter';
import type { TopicMessage, MqttRowType } from './topic-tree';

/** The sheet shows one of these at a time; the pane shows all three stacked. */
export type InspectorTab = 'control' | 'payload' | 'published';

interface InspectorPanelProps {
  topic: string;
  message: TopicMessage | undefined;
  effectivePayload: string;
  pending?: boolean;
  publishError?: string;
  /** The retained `/info` for this topic, when the bridge published one. */
  info?: DeviceInfo | null;
  rowType: MqttRowType;
  /** 'online' | 'offline', when the accessory has published its availability. */
  availability?: string;
  /** How many accessories a group holds. */
  memberCount?: number;
  /** The group this accessory is a member of, if any — a way to it. */
  groupTopic?: string;
  onSelectTopic?: (topic: string) => void;
  home?: { id: string; name: string };
  managed?: boolean;
  // Only used by the 'sheet' variant.
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  publishValue: string;
  onPublishValueChange: (v: string) => void;
  onPublishToSet: (topic: string, payload: string) => void;
  onPublishProp: (topic: string, key: string, value: unknown) => void;
  /** What this browser has sent to this topic's `/set`, newest first. */
  history?: PublishEntry[];
  /** How many publishes the session holds in all — the way to the full list. */
  historyTotal?: number;
  onShowSession?: () => void;
  onClose: () => void;
  // 'pane': desktop sidebar — every section stacked, no tabs.
  // 'sheet': mobile bottom drawer — one section at a time via tabs.
  variant: 'pane' | 'sheet';
}

const formatJson = (raw: string) => {
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
};

// Detail view for the selected topic: the real Dashboard widget (or a raw
// property editor for unknown types), the JSON payload editor that publishes
// to <topic>/set, and what has been sent there from this browser.
export function InspectorPanel({
  topic, message, effectivePayload, pending = false, publishError, info, rowType,
  availability, memberCount, groupTopic, onSelectTopic, home, managed,
  tab, onTabChange, publishValue, onPublishValueChange,
  onPublishToSet, onPublishProp, history = [], historyTotal = 0, onShowSession, onClose, variant,
}: InspectorPanelProps) {
  const serving = useHomeServing(home?.id, 'cloud');
  const relay = homeRelayStatus(home?.name ?? 'This home', serving, managed);
  const unavailable = !!serving && serving.state !== 'served';
  // Built once per payload, not per render: the accessory's identity is what
  // tells the feed below that something has changed.
  const adapted = useMemo(
    () => mqttToAccessory(topic, effectivePayload, !unavailable, info),
    [topic, effectivePayload, unavailable, info],
  );
  // This accessory never passes the cache, which is where a move in flight is
  // otherwise heard — so say it here, and a blind told to close from this pane
  // reads as on its way exactly as it does on the dashboard.
  useTransitFeed(adapted?.accessory);
  const renderControls = () => {
    if (!adapted) {
      return <PropertyEditor payload={effectivePayload} onPublish={(k, v) => onPublishProp(topic, k, v)} />;
    }
    const { accessory } = adapted;
    return (
      <AccessoryWidget
        accessory={accessory}
        onToggle={(_id, characteristicType, currentValue) => {
          const out = mqttPublishFor(accessory, characteristicType, !currentValue);
          if (!out) return;
          onPublishProp(topic, out.key, out.value);
        }}
        onSlider={(_id, characteristicType, value) => {
          const out = mqttPublishFor(accessory, characteristicType, value);
          if (!out) return;
          onPublishProp(topic, out.key, out.value);
        }}
        // Anything that isn't a toggle or a slider comes through here: a
        // timer's Start, a mode's option, a text or date value. Without it the
        // widget called an undefined handler and the press did nothing at all —
        // every string-valued control in the browser was inert.
        onSetValue={(_id, characteristicType, value) => {
          const out = mqttPublishFor(accessory, characteristicType, value);
          if (!out) return;
          onPublishProp(topic, out.key, out.value);
        }}
        getEffectiveValue={(_id, _characteristicType, serverValue) => serverValue}
      />
    );
  };

  const cut = topic.lastIndexOf('/');
  const prefix = topic.slice(0, cut + 1);
  const name = topic.slice(cut + 1);
  const kind = rowType === 'group'
    ? `Group${memberCount ? ` · ${memberCount} ${memberCount === 1 ? 'member' : 'members'}` : ''}`
    : rowType === 'home' ? 'Home status' : 'Accessory';
  const maker = [info?.manufacturer, info?.model].filter(Boolean).join(' · ');
  const liveValue = formatJson(effectivePayload);
  const sheet = variant === 'sheet';
  const show = (t: InspectorTab) => !sheet || tab === t;
  const TABS: Array<[InspectorTab, string]> = [
    ['control', 'Control'],
    ['payload', 'Payload'],
    ['published', history.length ? `Published · ${history.length}` : 'Published'],
  ];

  return (
    <div data-mqtt-inspector className="flex min-w-0 flex-col">
      {/* What is selected: name, kind, the full topic, and how fresh it is */}
      <div className="space-y-2.5 border-b px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[9px] bg-muted">
            <AccessoryTypeIcon payload={effectivePayload} info={info} className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-mono text-[15px] font-semibold" title={name}>{name}</h2>
            <p className="truncate text-[12px] text-muted-foreground">
              {kind}
              {groupTopic && (
                <> · in group{' '}
                  <button type="button" onClick={() => onSelectTopic?.(groupTopic)} className="font-mono text-primary hover:underline">
                    {groupTopic.split('/').pop()}
                  </button>
                </>
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} title="Close (Esc)" aria-label="Close inspector" className="-mr-1.5 shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-1 rounded-md border bg-background py-0.5 pl-2.5 pr-0.5 font-mono text-[12px]">
          <span className="min-w-0 flex-1 truncate" title={topic}><span className="text-muted-foreground">{prefix}</span>{name}</span>
          <CopyButton text={topic} label="Copy topic" />
        </div>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-muted-foreground">
          {availability && (
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <AvailabilityDot availability={availability} />{availability === 'offline' ? 'Offline' : 'Online'}
            </span>
          )}
          {pending ? (
            <span role="status" className="flex items-center gap-1 text-foreground" title="Waiting for a matching state update">
              <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin motion-reduce:animate-none" /> Updating…
            </span>
          ) : <>
            {message && message.updates > 0 && <span className="tabular-nums">{message.updates} {message.updates === 1 ? 'update' : 'updates'}</span>}
            {message && <span>Last <span className="font-mono tabular-nums">{formatClock(message.timestamp)}</span></span>}
          </>}
          {maker && <span className="truncate">{maker}</span>}
        </div>
      </div>
      {publishError && <p role="alert" className="border-b px-4 py-2 text-xs text-destructive">{publishError}</p>}
      {/* The cloud route can be unknown, waiting, reconnecting or offline. */}
      {home && serving?.state !== 'served' && (
        <div className={`border-b px-4 py-2 text-[12px] ${relay.tone === 'bad' ? 'text-red-700 dark:text-red-400' : relay.tone === 'warn' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
          {relay.label}{unavailable ? ' — publishes cannot currently reach this home.' : ''}
          {relay.explanation && <p>{relay.explanation}</p>}
        </div>
      )}
      {sheet && (
        <div role="tablist" aria-label="Inspector sections" className="mx-4 mt-3 flex gap-0.5 rounded-lg border p-0.5">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className={cn('h-9 flex-1 rounded-md text-[13px]', tab === id ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {show('control') && (
        <section aria-busy={pending} className={cn('min-w-0 px-4 py-3.5', !sheet && 'border-b')}>
          {!sheet && <SectionLabel className="mb-2.5">Control</SectionLabel>}
          {renderControls()}
        </section>
      )}
      {show('payload') && (
        <section className={cn('min-w-0 px-4 py-3.5', !sheet && 'border-b')}>
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <SectionLabel>Payload</SectionLabel>
            <span className="text-[11px] text-muted-foreground">Live · editing pauses updates</span>
          </div>
          <textarea
            aria-label="Payload to publish"
            spellCheck={false}
            ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }}
            value={publishValue}
            onChange={(e) => { onPublishValueChange(e.target.value); const t = e.target; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }}
            className="block min-h-[40px] w-full resize-y rounded-t-md border bg-background px-3 py-2.5 font-mono text-[12px] leading-relaxed outline-none focus:border-primary"
          />
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-b-md border border-t-0 py-1.5 pl-3 pr-1.5">
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" title={topic + '/set'}>to …/{name}/set</span>
            <span className="flex shrink-0 items-center gap-1.5">
              {publishValue !== liveValue && (
                <button type="button" onClick={() => onPublishValueChange(liveValue)} className="rounded border px-2.5 py-1 text-[12px] hover:bg-muted">Reset</button>
              )}
              <button type="button" onClick={() => onPublishToSet(topic, publishValue)} className="flex items-center gap-1.5 rounded bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90">
                <Send aria-hidden="true" className="h-3 w-3" /> Publish
              </button>
            </span>
          </div>
        </section>
      )}
      {show('published') && (sheet || history.length > 0) && (
        <section className="min-w-0 px-4 py-3.5">
          {!sheet && (
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <SectionLabel>Published from here</SectionLabel>
              {onShowSession && historyTotal > history.length && (
                <button type="button" onClick={onShowSession} className="text-[11px] text-primary hover:underline">All {historyTotal}</button>
              )}
            </div>
          )}
          {history.length > 0
            ? <PublishLog entries={history} onRepublish={(entry) => onPublishToSet(topic, entry.payload)} />
            : <p className="py-2 text-[12px] text-muted-foreground">Nothing published to this topic from this browser yet.</p>}
        </section>
      )}
    </div>
  );
}
