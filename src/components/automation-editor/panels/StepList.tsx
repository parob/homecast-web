// The automation as a list of steps — what the editor shows on a phone.
//
// When, then what to do in order. An If is a row like any other with its two
// paths indented under it, each with its own steps and its own way to add one;
// what follows the If sits back at the outer level, because it runs whichever
// path was taken. See step-list.ts for why the list is the automation's own
// shape rather than a simplification of it.

import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, History, Loader2, Play, Plus, Workflow } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { Node } from '@xyflow/react';
import { CATEGORY_STYLES, type FlowNodeData } from '../constants';
import { getDisplayIcon } from '../nodes/BaseNode';
import { stepText } from '../step-text';
import { useStepNames } from '../step-names-context';
import type { Endpoint, StepItem, StepTree } from '../step-list';
import { cn } from '@/lib/utils';
import { InfoButton } from '@/components/settings/kit';

export interface AddStepTarget {
  items: StepItem[];
  owners: Endpoint[];
  /** For the picker's heading: "At the end", "Under If yes". */
  where: string;
}

interface StepListProps {
  tree: StepTree;
  onOpenStep: (nodeId: string) => void;
  onAddTrigger: () => void;
  onAddStep: (target: AddStepTarget) => void;
  onViewFlow: () => void;
  /** The automation's name and whether it runs at all, as the card at the top. */
  name: string;
  onNameChange: (name: string) => void;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  /** "Ran today at 07:00", "Not run yet". Shown on the run history row. */
  status?: string;
  /** Absent until the automation has been saved: there is no history to open. */
  onRunHistory?: () => void;
  /** Absent on a new automation, which has nothing to delete. */
  onDelete?: () => void;
  onTest?: () => void;
  testing?: boolean;
  /** Shown above the sections: the "describe it to the Agent" offer, on a new automation. */
  children?: React.ReactNode;
}

function Plate({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('overflow-hidden rounded-[1.4rem] bg-muted/50 ring-1 ring-inset ring-border/50', className)}>{children}</div>;
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="px-1.5 text-xs font-semibold text-muted-foreground">{children}</h2>;
}

function AddRow({ label, onClick, inset, testId }: { label: string; onClick: () => void; inset?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn('flex w-full items-center text-left font-semibold text-primary', inset ? 'gap-2.5 px-3 py-2.5 text-xs' : 'gap-3 px-3.5 py-3 text-sm')}
    >
      <span className={cn('flex shrink-0 justify-center', inset ? 'w-7' : 'w-8')}>
        <Plus className="h-4 w-4" strokeWidth={2.4} />
      </span>
      {label}
    </button>
  );
}

function StepRow({ node, onOpen, inset, note }: {
  node: Node<FlowNodeData>;
  onOpen: (id: string) => void;
  inset?: boolean;
  /** Added to the quiet line: where this step stands relative to a fork. */
  note?: string;
}) {
  const names = useStepNames();
  const data = node.data;
  const text = stepText(data, names);
  const Icon = getDisplayIcon(data);
  const styles = CATEGORY_STYLES[data.category] ?? CATEGORY_STYLES.action;

  return (
    <button
      type="button"
      onClick={() => onOpen(node.id)}
      data-testid={`step-${node.id}`}
      data-step-type={data.nodeType}
      className={cn(
        'flex w-full items-center text-left',
        inset ? 'gap-2.5 px-3 py-2' : 'gap-3 px-3.5 py-3',
        !data.enabled && 'opacity-45',
      )}
    >
      <span
        className={cn(
          'flex shrink-0 items-center justify-center',
          inset ? 'h-7 w-7 rounded-[0.6rem]' : 'h-8 w-8 rounded-xl',
          text.problem ? 'bg-amber-500/15' : styles.iconBg,
        )}
      >
        {text.problem
          ? <AlertTriangle className="h-4 w-4 text-amber-500" />
          : <Icon className={cn(inset ? 'h-3.5 w-3.5' : 'h-4 w-4', styles.iconColor)} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words font-semibold', inset ? 'text-xs' : 'text-sm', text.empty && 'font-medium text-muted-foreground')}>
          {text.title}
        </span>
        {text.problem ? (
          <span className="block text-xs text-amber-600 dark:text-amber-400">{text.problem}</span>
        ) : (text.detail || note) ? (
          <span className="block break-words text-xs text-muted-foreground line-clamp-2">{[text.detail, note].filter(Boolean).join(' · ')}</span>
        ) : null}
      </span>
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground/70" />
    </button>
  );
}

/** One path of an If: its label, its steps, and its own way to add one. */
function Path({
  label, tone, items, owners, where, onOpenStep, onAddStep,
}: {
  label: string;
  tone: 'yes' | 'otherwise';
  items: StepItem[];
  owners: Endpoint[];
  where: string;
  onOpenStep: (id: string) => void;
  onAddStep: (target: AddStepTarget) => void;
}) {
  // A long automation stays readable if a path you are not working on can be
  // put away. Open to begin with: folding is the reader's choice.
  const [folded, setFolded] = useState(false);
  const count = items.length;

  return (
    <div
      className={cn('ml-[1.65rem] border-l-2', tone === 'yes' ? 'border-primary' : 'border-muted-foreground/40')}
      data-testid={`path-${tone}`}
    >
      <button
        type="button"
        aria-expanded={!folded}
        onClick={() => setFolded((f) => !f)}
        className="flex w-full items-center justify-between gap-2 px-3 pb-0.5 pt-1.5 text-left"
      >
        <span className={cn('text-[0.55rem] font-semibold uppercase tracking-wider', tone === 'yes' ? 'text-primary' : 'text-muted-foreground')}>
          {label}
        </span>
        {count > 0 && (
          <ChevronDown aria-hidden className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', folded && '-rotate-90')} />
        )}
      </button>
      {folded ? (
        <p className="px-3 pb-2 text-xs text-muted-foreground">{count} step{count === 1 ? '' : 's'}, folded away</p>
      ) : (
        <>
          {count === 0 && (
            <p className="px-3 py-1 text-xs text-muted-foreground">Nothing yet. The automation carries on below.</p>
          )}
          <Steps items={items} owners={owners} where={where} onOpenStep={onOpenStep} onAddStep={onAddStep} inset />
        </>
      )}
    </div>
  );
}

function Steps({
  items, owners, where, onOpenStep, onAddStep, inset,
}: {
  items: StepItem[];
  owners: Endpoint[];
  where: string;
  onOpenStep: (id: string) => void;
  onAddStep: (target: AddStepTarget) => void;
  inset?: boolean;
}) {
  const names = useStepNames();
  return (
    <>
      {items.map((item, i) => {
        const isFork = item.yes !== undefined || item.no !== undefined;
        const title = stepText(item.node.data, names).title;
        return (
          <div key={item.node.id} className={cn(!inset && i > 0 && 'border-t border-border/60')}>
            {/* The step after a fork is not on either of its paths. Saying so
                is what stops it reading as the last step of "Otherwise". */}
            <StepRow
              node={item.node}
              onOpen={onOpenStep}
              inset={inset}
              note={i > 0 && items[i - 1].yes !== undefined ? 'Runs either way' : undefined}
            />
            {isFork && (
              <div className="pb-1.5">
                <Path
                  label="If yes" tone="yes" items={item.yes ?? []}
                  owners={[{ id: item.node.id, handle: 'true' }]}
                  where={`If yes, under “${title}”`}
                  onOpenStep={onOpenStep} onAddStep={onAddStep}
                />
                <Path
                  label="Otherwise" tone="otherwise" items={item.no ?? []}
                  owners={[{ id: item.node.id, handle: 'false' }]}
                  where={`Otherwise, under “${title}”`}
                  onOpenStep={onOpenStep} onAddStep={onAddStep}
                />
              </div>
            )}
          </div>
        );
      })}
      <div className={cn(!inset && items.length > 0 && 'border-t border-border/60')}>
        <AddRow
          label="Add step"
          inset={inset}
          testId={inset ? 'add-step-in-path' : 'add-step'}
          onClick={() => onAddStep({ items, owners, where })}
        />
      </div>
    </>
  );
}

export function StepList({
  tree, onOpenStep, onAddTrigger, onAddStep, onViewFlow, name, onNameChange, enabled, onEnabledChange,
  status, onRunHistory, onDelete, onTest, testing, children,
}: StepListProps) {
  const triggerOwners: Endpoint[] = tree.triggers.map((t) => ({ id: t.id }));

  return (
    <div className="absolute inset-0 overflow-y-auto overscroll-contain bg-background" data-testid="step-list">
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-4 pb-10 pt-4">
        {children}

        <Plate>
          <div className="flex items-center gap-3 px-4 py-3">
            <label className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-muted-foreground">Name</span>
              <input
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
                placeholder="Name this automation"
                aria-label="Automation name"
                className="w-full bg-transparent text-sm font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
                data-testid="automation-name-input"
              />
            </label>
            <Switch checked={enabled} onCheckedChange={onEnabledChange} aria-label="Automation on" data-testid="automation-enabled" />
          </div>
        </Plate>

        <section className="space-y-1.5" data-testid="steps-when">
          <SectionHeading>{tree.triggers.length > 1 ? 'When any of these happens' : 'When'}</SectionHeading>
          <Plate>
            {tree.triggers.map((trigger, i) => (
              <div key={trigger.id} className={cn(i > 0 && 'border-t border-border/60')}>
                <StepRow node={trigger} onOpen={onOpenStep} />
              </div>
            ))}
            <div className={cn(tree.triggers.length > 0 && 'border-t border-border/60')}>
              <AddRow
                label={tree.triggers.length ? 'Add another trigger' : 'Add a trigger'}
                onClick={onAddTrigger}
                testId="add-trigger"
              />
            </div>
          </Plate>
        </section>

        {tree.conditions.length > 0 && (
          <section className="space-y-1.5" data-testid="steps-only-if">
            <SectionHeading>Only if</SectionHeading>
            <Plate>
              {tree.conditions.map((condition, i) => (
                <div key={condition.id} className={cn(i > 0 && 'border-t border-border/60')}>
                  <StepRow node={condition} onOpen={onOpenStep} />
                </div>
              ))}
            </Plate>
          </section>
        )}

        <section className="space-y-1.5" data-testid="steps-do">
          <SectionHeading>Do, in order</SectionHeading>
          <Plate>
            <Steps items={tree.steps} owners={triggerOwners} where="At the end" onOpenStep={onOpenStep} onAddStep={onAddStep} />
          </Plate>
        </section>

        {tree.loose.length > 0 && (
          <section className="space-y-1.5" data-testid="steps-loose">
            <SectionHeading>Not connected</SectionHeading>
            <Plate>
              {tree.loose.map((node, i) => (
                <div key={node.id} className={cn(i > 0 && 'border-t border-border/60')}>
                  <StepRow node={node} onOpen={onOpenStep} />
                </div>
              ))}
            </Plate>
            <div className="flex items-center gap-1 px-1.5 text-xs text-muted-foreground">
              Never run
              <InfoButton label="About steps not connected" className="h-4 w-4">
                <p>Nothing leads to these, so they never run. Open the flow to join them up, or remove them.</p>
              </InfoButton>
            </div>
          </section>
        )}

        <Plate>
          {onRunHistory && (
            <button
              type="button"
              onClick={onRunHistory}
              data-testid="open-run-history"
              className="flex w-full items-center gap-3 border-b border-border/60 px-3.5 py-3 text-left text-sm font-medium"
            >
              <span className="flex w-8 shrink-0 justify-center"><History className="h-4 w-4 text-muted-foreground" /></span>
              <span className="flex-1">Run history</span>
              {status && <span className="text-xs text-muted-foreground">{status}</span>}
              <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground/70" />
            </button>
          )}
          <button
            type="button"
            onClick={onViewFlow}
            data-testid="view-as-flow"
            className="flex w-full items-center gap-3 px-3.5 py-3 text-left text-sm font-medium"
          >
            <span className="flex w-8 shrink-0 justify-center"><Workflow className="h-4 w-4 text-muted-foreground" /></span>
            <span className="flex-1">View as a flow</span>
            <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground/70" />
          </button>
        </Plate>

        {(onDelete || onTest) && (
          <div className="flex items-center gap-2.5 pt-1">
            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="h-11 px-3 text-sm font-semibold text-red-500 dark:text-red-400"
                data-testid="delete-automation"
              >
                Delete
              </button>
            )}
            {onTest && (
              <button
                type="button"
                onClick={onTest}
                disabled={testing}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-muted text-sm font-semibold disabled:opacity-60"
                data-testid="test-now"
              >
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Test now
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
