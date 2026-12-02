// Choosing what to add, on a phone.
//
// The canvas has a palette down its side. A phone has no side, and a list of
// every kind of node by its engine name ("Device Changed", "HTTP Request") is
// a poor question to ask someone who wants the hall light to come on. This
// asks it in the terms of what the step does, grouped by what you are trying
// to do, and says where the step will land.

import { X } from 'lucide-react';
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

const STEP_GROUPS: Group[] = [
  {
    heading: 'Do something',
    choices: [
      { type: 'set_device', title: 'Set an accessory', hint: 'Turn it on or off, dim it, lock it' },
      { type: 'run_scene', title: 'Run a scene', hint: 'One of your Apple Home scenes' },
      { type: 'notify', title: 'Send a notification', hint: 'To you and the people in this home' },
      { type: 'agent', title: 'Ask the Agent', hint: 'Hand it a task in your own words' },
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
      { type: 'if', title: 'If, otherwise', hint: 'Two paths, each with its own steps' },
      { type: 'stop', title: 'Stop here', hint: 'End the automation at this point' },
    ],
  },
  {
    heading: 'More',
    choices: [
      { type: 'http_request', title: 'Send a web request', hint: 'Call another service' },
      { type: 'code', title: 'Run code', hint: 'JavaScript, to work something out' },
      { type: 'sub_workflow', title: 'Run another automation', hint: 'And carry on when it finishes' },
      { type: 'variables', title: 'Remember a value', hint: 'For later steps to use' },
    ],
  },
];

interface StepPickerProps {
  kind: 'trigger' | 'step';
  /** Where the choice will land, in the person's terms: "At the end", "Under Otherwise". */
  where?: string;
  onPick: (def: NodeDefinition) => void;
  onClose: () => void;
}

export function StepPicker({ kind, where, onPick, onClose }: StepPickerProps) {
  const agentAvailable = useAgentAvailable();
  const groups = (kind === 'trigger' ? TRIGGER_GROUPS : STEP_GROUPS)
    .map((group) => ({
      ...group,
      choices: group.choices
        .filter((c) => c.type !== 'agent' || agentAvailable)
        .map((c) => ({ ...c, def: ALL_NODE_DEFINITIONS.find((d) => d.type === c.type) }))
        .filter((c): c is Choice & { def: NodeDefinition } => !!c.def),
    }))
    .filter((group) => group.choices.length > 0);

  return (
    <div
      role="dialog"
      aria-label={kind === 'trigger' ? 'Add a trigger' : 'Add a step'}
      className="absolute inset-0 z-30 flex flex-col bg-background"
      data-testid="step-picker"
    >
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{kind === 'trigger' ? 'Add a trigger' : 'Add a step'}</h2>
          {where && <p className="text-xs text-muted-foreground">{where}</p>}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
        {groups.map((group) => (
          <section key={group.heading} className="space-y-1.5">
            {groups.length > 1 && <h3 className="px-1.5 text-xs font-semibold text-muted-foreground">{group.heading}</h3>}
            <div className="overflow-hidden rounded-2xl bg-muted/50">
              {group.choices.map((choice, i) => {
                const Icon = getNodeIcon(choice.def.icon);
                const styles = CATEGORY_STYLES[choice.def.category];
                return (
                  <button
                    key={choice.type}
                    type="button"
                    onClick={() => onPick(choice.def)}
                    data-testid={`pick-${choice.type}`}
                    className={cn('flex w-full items-center gap-3 px-3.5 py-2.5 text-left', i > 0 && 'border-t border-border/60')}
                  >
                    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', styles.iconBg)}>
                      <Icon className={cn('h-4 w-4', styles.iconColor)} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{choice.title}</span>
                      <span className="block text-xs text-muted-foreground">{choice.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
