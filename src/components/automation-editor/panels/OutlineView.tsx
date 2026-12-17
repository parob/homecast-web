// The automation as an outline: what the editor shows on every screen.
//
// When, Only if, then the steps in order. A step that holds steps of its own —
// If, Choose one path, At the same time, Repeat, a Wait with something to do
// if it times out — has its paths indented under it, each with its own way to
// add a step. What follows a block sits back at the outer level, because it
// runs whichever path was taken. See outline/model.ts for why this is the
// automation's own shape rather than a simplification of it.

import {
  AlertTriangle, Check, ChevronDown, ChevronRight, Copy, History, Loader2, MoreHorizontal,
  MoveDown, MoveUp, Play, Plus, Trash2, Workflow,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { CATEGORY_STYLES } from '../constants';
import { getDisplayIcon } from '../icons';
import { stepText } from '../step-text';
import { useStepNames } from '../step-names-context';
import type { NodeRunState } from '../run-view';
import type { Outline, OutlinePath, OutlineStep, Place } from '../outline/model';
import { addablePath, pathLabel, type LabelContext } from '../outline/labels';
import type { EarlierValue } from '../outline/earlier-values';
import { stepsInside } from '../outline/ops';
import { TemplateText } from './TemplateField';

export type AddTarget =
  | { kind: 'trigger' }
  | { kind: 'condition' }
  | { kind: 'step'; place: Place; where: string };

export interface OutlineRun {
  states: Map<string, NodeRunState>;
}

interface OutlineViewProps {
  outline: Outline;
  variant: 'desktop' | 'phone';
  /** The step whose settings are open. */
  selectedId?: string | null;
  onOpenStep: (id: string) => void;
  onAdd: (target: AddTarget) => void;
  onAddPath?: (blockId: string, kind: 'choice' | 'branch') => void;
  onConditionLogic: (logic: 'and' | 'or') => void;
  onMoveStep?: (id: string, by: -1 | 1) => void;
  onDuplicateStep?: (id: string) => void;
  /** Remove a step; a block keeps its steps unless `withContents`. */
  onRemoveStep?: (id: string, withContents?: boolean) => void;
  /** A run shown on the outline: what ran, what failed, which paths were not taken. */
  run?: OutlineRun | null;
  labels: LabelContext;
  /** Values from steps, to show `{{ … }}` in a step's text by name. */
  values?: EarlierValue[];
  /** Shown above the sections: a run's banner, the "describe it to the Agent" offer. */
  children?: React.ReactNode;
  /** What a phone shows around the steps; a desktop has these in its header. */
  phone?: {
    name: string;
    onNameChange: (name: string) => void;
    enabled: boolean;
    onEnabledChange: (enabled: boolean) => void;
    status?: string;
    onHistory?: () => void;
    onViewFlow: () => void;
    onDelete?: () => void;
    onTest?: () => void;
    testing?: boolean;
  };
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Plate({ children, className, nested }: { children: React.ReactNode; className?: string; nested?: boolean }) {
  return (
    <div className={cn(
      'overflow-hidden',
      nested ? 'rounded-xl bg-muted/50 ring-1 ring-inset ring-border/60' : 'rounded-2xl bg-background ring-1 ring-border shadow-sm',
      className,
    )}
    >
      {children}
    </div>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-muted-foreground">{children}</h2>;
}

function Divider({ inset }: { inset?: boolean }) {
  return <div className={cn('h-px bg-border/60', inset ? 'ml-12' : 'ml-14')} />;
}

function AddRow({ label, onClick, testId, phone }: { label: string; onClick: () => void; testId?: string; phone?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn('flex w-full items-center gap-3 px-3 text-left font-semibold text-primary hover:bg-muted/40', phone ? 'h-12 text-[15px]' : 'h-10 text-sm')}
    >
      <span className={cn('flex shrink-0 justify-center', phone ? 'w-9' : 'w-8')}>
        <Plus className="h-4 w-4" strokeWidth={2.4} />
      </span>
      {label}
    </button>
  );
}

function RunMark({ state, isWait }: { state: NodeRunState | undefined; isWait?: boolean }) {
  if (!state) return null;
  if (state.executionState === 'running') {
    return <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary"><Loader2 className="h-3.5 w-3.5 animate-spin" />Running</span>;
  }
  if (state.executionState === 'failed') {
    return (
      <span className="shrink-0 text-xs font-semibold text-red-600 dark:text-red-400" data-run="failed">
        {isWait && !state.executionError ? 'Timed out' : 'Failed'}
      </span>
    );
  }
  if (state.executionState === 'completed') {
    const time = state.executionTime;
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400" data-run="done">
        <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
        {time != null ? (time >= 1000 ? `${(time / 1000).toFixed(1)} s` : `${Math.max(0.1, time / 1000).toFixed(1)} s`) : 'Done'}
      </span>
    );
  }
  return null;
}

interface RowContext {
  variant: 'desktop' | 'phone';
  selectedId?: string | null;
  onOpenStep: (id: string) => void;
  onMoveStep?: (id: string, by: -1 | 1) => void;
  onDuplicateStep?: (id: string) => void;
  /** Remove a step; a block keeps its steps unless `withContents`. */
  onRemoveStep?: (id: string, withContents?: boolean) => void;
  run?: OutlineRun | null;
  values?: EarlierValue[];
}

function StepRow({ step, ctx, nested, first, last }: { step: OutlineStep; ctx: RowContext; nested?: boolean; first?: boolean; last?: boolean }) {
  const names = useStepNames();
  const { data } = step;
  const text = stepText(data, names);
  const Icon = getDisplayIcon(data);
  const styles = CATEGORY_STYLES[data.category] ?? CATEGORY_STYLES.action;
  const phone = ctx.variant === 'phone';
  const selected = ctx.selectedId === step.id;
  const state = ctx.run?.states.get(step.id);
  const ranNot = !!ctx.run && !state;
  const skipped = data.enabled === false;
  const failed = state?.executionState === 'failed' && !!state.executionError;
  const inside = stepsInside(step);
  const quiet = skipped ? 'Skipped' : text.problem ? undefined : [text.detail, data.note].filter(Boolean).join(' · ');

  return (
    <div className={cn('group relative', failed && 'bg-red-50 dark:bg-red-950/30')}>
      <button
        type="button"
        onClick={() => ctx.onOpenStep(step.id)}
        data-testid={`step-${step.id}`}
        data-step-type={data.nodeType}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'flex w-full items-center text-left transition-colors',
          nested ? 'gap-2.5 px-2.5 py-2' : phone ? 'gap-3 px-3.5 py-3' : 'gap-3 px-3 py-2.5',
          // A fill, as a grouped list selects. An outline on one row of a
          // rounded plate is square where the plate is round and is cut off
          // at its corners.
          selected ? 'bg-primary/10' : 'hover:bg-muted/40',
          (skipped || ranNot) && 'opacity-50',
        )}
      >
        <span
          className={cn(
            'flex shrink-0 items-center justify-center',
            nested ? 'h-8 w-8 rounded-lg' : phone ? 'h-9 w-9 rounded-xl' : 'h-8 w-8 rounded-[0.6rem]',
            text.problem ? 'bg-amber-500/15' : styles.iconBg,
          )}
        >
          {text.problem
            ? <AlertTriangle className="h-4 w-4 text-amber-500" />
            : <Icon className={cn('h-4 w-4', styles.iconColor)} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block break-words font-semibold leading-snug', phone && !nested ? 'text-[15px]' : 'text-sm', text.empty && 'font-medium text-muted-foreground')}>
            {text.title}
          </span>
          {text.problem ? (
            <span className="block text-xs text-amber-700 dark:text-amber-400">{text.problem}</span>
          ) : quiet ? (
            <span className="block break-words text-xs text-muted-foreground line-clamp-2">
              {quiet.includes('{{') && ctx.values ? <TemplateText text={quiet} values={ctx.values} /> : quiet}
            </span>
          ) : null}
        </span>
        {ctx.run ? <RunMark state={state} isWait={data.nodeType === 'wait'} /> : phone && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground/70" />}
      </button>
      {failed && (
        <p className={cn('pb-2 pr-3 text-xs leading-snug text-red-700 dark:text-red-300', nested ? 'pl-[3.1rem]' : 'pl-14')} data-testid={`step-error-${step.id}`}>
          {state!.executionError}
        </p>
      )}
      {ctx.variant === 'desktop' && !ctx.run && (ctx.onMoveStep || ctx.onRemoveStep) && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Step actions" className="flex h-7 w-7 items-center justify-center rounded-md bg-background/90 text-muted-foreground shadow-sm ring-1 ring-border hover:text-foreground" data-testid={`step-menu-${step.id}`}>
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="z-[10070]">
              {ctx.onMoveStep && <DropdownMenuItem disabled={first} onClick={() => ctx.onMoveStep!(step.id, -1)}><MoveUp className="mr-2 h-4 w-4" />Move up</DropdownMenuItem>}
              {ctx.onMoveStep && <DropdownMenuItem disabled={last} onClick={() => ctx.onMoveStep!(step.id, 1)}><MoveDown className="mr-2 h-4 w-4" />Move down</DropdownMenuItem>}
              {ctx.onDuplicateStep && <DropdownMenuItem onClick={() => ctx.onDuplicateStep!(step.id)}><Copy className="mr-2 h-4 w-4" />Duplicate</DropdownMenuItem>}
              {ctx.onRemoveStep && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-red-600 focus:text-red-600 dark:text-red-400" onClick={() => ctx.onRemoveStep!(step.id)} data-testid={`step-remove-${step.id}`}><Trash2 className="mr-2 h-4 w-4" />{inside > 0 ? 'Remove, keep its steps' : 'Remove'}</DropdownMenuItem>
                  {inside > 0 && (
                    <DropdownMenuItem className="text-red-600 focus:text-red-600 dark:text-red-400" onClick={() => ctx.onRemoveStep!(step.id, true)} data-testid={`step-remove-all-${step.id}`}><Trash2 className="mr-2 h-4 w-4 opacity-0" />Remove with its {inside === 1 ? 'step' : `${inside} steps`}</DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  );
}

// ── Blocks and their paths ───────────────────────────────────────────────────

const TONE: Record<string, { rail: string; label: string }> = {
  logic: { rail: 'border-violet-200 dark:border-violet-900', label: 'text-violet-700 dark:text-violet-300' },
  timeout: { rail: 'border-amber-200 dark:border-amber-900', label: 'text-amber-800 dark:text-amber-300' },
};

function PathView({ path, index, block, ctx, onAdd, labels }: {
  path: OutlinePath;
  index: number;
  block: OutlineStep;
  ctx: RowContext;
  onAdd: (target: AddTarget) => void;
  labels: LabelContext;
}) {
  const names = useStepNames();
  const label = pathLabel(path, index, block, labels);
  const tone = path.kind === 'timeout' ? TONE.timeout : TONE.logic;
  const blockTitle = stepText(block.data, names).title;
  const where = `${label}, under “${blockTitle}”`;
  const ran = ctx.run?.states.has(block.id);
  const taken = path.steps.some((s) => ctx.run?.states.has(s.id));
  const notTaken = !!ctx.run && ran && path.steps.length > 0 && !taken;

  return (
    <div data-testid={`path-${path.kind}`} data-path-id={path.id} className={cn(notTaken && 'opacity-55')}>
      <div className="flex min-h-8 items-center gap-2">
        <span className={cn('min-w-0 flex-1 truncate text-xs font-semibold', tone.label)}>{label}</span>
        {notTaken && <span className="shrink-0 text-xs text-muted-foreground">Not taken</span>}
        {!ctx.run && (
          <button
            type="button"
            aria-label={`Add a step to ${label}`}
            title="Add a step to this path"
            onClick={() => onAdd({ kind: 'step', place: { pathId: path.id }, where })}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-primary/10"
            data-testid="add-step-in-path"
          >
            <Plus className="h-4 w-4" strokeWidth={2.4} />
          </button>
        )}
      </div>
      {path.steps.length > 0 ? (
        <Plate nested>
          <StepListView steps={path.steps} pathId={path.id} ctx={ctx} onAdd={onAdd} labels={labels} nested />
        </Plate>
      ) : (
        <p className="pb-1 text-xs text-muted-foreground">Nothing yet{path.kind === 'timeout' ? '. The automation carries on.' : ''}</p>
      )}
    </div>
  );
}

function BlockPaths({ step, ctx, onAdd, onAddPath, labels }: {
  step: OutlineStep;
  ctx: RowContext;
  onAdd: (target: AddTarget) => void;
  onAddPath?: (blockId: string, kind: 'choice' | 'branch') => void;
  labels: LabelContext;
}) {
  const paths = step.paths ?? [];
  const addable = addablePath(step);
  if (!paths.length && !addable) return null;
  const timeoutOnly = paths.length > 0 && paths.every((p) => p.kind === 'timeout');
  return (
    <div className={cn('mb-2.5 ml-[1.65rem] mr-3 flex flex-col gap-1 border-l-2 pl-4', timeoutOnly ? TONE.timeout.rail : TONE.logic.rail)}>
      {paths.map((path, i) => (
        <PathView key={path.id} path={path} index={i} block={step} ctx={ctx} onAdd={onAdd} labels={labels} />
      ))}
      {addable && onAddPath && !ctx.run && (
        <button
          type="button"
          onClick={() => onAddPath(step.id, addable.kind)}
          className="h-8 self-start text-xs font-semibold text-primary hover:underline"
          data-testid="add-path"
        >
          + {addable.label}
        </button>
      )}
    </div>
  );
}

function StepListView({ steps, pathId, ctx, onAdd, onAddPath, labels, nested }: {
  steps: OutlineStep[];
  pathId: string | null;
  ctx: RowContext;
  onAdd: (target: AddTarget) => void;
  onAddPath?: (blockId: string, kind: 'choice' | 'branch') => void;
  labels: LabelContext;
  nested?: boolean;
}) {
  return (
    <>
      {steps.map((step, i) => (
        <div key={step.id}>
          {i > 0 && <Divider inset={nested} />}
          <StepRow step={step} ctx={ctx} nested={nested} first={i === 0} last={i === steps.length - 1} />
          {step.paths && <BlockPaths step={step} ctx={ctx} onAdd={onAdd} onAddPath={onAddPath} labels={labels} />}
        </div>
      ))}
      {!nested && !ctx.run && (
        <>
          {steps.length > 0 && <Divider />}
          <AddRow
            label="Add step"
            phone={ctx.variant === 'phone'}
            testId="add-step"
            onClick={() => onAdd({ kind: 'step', place: { pathId }, where: 'At the end' })}
          />
        </>
      )}
    </>
  );
}

// ── The outline ──────────────────────────────────────────────────────────────

export function OutlineView({
  outline, variant, selectedId, onOpenStep, onAdd, onAddPath, onConditionLogic, onMoveStep, onDuplicateStep, onRemoveStep,
  run, labels, values, children, phone,
}: OutlineViewProps) {
  const ctx: RowContext = { variant, selectedId, onOpenStep, onMoveStep, onDuplicateStep, onRemoveStep, run, values };
  const isPhone = variant === 'phone';
  const many = outline.conditions.length > 1;

  return (
    <div className={cn('absolute inset-0 overflow-y-auto overscroll-contain', isPhone ? 'bg-muted/40' : 'bg-muted/30')} data-testid="step-list">
      <div className={cn('mx-auto flex flex-col', isPhone ? 'max-w-xl gap-4 px-4 pb-10 pt-3' : 'max-w-[40rem] gap-5 px-6 pb-16 pt-6')}>
        {children}

        {phone && (
          <Plate className="flex items-center gap-3 px-4 py-3">
            <label className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-muted-foreground">Name</span>
              <input
                value={phone.name}
                onChange={(e) => phone.onNameChange(e.target.value)}
                placeholder="Name this automation"
                aria-label="Automation name"
                className="w-full bg-transparent text-base font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
                data-testid="automation-name-input"
              />
            </label>
            <Switch checked={phone.enabled} onCheckedChange={phone.onEnabledChange} aria-label="Automation on" data-testid="automation-enabled" />
          </Plate>
        )}

        <section className="space-y-1.5" data-testid="steps-when">
          <SectionHeading>{outline.triggers.length > 1 ? 'When any of these happens' : 'When'}</SectionHeading>
          <Plate>
            {outline.triggers.map((trigger, i) => (
              <div key={trigger.id}>
                {i > 0 && <Divider />}
                <StepRow step={trigger} ctx={ctx} first={i === 0} last={i === outline.triggers.length - 1} />
              </div>
            ))}
            {!run && (
              <>
                {outline.triggers.length > 0 && <Divider />}
                <AddRow label={outline.triggers.length ? 'Add another trigger' : 'Add a trigger'} phone={isPhone} onClick={() => onAdd({ kind: 'trigger' })} testId="add-trigger" />
              </>
            )}
          </Plate>
        </section>

        {(outline.conditions.length > 0 || !run) && (
          <section className="space-y-1.5" data-testid="steps-only-if">
            <SectionHeading>
              Only if
              {many && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="inline-flex items-center gap-0.5 rounded-md bg-background px-1.5 py-0.5 text-xs font-semibold text-foreground ring-1 ring-border" data-testid="condition-logic">
                      {outline.conditionLogic === 'or' ? 'any' : 'all'}
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="z-[10070]">
                    <DropdownMenuItem onClick={() => onConditionLogic('and')}>All of these are true</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onConditionLogic('or')}>Any of these is true</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {many && 'of these'}
            </SectionHeading>
            <Plate>
              {outline.conditions.map((condition, i) => (
                <div key={condition.id}>
                  {i > 0 && <Divider />}
                  <StepRow step={condition} ctx={ctx} first={i === 0} last={i === outline.conditions.length - 1} />
                </div>
              ))}
              {!run && (
                <>
                  {outline.conditions.length > 0 && <Divider />}
                  <AddRow label="Add a condition" phone={isPhone} onClick={() => onAdd({ kind: 'condition' })} testId="add-condition" />
                </>
              )}
            </Plate>
          </section>
        )}

        <section className="space-y-1.5" data-testid="steps-do">
          <SectionHeading>Do, in order</SectionHeading>
          <Plate>
            <StepListView steps={outline.steps} pathId={null} ctx={ctx} onAdd={onAdd} onAddPath={onAddPath} labels={labels} />
            {run && outline.steps.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No steps</p>}
          </Plate>
        </section>

        {phone && (
          <>
            <Plate>
              {phone.onHistory && (
                <button type="button" onClick={phone.onHistory} data-testid="open-run-history" className="flex w-full items-center gap-3 border-b border-border/60 px-4 py-3.5 text-left text-[15px] font-medium">
                  <History className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1">History</span>
                  {phone.status && <span className="text-sm text-muted-foreground">{phone.status}</span>}
                  <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground/70" />
                </button>
              )}
              <button type="button" onClick={phone.onViewFlow} data-testid="view-as-flow" className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium">
                <Workflow className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="flex-1">View as a flow</span>
                <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground/70" />
              </button>
            </Plate>
            {(phone.onDelete || phone.onTest) && (
              <div className="flex items-center gap-2.5 pt-1">
                {phone.onDelete && (
                  <button type="button" onClick={phone.onDelete} className="h-12 px-4 text-[15px] font-semibold text-red-600 dark:text-red-400" data-testid="delete-automation">
                    Delete
                  </button>
                )}
                {phone.onTest && (
                  <button type="button" onClick={phone.onTest} disabled={phone.testing} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-muted text-[15px] font-semibold disabled:opacity-60" data-testid="test-now">
                    {phone.testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    Test
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
