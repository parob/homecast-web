// The Homecast automation editor.
//
// One editor on every screen: the automation as an outline (When, Only if,
// Do), with the Flow view as a second drawing of the same thing. Settings for
// a step open beside it on a desktop and over it on a phone. History holds the
// runs and saved versions; Test runs it once and marks the result on the
// outline. See outline/model.ts for why the outline is the automation's own
// shape, and why the hand-wired canvas it replaced is gone.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { ReactFlowProvider } from '@xyflow/react';
import { toast } from 'sonner';
import { formatDistanceToNow } from 'date-fns';
import {
  History, Loader2, MoreHorizontal, Play, Redo2, Rows3, Save, Trash2, Undo2, Workflow, X,
} from 'lucide-react';

import { SAVE_HC_AUTOMATION } from '@/lib/graphql/mutations';
import {
  GET_ACCESSORIES, GET_EXECUTION_HISTORY, GET_HOMES, GET_SCENES, GET_SERVICE_GROUPS, HC_AUTOMATIONS, VIRTUAL_ACCESSORIES,
} from '@/lib/graphql/queries';
import type { HomeKitAccessory, HomeKitHome, HomeKitScene, HomeKitServiceGroup } from '@/lib/graphql/types';
import type { Automation, VirtualAccessoryDefinition } from '@/automation/types/automation';
import { randomUUID } from '@/lib/uuid';
import { cn } from '@/lib/utils';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EngineLabel } from '@/components/automations/EngineLabel';
import { lastRunFromTraces, runStatus } from '@/components/automations/summary';
import { useAgentAvailable } from '@/lib/agent-launch';
import { isRelayCapable, isRelayEnabled } from '@/native/homekit-bridge';

import type { NodeDefinition } from './constants';
import { NodeConfigPanel, type BlockPathControls } from './panels/NodeConfigPanel';
import { OutlineView, type AddTarget } from './panels/OutlineView';
import { FlowView } from './panels/FlowView';
import { StepPicker } from './panels/StepPicker';
import { HistoryPanel } from './panels/HistoryPanel';
import { RunStepPanel } from './panels/RunStepPanel';
import { DescribeAutomation } from './panels/DescribeAutomation';
import { STATUS_STYLES } from './panels/ExecutionHistoryPanel';
import { EditorHomeContext } from './editor-home';
import { EditorCloseContext } from './editor-close';
import { StepNamesContext } from './step-names-context';
import { stepText, type StepNames } from './step-text';
import { mapTraceToNodeStates } from './run-view';
import { useLiveExecution } from './useLiveExecution';
import { requestTestRun } from './test-run';
import { toolbarAtTier } from './toolbar-layout';
import { useToolbarFit } from './useToolbarFit';
import { automationToOutline, outlineToAutomation } from './outline/convert';
import type { Outline, OutlineStep, Place } from './outline/model';
import {
  addCondition, addPath, addTrigger, allSteps, duplicateStep, emptyOutline, findStep, insertStep, movePath, moveStep,
  newStep, removePath, removeStep, setConditionLogic, stepsInside, updatePath, updateStepData,
} from './outline/ops';
import { earlierValues } from './outline/earlier-values';
import type { LabelContext } from './outline/labels';
import { isNodeConfigured } from './constants';
import { isIfConfigComplete } from './serialization/if-condition';
import { STEP_TITLES } from './step-titles';

interface AutomationEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homeId: string;
  existingAutomation?: Automation;
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
}

type View = 'outline' | 'flow';

function AutomationEditorInner({
  homeId,
  existingAutomation,
  onSaved,
  onDelete,
  onClose,
}: {
  homeId: string;
  existingAutomation?: Automation;
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const isNew = !existingAutomation;
  const isPhone = useIsPhoneWidth();

  // ── What the steps are written with ───────────────────────────────────────
  const { data: accessoriesData } = useQuery<{ accessories: HomeKitAccessory[] }>(
    GET_ACCESSORIES, { variables: { homeId }, skip: !homeId, fetchPolicy: 'cache-first' },
  );
  const { data: homesData } = useQuery<{ homes: HomeKitHome[] }>(GET_HOMES, { fetchPolicy: 'cache-first' });
  const { data: scenesData } = useQuery<{ scenes: HomeKitScene[] }>(
    GET_SCENES, { variables: { homeId }, skip: !homeId, fetchPolicy: 'cache-first' },
  );
  const { data: serviceGroupsData } = useQuery<{ serviceGroups: HomeKitServiceGroup[] }>(
    GET_SERVICE_GROUPS, { variables: { homeId }, skip: !homeId, fetchPolicy: 'cache-first' },
  );
  const { data: automationsData } = useQuery<{ hcAutomations: { id: string; dataJson: string }[] }>(
    HC_AUTOMATIONS, { variables: { homeId }, skip: !homeId, fetchPolicy: 'cache-first' },
  );
  const { data: helpersData } = useQuery<{ virtualAccessories: { id: string; entityId: string; dataJson: string }[] }>(
    VIRTUAL_ACCESSORIES, { variables: { homeId }, skip: !homeId, fetchPolicy: 'cache-first', errorPolicy: 'all' },
  );
  const accessories = useMemo(() => accessoriesData?.accessories ?? [], [accessoriesData]);
  const homes = homesData?.homes ?? [];
  const scenes = useMemo(() => scenesData?.scenes ?? [], [scenesData]);
  const serviceGroups = useMemo(() => serviceGroupsData?.serviceGroups ?? [], [serviceGroupsData]);
  const availableHelpers = useMemo(() => {
    const out: VirtualAccessoryDefinition[] = [];
    for (const row of helpersData?.virtualAccessories ?? []) {
      try {
        const parsed = JSON.parse(row.dataJson) as VirtualAccessoryDefinition;
        if (parsed?.type) out.push({ ...parsed, id: parsed.id || row.entityId });
      } catch { /* unreadable row — not something to offer as a target */ }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [helpersData]);
  const availableAutomations = useMemo(() => (automationsData?.hcAutomations ?? [])
    .map((a) => {
      try {
        const parsed = JSON.parse(a.dataJson);
        return { id: parsed.id ?? a.id, name: parsed.name ?? 'Untitled' };
      } catch {
        return { id: a.id, name: 'Untitled' };
      }
    })
    .filter((a) => a.id !== existingAutomation?.id), [automationsData, existingAutomation?.id]);

  const entitySource = useMemo(() => ({
    accessories: accessories.map((a) => ({ id: a.id, name: a.name })),
    serviceGroups: serviceGroups.map((g) => ({ id: g.id, name: g.name })),
    scenes: scenes.map((s) => ({ id: s.id, name: s.name })),
  }), [accessories, serviceGroups, scenes]);

  // `ready` is what lets a step say an accessory has gone rather than merely not arrived yet.
  const stepNames = useMemo<StepNames>(() => ({
    accessories: accessories.map((a) => ({ id: a.id, name: a.name, roomName: a.roomName })),
    serviceGroups: serviceGroups.map((g) => ({ id: g.id, name: g.name })),
    scenes: scenes.map((s) => ({ id: s.id, name: s.name })),
    virtuals: availableHelpers.map((h) => ({ id: h.id, name: h.name })),
    automations: availableAutomations,
    ready: !!accessoriesData,
  }), [accessories, serviceGroups, scenes, availableHelpers, availableAutomations, accessoriesData]);

  // ── The automation being edited ───────────────────────────────────────────
  // Built before the first paint: built after mount, the editor opened on an
  // empty automation for a frame and then filled in.
  const [outline, setOutline] = useState<Outline>(() => (existingAutomation ? automationToOutline(existingAutomation) : emptyOutline()));
  const [automationName, setAutomationName] = useState(existingAutomation?.name ?? 'New automation');
  // Saving used to switch a paused automation back on; this is kept as it was.
  const [automationEnabled, setAutomationEnabled] = useState(existingAutomation?.enabled ?? true);
  const [isDirty, setIsDirty] = useState(false);
  /** The automation as last saved, so fields the editor does not show are kept. */
  const baseRef = useRef<Automation | undefined>(existingAutomation);
  const existingIdRef = useRef(existingAutomation?.id);
  const newIdRef = useRef(randomUUID());

  const labels = useMemo<LabelContext>(() => ({
    names: entitySource,
    triggerTitle: (id) => {
      const trigger = outline.triggers.find((t) => t.id === id);
      return trigger ? stepText(trigger.data, stepNames).title : undefined;
    },
  }), [entitySource, outline.triggers, stepNames]);

  // ── Undo: a list of outlines ──────────────────────────────────────────────
  const [history, setHistory] = useState<{ entries: Outline[]; index: number }>(() => ({ entries: [outline], index: 0 }));
  const outlineRef = useRef(outline);
  outlineRef.current = outline;
  const pendingCommit = useRef<number | null>(null);

  const commit = useCallback(() => {
    pendingCommit.current = null;
    setHistory((prev) => {
      if (prev.entries[prev.index] === outlineRef.current) return prev;
      const entries = [...prev.entries.slice(0, prev.index + 1), outlineRef.current].slice(-75);
      return { entries, index: entries.length - 1 };
    });
  }, []);

  /** Change the outline. Typing collapses into one undo step. */
  const apply = useCallback((fn: (o: Outline) => Outline, typing = false) => {
    setOutline((prev) => fn(prev));
    setIsDirty(true);
    if (pendingCommit.current) window.clearTimeout(pendingCommit.current);
    pendingCommit.current = window.setTimeout(commit, typing ? 400 : 0);
  }, [commit]);

  const historyRef = useRef(history);
  historyRef.current = history;

  /** The history with any change still waiting to be committed in it. */
  const settled = useCallback(() => {
    let h = historyRef.current;
    if (pendingCommit.current) {
      window.clearTimeout(pendingCommit.current);
      pendingCommit.current = null;
      if (h.entries[h.index] !== outlineRef.current) {
        const entries = [...h.entries.slice(0, h.index + 1), outlineRef.current].slice(-75);
        h = { entries, index: entries.length - 1 };
      }
    }
    return h;
  }, []);

  const undo = useCallback(() => {
    const h = settled();
    if (h.index <= 0) { setHistory(h); return; }
    setOutline(h.entries[h.index - 1]);
    setHistory({ ...h, index: h.index - 1 });
    setIsDirty(true);
  }, [settled]);

  const redo = useCallback(() => {
    const h = settled();
    if (h.index >= h.entries.length - 1) { setHistory(h); return; }
    setOutline(h.entries[h.index + 1]);
    setHistory({ ...h, index: h.index + 1 });
    setIsDirty(true);
  }, [settled]);

  // ── What is open ──────────────────────────────────────────────────────────
  const [view, setView] = useState<View>('outline');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [showCloseWarning, setShowCloseWarning] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const agentAvailable = useAgentAvailable();
  const [describeDismissed, setDescribeDismissed] = useState(false);

  const opened = useMemo(() => (openId ? findStep(outline, openId) : null), [outline, openId]);
  useEffect(() => { if (openId && !opened) setOpenId(null); }, [openId, opened]);

  // ── Runs shown on the outline ─────────────────────────────────────────────
  const [viewedTrace, setViewedTrace] = useState<any>(null);
  const runView = viewedTrace != null;
  const [followLive, setFollowLive] = useState(false);
  const liveModeRef = useRef(false);
  const liveTrace = useLiveExecution(existingIdRef.current);

  const enterRunView = useCallback((parsed: unknown) => {
    setViewedTrace(parsed);
    setOpenId(null);
    setAddTarget(null);
    if (isPhone) setShowHistory(false);
  }, [isPhone]);

  const exitRunView = useCallback(() => {
    liveModeRef.current = false;
    setViewedTrace(null);
    setOpenId(null);
  }, []);

  // Follow a run live: automatic for Test (it was just asked for); opt-in
  // from History for real triggers, so an automation firing in the background
  // does not take over an editing session uninvited.
  useEffect(() => {
    if (!liveTrace) return;
    if (liveTrace.status === 'running' && !liveModeRef.current && (liveTrace.isTest || followLive)) {
      liveModeRef.current = true;
      setOpenId(null);
    }
    if (liveModeRef.current) setViewedTrace(liveTrace);
  }, [liveTrace, followLive]);

  const stepIds = useMemo(() => allSteps(outline).map((s) => s.id), [outline]);
  const runStates = useMemo(
    () => (runView ? mapTraceToNodeStates(viewedTrace?.steps, stepIds) : null),
    [runView, viewedTrace, stepIds],
  );

  // ── Edits ─────────────────────────────────────────────────────────────────
  const pickStep = useCallback((def: NodeDefinition) => {
    if (!addTarget) return;
    const step = newStep(def);
    if (addTarget.kind === 'trigger') apply((o) => addTrigger(o, step));
    else if (addTarget.kind === 'condition') apply((o) => addCondition(o, step));
    else apply((o) => insertStep(o, addTarget.place, step));
    setAddTarget(null);
    setShowHistory(false);
    // Straight into its settings: a step that says "Choose an accessory" is not yet a step.
    setOpenId(step.id);
  }, [addTarget, apply]);

  const addAt = useCallback((place: Place) => {
    const where = place.pathId ? 'In this path' : place.index === undefined ? 'At the end' : 'Here';
    setAddTarget({ kind: 'step', place, where });
  }, []);

  const removeStepById = useCallback((id: string, withContents = false) => {
    apply((o) => removeStep(o, id, { withContents }));
    if (openId === id) setOpenId(null);
  }, [apply, openId]);

  const blockControls: BlockPathControls | undefined = opened?.step.paths ? {
    paths: opened.step.paths,
    labels,
    onAddPath: (kind) => apply((o) => addPath(o, opened.step.id, kind)),
    onRemovePath: (pathId) => apply((o) => removePath(o, pathId)),
    onMovePath: (pathId, by) => apply((o) => movePath(o, pathId, by)),
    onUpdatePath: (pathId, updates) => apply((o) => updatePath(o, pathId, updates), true),
  } : undefined;

  const earlier = useMemo(
    () => (opened ? earlierValues(outline, opened.section === 'steps' ? opened.step.id : null, stepNames) : []),
    [outline, opened, stepNames],
  );
  /** Every value a step makes, to show one by name wherever it is used. */
  const allValues = useMemo(() => earlierValues(outline, null, stepNames), [outline, stepNames]);

  // ── Saving ────────────────────────────────────────────────────────────────
  const [saveHcAutomation] = useMutation(SAVE_HC_AUTOMATION);

  const buildAutomation = useCallback(() => outlineToAutomation(
    outline,
    { id: existingIdRef.current ?? newIdRef.current, name: automationName.trim(), homeId, enabled: automationEnabled },
    baseRef.current,
  ), [outline, automationName, homeId, automationEnabled]);

  const persist = useCallback(async (): Promise<boolean> => {
    if (!automationName.trim() || !homeId) return false;
    setIsSaving(true);
    try {
      const automation = buildAutomation();
      await saveHcAutomation({ variables: { homeId, automationId: automation.id, data: JSON.stringify(automation) } });
      baseRef.current = automation;
      existingIdRef.current = automation.id;
      setIsDirty(false);
      return true;
    } catch (e) {
      console.error('[AutomationEditor] Save failed:', e);
      toast.error('Failed to save automation');
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [automationName, homeId, buildAutomation, saveHcAutomation]);

  const handleSave = useCallback(async () => {
    const warnings = validateOutline(outline, stepNames);
    if (warnings.length > 0) toast.warning(warnings.join('. '));
    if (await persist()) {
      toast.success('Automation saved');
      onSaved?.();
    }
  }, [outline, stepNames, persist, onSaved]);
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  // When it last ran, beside History. The same newest stored run the Automations list reads.
  const { data: lastRunData, refetch: refetchLastRun } = useQuery<{ hcExecutionTraces: { dataJson?: string | null; updatedAt?: string | null }[] }>(GET_EXECUTION_HISTORY, {
    variables: { automationId: existingAutomation?.id, limit: 1 },
    skip: !existingAutomation?.id,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'ignore',
  });
  const statusText = existingIdRef.current
    ? runStatus(automationEnabled, lastRunFromTraces(lastRunData?.hcExecutionTraces), new Date()).text
    : 'Not saved yet';

  // ── Test ──────────────────────────────────────────────────────────────────
  /**
   * Run it once, now, as if a trigger had happened. Saved first, because the
   * relay runs what is stored, not what is on screen. The run is then marked
   * on the outline, step by step.
   */
  const runTest = useCallback(async (triggerId?: string) => {
    const trigger = triggerId ? outline.triggers.find((t) => t.id === triggerId) : outline.triggers[0];
    if (!trigger) {
      toast.error('Add a trigger first', { description: 'A test runs the automation as if its trigger had happened.' });
      return;
    }
    setIsTesting(true);
    try {
      if (isDirty || !existingIdRef.current) {
        if (!(await persist())) return;
      }
      const automationId = existingIdRef.current;
      if (!automationId) return;
      const config = trigger.data.config;
      const trace = await requestTestRun({
        automationId,
        homeId,
        triggerData: {
          triggerId: trigger.id,
          triggerType: trigger.data.nodeType,
          accessoryId: config.accessoryId,
          serviceGroupId: config.serviceGroupId,
          characteristicType: config.characteristicType,
          eventType: 'manual_trigger',
          timestamp: Date.now(),
        },
      });
      if (trace) {
        enterRunView({ ...trace, isTest: true, actedOut: trigger.id });
        void refetchLastRun();
      } else {
        toast.error('Automation not found on relay');
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // A relay-capable Mac with relay mode off is a normal setup for a
      // cloud-managed customer: their relay is another machine. So the local
      // switch is only mentioned once the request has failed to find any
      // relay, never as a check before sending it.
      if (/no relay device/i.test(message) && isRelayCapable() && !isRelayEnabled()) {
        toast.error('No relay available', {
          description: 'Relay mode is off on this Mac and no other relay is serving this home. Turn it on in Settings, or check your managed relay is online.',
        });
      } else {
        toast.error('Test failed', { description: message });
      }
    } finally {
      setIsTesting(false);
    }
  }, [outline.triggers, isDirty, persist, homeId, enterRunView, refetchLastRun]);

  // ── Keys ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (addTarget) { setAddTarget(null); return; }
        if (runView) { exitRunView(); return; }
      }
      if (runView) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        void handleSaveRef.current();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo, runView, exitRunView, addTarget]);

  // ── The header ────────────────────────────────────────────────────────────
  const toolbarRef = useRef<HTMLDivElement>(null);
  const saved = !!existingIdRef.current;
  const toolbar = toolbarAtTier(useToolbarFit(toolbarRef, [statusText, saved, isPhone]));
  const requestClose = () => (isDirty ? setShowCloseWarning(true) : onClose());

  const testTriggers = outline.triggers.filter((t) => t.data.enabled !== false);
  const testButton = (compact: boolean) => {
    const content = (
      <>
        {isTesting ? <Loader2 className={cn('h-3.5 w-3.5 animate-spin', !compact && 'mr-1.5')} /> : <Play className={cn('h-3.5 w-3.5', !compact && 'mr-1.5')} />}
        {!compact && 'Test'}
      </>
    );
    const common = {
      variant: 'outline' as const,
      size: 'sm' as const,
      className: cn('h-9 shrink-0', compact && 'w-9 px-0'),
      disabled: isTesting || runView,
      'aria-label': 'Test',
      title: compact ? 'Test' : undefined,
      'data-testid': 'test-automation',
    };
    // With several triggers, it asks which one to act out.
    if (testTriggers.length > 1) {
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button {...common}>{content}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="z-[10070] max-w-xs">
            <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">Run it as if</DropdownMenuLabel>
            {testTriggers.map((t) => (
              <DropdownMenuItem key={t.id} onClick={() => void runTest(t.id)} data-testid={`test-as-${t.id}`}>
                {stepText(t.data, stepNames).title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    return <Button {...common} onClick={() => void runTest()}>{content}</Button>;
  };

  const viewSwitch = (compact: boolean) => (
    <div role="group" aria-label="View" className="flex shrink-0 rounded-lg bg-muted p-0.5">
      {([
        { id: 'outline' as const, label: 'Outline', Icon: Rows3 },
        { id: 'flow' as const, label: 'Flow', Icon: Workflow },
      ]).map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          aria-label={compact ? label : undefined}
          title={compact ? label : undefined}
          onClick={() => setView(id)}
          className={cn(
            'flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold transition-colors',
            view === id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
          data-testid={`view-${id}`}
        >
          <Icon className="h-3.5 w-3.5" />
          {!compact && label}
        </button>
      ))}
    </div>
  );

  // ── The run's banner ──────────────────────────────────────────────────────
  const runBanner = runView ? (() => {
    const isLive = viewedTrace.status === 'running';
    const failed = [...(runStates?.values() ?? [])].filter((s) => s.executionState === 'failed' && s.executionError).length;
    const status = isLive ? { label: 'Running' } : (STATUS_STYLES[viewedTrace.status] ?? STATUS_STYLES.error);
    const started = viewedTrace.startedAt ? new Date(viewedTrace.startedAt) : null;
    const took = viewedTrace.startedAt && viewedTrace.finishedAt
      ? (Date.parse(viewedTrace.finishedAt) - Date.parse(viewedTrace.startedAt)) / 1000
      : null;
    const when = viewedTrace.isTest ? 'Test run' : started ? `Ran ${formatDistanceToNow(started, { addSuffix: true }).replace('about ', '')}` : 'A run';
    const actedOut = viewedTrace.actedOut ? outline.triggers.find((t) => t.id === viewedTrace.actedOut) : undefined;
    const headline = isLive ? `${when}: running…` : failed ? `${when}: ${failed} step${failed === 1 ? '' : 's'} had a problem.` : `${when}: ${status.label.toLowerCase()}.`;
    const detail = [
      actedOut ? `Acted out “${stepText(actedOut.data, stepNames).title}”.` : null,
      took != null && !isLive ? `Took ${took < 10 ? took.toFixed(1) : Math.round(took)} s.` : null,
    ].filter(Boolean).join(' ');
    return (
      <div
        role="status"
        className={cn(
          'flex items-center gap-3 rounded-xl px-3.5 py-2.5 ring-1',
          failed ? 'bg-red-50 ring-red-200 dark:bg-red-950/40 dark:ring-red-900' : 'bg-background ring-border',
        )}
        data-testid="run-banner"
      >
        {isLive ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" /> : <History className="h-4 w-4 shrink-0 text-muted-foreground" />}
        <p className="min-w-0 flex-1 text-sm leading-snug">
          <span className="font-semibold">{headline}</span>
          {detail && <span className="text-muted-foreground"> {detail}</span>}
        </p>
        <Button variant="ghost" size="sm" className="h-8 shrink-0" onClick={exitRunView} data-testid="exit-run-view">Clear</Button>
      </div>
    );
  })() : null;

  const describe = outline.triggers.length === 0 && outline.steps.length === 0 && isNew && agentAvailable && !describeDismissed && !runView ? (
    <DescribeAutomation
      homeName={homes.find((home) => home.id === homeId)?.name}
      onHandedOver={onClose}
      onStartEmpty={() => setDescribeDismissed(true)}
    />
  ) : null;

  // ── Panels ────────────────────────────────────────────────────────────────
  const settingsPanel = opened && !runView ? (
    <NodeConfigPanel
      key={opened.step.id}
      node={opened.step}
      variant={isPhone ? 'screen' : 'panel'}
      onUpdateData={(updates) => apply((o) => updateStepData(o, opened.step.id, updates), true)}
      onDelete={() => removeStepById(opened.step.id)}
      stepsInside={stepsInside(opened.step)}
      onDeleteWithContents={() => removeStepById(opened.step.id, true)}
      onClose={() => setOpenId(null)}
      accessories={accessories}
      homes={homes}
      scenes={scenes}
      serviceGroups={serviceGroups}
      availableAutomations={availableAutomations}
      availableHelpers={availableHelpers}
      earlier={earlier}
      block={blockControls}
    />
  ) : null;

  const runStepPanel = runView && opened ? (
    <RunStepPanel
      nodeId={opened.step.id}
      nodeLabel={stepText(opened.step.data, stepNames).title}
      trace={viewedTrace}
      entitySource={entitySource}
      onClose={() => setOpenId(null)}
    />
  ) : null;

  const historyPanel = showHistory && existingIdRef.current ? (
    <HistoryPanel
      automationId={existingIdRef.current}
      homeId={homeId}
      entitySource={entitySource}
      onSelectTrace={enterRunView}
      followLive={followLive}
      onToggleFollowLive={() => setFollowLive((v) => !v)}
      onVersionRestored={() => onClose()}
      onClose={() => setShowHistory(false)}
    />
  ) : null;

  const outlineView = (
    <OutlineView
      outline={outline}
      variant={isPhone ? 'phone' : 'desktop'}
      selectedId={openId}
      onOpenStep={(id) => { setOpenId(id); if (!isPhone && !runView) setShowHistory(false); }}
      onAdd={setAddTarget}
      onAddPath={(blockId, kind) => apply((o) => addPath(o, blockId, kind))}
      onConditionLogic={(logic) => apply((o) => setConditionLogic(o, logic))}
      onMoveStep={(id, by) => apply((o) => moveStep(o, id, by))}
      onDuplicateStep={(id) => apply((o) => duplicateStep(o, id))}
      onRemoveStep={removeStepById}
      run={runStates ? { states: runStates } : null}
      labels={labels}
      values={allValues}
      phone={isPhone ? {
        name: automationName,
        onNameChange: (value) => { setAutomationName(value); setIsDirty(true); },
        enabled: automationEnabled,
        onEnabledChange: (on) => { setAutomationEnabled(on); setIsDirty(true); },
        status: statusText,
        onHistory: saved ? () => setShowHistory(true) : undefined,
        onViewFlow: () => setView('flow'),
        onDelete: !isNew && onDelete ? () => setShowDeleteConfirm(true) : undefined,
        onTest: () => void runTest(),
        testing: isTesting,
      } : undefined}
    >
      {runBanner}
      {describe}
    </OutlineView>
  );

  const flowView = (
    <ReactFlowProvider>
      <FlowView
        outline={outline}
        labels={labels}
        selectedId={openId}
        run={runStates}
        onOpenStep={(id) => setOpenId(id)}
        onAdd={addAt}
      />
      {runBanner && <div className="absolute left-1/2 top-3 z-10 w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2">{runBanner}</div>}
    </ReactFlowProvider>
  );

  const picker = addTarget ? (
    <StepPicker
      kind={addTarget.kind}
      where={addTarget.kind === 'step' ? addTarget.where : undefined}
      layout={isPhone ? 'sheet' : 'panel'}
      onPick={pickStep}
      onClose={() => setAddTarget(null)}
    />
  ) : null;

  return (
    // Unsaved work is never dropped to make room: with changes pending this
    // raises the same warning the close button does.
    <EditorCloseContext.Provider value={requestClose}>
    <EditorHomeContext.Provider value={homeId}>
    <StepNamesContext.Provider value={stepNames}>
    {/* Narrower than `sm` the editor fills the window, so its top has to
        clear whatever is drawn there: the notch on an iPhone, the title bar
        and its traffic lights in the Mac app. Wider, the dialog is inset from
        the window's edges and only the safe area is left. */}
    <div className="flex h-full flex-col bg-background pt-[calc(var(--safe-area-top)_+_var(--mac-app-inset,0px))] sm:pt-[var(--safe-area-top)] safe-area-bottom safe-area-left safe-area-right" data-testid="automation-editor">
      {isPhone ? (
        <div className="flex h-14 shrink-0 items-center gap-2 px-3" data-testid="automation-toolbar">
          {view === 'flow' ? (
            <Button variant="ghost" size="sm" className="h-10 px-2 text-[15px] font-medium text-primary" onClick={() => setView('outline')} data-testid="view-as-steps">‹ Steps</Button>
          ) : (
            <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-muted" onClick={requestClose} aria-label="Close" data-testid="close-editor-button">
              <X className="h-4 w-4" />
            </Button>
          )}
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <span className="truncate text-base font-semibold">{view === 'flow' ? automationName || 'Automation' : 'Automation'}</span>
            <EngineLabel kind="homecast" />
          </div>
          <Button size="sm" className="h-10 shrink-0 rounded-full px-5 text-[15px]" onClick={() => void handleSave()} disabled={isSaving || !isDirty || !automationName.trim()} data-testid="save-button">
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
          </Button>
        </div>
      ) : (
        <div ref={toolbarRef} className="flex h-14 shrink-0 items-center gap-2 overflow-hidden border-b px-3" data-testid="automation-toolbar">
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-full bg-muted" onClick={requestClose} aria-label="Close" data-testid="close-editor-button">
            <X className="h-4 w-4" />
          </Button>
          <Input
            value={automationName}
            onChange={(e) => { setAutomationName(e.target.value); setIsDirty(true); }}
            placeholder="Name this automation"
            aria-label="Automation name"
            // Gives way first when the header is short of room.
            className="h-9 w-64 min-w-[6rem] shrink border-transparent px-2 text-[15px] font-semibold shadow-none hover:border-input focus-visible:border-input"
            data-testid="automation-name-input"
          />
          {toolbar.engineLabel && <EngineLabel kind="homecast" />}
          <Switch
            checked={automationEnabled}
            onCheckedChange={(checked) => { setAutomationEnabled(checked); setIsDirty(true); }}
            aria-label="Automation on"
            className="shrink-0"
            data-testid="automation-enabled"
          />
          <div className="flex-1" />
          {/* Away from Save, and it asks before anything goes. */}
          {!isNew && onDelete && toolbar.deleteInline && (
            <Button
              variant="ghost"
              size="sm"
              className={cn('h-9 shrink-0 text-red-600 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400', !toolbar.labels && 'w-9 px-0')}
              onClick={() => setShowDeleteConfirm(true)}
              aria-label="Delete automation"
              title={toolbar.labels ? undefined : 'Delete automation'}
              data-testid="delete-automation"
            >
              <Trash2 className={cn('h-3.5 w-3.5', toolbar.labels && 'mr-1.5')} />
              {toolbar.labels && 'Delete'}
            </Button>
          )}
          {viewSwitch(!toolbar.labels)}
          {toolbar.undoInline && <>
          <Tooltip><TooltipTrigger asChild>
            <Button variant="ghost" size="icon" onClick={undo} disabled={history.index <= 0} className="h-9 w-9 shrink-0" aria-label="Undo" data-testid="undo">
              <Undo2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger><TooltipContent side="bottom">Undo (⌘Z)</TooltipContent></Tooltip>
          <Tooltip><TooltipTrigger asChild>
            <Button variant="ghost" size="icon" onClick={redo} disabled={history.index >= history.entries.length - 1} className="h-9 w-9 shrink-0" aria-label="Redo" data-testid="redo">
              <Redo2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger><TooltipContent side="bottom">Redo (⌘⇧Z)</TooltipContent></Tooltip>
          </>}
          {saved && toolbar.historyInline && (
            <Button
              variant={showHistory ? 'secondary' : 'outline'}
              size="sm"
              className={cn('h-9 shrink-0', !toolbar.labels && 'w-9 px-0')}
              onClick={() => { setShowHistory((v) => !v); setOpenId(null); }}
              aria-label="History"
              title={toolbar.labels ? undefined : 'History'}
              data-testid="open-history"
            >
              <History className={cn('h-3.5 w-3.5', toolbar.labels && 'mr-1.5')} />
              {toolbar.labels && 'History'}
              {toolbar.status && <span className="ml-1 max-w-[11rem] truncate font-normal text-muted-foreground" data-testid="automation-status">· {statusText.charAt(0).toLowerCase()}{statusText.slice(1)}</span>}
            </Button>
          )}
          {toolbar.testInline && testButton(!toolbar.labels)}
          {(!toolbar.testInline || !toolbar.undoInline || (saved && !toolbar.historyInline) || (!isNew && onDelete && !toolbar.deleteInline)) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="More" data-testid="automation-more">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="z-[10070]">
                {!toolbar.undoInline && (
                  <>
                    <DropdownMenuItem onClick={undo} disabled={history.index <= 0} data-testid="menu-undo"><Undo2 className="mr-2 h-4 w-4" />Undo</DropdownMenuItem>
                    <DropdownMenuItem onClick={redo} disabled={history.index >= history.entries.length - 1} data-testid="menu-redo"><Redo2 className="mr-2 h-4 w-4" />Redo</DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                {!toolbar.testInline && (
                  <DropdownMenuItem onClick={() => void runTest()} disabled={isTesting || runView} data-testid="menu-test-automation">
                    <Play className="mr-2 h-4 w-4" />Test
                  </DropdownMenuItem>
                )}
                {saved && !toolbar.historyInline && (
                  <DropdownMenuItem onClick={() => { setShowHistory(true); setOpenId(null); }} data-testid="menu-open-history">
                    <History className="mr-2 h-4 w-4" />History
                  </DropdownMenuItem>
                )}
                {(!toolbar.testInline || (saved && !toolbar.historyInline)) && !isNew && onDelete && !toolbar.deleteInline && <DropdownMenuSeparator />}
                {!isNew && onDelete && !toolbar.deleteInline && (
                  <DropdownMenuItem className="text-red-600 focus:text-red-600 dark:text-red-400" onClick={() => setShowDeleteConfirm(true)} data-testid="menu-delete-automation">
                    <Trash2 className="mr-2 h-4 w-4" />Delete automation
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            size="sm"
            onClick={() => void handleSave()}
            disabled={isSaving || !isDirty || !automationName.trim()}
            data-testid="save-button"
            aria-label="Save"
            className={cn('h-9 shrink-0', !toolbar.saveLabel && 'w-9 px-0')}
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className={cn('h-3.5 w-3.5', toolbar.saveLabel && 'mr-1.5')} />}
            {toolbar.saveLabel && 'Save'}
          </Button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {view === 'outline' ? outlineView : flowView}
        </div>

        {/* Beside the steps on a desktop; over them on a phone. */}
        {(settingsPanel || runStepPanel || historyPanel) && (
          <div
            className={cn(isPhone ? 'absolute inset-0 z-20' : 'w-[22rem] shrink-0 border-l')}
            data-testid={settingsPanel ? 'step-settings' : runStepPanel ? 'run-step' : 'history'}
          >
            {settingsPanel ?? runStepPanel ?? historyPanel}
          </div>
        )}

        {picker}
      </div>

      {/* Unsaved changes warning */}
      <AlertDialog open={showCloseWarning} onOpenChange={setShowCloseWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>You have unsaved changes. Do you want to save before closing?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowCloseWarning(false)}>Cancel</AlertDialogCancel>
            <Button variant="outline" onClick={() => { setShowCloseWarning(false); onClose(); }} data-testid="discard-changes-button">Discard</Button>
            <AlertDialogAction
              onClick={async () => {
                setShowCloseWarning(false);
                await handleSave();
                onClose();
              }}
              data-testid="save-and-close-button"
            >
              Save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete automation</AlertDialogTitle>
            <AlertDialogDescription>This will permanently delete this automation. This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                setShowDeleteConfirm(false);
                try {
                  await onDelete?.(existingIdRef.current ?? '');
                  onClose();
                } catch {
                  toast.error('Failed to delete automation');
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </StepNamesContext.Provider>
    </EditorHomeContext.Provider>
    </EditorCloseContext.Provider>
  );
}

/** True below Tailwind's `sm`, the width this dialog's layout already turns on. */
function useIsPhoneWidth(): boolean {
  const query = '(max-width: 639px)';
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mql = window.matchMedia?.(query);
    if (!mql) return;
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, []);
  return matches;
}

/** What to say on save about an automation that will not do what it looks like. */
export function validateOutline(outline: Outline, names: StepNames = {}): string[] {
  const warnings: string[] = [];
  if (outline.triggers.length === 0) warnings.push('No trigger, so it won’t start by itself');
  if (outline.steps.length === 0) warnings.push('No steps, so it won’t do anything');
  const unfinished = allSteps(outline).filter(isUnfinishedStep).map((step) => `“${unfinishedName(step, names)}”`);
  if (unfinished.length === 1) warnings.push(`${unfinished[0]} is not finished`);
  if (unfinished.length > 1) warnings.push(`Not finished: ${unfinished.join(', ')}`);
  return warnings;
}

function isUnfinishedStep(step: OutlineStep): boolean {
  const { nodeType, category, config } = step.data;
  // A kind the editor has no form for is kept as written, not judged.
  if (!STEP_TITLES[nodeType]) return false;
  return !isNodeConfigured(nodeType, category, config ?? {})
    || !!step.paths?.some((path) => path.kind === 'choice' && !isIfConfigComplete(path.condition));
}

/** What the outline calls it, or what kind of step it is when nothing has been chosen yet. */
function unfinishedName(step: OutlineStep, names: StepNames): string {
  const text = stepText(step.data, names);
  return text.empty ? STEP_TITLES[step.data.nodeType] : text.title;
}

export function AutomationEditorDialog({
  open,
  onOpenChange,
  homeId,
  existingAutomation,
  onSaved,
  onDelete,
}: AutomationEditorDialogProps) {
  const isInMacApp = typeof window !== 'undefined' && !!(window as any).isHomecastMacApp;
  // Mac app: equal 48px inset on all sides to clear titlebar area
  const sizeClass = isInMacApp
    ? '!max-w-[100vw] sm:!max-w-[calc(100vw-88px)] !w-[100vw] sm:!w-[calc(100vw-88px)] !rounded-none sm:!rounded-2xl p-0 gap-0 flex flex-col overflow-hidden !h-[100dvh] sm:!h-[calc(100dvh-88px)] !max-h-[100dvh] sm:!max-h-[calc(100dvh-88px)]'
    : '!max-w-[100vw] sm:!max-w-[calc(100vw-48px)] !w-[100vw] sm:!w-[calc(100vw-48px)] !rounded-none sm:!rounded-2xl p-0 gap-0 flex flex-col overflow-hidden !h-[100dvh] sm:!h-[calc(100dvh-48px)] !max-h-[100dvh] sm:!max-h-[calc(100dvh-48px)]';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={sizeClass}
        ownsThemeColor
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        hideCloseButton
      >
        <DialogTitle className="sr-only">Automation Editor</DialogTitle>
        {open && (
          <AutomationEditorInner
            homeId={homeId}
            existingAutomation={existingAutomation}
            onSaved={onSaved}
            onDelete={onDelete}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export default AutomationEditorDialog;
