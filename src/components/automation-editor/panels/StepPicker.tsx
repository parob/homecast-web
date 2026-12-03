// Choosing what to add: a trigger, a condition, or a step.
//
// Asked in the terms of what the step does, grouped by what you are trying to
// do, and saying where the step will land — the same words and the same
// groups on a phone (a sheet of tiles) and a desktop (a panel with a line
// about each). It used to be two vocabularies: a desktop palette of 23 entries
// under the engine's names, and a phone sheet that said it plainly.

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { getNodeIcon } from '../icons';
import { ALL_NODE_DEFINITIONS, CATEGORY_STYLES, type NodeDefinition } from '../constants';
import { useAgentAvailable } from '@/lib/agent-launch';
import { cn } from '@/lib/utils';

interface Choice { type: string; title: string; hint: string }
interface Group { heading: string; choices: Choice[] }

const TRIGGER_GROUPS: Group[] = [
  {
    heading: 'When',
    choices: [
      { type: 'device_changed', title: 'An accessory changes', hint: 'A door opens, a light turns on, it gets warm' },
      { type: 'schedule', title: 'A time of day', hint: 'A set time, every so often, or sunrise and sunset' },
      { type: 'device_offline', title: 'An accessory stops responding', hint: 'Or comes back' },
      { type: 'webhook', title: 'A web address is called', hint: 'Start it from another service' },
      { type: 'error', title: 'Another automation fails', hint: 'To be told, or to clean up' },
    ],
  },
];

const CONDITION_GROUPS: Group[] = [
  {
    heading: 'Only if',
    choices: [
      { type: 'state', title: 'An accessory is…', hint: 'On, open, locked, above a number' },
      { type: 'time', title: 'A time of day', hint: 'After, before, or between two times' },
      { type: 'sun', title: 'Daylight', hint: 'After sunset, before sunrise' },
      { type: 'template', title: 'A formula is true', hint: 'For anything else' },
    ],
  },
];

/**
 * Merge and Sticky Note are not here. The step after a block already runs
 * whichever path was taken, and any later step can use an earlier step's
 * result, which was all Merge did; a note now lives on its step.
 */
const STEP_GROUPS: Group[] = [
  {
    heading: 'Do something',
    choices: [
      { type: 'set_device', title: 'Set an accessory', hint: 'Turn it on or off, dim it, lock it' },
      { type: 'run_scene', title: 'Run a scene', hint: 'One of your Apple Home scenes' },
      { type: 'notify', title: 'Send a notification', hint: 'To you and people in this home' },
      { type: 'agent', title: 'Ask the Agent', hint: 'A task in your own words' },
      { type: 'virtual', title: 'Set a virtual accessory', hint: 'A mode, switch, counter or timer' },
    ],
  },
  {
    heading: 'Wait',
    choices: [
      { type: 'delay', title: 'Wait a while', hint: 'Seconds, minutes or hours' },
      { type: 'wait', title: 'Wait until something happens', hint: 'With a limit on how long' },
    ],
  },
  {
    heading: 'Decide',
    choices: [
      { type: 'if', title: 'If, otherwise', hint: 'Two paths' },
      { type: 'choose', title: 'Choose one path', hint: 'The first of several that matches' },
      { type: 'stop', title: 'Stop here', hint: 'End the automation' },
    ],
  },
  {
    heading: 'Together and again',
    choices: [
      { type: 'parallel', title: 'Do things at the same time', hint: 'Several paths at once' },
      { type: 'repeat', title: 'Repeat', hint: 'A number of times, while or until' },
    ],
  },
  {
    heading: 'More',
    choices: [
      { type: 'http_request', title: 'Send a web request', hint: 'Call another service' },
      { type: 'code', title: 'Run code', hint: 'JavaScript, to work something out' },
      { type: 'sub_workflow', title: 'Run another automation', hint: 'And carry on when it ends' },
      { type: 'variables', title: 'Remember a value', hint: 'For later steps to use' },
    ],
  },
];

export type PickerKind = 'trigger' | 'condition' | 'step';

/** Every kind of step the add menu offers, by editor type. Exported for tests. */
export function offeredTypes(kind: PickerKind): string[] {
  const groups = kind === 'trigger' ? TRIGGER_GROUPS : kind === 'condition' ? CONDITION_GROUPS : STEP_GROUPS;
  return groups.flatMap((g) => g.choices.map((c) => c.type));
}

interface StepPickerProps {
  kind: PickerKind;
  /** Where the choice will land, in the person's terms: "At the end", "Under Otherwise". */
  where?: string;
  layout: 'sheet' | 'panel';
  onPick: (def: NodeDefinition) => void;
  onClose: () => void;
}

const HEADINGS: Record<PickerKind, string> = { trigger: 'Add a trigger', condition: 'Add a condition', step: 'Add a step' };

export function StepPicker({ kind, where, layout, onPick, onClose }: StepPickerProps) {
  const agentAvailable = useAgentAvailable();
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const base = kind === 'trigger' ? TRIGGER_GROUPS : kind === 'condition' ? CONDITION_GROUPS : STEP_GROUPS;
    const q = query.trim().toLowerCase();
    return base
      .map((group) => ({
        ...group,
        choices: group.choices
          .filter((c) => c.type !== 'agent' || agentAvailable)
          // Searching the words shown, which is a filter on a list, not a reading of meaning.
          .filter((c) => !q || `${c.title} ${c.hint}`.toLowerCase().includes(q))
          .map((c) => ({ ...c, def: ALL_NODE_DEFINITIONS.find((d) => d.type === c.type && (kind !== 'condition' || d.category === 'condition')) }))
          .filter((c): c is Choice & { def: NodeDefinition } => !!c.def),
      }))
      .filter((group) => group.choices.length > 0);
  }, [kind, agentAvailable, query]);

  const sheet = layout === 'sheet';
  const heading = HEADINGS[kind];

  const search = (
    <label className={cn('flex items-center gap-2 rounded-xl bg-muted px-3 text-muted-foreground', sheet ? 'h-11' : 'h-9')}>
      <Search className="h-4 w-4 shrink-0" />
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={kind === 'step' ? 'Search steps' : kind === 'trigger' ? 'Search triggers' : 'Search conditions'}
        aria-label={kind === 'step' ? 'Search steps' : kind === 'trigger' ? 'Search triggers' : 'Search conditions'}
        className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
        data-testid="picker-search"
      />
    </label>
  );

  const tile = (choice: Choice & { def: NodeDefinition }) => {
    const Icon = getNodeIcon(choice.def.icon);
    const styles = CATEGORY_STYLES[choice.def.category];
    return (
      <button
        key={choice.type}
        type="button"
        onClick={() => onPick(choice.def)}
        data-testid={`pick-${choice.type}`}
        className={cn(
          'flex items-center gap-2.5 text-left',
          sheet ? 'min-h-14 rounded-2xl bg-muted/60 px-2.5 py-2' : 'rounded-lg px-2 py-1.5 hover:bg-muted/70',
        )}
      >
        <span className={cn('flex shrink-0 items-center justify-center', sheet ? 'h-8 w-8 rounded-[0.6rem]' : 'h-7 w-7 rounded-lg', styles.iconBg)}>
          <Icon className={cn('h-4 w-4', styles.iconColor)} />
        </span>
        <span className="min-w-0">
          <span className={cn('block font-semibold leading-snug', sheet ? 'text-sm' : 'text-[13px]')}>{choice.title}</span>
          {!sheet && <span className="block text-xs leading-snug text-muted-foreground">{choice.hint}</span>}
        </span>
      </button>
    );
  };

  const groupsView = (
    <div className={cn(sheet ? 'space-y-4' : 'grid grid-cols-2 gap-x-4 gap-y-3')}>
      {groups.length === 0 && <p className="px-1 py-2 text-sm text-muted-foreground">Nothing matches “{query}”.</p>}
      {(sheet ? [groups] : splitColumns(groups)).map((column, c) => (
        <div key={c} className={cn(sheet ? 'contents' : 'space-y-3')}>
          {column.map((group) => (
            <section key={group.heading} className="space-y-1.5">
              {(groups.length > 1 || kind === 'step') && <h3 className="px-1 text-xs font-semibold text-muted-foreground">{group.heading}</h3>}
              <div className={cn(sheet ? 'grid grid-cols-2 gap-2' : 'flex flex-col')}>
                {group.choices.map(tile)}
              </div>
            </section>
          ))}
        </div>
      ))}
    </div>
  );

  if (sheet) {
    return (
      <div className="absolute inset-0 z-30 flex flex-col justify-end bg-black/35" onClick={onClose} data-testid="step-picker">
        <div
          role="dialog"
          aria-label={heading}
          onClick={(e) => e.stopPropagation()}
          className="flex max-h-[88%] flex-col rounded-t-[1.75rem] bg-background shadow-2xl"
        >
          <div className="flex justify-center pt-2"><span className="h-1.5 w-10 rounded-full bg-muted-foreground/25" /></div>
          <div className="flex items-center gap-3 px-5 pb-2 pt-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold">{heading}</h2>
              {where && <p className="text-xs text-muted-foreground">{where}</p>}
            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="px-4 pb-2">{search}</div>
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-2">{groupsView}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-30 flex items-start justify-center bg-black/10 pt-16" onClick={onClose} data-testid="step-picker">
      <div
        role="dialog"
        aria-label={heading}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100%-6rem)] w-[min(40rem,calc(100%-2rem))] flex-col rounded-2xl bg-background p-3 shadow-2xl ring-1 ring-border"
      >
        <div className="flex items-center gap-3 px-1 pb-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">{heading}</h2>
            {where && <p className="text-xs text-muted-foreground">{where}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        {search}
        <div className="mt-2 overflow-y-auto">{groupsView}</div>
      </div>
    </div>
  );
}

/** Two columns of groups, balanced by how many choices each holds. */
function splitColumns<T extends { choices: unknown[] }>(groups: T[]): T[][] {
  if (groups.length < 2) return [groups];
  const total = groups.reduce((n, g) => n + g.choices.length + 1, 0);
  const left: T[] = [];
  let count = 0;
  for (const group of groups) {
    const size = group.choices.length + 1;
    if (left.length > 0 && count + size > Math.ceil(total / 2)) break;
    left.push(group);
    count += size;
  }
  return [left, groups.slice(left.length)];
}
