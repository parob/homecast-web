// Homecast Automation Engine - Main Orchestrator
// Lifecycle: initialize → load → register → execute → teardown

import { HomeLocations, type HomeLocationEntry } from '../state/HomeLocations';
import { StateStore } from '../state/StateStore';
import { VirtualAccessoryManager } from '../state/VirtualAccessoryManager';
import { TriggerManager, type ServiceGroupResolver } from './TriggerManager';
import { ConditionEvaluator } from './ConditionEvaluator';
import { ActionExecutor, StopExecutionError } from './ActionExecutor';
import type { AutomationCall, HomeKitBridge, EngineCallbacks } from './ActionExecutor';
import type { CodeSandbox } from './CodeSandbox';
import { ExecutionContext } from './ExecutionContext';
import type {
  Automation, Trigger, TriggerData, AutomationMode, VirtualAccessoryDefinition,
  VirtualOperation, Duration,
} from '../types/automation';
import type { ExecutionTrace, ExecutionEvent, ExecutionStatus, BlockedReason } from '../types/execution';
import { ArrivalWatch, type ArrivalResult } from './ArrivalWatch';
import { CHECKED_TARGETS, unconfirmedReason, type Unconfirmed } from '../arrival-types';
import { describeTriggerData, capLarge } from './trace-summaries';
import type { NotifyDelivery } from '../types/notify';
import type { AgentStepRequest, AgentStepResult } from '../types/agent';
import type { HomeKitEvent } from '../../native/homekit-bridge';
import { describeError } from '../../lib/describe-error';
import { randomUUID } from '../../lib/uuid';

// Rate limiting
const MAX_EXECUTIONS_PER_MINUTE = 10;
const RATE_WINDOW_MS = 60_000;

/** How long before saying again that an accessory is not acting on commands. */
const TELL_AGAIN_MS = 24 * 60 * 60_000;

/**
 * Minimum gap between blocked-run stub traces per automation. A trigger storm
 * that trips the rate limit must not itself flood the trace store — one stub
 * says "runs are being skipped"; a hundred would bury the real history.
 */
const BLOCKED_TRACE_MIN_INTERVAL_MS = 10_000;

const BLOCKED_REASON_TEXT: Record<BlockedReason, string> = {
  rate_limit: `Rate limit exceeded (${MAX_EXECUTIONS_PER_MINUTE}/min) — run skipped`,
  mode_single: 'Already running (mode: single) — run skipped',
  mode_queued: 'Too many runs in flight — run skipped',
  disabled: 'Automation disabled — run skipped',
};

export interface AutomationEngineConfig {
  bridge: HomeKitBridge;
  serviceGroupResolver?: ServiceGroupResolver;
  onTraceComplete: (trace: ExecutionTrace) => void;
  onNotify: (message: string, title?: string, data?: Record<string, unknown>, automationId?: string) => Promise<NotifyDelivery | void>;
  /**
   * Ask Homecast Agent on behalf of an Agent step. Omitted where there is no
   * Agent; the step then records itself as skipped.
   */
  onAgent?: (request: AgentStepRequest) => Promise<AgentStepResult>;
  /** Optional sandbox for Code action nodes. Defaults to the Worker-based sandbox in production. */
  codeSandbox?: CodeSandbox;
  /**
   * Called whenever a helper's value changes, so it can be persisted. Counters
   * and modes are worthless if they reset on every relay restart.
   */
  onVirtualStateChange?: (accessoryId: string, state: unknown) => void;
  /**
   * Live-view stream: started / step / variables_changed / finished, emitted
   * synchronously as the run progresses (never adding an await to the action
   * chain). Same-context consumers only — remote transports would fan this out
   * via local-broadcast (community) or AutomationSyncManager (cloud), neither
   * of which is wired yet.
   */
  onExecutionEvent?: (e: ExecutionEvent) => void;
  /**
   * An alarm, a lock or a garage door took a command and did not act on it.
   * Called once for each accessory until it moves again (or a day passes), so
   * an automation that runs every five minutes does not say it all night.
   */
  onUnconfirmed?: (what: Unconfirmed) => void;
}

/**
 * Main automation engine orchestrator.
 * Runs on the relay only (when isActiveRelay === true).
 */
export class AutomationEngine {
  readonly stateStore: StateStore;
  readonly virtualManager: VirtualAccessoryManager;
  /** Exposed so relay-initiated writes can be expanded to a group's members. */
  readonly serviceGroupResolver?: ServiceGroupResolver;
  private triggerManager: TriggerManager;
  private conditionEvaluator: ConditionEvaluator;
  private actionExecutor: ActionExecutor;

  private automations = new Map<string, Automation>();
  private runningExecutions = new Map<string, ExecutionContext[]>();
  private executionRates = new Map<string, number[]>(); // automationId -> timestamps
  private lastBlockedTraceAt = new Map<string, number>(); // automationId -> timestamp
  private temporaryTriggerCounter = 0;
  private locations = new HomeLocations();
  private arrivals: ArrivalWatch;
  /** When someone was last told that an accessory is not acting on commands. */
  private toldAt = new Map<string, number>();

  private config: AutomationEngineConfig;
  private homeKitUnsubscribe?: () => void;
  private initialized = false;

  constructor(config: AutomationEngineConfig) {
    this.config = config;
    this.stateStore = new StateStore();
    this.serviceGroupResolver = config.serviceGroupResolver;
    this.triggerManager = new TriggerManager(this.stateStore, config.serviceGroupResolver, this.locations);
    this.conditionEvaluator = new ConditionEvaluator(this.stateStore, this.locations);

    const callbacks: EngineCallbacks = {
      fireEvent: (type, data) => this.fireEvent(type, data),
      sendNotification: (msg, title, data, automationId) => this.config.onNotify(msg, title, data, automationId),
      ...(this.config.onAgent ? { runAgent: (request: AgentStepRequest) => this.config.onAgent!(request) } : {}),
      setAutomationEnabled: (id, enabled) => this.setEnabled(id, enabled),
      triggerAutomation: (id, ancestorIds) => this.manualTrigger(id, { ancestorIds }).then(() => {}),
      callAutomation: (id, call) => this.callAutomation(id, call),
      registerTemporaryTrigger: (triggers, callback, homeId) => this.registerTemporaryTrigger(triggers, callback, homeId),
    };

    this.virtualManager = new VirtualAccessoryManager(
      this.stateStore,
      (type, data) => this.fireEvent(type, data),
      (accessoryId, state) => this.config.onVirtualStateChange?.(accessoryId, state),
    );

    this.arrivals = new ArrivalWatch(
      this.stateStore,
      config.bridge.readCharacteristic
        && ((accessoryId, type) => config.bridge.readCharacteristic!(accessoryId, type)),
    );

    this.actionExecutor = new ActionExecutor(
      this.stateStore,
      this.conditionEvaluator,
      config.bridge,
      callbacks,
      config.codeSandbox,
      this.virtualManager,
      this.arrivals,
      (groupId) => this.serviceGroupResolver?.getMembers?.(groupId) ?? [],
    );
  }

  /**
   * Register temporary triggers (for wait_for_trigger action).
   * Returns an unregister function.
   */
  private registerTemporaryTrigger(triggers: Trigger[], callback: (data: TriggerData) => void, homeId?: string): () => void {
    const tempId = `__temp_${++this.temporaryTriggerCounter}`;
    this.triggerManager.registerTriggers(tempId, triggers, callback, homeId);
    return () => this.triggerManager.unregisterTriggers(tempId);
  }

  // ============================================================
  // Lifecycle
  // ============================================================

  /**
   * Initialize the engine. Call when relay becomes active.
   * @param subscribeToHomeKit - function to subscribe to HomeKit events
   */
  initialize(subscribeToHomeKit: (handler: (event: HomeKitEvent) => void) => () => void): void {
    if (this.initialized) return;

    // Subscribe to HomeKit events for state tracking
    this.homeKitUnsubscribe = subscribeToHomeKit((event) => {
      this.stateStore.handleHomeKitEvent(event);
    });

    // Initialize trigger manager (subscribes to state store)
    this.triggerManager.initialize();

    this.initialized = true;
    console.log('[AutomationEngine] Initialized');

    // Fire system trigger
    this.fireEvent('system.relay_connected');
  }

  /**
   * Where this relay is, for the sunrise and sunset of a home nobody has
   * placed. Until a home's place is known its sun triggers are not scheduled
   * and its sun conditions say they cannot tell.
   */
  setLocation(latitude: number, longitude: number): void {
    this.locations.setHere(latitude, longitude);
  }

  /** Where the homes are, as their owners said. */
  setHomeLocations(entries: HomeLocationEntry[], relayAtHome?: boolean): void {
    if (relayAtHome !== undefined) this.locations.setRelayAtHome(relayAtHome);
    this.locations.setHomes(entries);
  }

  /** Whether this home's sunrise and sunset can be worked out here. */
  hasLocation(homeId?: string): boolean {
    return this.locations.get(homeId) !== undefined;
  }

  /**
   * Register helper definitions and reapply any persisted values.
   *
   * Call before `loadAutomations` so automations referencing a helper find it
   * already in the state store.
   */
  loadVirtualAccessories(helpers: VirtualAccessoryDefinition[], persistedStates?: Record<string, unknown>): void {
    this.virtualManager.loadAll(helpers);
    if (persistedStates) this.virtualManager.restoreStates(persistedStates);
    console.log(`[AutomationEngine] Loaded ${helpers.length} helpers`);
  }

  /**
   * Apply a complete helper set, as `sync_all` does for automations.
   *
   * Unlike `loadVirtualAccessories` this REPLACES — a helper missing from the set is
   * deleted rather than left running. Safe to call repeatedly: helpers whose
   * definition hasn't changed keep their value and their timers.
   */
  syncVirtualAccessories(
    helpers: VirtualAccessoryDefinition[],
    persistedStates?: Record<string, unknown>,
  ): void {
    this.virtualManager.replaceAll(helpers, persistedStates);
    console.log(`[AutomationEngine] Synced ${helpers.length} helpers`);
  }

  /** Create or update a single helper, keeping its current value if it exists. */
  upsertVirtualAccessory(helper: VirtualAccessoryDefinition): void {
    const existing = this.virtualManager.getVirtualAccessory(helper.id);
    const carried = existing ? this.stateStore.getVirtualState(helper.id) : undefined;
    if (existing) this.virtualManager.remove(helper.id);
    this.virtualManager.register(helper);
    if (carried !== undefined && helper.type !== 'timer') {
      this.stateStore.updateVirtualState(helper.id, carried);
    }
  }

  /** Remove a single helper and stop anything it was running. */
  removeVirtualAccessory(accessoryId: string): void {
    this.virtualManager.remove(accessoryId);
  }

  /** A helper's definition, or undefined if it isn't registered. */
  getVirtualAccessory(accessoryId: string): VirtualAccessoryDefinition | undefined {
    return this.virtualManager.getVirtualAccessory(accessoryId);
  }

  /** Current value of every registered helper, keyed by id. */
  getVirtualStates(): Record<string, unknown> {
    return this.virtualManager.getAllStates();
  }

  /**
   * Operate a helper by hand — the same operations the `helper` action uses.
   *
   * Goes through VirtualAccessoryManager.apply, so a manual change notifies listeners and
   * pushes state exactly as an automation's would. A person setting Home Mode
   * to Away must be able to trigger the automations that watch it; a separate
   * quieter path would have made manual changes invisible to the engine.
   */
  operateVirtualAccessory(
    accessoryId: string,
    operation: VirtualOperation,
    opts: { value?: unknown; step?: number; duration?: Duration } = {},
  ): void {
    this.virtualManager.apply(accessoryId, operation, opts);
  }

  /**
   * Load automations from the sync manager.
   */
  loadAutomations(automations: Automation[]): void {
    // Unregister all existing
    for (const id of this.automations.keys()) {
      this.unregisterAutomation(id);
    }

    // Register new
    for (const automation of automations) {
      this.automations.set(automation.id, automation);
      if (automation.enabled) {
        this.registerAutomation(automation);
      }
    }

    const enabled = automations.filter(a => a.enabled);
    const triggerCount = enabled.reduce((sum, a) => sum + (a.triggers?.length ?? 0), 0);
    console.log(`[AutomationEngine] Loaded ${automations.length} automations (${enabled.length} enabled, ${triggerCount} triggers registered)`);
  }

  /**
   * Update a single automation (from sync).
   */
  updateAutomation(automation: Automation): void {
    // Unregister old version
    this.unregisterAutomation(automation.id);

    // Store new version
    this.automations.set(automation.id, automation);

    // Register if enabled
    if (automation.enabled) {
      this.registerAutomation(automation);
    }
  }

  /**
   * Remove an automation.
   */
  removeAutomation(automationId: string): void {
    this.unregisterAutomation(automationId);
    this.automations.delete(automationId);
  }

  /**
   * Teardown: clean up all state, timers, subscriptions.
   */
  teardown(): void {
    if (!this.initialized) return;

    // Fire system trigger before teardown
    this.fireEvent('system.relay_disconnected');

    // Cancel all running executions
    for (const contexts of this.runningExecutions.values()) {
      for (const ctx of contexts) {
        ctx.cancel();
      }
    }
    this.runningExecutions.clear();

    this.arrivals.clear();
    this.toldAt.clear();

    // Teardown trigger manager and helper timers
    this.triggerManager.teardown();
    this.virtualManager.teardown();

    // Unsubscribe from HomeKit
    if (this.homeKitUnsubscribe) {
      this.homeKitUnsubscribe();
      this.homeKitUnsubscribe = undefined;
    }

    // Clear state
    this.stateStore.clear();
    this.automations.clear();
    this.executionRates.clear();

    this.initialized = false;
    console.log('[AutomationEngine] Torn down');
  }

  // ============================================================
  // Registration
  // ============================================================

  private registerAutomation(automation: Automation): void {
    this.triggerManager.registerTriggers(
      automation.id,
      automation.triggers,
      (triggerData) => this.onTriggerFired(automation.id, triggerData),
      automation.homeId,
    );
  }

  private unregisterAutomation(automationId: string): void {
    this.triggerManager.unregisterTriggers(automationId);

    // Cancel any running executions
    const running = this.runningExecutions.get(automationId);
    if (running) {
      for (const ctx of running) ctx.cancel();
      this.runningExecutions.delete(automationId);
    }
  }

  // ============================================================
  // Execution
  // ============================================================

  /**
   * Called when a trigger fires for an automation.
   */
  private async onTriggerFired(automationId: string, triggerData: TriggerData): Promise<void> {
    const automation = this.automations.get(automationId);
    if (!automation || !automation.enabled) return;

    console.log(`[AutomationEngine] Trigger fired: ${automation.name} (trigger=${triggerData.triggerType}, id=${triggerData.triggerId.slice(0, 8)})`);

    // Rate limiting
    if (!this.checkRateLimit(automationId)) {
      console.warn(`[AutomationEngine] Rate limit exceeded for ${automation.name}`);
      this.emitBlockedTrace(automation, triggerData, 'rate_limit');
      return;
    }

    const blocked = this.admitRun(automation);
    if (blocked) {
      this.emitBlockedTrace(automation, triggerData, blocked);
      return;
    }

    await this.executeAutomation(automation, triggerData);
  }

  /**
   * Apply the automation's mode to a run about to start: why it may not, or
   * undefined when it may (having stopped the running ones, for `restart`).
   */
  private admitRun(automation: Automation): 'mode_single' | 'mode_queued' | undefined {
    const running = this.runningExecutions.get(automation.id) ?? [];
    switch (automation.mode) {
      case 'single':
        return running.length > 0 ? 'mode_single' : undefined;
      case 'restart':
        for (const ctx of running) ctx.cancel();
        this.runningExecutions.set(automation.id, []);
        return undefined;
      case 'queued':
        // Wait for all running to finish (simplified: just check max)
      case 'parallel':
        return running.length >= (automation.maxRunning ?? 10) ? 'mode_queued' : undefined;
    }
  }

  /** Count a run as in progress. Returns what to call when it ends. */
  private trackRun(automationId: string, ctx: ExecutionContext): () => void {
    let running = this.runningExecutions.get(automationId);
    if (!running) {
      running = [];
      this.runningExecutions.set(automationId, running);
    }
    running.push(ctx);
    const list = running;
    return () => {
      const idx = list.indexOf(ctx);
      if (idx >= 0) list.splice(idx, 1);
      // Only its own list: a restart or a save may have put another in its place.
      if (list.length === 0 && this.runningExecutions.get(automationId) === list) {
        this.runningExecutions.delete(automationId);
      }
    };
  }

  /**
   * Record a minimal stub trace for a run that was blocked before it could
   * start. Without this, a rate-limited or mode-blocked trigger is
   * indistinguishable from the trigger never having fired at all.
   */
  private emitBlockedTrace(automation: Automation, triggerData: TriggerData, reason: BlockedReason): void {
    const now = Date.now();
    const last = this.lastBlockedTraceAt.get(automation.id) ?? 0;
    if (now - last < BLOCKED_TRACE_MIN_INTERVAL_MS) return;
    this.lastBlockedTraceAt.set(automation.id, now);

    const nowIso = new Date(now).toISOString();
    const trigger = automation.triggers?.find((t) => t.id === triggerData.triggerId);
    const reasonText = BLOCKED_REASON_TEXT[reason];

    this.config.onTraceComplete({
      id: randomUUID(),
      automationId: automation.id,
      automationName: automation.name,
      startedAt: nowIso,
      finishedAt: nowIso,
      status: 'stopped',
      blockedReason: reason,
      triggerData,
      steps: [
        {
          index: 0, type: 'trigger', nodeId: triggerData.triggerId, nodeType: triggerData.triggerType,
          nodeSummary: describeTriggerData(triggerData, trigger),
          startedAt: nowIso, finishedAt: nowIso, durationMs: 0, result: 'passed',
        },
        {
          index: 1, type: 'condition', nodeId: '__blocked__', nodeType: 'blocked',
          nodeSummary: reasonText,
          startedAt: nowIso, finishedAt: nowIso, durationMs: 0, result: 'skipped',
        },
      ],
      variables: {},
    });
  }

  /**
   * Execute an automation (conditions → actions).
   */
  private async executeAutomation(automation: Automation, triggerData: TriggerData): Promise<void> {
    const ctx = new ExecutionContext(
      automation.id,
      automation.name,
      triggerData,
      automation.variables,
      [],
      automation.homeId,
    );
    this.beginLiveStream(ctx, triggerData);

    // Store trigger data as node output so downstream nodes can reference it
    // via {{ nodes.<triggerId>.data.to_value }}
    if (triggerData.triggerId) {
      ctx.setNodeOutput(triggerData.triggerId, {
        type: triggerData.triggerType,
        from_value: triggerData.fromValue,
        to_value: triggerData.toValue,
        accessoryId: triggerData.accessoryId,
        serviceGroupId: triggerData.serviceGroupId,
        characteristicType: triggerData.characteristicType,
        eventType: triggerData.eventType,
        eventData: triggerData.eventData,
        webhookPayload: triggerData.webhookPayload,
        timestamp: triggerData.timestamp,
      });
    }

    const untrack = this.trackRun(automation.id, ctx);

    let status: ExecutionStatus = 'success';
    let error: string | undefined;

    try {
      this.recordTriggerStep(ctx, automation, triggerData);

      // Evaluate conditions
      const conditionsPassed = this.recordConditionStep(ctx, automation, triggerData);
      if (!conditionsPassed) {
        status = 'stopped';
        return;
      }

      // Execute actions
      await this.actionExecutor.executeSequence(automation.actions, ctx);

      if (ctx.isAborted) {
        status = 'cancelled';
      }
    } catch (e) {
      if (e instanceof StopExecutionError) {
        status = e.isError ? 'error' : 'stopped';
        error = e.reason;
      } else {
        status = 'error';
        error = describeError(e);
        console.error(`[AutomationEngine] Error in ${automation.name}:`, e);
      }
    } finally {
      untrack();

      // Update metadata
      automation.metadata.lastTriggeredAt = new Date().toISOString();
      automation.metadata.triggerCount++;

      // Fire error event so error triggers can catch it
      if (status === 'error' && error) {
        this.fireEvent('automation.error', {
          automationId: automation.id,
          automationName: automation.name,
          error,
        });
      }

      // Build and emit trace
      await ctx.settleStepDetails();
      this.endLiveStream(ctx, status, error);
      this.config.onTraceComplete(ctx.buildTrace(status, error));
      void this.followUp(ctx, status, error);
    }
  }

  /**
   * Record the run again once it is known whether the alarm armed, the lock
   * locked or the door moved. By then the run is long over and the next may
   * have started; this only corrects what was said about it.
   */
  private async followUp(ctx: ExecutionContext, status: ExecutionStatus, error?: string): Promise<void> {
    const missed = await ctx.settleArrivals();
    if (!missed) return;
    const failed = missed.length > 0 && status === 'success';
    this.config.onTraceComplete(failed
      ? ctx.buildTrace('error', unconfirmedReason(missed[0].targetType, missed[0].value, missed[0].still!))
      : ctx.buildTrace(status, error));
    for (const one of missed) this.tellUnconfirmed(ctx, one);
  }

  private tellUnconfirmed(ctx: ExecutionContext, one: ArrivalResult): void {
    const key = `${one.accessoryId.toUpperCase()}:${one.targetType}`;
    const told = this.toldAt.get(key);
    const moved = this.stateStore.getLastChanged(one.accessoryId, CHECKED_TARGETS[one.targetType].current) ?? 0;
    if (told !== undefined && moved <= told && Date.now() - told < TELL_AGAIN_MS) return;
    this.toldAt.set(key, Date.now());

    this.config.onUnconfirmed?.({
      automationId: ctx.automationId,
      automationName: ctx.automationName,
      homeId: ctx.homeId,
      accessoryId: one.accessoryId,
      targetType: one.targetType,
      value: one.value,
      still: one.still!,
    });
    this.fireEvent('automation.error', {
      automationId: ctx.automationId,
      automationName: ctx.automationName,
      error: unconfirmedReason(one.targetType, one.value, one.still!),
    });
  }

  /** A command given by a person, which may countermand an automation's. */
  noteOrder(accessoryId: string, characteristicType: string, value: unknown): void {
    this.arrivals.noteOrder(accessoryId, characteristicType, value);
  }

  /**
   * Wire the run's live event stream, when anyone is listening. Every step
   * has already streamed by the time `finished` goes out — the closing status
   * waits on settleStepDetails (≤10s for a late notify report), which is the
   * same tradeoff the persisted trace makes.
   */
  private beginLiveStream(ctx: ExecutionContext, triggerData: TriggerData): void {
    const sink = this.config.onExecutionEvent;
    if (!sink) return;
    ctx.setEventSink(sink);
    sink({
      type: 'started',
      traceId: ctx.traceId,
      automationId: ctx.automationId,
      timestamp: new Date().toISOString(),
      triggerData,
    });
  }

  private endLiveStream(ctx: ExecutionContext, status: ExecutionStatus, error?: string): void {
    this.config.onExecutionEvent?.({
      type: 'finished',
      traceId: ctx.traceId,
      automationId: ctx.automationId,
      status,
      error,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Record what fired the run as the trace's first step. The trigger data was
   * always captured on the trace; recording it as a step puts the from→to
   * values where the history actually shows them.
   */
  private recordTriggerStep(ctx: ExecutionContext, automation: Automation, triggerData: TriggerData): void {
    const trigger = automation.triggers?.find((t) => t.id === triggerData.triggerId);
    const idx = ctx.beginStep('trigger', triggerData.triggerId, triggerData.triggerType,
      describeTriggerData(triggerData, trigger), {
        fromValue: triggerData.fromValue,
        toValue: triggerData.toValue,
        accessoryId: triggerData.accessoryId,
        serviceGroupId: triggerData.serviceGroupId,
        characteristicType: triggerData.characteristicType,
        eventType: triggerData.eventType,
        webhookPayload: capLarge(triggerData.webhookPayload, 2048),
      });
    ctx.endStep(idx, 'passed');
  }

  /**
   * Evaluate the automation's conditions, recording the full per-leaf detail
   * tree (actual vs expected) so a blocked run explains itself. Shared by both
   * execution paths — they previously recorded different step shapes.
   */
  private recordConditionStep(ctx: ExecutionContext, automation: Automation, triggerData: TriggerData): boolean {
    const count = automation.conditions?.conditions?.length ?? 0;
    const idx = ctx.beginStep('condition', 'conditions', 'condition_block',
      count > 0 ? `${count} condition${count === 1 ? '' : 's'}` : 'No conditions',
      { operator: automation.conditions?.operator, count });

    const detail = this.conditionEvaluator.evaluateDetailed(
      automation.conditions,
      triggerData,
      ctx.variables,
      undefined,
      automation.homeId,
    );

    ctx.endStep(idx, detail.passed ? 'passed' : 'failed',
      { detail: capLarge(detail) as Record<string, unknown> });
    return detail.passed;
  }

  /**
   * Manually trigger an automation (for testing).
   * Accepts optional custom trigger data and evaluates conditions when provided.
   */
  async manualTrigger(automationId: string, options?: { triggerData?: Partial<TriggerData>; skipConditions?: boolean; ancestorIds?: readonly string[] }): Promise<ExecutionTrace | null> {
    const automation = this.automations.get(automationId);
    if (!automation) return null;

    const ancestorIds = options?.ancestorIds ?? [];
    if (ancestorIds.includes(automationId)) {
      console.warn(`[AutomationEngine] Refusing to trigger ${automationId} — already in trigger chain: ${ancestorIds.join(' → ')}`);
      return null;
    }

    const triggerData: TriggerData = {
      triggerId: options?.triggerData?.triggerId ?? '__manual__',
      triggerType: options?.triggerData?.triggerType ?? 'event',
      eventType: options?.triggerData?.eventType ?? 'manual_trigger',
      timestamp: Date.now(),
      ...options?.triggerData,
    };

    const ctx = new ExecutionContext(
      automation.id,
      automation.name,
      triggerData,
      automation.variables,
      ancestorIds,
      automation.homeId,
    );
    this.beginLiveStream(ctx, triggerData);

    let status: ExecutionStatus = 'success';
    let error: string | undefined;

    try {
      this.recordTriggerStep(ctx, automation, triggerData);

      // Evaluate conditions if trigger data was provided (unless explicitly skipped)
      const shouldEvalConditions = options?.triggerData && !options?.skipConditions;
      if (shouldEvalConditions && automation.conditions?.conditions?.length > 0) {
        const conditionsPassed = this.recordConditionStep(ctx, automation, triggerData);
        if (!conditionsPassed) {
          status = 'stopped';
          await ctx.settleStepDetails();
          this.endLiveStream(ctx, status, error);
          const trace = ctx.buildTrace(status, error);
          this.config.onTraceComplete(trace);
          return trace;
        }
      }

      await this.actionExecutor.executeSequence(automation.actions, ctx);
    } catch (e) {
      if (e instanceof StopExecutionError) {
        status = e.isError ? 'error' : 'stopped';
        error = e.reason;
      } else {
        status = 'error';
        error = describeError(e);
      }
    }

    await ctx.settleStepDetails();
    this.endLiveStream(ctx, status, error);
    const trace = ctx.buildTrace(status, error);
    this.config.onTraceComplete(trace);
    void this.followUp(ctx, status, error);
    return trace;
  }

  /**
   * Run an automation as a step of another ("Run another automation"), and
   * wait for its actions to end.
   *
   * Its own conditions are not checked, as with any run asked for directly.
   * Its mode is: what is already running, or what a restart stops, is the same
   * whoever started it.
   */
  private async callAutomation(automationId: string, call: AutomationCall): Promise<Record<string, unknown> | undefined> {
    const automation = this.automations.get(automationId);
    if (!automation) throw new Error('The automation this step runs no longer exists');
    // One relay can serve many households, all in this one engine. An id is
    // not permission: only the caller's own home counts, and a home that is
    // not known does not match.
    if (!call.homeId || automation.homeId?.toLowerCase() !== call.homeId.toLowerCase()) {
      throw new Error('The automation this step runs is not in this home');
    }
    if (!automation.enabled) throw new Error(`"${automation.name}" is switched off, so it was not run`);
    if (this.admitRun(automation)) throw new Error(`"${automation.name}" is already running`);

    const triggerData: TriggerData = {
      triggerId: '__call__',
      triggerType: 'event',
      eventType: 'automation_call',
      timestamp: Date.now(),
    };
    const ctx = new ExecutionContext(
      automation.id,
      automation.name,
      triggerData,
      { ...automation.variables, ...call.variables },
      call.ancestorIds,
      automation.homeId,
    );
    const stop = () => ctx.cancel();
    if (call.signal.aborted) stop();
    call.signal.addEventListener('abort', stop, { once: true });
    const untrack = this.trackRun(automation.id, ctx);
    this.beginLiveStream(ctx, triggerData);

    let status: ExecutionStatus = 'success';
    let error: string | undefined;
    let response: Record<string, unknown> | undefined;
    try {
      this.recordTriggerStep(ctx, automation, triggerData);
      await this.actionExecutor.executeSequence(automation.actions, ctx);
      if (ctx.isAborted) status = 'cancelled';
    } catch (e) {
      if (e instanceof StopExecutionError) {
        status = e.isError ? 'error' : 'stopped';
        error = e.reason;
        if (e.responseVariable) response = { ...ctx.variables };
      } else {
        status = 'error';
        error = describeError(e);
      }
    } finally {
      untrack();
      call.signal.removeEventListener('abort', stop);
    }

    // Not awaited: the trace waits for late notification reports, and the
    // caller waits only for the actions.
    void ctx.settleStepDetails().then(() => {
      this.endLiveStream(ctx, status, error);
      this.config.onTraceComplete(ctx.buildTrace(status, error));
      return this.followUp(ctx, status, error);
    });

    if (status === 'error') throw new Error(`"${automation.name}" failed: ${error ?? 'unknown error'}`);
    if (status === 'cancelled' && !call.signal.aborted) throw new Error(`"${automation.name}" was stopped before it finished`);
    return response;
  }

  // ============================================================
  // Enable/Disable
  // ============================================================

  setEnabled(automationId: string, enabled: boolean): void {
    const automation = this.automations.get(automationId);
    if (!automation) return;

    automation.enabled = enabled;

    if (enabled) {
      this.registerAutomation(automation);
    } else {
      this.unregisterAutomation(automationId);
      // Re-store it (unregister removes from map only on full removal)
      this.automations.set(automationId, automation);
    }
  }

  // ============================================================
  // Custom Events
  // ============================================================

  /**
   * Fire a custom event on the internal event bus.
   * Used for inter-automation coordination and system events.
   */
  fireEvent(eventType: string, eventData?: Record<string, unknown>): void {
    this.triggerManager.handleEvent(eventType, eventData);
  }

  // ============================================================
  // Rate Limiting
  // ============================================================

  private checkRateLimit(automationId: string): boolean {
    const now = Date.now();
    let timestamps = this.executionRates.get(automationId);

    if (!timestamps) {
      timestamps = [];
      this.executionRates.set(automationId, timestamps);
    }

    // Remove old entries
    const cutoff = now - RATE_WINDOW_MS;
    while (timestamps.length > 0 && timestamps[0] < cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= MAX_EXECUTIONS_PER_MINUTE) {
      return false;
    }

    timestamps.push(now);
    return true;
  }

  // ============================================================
  // Recalculation (after sleep/wake)
  // ============================================================

  recalculateTimeTriggers(): void {
    this.triggerManager.recalculateTimeTriggers();
  }

  // ============================================================
  // Query
  // ============================================================

  getAutomation(id: string): Automation | undefined {
    return this.automations.get(id);
  }

  getAllAutomations(): Automation[] {
    return Array.from(this.automations.values());
  }

  isRunning(automationId: string): boolean {
    const running = this.runningExecutions.get(automationId);
    return running !== undefined && running.length > 0;
  }

  get isInitialized(): boolean {
    return this.initialized;
  }
}
