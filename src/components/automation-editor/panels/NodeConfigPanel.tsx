// Automation Editor - Node Config Panel (right tray)
// Opens on double-click, has Done/Cancel/Delete buttons

import { useCallback, useMemo, useState, useRef } from 'react';
import { VIRTUAL_OPERATIONS } from '@/automation/virtual-accessories/catalogue';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { type Node, type Edge } from '@xyflow/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { Trash2, Copy, Play, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { requestTestRun } from '../test-run';
import { STEP_TITLES } from '../step-titles';
import { stepText } from '../step-text';
import { useStepNames } from '../step-names-context';
import { eventChoices } from '@/components/automations/summary';
import { isRelayCapable, isRelayEnabled } from '@/native/homekit-bridge';
import type { ExecutionTrace } from '@/automation/types/execution';
import { StepList, STATUS_STYLES } from './ExecutionHistoryPanel';
import { resolveEntityName, characteristicLabel, characteristicValueLabel } from '../entity-labels';
import { cn } from '@/lib/utils';
import { getNodeIcon } from '../icons';
import { CATEGORY_STYLES, NODE_OUTPUT_SCHEMAS, isNodeConfigured, type FlowNodeData } from '../constants';
import { isTemplate } from '@/automation/expression/template';
import { NodeInfoPopover } from './NodeInfoPopover';
import { NotificationIconField } from './NotificationIconField';
import { DevicePicker, DeviceOrGroupPicker, CharacteristicPicker, ScenePicker } from './EntityPicker';
import type { HomeKitAccessory, HomeKitHome, HomeKitScene, HomeKitServiceGroup } from '@/lib/graphql/types';
import {
  summarizeIfConfig, isCompleteRow,
  type IfConditionConfig, type IfConditionRow, type IfRowOperator,
} from '../serialization/if-condition';
import { methodTakesBody, DEFAULT_API_KEY_HEADER } from '../serialization/http-request';

// ============================================================
// Upstream context — what data flows into this node
// ============================================================

interface UpstreamField {
  label: string;        // e.g., "Living Room Light → brightness"
  expression: string;   // e.g., "states('acc-123', 'brightness')"
  nodeLabel: string;    // e.g., "Device Changed"
  /** Set on live-state fields so the UI can show the device's current value. */
  accessoryId?: string;
  characteristicType?: string;
}

function getUpstreamFields(
  nodeId: string,
  allNodes: Node<FlowNodeData>[],
  allEdges: Edge[],
  accessories: HomeKitAccessory[],
): UpstreamField[] {
  const fields: UpstreamField[] = [];
  const visited = new Set<string>();
  const queue = [nodeId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    // Find edges pointing TO this node
    const inEdges = allEdges.filter((e) => e.target === currentId);
    for (const edge of inEdges) {
      const sourceNode = allNodes.find((n) => n.id === edge.source);
      if (!sourceNode) continue;

      const data = sourceNode.data as FlowNodeData;
      const config = data.config;

      // Add node output fields from schema registry
      const outputSchema = NODE_OUTPUT_SCHEMAS[data.nodeType];
      if (outputSchema) {
        const nodeLabel = data.subtitle || data.label;
        for (const field of outputSchema) {
          fields.push({
            label: `${nodeLabel} → ${field.label}`,
            expression: `nodes['${sourceNode.id}'].data.${field.field}`,
            nodeLabel: data.label,
          });
        }
      }

      // Also add legacy device state queries for backwards compatibility
      if (config.accessoryId && config.characteristicType) {
        const accName = accessories.find((a) => a.id === config.accessoryId)?.name
          ?? (config.accessoryName as string)
          ?? String(config.accessoryId).slice(0, 12);
        const charType = config.characteristicType as string;

        fields.push({
          label: `${accName} → ${charType} (live state)`,
          expression: `states('${config.accessoryId}', '${charType}')`,
          nodeLabel: data.label,
          accessoryId: config.accessoryId as string,
          characteristicType: charType,
        });
      }

      // Recurse upstream
      queue.push(sourceNode.id);
    }
  }

  // Always add trigger context
  fields.push({
    label: 'Trigger → previous value',
    expression: 'trigger.from_value',
    nodeLabel: 'Trigger data',
  });
  fields.push({
    label: 'Trigger → new value',
    expression: 'trigger.to_value',
    nodeLabel: 'Trigger data',
  });
  fields.push({
    label: 'Current hour',
    expression: 'now().hour',
    nodeLabel: 'Time',
  });

  return fields;
}

// ============================================================
// Main component
// ============================================================

interface NodeConfigPanelProps {
  node: Node<FlowNodeData>;
  allNodes?: Node<FlowNodeData>[];
  allEdges?: Edge[];
  onUpdateData: (updates: Partial<FlowNodeData>) => void;
  onDelete: () => void;
  onClose?: () => void;
  accessories?: HomeKitAccessory[];
  homes?: HomeKitHome[];
  scenes?: HomeKitScene[];
  serviceGroups?: HomeKitServiceGroup[];
  availableAutomations?: { id: string; name: string }[];
  availableHelpers?: VirtualAccessoryDefinition[];
  /** Automation ID for test mode (only for saved automations) */
  automationId?: string;
  /**
   * Home the automation belongs to. Required to route a test run: without it
   * the server falls back to a user-level relay lookup, which finds nothing
   * for a cloud-managed relay (the relay belongs to the operator, not the
   * customer) and answers NO_DEVICE.
   */
  homeId?: string;
  /** Call to save before testing (undefined if no unsaved changes) */
  onSaveBeforeTest?: () => Promise<void>;
}

export function NodeConfigPanel({ node, allNodes = [], allEdges = [], onUpdateData, onDelete, onClose, accessories = [], homes = [], scenes = [], serviceGroups = [], availableAutomations = [], availableHelpers = [], automationId, homeId, onSaveBeforeTest }: NodeConfigPanelProps) {
  const data = node.data as FlowNodeData;
  const styles = CATEGORY_STYLES[data.category] ?? CATEGORY_STYLES.action;
  // Test mode state (trigger nodes only)
  const [testFromValue, setTestFromValue] = useState('');
  const [testToValue, setTestToValue] = useState('');
  const [testNumericValue, setTestNumericValue] = useState('');
  const [testWebhookPayload, setTestWebhookPayload] = useState('{}');
  const [isTesting, setIsTesting] = useState(false);
  const [testTrace, setTestTrace] = useState<ExecutionTrace | null>(null);

  const updateConfig = useCallback(
    (key: string, value: unknown) => {
      const newConfig = { ...data.config, [key]: value };
      const summary = buildSummary(data.nodeType, data.category, newConfig, accessories, serviceGroups);
      onUpdateData({
        config: { ...newConfig, summary },
        subtitle: summary || undefined,
        isConfigured: isNodeConfigured(data.nodeType, data.category, newConfig),
      });
    },
    [data, onUpdateData, accessories, serviceGroups],
  );

  const updateConfigBatch = useCallback(
    (updates: Record<string, unknown>) => {
      const newConfig = { ...data.config, ...updates };
      const summary = buildSummary(data.nodeType, data.category, newConfig, accessories, serviceGroups);
      onUpdateData({
        config: { ...newConfig, summary },
        subtitle: summary || undefined,
        isConfigured: isNodeConfigured(data.nodeType, data.category, newConfig),
      });
    },
    [data, onUpdateData, accessories, serviceGroups],
  );

  const stepKind = stepText(data, useStepNames()).kind;

  return (
    <>
      <div className="w-full flex flex-col min-h-0 h-full shrink-0 bg-background" data-testid="config-panel">
        {/* Header */}
        <div className="h-12 border-b flex items-center gap-2 px-3 shrink-0">
          {/* Was an empty coloured square — the node's icon was never rendered. */}
          <div className={cn('w-6 h-6 rounded-lg flex items-center justify-center shrink-0', styles.iconBg)}>
            {(() => { const Icon = getNodeIcon(data.icon); return <Icon className={cn('w-3.5 h-3.5', styles.iconColor)} />; })()}
          </div>
          {/* The kind of step as its small label, then what that kind is in
              plain words. It used to be the engine's name for the node. */}
          <span className="min-w-0 flex-1">
            <span className="block text-[9px] font-semibold uppercase tracking-wider leading-tight text-muted-foreground">{stepKind}</span>
            <span className="block truncate text-sm font-semibold leading-tight" data-testid="config-title">{STEP_TITLES[data.nodeType] ?? data.label}</span>
          </span>
          <NodeInfoPopover nodeType={data.nodeType} />
          {onClose && (
            <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={onClose} aria-label="Close step settings" data-testid="config-close">
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        {/* Enabled toggle */}
        <div className="px-4 py-2.5 border-b flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <Label className="text-xs">Use this step</Label>
            <p className="text-[10px] leading-tight text-muted-foreground">Turn off to keep it without running it</p>
          </div>
          <Switch
            checked={data.enabled}
            onCheckedChange={(checked) => onUpdateData({ enabled: checked })}
            aria-label="Use this step"
          />
        </div>

        {/* Config form — scrollable */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="p-4 space-y-4">
            {renderConfigForm(data.category, data.nodeType, data.config, updateConfig, updateConfigBatch, accessories, homes, scenes, node.id, allNodes, allEdges, serviceGroups, availableAutomations, availableHelpers)}

            {/* Error handling section — action nodes only, collapsed by default */}
            {data.category === 'action' && (
              <details open={!!(data.config.onError && data.config.onError !== 'stop')} className="border-t pt-2 mt-3">
                <summary className="text-[10px] font-medium text-muted-foreground cursor-pointer hover:text-foreground">
                  Error handling {data.config.onError && data.config.onError !== 'stop' ? `(${data.config.onError})` : ''}
                </summary>
                <div className="mt-2">
                <ConfigField label="On Error">
                  <Select
                    value={(data.config.onError as string) ?? 'stop'}
                    onValueChange={(v) => updateConfig('onError', v === 'stop' ? undefined : v)}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="stop">Stop automation</SelectItem>
                      <SelectItem value="continue">Continue to next node</SelectItem>
                      <SelectItem value="retry">Retry with backoff</SelectItem>
                    </SelectContent>
                  </Select>
                </ConfigField>
                {data.config.onError === 'retry' && (
                  <div className="flex gap-2 mt-2">
                    <div className="flex-1">
                      <Label className="text-[10px] text-muted-foreground">Max retries</Label>
                      <Input
                        type="number"
                        value={(data.config.maxRetries as number) ?? 3}
                        onChange={(e) => updateConfig('maxRetries', parseInt(e.target.value) || 3)}
                        className="h-8 text-xs"
                        min={1}
                        max={10}
                      />
                    </div>
                    <div className="flex-1">
                      <Label className="text-[10px] text-muted-foreground">Delay (ms)</Label>
                      <Input
                        type="number"
                        value={(data.config.retryDelayMs as number) ?? 1000}
                        onChange={(e) => updateConfig('retryDelayMs', parseInt(e.target.value) || 1000)}
                        className="h-8 text-xs"
                        min={100}
                      />
                    </div>
                  </div>
                )}
                </div>
              </details>
            )}
          </div>
        </div>

        {/* Test section — trigger nodes only */}
        {data.category === 'trigger' && automationId && (
          <div className="px-4 py-3 border-t space-y-3">
            <Button
              size="sm"
              variant="secondary"
              className="w-full h-8"
              disabled={isTesting}
              data-testid="test-from-here"
              onClick={async () => {
                if (!automationId) return;
                if (onSaveBeforeTest) await onSaveBeforeTest();

                setIsTesting(true);
                setTestTrace(null);

                const triggerData: Record<string, unknown> = {
                  triggerId: node.id,
                  triggerType: data.nodeType,
                  accessoryId: data.config.accessoryId,
                  serviceGroupId: data.config.serviceGroupId,
                  characteristicType: data.config.characteristicType,
                  timestamp: Date.now(),
                };

                if (data.nodeType === 'state') {
                  triggerData.fromValue = testFromValue || undefined;
                  triggerData.toValue = testToValue || undefined;
                } else if (data.nodeType === 'numeric_state') {
                  triggerData.toValue = testNumericValue ? Number(testNumericValue) : undefined;
                } else if (data.nodeType === 'webhook') {
                  try { triggerData.webhookPayload = JSON.parse(testWebhookPayload); } catch { /* keep as string */ }
                } else if (data.nodeType === 'time' || data.nodeType === 'time_pattern' || data.nodeType === 'sun') {
                  triggerData.eventType = 'manual_trigger';
                }

                try {
                  const trace = await requestTestRun({ automationId, homeId: homeId ?? '', triggerData });
                  if (trace) {
                    setTestTrace(trace);
                  } else {
                    toast.error('Automation not found on relay');
                  }
                } catch (e) {
                  const message = e instanceof Error ? e.message : String(e);
                  // A relay-capable Mac with relay mode switched off is a
                  // perfectly normal setup for a cloud-managed customer — their
                  // relay is a different machine entirely. So only mention the
                  // local toggle once the request has actually failed to find
                  // any relay, never as a pre-emptive short-circuit: doing that
                  // blocked the very request that would have routed correctly.
                  if (/no relay device/i.test(message) && isRelayCapable() && !isRelayEnabled()) {
                    toast.error('No relay available', {
                      description: 'Relay mode is off on this Mac and no other relay is serving this home. Turn it on in Settings, or check your managed relay is online.',
                    });
                  } else {
                    toast.error(`Test failed: ${message}`);
                  }
                } finally {
                  setIsTesting(false);
                }
              }}
            >
              {isTesting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Play className="h-3.5 w-3.5 mr-1.5" />}
              {isTesting ? 'Running…' : 'Test from here'}
            </Button>

            {testTrace && (
              <div className="border rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-muted/30 flex items-center gap-2">
                  <span className={cn('text-xs font-medium', STATUS_STYLES[testTrace.status]?.color)}>
                    {STATUS_STYLES[testTrace.status]?.label ?? testTrace.status}
                  </span>
                  {testTrace.finishedAt && (
                    <span className="text-[10px] text-muted-foreground ml-auto">
                      {((new Date(testTrace.finishedAt).getTime() - new Date(testTrace.startedAt).getTime()) / 1000).toFixed(2)}s
                    </span>
                  )}
                </div>
                {testTrace.error && <div className="px-3 py-1.5 text-[10px] text-red-400 border-b">{testTrace.error}</div>}
                <div className="p-2 max-h-48 overflow-y-auto">
                  <StepList
                    steps={testTrace.steps ?? []}
                    entitySource={{
                      accessories: accessories.map((a) => ({ id: a.id, name: a.name })),
                      serviceGroups: serviceGroups.map((g) => ({ id: g.id, name: g.name })),
                      scenes: scenes.map((s) => ({ id: s.id, name: s.name })),
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer: Delete node */}
        <div className="p-3 border-t flex items-center shrink-0">
          <Button variant="ghost" size="sm" onClick={onDelete} className="h-8 px-2 text-red-500 hover:text-red-500 dark:text-red-400 dark:hover:text-red-400" data-testid="remove-step">
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            <span className="text-xs font-semibold">Remove step</span>
          </Button>
        </div>
      </div>
    </>
  );
}

// ============================================================
// Per-type config forms (simplified types)
// ============================================================

function renderConfigForm(
  category: string,
  nodeType: string,
  config: Record<string, unknown>,
  updateConfig: (key: string, value: unknown) => void,
  updateConfigBatch: (updates: Record<string, unknown>) => void,
  accessories: HomeKitAccessory[],
  homes: HomeKitHome[],
  scenes: HomeKitScene[],
  nodeId?: string,
  allNodes?: Node<FlowNodeData>[],
  allEdges?: Edge[],
  serviceGroups?: HomeKitServiceGroup[],
  availableAutomations?: { id: string; name: string }[],
  availableHelpers?: VirtualAccessoryDefinition[],
) {
  // ---- TRIGGERS ----
  if (category === 'trigger') {
    switch (nodeType) {
      case 'device_changed': {
        // Get characteristics for the selected device or group
        const selectedAcc = accessories.find((a) => a.id === config.accessoryId);
        const selectedGroup = (serviceGroups ?? []).find((g) => g.id === config.serviceGroupId);
        const chars = (() => {
          if (selectedAcc) {
            return selectedAcc.services?.flatMap((s) => s.characteristics)?.filter((c) => c.isWritable || c.isReadable) ?? [];
          }
          if (selectedGroup) {
            const groupAccs = accessories.filter((a) => selectedGroup.accessoryIds.includes(a.id));
            const allChars = groupAccs.flatMap((a) => a.services?.flatMap((s) => s.characteristics) ?? []);
            // Intersection of characteristic types
            const charSets = groupAccs.map((a) => new Set(a.services?.flatMap((s) => s.characteristics)?.map((c) => c.characteristicType) ?? []));
            const commonTypes = charSets.length > 0 ? [...charSets[0]].filter((ct) => charSets.every((s) => s.has(ct))) : [];
            return commonTypes.map((ct) => allChars.find((c) => c.characteristicType === ct)).filter(Boolean) as typeof allChars;
          }
          return [];
        })();
        const selectedChar = chars.find((c) => c.characteristicType === config.characteristicType);

        return (
          <>
            {/* Unified device/group picker — one dialog for both */}
            <ConfigField label="Accessory or group">
              <DeviceOrGroupPicker
                accessoryId={config.accessoryId as string | undefined}
                serviceGroupId={config.serviceGroupId as string | undefined}
                accessories={accessories}
                homes={homes}
                serviceGroups={serviceGroups ?? []}
                onSelectAccessory={(id, name) => {
                  if (updateConfigBatch) {
                    updateConfigBatch({ accessoryId: id, accessoryName: name, serviceGroupId: undefined, serviceGroupName: undefined, sourceMode: 'device', characteristicType: '' });
                  }
                }}
                onSelectGroup={(id, name) => {
                  if (updateConfigBatch) {
                    updateConfigBatch({ serviceGroupId: id, serviceGroupName: name, accessoryId: undefined, accessoryName: undefined, sourceMode: 'group', characteristicType: '' });
                  }
                }}
              />
            </ConfigField>

            {/* Characteristic picker */}
            {(config.accessoryId || config.serviceGroupId) && (
              <ConfigField label="Property">
                <CharacteristicPicker
                  value={config.characteristicType as string | undefined}
                  characteristics={chars.map((c) => ({ type: c.characteristicType, meta: getCharMeta(c) }))}
                  onChange={(v) => updateConfig('characteristicType', v)}
                />
              </ConfigField>
            )}

            {/* Trigger condition — pick ONE filter type */}
            {(config.accessoryId || config.serviceGroupId) && config.characteristicType && (
              <div className="border-t pt-3 mt-3">
                {(() => {
                  // A switch-like reading can only do two things, so the choice
                  // is those two and "either" — not a mode menu and then a
                  // value under it.
                  const choices = eventChoices(config.characteristicType as string);
                  if (!choices) return null;
                  const mode = (config.filterMode as string) ?? 'any';
                  const to = config.to;
                  const isOn = to === true || to === 1 || to === '1' || to === 'true';
                  const picked = mode === 'value' ? (isOn ? 'on' : 'off') : 'either';
                  // Keep the form the reading already uses: a contact sensor
                  // reports 1 and 0, a switch true and false.
                  const numeric = typeof to === 'number' || typeof selectedChar?.value === 'number';
                  const pick = (which: 'on' | 'off' | 'either') => {
                    if (!updateConfigBatch) return;
                    if (which === 'either') updateConfigBatch({ filterMode: 'any', to: undefined, from: undefined, above: undefined, below: undefined });
                    else updateConfigBatch({ filterMode: 'value', to: numeric ? (which === 'on' ? 1 : 0) : which === 'on', from: undefined, above: undefined, below: undefined });
                  };
                  return (
                    <ConfigField label="Runs when it">
                      <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="group" data-testid="runs-when">
                        {([['on', choices.on], ['off', choices.off], ['either', 'Either']] as const).map(([which, label]) => (
                          <button
                            key={which}
                            type="button"
                            aria-pressed={picked === which}
                            onClick={() => pick(which)}
                            className={cn(
                              'min-h-8 rounded-lg px-1.5 py-1 text-xs leading-tight transition-colors',
                              picked === which ? 'bg-primary font-semibold text-primary-foreground' : 'text-foreground hover:bg-background/60',
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </ConfigField>
                  );
                })()}

                {!eventChoices(config.characteristicType as string) && (<>
                <ConfigField label="Runs when it">
                  <Select
                    value={(config.filterMode as string) ?? 'any'}
                    onValueChange={(v) => {
                      if (updateConfigBatch) {
                        const clear: Record<string, unknown> = { filterMode: v };
                        if (v !== 'value') { clear.to = undefined; clear.from = undefined; }
                        if (v !== 'above' && v !== 'range') { clear.above = undefined; }
                        if (v !== 'below' && v !== 'range') { clear.below = undefined; }
                        updateConfigBatch(clear);
                      } else {
                        updateConfig('filterMode', v);
                      }
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">Any change</SelectItem>
                      <SelectItem value="value">Changes to a specific value</SelectItem>
                      <SelectItem value="above">Goes above a threshold</SelectItem>
                      <SelectItem value="below">Goes below a threshold</SelectItem>
                      <SelectItem value="range">Enters a range</SelectItem>
                    </SelectContent>
                  </Select>
                </ConfigField>

                {/* Smart value inputs — same as Set Device */}
                {config.filterMode === 'value' && (
                  <div className="mt-2 space-y-2">
                    <ConfigField label="Changes to">
                      <SmartValueInput char={selectedChar} value={config.to} onChange={(v) => updateConfig('to', v)} characteristicType={config.characteristicType as string} />
                    </ConfigField>
                    <details open={!!config.from}>
                      <summary className="text-[10px] font-medium text-muted-foreground cursor-pointer hover:text-foreground">From value (optional)</summary>
                      <div className="mt-1">
                        <SmartValueInput char={selectedChar} value={config.from} onChange={(v) => updateConfig('from', v)} characteristicType={config.characteristicType as string} />
                      </div>
                    </details>
                  </div>
                )}

                {config.filterMode === 'above' && (
                  <div className="mt-2">
                    <ConfigField label="Above">
                      <Input type="number" value={(config.above as number) ?? ''} onChange={(e) => updateConfig('above', e.target.value ? parseFloat(e.target.value) : undefined)} placeholder="e.g., 25" className="h-8 text-xs" />
                    </ConfigField>
                  </div>
                )}

                {config.filterMode === 'below' && (
                  <div className="mt-2">
                    <ConfigField label="Below">
                      <Input type="number" value={(config.below as number) ?? ''} onChange={(e) => updateConfig('below', e.target.value ? parseFloat(e.target.value) : undefined)} placeholder="e.g., 10" className="h-8 text-xs" />
                    </ConfigField>
                  </div>
                )}

                {config.filterMode === 'range' && (
                  <div className="mt-2 flex gap-2">
                    <div className="flex-1">
                      <ConfigField label="Above">
                        <Input type="number" value={(config.above as number) ?? ''} onChange={(e) => updateConfig('above', e.target.value ? parseFloat(e.target.value) : undefined)} placeholder="Min" className="h-8 text-xs" />
                      </ConfigField>
                    </div>
                    <div className="flex-1">
                      <ConfigField label="Below">
                        <Input type="number" value={(config.below as number) ?? ''} onChange={(e) => updateConfig('below', e.target.value ? parseFloat(e.target.value) : undefined)} placeholder="Max" className="h-8 text-xs" />
                      </ConfigField>
                    </div>
                  </div>
                )}
                </>)}
              </div>
            )}

            {/* "…and stays that way for" — Apple Home has no duration condition
                at all, so "the garage has been open for 5 minutes" normally
                costs a delay-switch chain plus a fake contact sensor. */}
            <div className="mt-3 border-t pt-3">
              <ConfigField label="And stays that way for">
                <div className="flex items-center gap-1.5">
                  {([
                    ['forHours', 'h'],
                    ['forMinutes', 'm'],
                    ['forSeconds', 's'],
                  ] as const).map(([key, suffix]) => (
                    <div key={key} className="flex flex-1 items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        value={(config[key] as number) ?? ''}
                        onChange={(e) => updateConfig(key, e.target.value ? parseInt(e.target.value, 10) : undefined)}
                        placeholder="0"
                        className="h-8 text-xs"
                      />
                      <span className="text-[10px] text-muted-foreground">{suffix}</span>
                    </div>
                  ))}
                </div>
              </ConfigField>
              <p className="text-[10px] text-muted-foreground">
                Leave empty to run straight away. If the accessory changes back before the time is up,
                nothing runs.
              </p>
            </div>
          </>
        );
      }

      case 'device_offline': {
        return (
          <>
            <ConfigField label="Accessory">
              <DevicePicker
                value={config.accessoryId as string | undefined}
                accessories={accessories}
                homes={homes}
                onChange={(id, name) => {
                  if (updateConfigBatch) updateConfigBatch({ accessoryId: id, accessoryName: name });
                  else updateConfig('accessoryId', id);
                }}
              />
            </ConfigField>
            <ConfigField label="Fire when it becomes">
              <Select
                value={(config.availability as string) ?? 'unavailable'}
                onValueChange={(v) => updateConfig('availability', v)}
              >
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unavailable">Unresponsive</SelectItem>
                  <SelectItem value="available">Back online</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>
            <ConfigField label="After it stays that way for">
              <div className="flex items-center gap-1.5">
                {([['forMinutes', 'm'], ['forSeconds', 's']] as const).map(([key, suffix]) => (
                  <div key={key} className="flex flex-1 items-center gap-1">
                    <Input
                      type="number"
                      min={0}
                      value={(config[key] as number) ?? ''}
                      onChange={(e) => updateConfig(key, e.target.value ? parseInt(e.target.value, 10) : undefined)}
                      placeholder="0"
                      className="h-8 text-xs"
                    />
                    <span className="text-[10px] text-muted-foreground">{suffix}</span>
                  </div>
                ))}
              </div>
            </ConfigField>
            <p className="text-[10px] text-muted-foreground">
              Defaults to 5 minutes. HomeKit's reachability flag flaps, so a short delay stops a
              momentary blip raising a false alarm.
            </p>
          </>
        );
      }

      case 'schedule': {
        const mode = (config.scheduleMode as string) ?? 'time';
        return (
          <>
            <ConfigField label="Trigger type">
              <Select value={mode} onValueChange={(v) => updateConfig('scheduleMode', v)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="time">At a specific time</SelectItem>
                  <SelectItem value="interval">Repeating interval</SelectItem>
                  <SelectItem value="sun">Sunrise / Sunset</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>

            {mode === 'time' && (
              <>
                <ConfigField label="At">
                  <Input
                    type="time"
                    value={(config.at as string) ?? ''}
                    onChange={(e) => updateConfig('at', e.target.value)}
                    className="h-8 text-xs"
                  />
                </ConfigField>
                <ConfigField label="Days">
                  <WeekdayPicker
                    value={(config.weekdays as number[]) ?? []}
                    onChange={(v) => updateConfig('weekdays', v)}
                  />
                </ConfigField>
              </>
            )}

            {mode === 'interval' && (
              <>
                <ConfigField label="Every N hours">
                  <Input value={(config.hours as string) ?? ''} onChange={(e) => updateConfig('hours', e.target.value)} placeholder='e.g., /2 (every 2h) or *' className="h-8 text-xs" />
                </ConfigField>
                <ConfigField label="Every N minutes">
                  <Input value={(config.minutes as string) ?? ''} onChange={(e) => updateConfig('minutes', e.target.value)} placeholder='e.g., /15 (every 15m)' className="h-8 text-xs" />
                </ConfigField>
              </>
            )}

            {mode === 'sun' && (
              <>
                <ConfigField label="Event">
                  <Select value={(config.event as string) ?? 'sunset'} onValueChange={(v) => updateConfig('event', v)}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sunrise">Sunrise</SelectItem>
                      <SelectItem value="sunset">Sunset</SelectItem>
                    </SelectContent>
                  </Select>
                </ConfigField>
                <ConfigField label="Offset (minutes)">
                  <Input
                    type="number"
                    value={(config.offsetMinutes as number) ?? 0}
                    onChange={(e) => updateConfig('offsetMinutes', parseInt(e.target.value) || 0)}
                    className="h-8 text-xs"
                  />
                </ConfigField>
              </>
            )}
          </>
        );
      }

      case 'webhook': {
        // Auto-fill webhook ID on first render
        const webhookId = (config.webhookId as string) || '';
        return (
          <>
            <ConfigField label="Webhook ID">
              <Input value={webhookId} onChange={(e) => updateConfig('webhookId', e.target.value)} className="h-8 text-xs" />
            </ConfigField>
            {webhookId && (
              <div className="p-2 bg-muted rounded-md">
                <p className="text-[10px] text-muted-foreground mb-1">Webhook URL:</p>
                <code className="text-[10px] font-mono break-all">POST /webhook/{webhookId}</code>
              </div>
            )}
          </>
        );
      }

      case 'error':
        return (
          <>
            <ConfigField label="Watch automation">
              {/* Radix throws on an empty-string item value, so "All" needs one of its own. */}
              <Select
                value={(config.watchAutomationId as string) || 'all'}
                onValueChange={(v) => updateConfig('watchAutomationId', v === 'all' ? undefined : v)}
              >
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All automations</SelectItem>
                  {(availableAutomations ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ConfigField>
            <div className="p-2 bg-muted rounded-md mt-2">
              <p className="text-[10px] text-muted-foreground">Available in downstream nodes:</p>
              <code className="text-[10px] font-mono">trigger.event_data.automationName</code><br />
              <code className="text-[10px] font-mono">trigger.event_data.error</code>
            </div>
          </>
        );

      default:
        return <p className="text-xs text-muted-foreground">Configuration for {nodeType} trigger</p>;
    }
  }

  // ---- ACTIONS ----
  if (category === 'action') {
    switch (nodeType) {
      case 'set_device': {
        const setDeviceChars = (() => {
          const acc = accessories.find((a) => a.id === config.accessoryId);
          if (acc) return acc.services?.flatMap((s) => s.characteristics)?.filter((c) => c.isWritable) ?? [];
          const group = (serviceGroups ?? []).find((g) => g.id === config.serviceGroupId);
          if (group) {
            const groupAccs = accessories.filter((a) => group.accessoryIds.includes(a.id));
            const charSets = groupAccs.map((a) => new Set(a.services?.flatMap((s) => s.characteristics)?.filter((c) => c.isWritable)?.map((c) => c.characteristicType) ?? []));
            const commonTypes = charSets.length > 0 ? [...charSets[0]].filter((ct) => charSets.every((s) => s.has(ct))) : [];
            const allChars = groupAccs.flatMap((a) => a.services?.flatMap((s) => s.characteristics) ?? []);
            return commonTypes.map((ct) => allChars.find((c) => c.characteristicType === ct)).filter(Boolean) as typeof allChars;
          }
          return [];
        })();
        const setDeviceChar = setDeviceChars.find((c) => c.characteristicType === config.characteristicType);
        return (
          <>
            <ConfigField label="Accessory or group">
              <DeviceOrGroupPicker
                accessoryId={config.accessoryId as string | undefined}
                serviceGroupId={config.serviceGroupId as string | undefined}
                accessories={accessories}
                homes={homes}
                serviceGroups={serviceGroups ?? []}
                onSelectAccessory={(id, name) => {
                  if (updateConfigBatch) updateConfigBatch({ accessoryId: id, accessoryName: name, serviceGroupId: undefined, serviceGroupName: undefined, characteristicType: '', value: undefined });
                }}
                onSelectGroup={(id, name) => {
                  if (updateConfigBatch) updateConfigBatch({ serviceGroupId: id, serviceGroupName: name, accessoryId: undefined, accessoryName: undefined, characteristicType: '', value: undefined });
                }}
              />
            </ConfigField>
            {(config.accessoryId || config.serviceGroupId) && (
              <ConfigField label="Property">
                <CharacteristicPicker
                  value={config.characteristicType as string | undefined}
                  characteristics={setDeviceChars.map((c) => ({ type: c.characteristicType, meta: getCharMeta(c) }))}
                  onChange={(v) => {
                    // Seed the value from the device as the characteristic is
                    // picked, so the control never shows a position that isn't
                    // actually stored.
                    const chosen = setDeviceChars.find((c) => c.characteristicType === v);
                    const seeded = defaultValueForCharacteristic(chosen, v);
                    if (updateConfigBatch) updateConfigBatch({ characteristicType: v, value: seeded });
                    else updateConfig('characteristicType', v);
                  }}
                />
              </ConfigField>
            )}
            {config.characteristicType && (
              <ConfigField label="Value">
                {/* Keyed so the mode starts over for another node or characteristic. */}
                <ValueOrExpressionInput
                  key={`${nodeId}:${config.characteristicType as string}`}
                  char={setDeviceChar}
                  value={config.value}
                  onChange={(v) => updateConfig('value', v)}
                  characteristicType={config.characteristicType as string}
                  upstreamFields={nodeId && allNodes && allEdges ? getUpstreamFields(nodeId, allNodes, allEdges, accessories) : []}
                />
              </ConfigField>
            )}
          </>
        );
      }

      case 'run_scene': {
        return (
          <ConfigField label="Scene">
            {scenes.length > 0 ? (
              <ScenePicker
                value={config.sceneId as string | undefined}
                scenes={scenes}
                onChange={(id) => updateConfig('sceneId', id)}
              />
            ) : (
              <p className="text-xs text-muted-foreground">No scenes available. Create scenes in Apple Home first.</p>
            )}
          </ConfigField>
        );
      }

      case 'delay':
        return (
          <>
          <ConfigField label="Minutes">
            <Input type="number" min={0} value={(config.minutes as number) ?? 0} onChange={(e) => updateConfig('minutes', parseInt(e.target.value) || 0)} className="h-8 text-xs" placeholder="0" />
          </ConfigField>
          <details open={!!((config.hours as number) || (config.seconds as number))} className="border-t pt-2 mt-2">
            <summary className="text-[10px] font-medium text-muted-foreground cursor-pointer hover:text-foreground">
              Hours &amp; seconds {((config.hours as number) || (config.seconds as number)) ? `(${config.hours ? `${config.hours}h` : ''}${config.seconds ? ` ${config.seconds}s` : ''})` : ''}
            </summary>
            <div className="mt-2 flex gap-2">
              <div className="flex-1">
                <Label className="text-[10px] text-muted-foreground">Hours</Label>
                <Input type="number" min={0} value={(config.hours as number) ?? 0} onChange={(e) => updateConfig('hours', parseInt(e.target.value) || 0)} className="h-8 text-xs" />
              </div>
              <div className="flex-1">
                <Label className="text-[10px] text-muted-foreground">Seconds</Label>
                <Input type="number" min={0} value={(config.seconds as number) ?? 0} onChange={(e) => updateConfig('seconds', parseInt(e.target.value) || 0)} className="h-8 text-xs" />
              </div>
            </div>
          </details>
          </>
        );

      case 'notify':
        return (
          <>
            <ConfigField label="Title">
              <Input value={(config.title as string) ?? ''} onChange={(e) => updateConfig('title', e.target.value)} placeholder="Optional title" className="h-8 text-xs" />
            </ConfigField>
            <ConfigField label="Message">
              <Textarea value={(config.message as string) ?? ''} onChange={(e) => updateConfig('message', e.target.value)} placeholder="Notification message..." className="text-xs min-h-[60px]" />
            </ConfigField>
            <ConfigField label="Icon" hint="Shown on the notification, so you can tell at a glance which automation spoke.">
              <NotificationIconField
                value={config.icon as string | undefined}
                color={config.iconColor as string | undefined}
                onChange={(v) => updateConfig('icon', v)}
                onColorChange={(v) => updateConfig('iconColor', v)}
              />
            </ConfigField>
          </>
        );

      case 'agent':
        return (
          <>
            <ConfigField label="What should Agent do?" hint="Its answer is this node's output, so a Notify after it can send {{ nodes.<this node>.data.text }}.">
              <Textarea value={(config.prompt as string) ?? ''} onChange={(e) => updateConfig('prompt', e.target.value)} placeholder="Check whether anything was left on downstairs" className="text-xs min-h-[84px]" />
            </ConfigField>
            <ConfigField
              label="It may"
              hint="Runs in the background never unlock, open, disarm, delete or run scenes, and spend from the same daily allowance as your own messages."
            >
              <Select value={config.access === 'control' ? 'control' : 'read'} onValueChange={(v) => updateConfig('access', v)}>
                <SelectTrigger className="h-8 text-xs" aria-label="What Agent may do"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="read">May read</SelectItem>
                  <SelectItem value="control">May read and control</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>
          </>
        );

      case 'http_request':
        return (
          <>
            <ConfigField label="URL">
              <Input value={(config.url as string) ?? ''} onChange={(e) => updateConfig('url', e.target.value)} placeholder="https://..." className="h-8 text-xs" />
            </ConfigField>
            <ConfigField label="Method">
              <Select value={(config.method as string) ?? 'POST'} onValueChange={(v) => updateConfig('method', v)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="GET">GET</SelectItem>
                  <SelectItem value="POST">POST</SelectItem>
                  <SelectItem value="PUT">PUT</SelectItem>
                  <SelectItem value="DELETE">DELETE</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>
            {/* Body — shown for POST/PUT, collapsed by default */}
            {methodTakesBody(config.method as string | undefined) && (
              <details open={!!config.body} className="border-t pt-2 mt-3">
                <summary className="text-[10px] font-medium text-muted-foreground cursor-pointer hover:text-foreground">
                  Request body {config.body ? '(set)' : ''}
                </summary>
                <div className="mt-2">
                  <Textarea
                    value={(config.body as string) ?? ''}
                    onChange={(e) => updateConfig('body', e.target.value || undefined)}
                    placeholder='{"key": "value"}'
                    className="font-mono text-xs min-h-[80px] resize-y"
                    rows={4}
                  />
                  <p className="text-[11px] text-muted-foreground leading-snug mt-1">Supports {'{{ templates }}'}, including inside JSON values.</p>
                </div>
              </details>
            )}
            {/* Auth — collapsed by default */}
            <details open={!!(config.authMode && config.authMode !== 'none')} className="border-t pt-2 mt-3">
              <summary className="text-[10px] font-medium text-muted-foreground cursor-pointer hover:text-foreground">
                Authentication {config.authMode && config.authMode !== 'none' ? `(${config.authMode})` : ''}
              </summary>
              <div className="mt-2 space-y-2">
                <ConfigField label="Auth type">
                  <Select value={(config.authMode as string) ?? 'none'} onValueChange={(v) => updateConfig('authMode', v === 'none' ? undefined : v)}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="bearer">Bearer Token</SelectItem>
                      <SelectItem value="api_key">API Key (header)</SelectItem>
                      <SelectItem value="basic">Basic Auth</SelectItem>
                    </SelectContent>
                  </Select>
                </ConfigField>
                {config.authMode === 'bearer' && (
                  <ConfigField label="Token">
                    <Input type="password" value={(config.authToken as string) ?? ''} onChange={(e) => updateConfig('authToken', e.target.value)} placeholder="Bearer token..." className="h-8 text-xs" />
                  </ConfigField>
                )}
                {config.authMode === 'api_key' && (
                  <>
                    <ConfigField label="Header name">
                      <Input value={(config.authHeaderName as string) ?? DEFAULT_API_KEY_HEADER} onChange={(e) => updateConfig('authHeaderName', e.target.value)} className="h-8 text-xs" />
                    </ConfigField>
                    <ConfigField label="API Key">
                      <Input type="password" value={(config.authHeaderValue as string) ?? ''} onChange={(e) => updateConfig('authHeaderValue', e.target.value)} placeholder="Your API key..." className="h-8 text-xs" />
                    </ConfigField>
                  </>
                )}
                {config.authMode === 'basic' && (
                  <>
                    <ConfigField label="Username">
                      <Input value={(config.authUsername as string) ?? ''} onChange={(e) => updateConfig('authUsername', e.target.value)} className="h-8 text-xs" />
                    </ConfigField>
                    <ConfigField label="Password">
                      <Input type="password" value={(config.authPassword as string) ?? ''} onChange={(e) => updateConfig('authPassword', e.target.value)} className="h-8 text-xs" />
                    </ConfigField>
                  </>
                )}
              </div>
            </details>
          </>
        );

      case 'code':
        return (
          <>
            <ConfigField label="JavaScript Code">
              <Textarea
                value={(config.code as string) ?? ''}
                onChange={(e) => updateConfig('code', e.target.value)}
                placeholder={'// Access upstream data via input.nodes\n// Access trigger via input.trigger\n// Access variables via input.variables\n// Return a value to pass downstream\n\nreturn { result: input.trigger.to_value * 2 };'}
                className="font-mono text-xs min-h-[120px] resize-y"
                rows={8}
              />
            </ConfigField>
            <ConfigField label="Timeout (ms)">
              <Input
                type="number"
                value={(config.timeout as number) ?? 5000}
                onChange={(e) => updateConfig('timeout', parseInt(e.target.value) || 5000)}
                className="h-8 text-xs"
              />
            </ConfigField>
            {nodeId && allNodes && allEdges && (
              <div className="border-t pt-3 mt-3">
                <p className="text-[10px] text-muted-foreground mb-2">Available input data</p>
                <div className="flex flex-wrap gap-1">
                  {getUpstreamFields(nodeId, allNodes, allEdges, accessories).slice(0, 10).map((f, i) => (
                    <button key={i} type="button" className="text-[9px] px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 font-mono truncate max-w-full" title={f.expression}
                      onClick={() => {
                        const ref = `input.${f.expression.startsWith('nodes') ? f.expression : `trigger.${f.expression.replace('trigger.', '')}`}`;
                        updateConfig('code', ((config.code as string) ?? '') + ref);
                      }}>
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        );

      case 'virtual': {
        const helpers = availableHelpers ?? [];
        const selected = helpers.find(h => h.id === (config.accessoryId as string));
        const operations = selected ? VIRTUAL_OPERATIONS[selected.type] ?? [] : [];
        const operation = (config.operation as string) ?? '';

        return (
          <>
            <ConfigField
              label="Helper"
              hint={helpers.length === 0 ? 'Create a helper from the Helpers section on the dashboard first.' : undefined}
            >
              <select
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                value={(config.accessoryId as string) ?? ''}
                onChange={(e) => {
                  const next = helpers.find(h => h.id === e.target.value);
                  // Changing the target changes which operations exist, so an
                  // operation carried over from the previous helper could be one
                  // this type cannot perform — the engine would throw at run time.
                  const allowed = next ? VIRTUAL_OPERATIONS[next.type] ?? [] : [];
                  const keep = allowed.some(o => o.value === operation);
                  updateConfigBatch({
                    accessoryId: e.target.value,
                    operation: keep ? operation : allowed[0]?.value ?? '',
                    value: undefined,
                  });
                }}
              >
                <option value="">Choose a helper…</option>
                {helpers.map(h => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </ConfigField>

            {selected && (
              <ConfigField label="Do what">
                <select
                  className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                  value={operation}
                  onChange={(e) => updateConfigBatch({ operation: e.target.value, value: undefined })}
                >
                  {operations.map(o => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </ConfigField>
            )}

            {/* `set` is the only operation that carries a value, and what that
                value may be is decided by the helper's type — a mode takes one
                of its options, everything else takes free text or a template. */}
            {selected && operation === 'set' && (
              <ConfigField label="To" hint="Supports {{ templates }}">
                {selected.type === 'input_select' ? (
                  <select
                    className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                    value={(config.value as string) ?? ''}
                    onChange={(e) => updateConfig('value', e.target.value)}
                  >
                    <option value="">Choose…</option>
                    {selected.options.filter(Boolean).map(o => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <Input
                    className="h-8 text-xs"
                    value={(config.value as string) ?? ''}
                    placeholder={selected.type === 'input_number' ? '21' : 'Value'}
                    onChange={(e) => updateConfig('value', e.target.value)}
                  />
                )}
              </ConfigField>
            )}

            {selected?.type === 'timer' && operation === 'start' && (
              <ConfigField label="For" hint="Leave blank to use the timer's own duration">
                <div className="grid grid-cols-3 gap-2">
                  {(['hours', 'minutes', 'seconds'] as const).map(unit => (
                    <Input
                      key={unit}
                      type="number"
                      className="h-8 text-xs"
                      placeholder={unit}
                      value={(config.duration as Record<string, number> | undefined)?.[unit] ?? ''}
                      onChange={(e) => {
                        const current = (config.duration as Record<string, number> | undefined) ?? {};
                        const raw = e.target.value;
                        const next = { ...current };
                        if (raw === '') delete next[unit];
                        else next[unit] = Number(raw) || 0;
                        updateConfig('duration', Object.keys(next).length ? next : undefined);
                      }}
                    />
                  ))}
                </div>
              </ConfigField>
            )}
          </>
        );
      }

      default:
        return <p className="text-xs text-muted-foreground">Configuration for {nodeType} action</p>;
    }
  }

  // ---- CONDITION (for loaded automations with condition nodes) ----
  if (category === 'condition') {
    switch (nodeType) {
      case 'state': {
        const condChars = (() => {
          const acc = accessories.find((a) => a.id === config.accessoryId);
          if (acc) return acc.services?.flatMap((s) => s.characteristics)?.filter((c) => c.isWritable || c.isReadable) ?? [];
          return [];
        })();
        const condChar = condChars.find((c) => c.characteristicType === config.characteristicType);
        return (
          <>
            <ConfigField label="Accessory">
              <DevicePicker
                value={config.accessoryId as string | undefined}
                accessories={accessories}
                homes={homes}
                onChange={(id, name) => {
                  if (updateConfigBatch) updateConfigBatch({ accessoryId: id, accessoryName: name, characteristicType: '' });
                  else updateConfig('accessoryId', id);
                }}
              />
            </ConfigField>
            {config.accessoryId && (
              <ConfigField label="Property">
                <CharacteristicPicker
                  value={config.characteristicType as string | undefined}
                  characteristics={condChars.map((c) => ({ type: c.characteristicType, meta: getCharMeta(c) }))}
                  onChange={(v) => updateConfig('characteristicType', v)}
                />
              </ConfigField>
            )}
            {config.characteristicType && (
              <ConfigField label="Equals">
                <SmartValueInput char={condChar} value={config.value} onChange={(v) => updateConfig('value', v)} characteristicType={config.characteristicType as string} />
              </ConfigField>
            )}
          </>
        );
      }
      case 'time':
        return (
          <>
            <ConfigField label="After">
              <Input type="time" value={(config.after as string) ?? ''} onChange={(e) => updateConfig('after', e.target.value)} className="h-8 text-xs" />
            </ConfigField>
            <ConfigField label="Before">
              <Input type="time" value={(config.before as string) ?? ''} onChange={(e) => updateConfig('before', e.target.value)} className="h-8 text-xs" />
            </ConfigField>
            <ConfigField label="Days">
              <WeekdayPicker value={(config.weekdays as number[]) ?? []} onChange={(v) => updateConfig('weekdays', v)} />
            </ConfigField>
          </>
        );
      case 'template':
        return (
          <ConfigField label="Expression">
            <Textarea value={(config.expression as string) ?? ''} onChange={(e) => updateConfig('expression', e.target.value)} placeholder="states('ACC_ID', 'temp') > 25" className="text-xs font-mono min-h-[80px]" />
          </ConfigField>
        );
      default:
        return <p className="text-xs text-muted-foreground">Configuration for {nodeType} condition</p>;
    }
  }

  // ---- LOGIC ----
  if (category === 'logic') {
    switch (nodeType) {
      case 'if':
        return (
          <IfNodeConfig
            config={config}
            updateConfig={updateConfig}
            updateConfigBatch={updateConfigBatch}
            nodeId={nodeId}
            allNodes={allNodes}
            allEdges={allEdges}
            accessories={accessories}
            homes={homes}
          />
        );

      case 'wait':
        return (
          <>
            <ConfigField label="Timeout (seconds)">
              <Input type="number" value={(config.timeoutSeconds as number) ?? 30} onChange={(e) => updateConfig('timeoutSeconds', parseInt(e.target.value) || 30)} className="h-8 text-xs" />
            </ConfigField>
            <ConfigField label="Continue on timeout">
              <Switch checked={(config.continueOnTimeout as boolean) ?? true} onCheckedChange={(v) => updateConfig('continueOnTimeout', v)} />
            </ConfigField>
          </>
        );

      case 'sub_workflow':
        return (
          <>
            <ConfigField label="Automation">
              {(availableAutomations?.length ?? 0) > 0 ? (
                <Select
                  value={(config.automationId as string) ?? ''}
                  onValueChange={(v) => {
                    const auto = availableAutomations?.find((a) => a.id === v);
                    if (updateConfigBatch) {
                      updateConfigBatch({ automationId: v, automationName: auto?.name ?? v });
                    } else {
                      updateConfig('automationId', v);
                    }
                  }}
                >
                  <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select an automation..." /></SelectTrigger>
                  <SelectContent>
                    {availableAutomations?.map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs text-muted-foreground py-1">No other automations found. Create one first.</p>
              )}
            </ConfigField>
            <p className="text-[10px] text-muted-foreground">Runs another automation as a sub-flow. Its output becomes this node's data.</p>
          </>
        );

      case 'merge':
        return (
          <>
            <ConfigField label="Merge Mode">
              <Select value={(config.mergeMode as string) ?? 'append'} onValueChange={(v) => updateConfig('mergeMode', v)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="append">Append (combine into array)</SelectItem>
                  <SelectItem value="combine">Combine (merge objects)</SelectItem>
                  <SelectItem value="wait_all">Wait All (wait for all inputs)</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>
            {config.mergeMode === 'combine' && (
              <ConfigField label="Combine Key">
                <Input
                  value={(config.combineKey as string) ?? ''}
                  onChange={(e) => updateConfig('combineKey', e.target.value)}
                  placeholder="e.g., id"
                  className="h-8 text-xs"
                />
              </ConfigField>
            )}
            <p className="text-[10px] text-muted-foreground mt-2">Connect two branches to the input handles (A and B) at the top of this node.</p>
          </>
        );

      case 'repeat':
        return (
          <>
            <ConfigField label="Mode">
              <Select value={(config.mode as string) ?? 'count'} onValueChange={(v) => updateConfig('mode', v)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="count">A fixed number of times</SelectItem>
                  <SelectItem value="for_each">Once per item in a list</SelectItem>
                  <SelectItem value="while">While a condition holds</SelectItem>
                  <SelectItem value="until">Until a condition holds</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>
            {((config.mode as string) ?? 'count') === 'count' && (
              <ConfigField label="Repetitions">
                <Input
                  type="number"
                  min={1}
                  value={(config.count as number) ?? 1}
                  onChange={(e) => updateConfig('count', Number(e.target.value))}
                  className="h-8 text-xs"
                />
              </ConfigField>
            )}
            <p className="text-[10px] text-muted-foreground mt-2">
              Connect the steps to repeat below this node. Inside the loop, <code>{'{{ repeat.index }}'}</code> and{' '}
              <code>{'{{ repeat.item }}'}</code> are available. Capped at 1000 iterations.
            </p>
          </>
        );

      case 'variables':
        return (
          <>
            <ConfigField label="Variables (JSON)">
              <Textarea
                value={
                  typeof config.variables === 'string'
                    ? (config.variables as string)
                    : JSON.stringify(config.variables ?? {}, null, 2)
                }
                onChange={(e) => {
                  try {
                    updateConfig('variables', JSON.parse(e.target.value));
                  } catch {
                    // Keep the raw text while it's mid-edit and not yet valid.
                    updateConfig('variables', e.target.value);
                  }
                }}
                placeholder={'{\n  "level": 80\n}'}
                className="text-xs font-mono min-h-[90px]"
              />
            </ConfigField>
            <p className="text-[10px] text-muted-foreground">
              Later steps read these with <code>{'{{ variables.name }}'}</code>. Values may themselves be templates.
            </p>
          </>
        );

      case 'stop':
        return (
          <>
            <ConfigField label="Reason (optional)">
              <Input
                value={(config.reason as string) ?? ''}
                onChange={(e) => updateConfig('reason', e.target.value)}
                placeholder="e.g., Nobody home"
                className="h-8 text-xs"
              />
            </ConfigField>
            <p className="text-[10px] text-muted-foreground">Ends the run here. The reason appears in the execution history.</p>
          </>
        );

      case 'choose':
        return (
          <p className="text-[10px] text-muted-foreground">
            Picks the first branch whose condition passes. Connect one IF node per branch below this node;
            anything connected to the last output runs when nothing matches.
          </p>
        );

      case 'parallel':
        return (
          <p className="text-[10px] text-muted-foreground">
            Runs every connected branch at the same time and waits for all of them to finish.
          </p>
        );

      default:
        return <p className="text-xs text-muted-foreground">Configuration for {nodeType}</p>;
    }
  }

  return <p className="text-xs text-muted-foreground">No configuration needed</p>;
}

// ============================================================
// IF node config — shows upstream data + expression editor
// ============================================================

/** The characteristic object behind a condition row, for metadata + live value. */
function findCharacteristic(accessories: HomeKitAccessory[], accessoryId?: string, characteristicType?: string) {
  if (!accessoryId || !characteristicType) return undefined;
  return accessories
    .find((a) => a.id === accessoryId)
    ?.services?.flatMap((s) => s.characteristics)
    ?.find((c) => c.characteristicType === characteristicType);
}

/**
 * "Currently On · use" — the device's live value beside the condition being
 * written about it, one tap to adopt. The whole point of the structured IF
 * form: nobody should have to guess what a sensor reads right now.
 */
function CurrentValueChip({ accessories, accessoryId, characteristicType, onUse }: {
  accessories: HomeKitAccessory[];
  accessoryId?: string;
  characteristicType?: string;
  onUse?: (value: unknown) => void;
}) {
  const char = findCharacteristic(accessories, accessoryId, characteristicType);
  if (!char || char.value === undefined || char.value === null) return null;
  const label = characteristicValueLabel(characteristicType, char.value) || String(char.value);

  return (
    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground" data-testid="current-value-chip">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
      <span>Currently <span className="font-medium text-foreground">{label}</span></span>
      {onUse && (
        <button
          type="button"
          className="text-primary hover:underline"
          onClick={() => onUse(defaultValueForCharacteristic(char, characteristicType ?? ''))}
          data-testid="use-current-value"
        >
          use
        </button>
      )}
    </div>
  );
}

const IF_OPERATORS: { value: IfRowOperator; label: string }[] = [
  { value: 'eq', label: 'is' },
  { value: 'neq', label: 'is not' },
  { value: 'above', label: 'is above' },
  { value: 'below', label: 'is below' },
];

function IfConditionRowEditor({ row, accessories, homes, onChange, onRemove }: {
  row: IfConditionRow;
  accessories: HomeKitAccessory[];
  homes: HomeKitHome[];
  onChange: (patch: Partial<IfConditionRow>) => void;
  onRemove: () => void;
}) {
  const acc = accessories.find((a) => a.id === row.accessoryId);
  const chars = acc?.services?.flatMap((s) => s.characteristics)?.filter((c) => c.isReadable || c.isWritable) ?? [];
  const selectedChar = chars.find((c) => c.characteristicType === row.characteristicType);
  const numericOp = row.operator === 'above' || row.operator === 'below';

  return (
    <div className="rounded-lg border p-2 space-y-2" data-testid="if-condition-row">
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0">
          <DevicePicker
            value={row.accessoryId || undefined}
            accessories={accessories}
            homes={homes}
            onChange={(id, name) => {
              // New device: characteristic and value no longer apply.
              onChange({ accessoryId: id, accessoryName: name, characteristicType: '', value: undefined, threshold: undefined });
            }}
          />
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive" onClick={onRemove} data-testid="remove-condition-row">
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {row.accessoryId && (
        <CharacteristicPicker
          value={row.characteristicType || undefined}
          characteristics={chars.map((c) => ({ type: c.characteristicType, meta: getCharMeta(c) }))}
          onChange={(v) => {
            const char = chars.find((c) => c.characteristicType === v);
            // Pre-fill with the device's current value — the most likely
            // thing the condition is about, and a true statement today.
            onChange({ characteristicType: v, value: defaultValueForCharacteristic(char, v), threshold: undefined });
          }}
        />
      )}

      {row.accessoryId && row.characteristicType && (
        <>
          <div className="flex items-center gap-1.5">
            <Select value={row.operator} onValueChange={(v) => onChange({ operator: v as IfRowOperator })}>
              <SelectTrigger className="h-8 text-xs w-[104px] shrink-0"><SelectValue /></SelectTrigger>
              <SelectContent>
                {IF_OPERATORS.map((op) => (
                  <SelectItem key={op.value} value={op.value}>{op.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex-1 min-w-0">
              {numericOp ? (
                <Input
                  type="number"
                  value={row.threshold ?? ''}
                  placeholder="Value"
                  onChange={(e) => onChange({ threshold: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                  className="h-8 text-xs"
                />
              ) : (
                <SmartValueInput
                  char={selectedChar}
                  value={row.value}
                  onChange={(v) => onChange({ value: v })}
                  characteristicType={row.characteristicType}
                />
              )}
            </div>
          </div>
          <CurrentValueChip
            accessories={accessories}
            accessoryId={row.accessoryId}
            characteristicType={row.characteristicType}
            onUse={numericOp
              ? (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v)); if (Number.isFinite(n)) onChange({ threshold: n }); }
              : (v) => onChange({ value: v })}
          />
        </>
      )}
    </div>
  );
}

const IF_MODES = [
  { id: 'simple', label: 'Conditions' },
  { id: 'expression', label: 'Expression' },
] as const;

function IfNodeConfig({
  config,
  updateConfig,
  updateConfigBatch,
  nodeId,
  allNodes,
  allEdges,
  accessories,
  homes,
}: {
  config: Record<string, unknown>;
  updateConfig: (key: string, value: unknown) => void;
  updateConfigBatch?: (updates: Record<string, unknown>) => void;
  nodeId?: string;
  allNodes?: Node<FlowNodeData>[];
  allEdges?: Edge[];
  accessories: HomeKitAccessory[];
  homes?: HomeKitHome[];
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const ifConfig = config as IfConditionConfig;
  const mode = ifConfig.conditionMode ?? (ifConfig.expression ? 'expression' : 'simple');
  const rows = ifConfig.conditions ?? [];
  const logic = ifConfig.conditionLogic === 'or' ? 'or' : 'and';

  const setBatch = (updates: Record<string, unknown>) => {
    if (updateConfigBatch) updateConfigBatch(updates);
    else Object.entries(updates).forEach(([k, v]) => updateConfig(k, v));
  };
  const setRows = (next: IfConditionRow[]) => setBatch({ conditionMode: 'simple', conditions: next });

  // Get upstream device references
  const upstreamFields = useMemo(() => {
    if (!nodeId || !allNodes || !allEdges) return [];
    return getUpstreamFields(nodeId, allNodes, allEdges, accessories);
  }, [nodeId, allNodes, allEdges, accessories]);

  const insertExpression = (expr: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      // No cursor — append to end
      const current = (config.expression as string) ?? '';
      updateConfig('expression', current ? `${current} ${expr}` : expr);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const current = (config.expression as string) ?? '';
    const newVal = current.slice(0, start) + expr + current.slice(end);
    updateConfig('expression', newVal);
    // Restore cursor after the inserted text
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + expr.length, start + expr.length);
    }, 0);
  };

  const deviceFields = upstreamFields.filter((f) => f.nodeLabel !== 'Trigger data' && f.nodeLabel !== 'Time');
  const builtinFields = upstreamFields.filter((f) => f.nodeLabel === 'Trigger data' || f.nodeLabel === 'Time');

  const modeSwitch = (
    <ModeSwitch
      options={IF_MODES}
      // A custom condition has no tab of its own; it sits under Conditions.
      value={mode === 'custom' ? 'simple' : mode}
      onChange={(id) => setBatch({ conditionMode: id })}
      testIdPrefix="if-mode"
    />
  );

  // Custom: a condition this form can't express (written by hand or via MCP).
  // Never mangle it silently — keep it verbatim unless the user opts out.
  if (mode === 'custom') {
    return (
      <>
        {modeSwitch}
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 space-y-2">
          <p className="text-[11px]">
            This IF uses a condition written outside the editor. It is kept exactly as saved.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => setBatch({ conditionMode: 'simple', conditionJson: undefined, conditions: [] })}
          >
            Replace with simple conditions
          </Button>
        </div>
      </>
    );
  }

  if (mode === 'simple') {
    return (
      <>
        {modeSwitch}

        {rows.map((row, i) => (
          <IfConditionRowEditor
            key={i}
            row={row}
            accessories={accessories}
            homes={homes ?? []}
            onChange={(patch) => setRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))}
            onRemove={() => setRows(rows.filter((_, idx) => idx !== i))}
          />
        ))}

        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs w-full"
          onClick={() => setRows([...rows, { accessoryId: '', characteristicType: '', operator: 'eq' }])}
          data-testid="add-condition-row"
        >
          + Add condition
        </Button>

        {rows.filter(isCompleteRow).length > 1 && (
          <ConfigField label="Pass when">
            <Select value={logic} onValueChange={(v) => setBatch({ conditionLogic: v })}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="and">All conditions match</SelectItem>
                <SelectItem value="or">Any condition matches</SelectItem>
              </SelectContent>
            </Select>
          </ConfigField>
        )}

        <p className="text-[10px] text-muted-foreground">
          <span className="text-emerald-600 font-medium">True</span> and <span className="text-red-400 font-medium">False</span> outputs go to different branches.
        </p>
      </>
    );
  }

  return (
    <>
      {modeSwitch}

      {/* Upstream data — devices from connected nodes */}
      {deviceFields.length > 0 && (
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Input data <span className="text-muted-foreground font-normal">(click to insert)</span></Label>
          <div className="space-y-0.5">
            {deviceFields.map((field, i) => {
              const liveChar = findCharacteristic(accessories, field.accessoryId, field.characteristicType);
              const liveLabel = liveChar?.value !== undefined && liveChar?.value !== null
                ? characteristicValueLabel(field.characteristicType, liveChar.value) || String(liveChar.value)
                : null;
              return (
                <button
                  key={i}
                  type="button"
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md bg-muted/50 hover:bg-muted text-left transition-colors group"
                  onClick={() => insertExpression(field.expression)}
                  title={field.expression}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium truncate">{field.label}</div>
                    <div className="text-[9px] font-mono text-muted-foreground truncate">{field.expression}</div>
                  </div>
                  {liveLabel && (
                    <span className="text-[9px] text-emerald-600 shrink-0" title="Current value">{liveLabel}</span>
                  )}
                  <Copy className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Expression editor */}
      <ConfigField label="Condition expression">
        <Textarea
          ref={textareaRef}
          value={(config.expression as string) ?? ''}
          onChange={(e) => updateConfig('expression', e.target.value)}
          placeholder={deviceFields.length > 0 ? 'Click a field above or type an expression...' : "states('ACC_ID', 'power_state') == 1"}
          className="text-xs font-mono min-h-[80px] bg-muted/30"
        />
      </ConfigField>

      <p className="text-[10px] text-muted-foreground">
        Evaluates to true or false. <span className="text-emerald-600 font-medium">True</span> and <span className="text-red-400 font-medium">False</span> outputs go to different branches.
      </p>

      {/* Quick-insert: trigger data + time */}
      <div className="space-y-1.5">
        <Label className="text-[10px] text-muted-foreground">Quick insert</Label>
        <div className="flex flex-wrap gap-1">
          {builtinFields.map((field, i) => (
            <button
              key={i}
              type="button"
              className="px-2 py-0.5 rounded-full bg-muted text-[10px] font-mono hover:bg-muted-foreground/20 transition-colors"
              onClick={() => insertExpression(field.expression)}
              title={field.expression}
            >
              {field.label}
            </button>
          ))}
          {/* Common operators */}
          {['==', '!=', '>', '<', '>=', '<=', '&&', '||'].map((op) => (
            <button
              key={op}
              type="button"
              className="px-2 py-0.5 rounded-full bg-muted text-[10px] font-mono hover:bg-muted-foreground/20 transition-colors"
              onClick={() => insertExpression(` ${op} `)}
            >
              {op}
            </button>
          ))}
        </div>
      </div>

      {/* Function reference */}
      <details className="text-[10px] text-muted-foreground">
        <summary className="cursor-pointer font-medium hover:text-foreground">All functions</summary>
        <div className="mt-1.5 space-y-1 font-mono bg-muted/30 rounded-md p-2">
          <p className="cursor-pointer hover:text-foreground" onClick={() => insertExpression("states('', '')")}>states(accId, charType)</p>
          <p className="cursor-pointer hover:text-foreground" onClick={() => insertExpression("is_state('', '', 1)")}>is_state(accId, charType, val)</p>
          <p className="cursor-pointer hover:text-foreground" onClick={() => insertExpression("last_changed('', '')")}>last_changed(accId, charType)</p>
          <p className="cursor-pointer hover:text-foreground" onClick={() => insertExpression('now().hour')}>now().hour / .minute / .weekday</p>
          <p className="cursor-pointer hover:text-foreground" onClick={() => insertExpression('min()')}>min(), max(), abs(), round()</p>
        </div>
      </details>
    </>
  );
}

// ============================================================
// Shared form components
// ============================================================

function getCharMeta(c: { characteristicType?: string; validValues?: number[]; minValue?: number | null; maxValue?: number | null }): string {
  if (c.validValues && c.validValues.length === 2 && c.validValues.includes(0) && c.validValues.includes(1)) return 'on/off';
  if (c.characteristicType && BOOLEAN_CHARACTERISTICS.has(c.characteristicType)) return 'on/off';
  if (c.minValue != null && c.maxValue != null) return `${c.minValue}–${c.maxValue}`;
  if (c.validValues && c.validValues.length > 0) return `${c.validValues.length} values`;
  return '';
}

// Known boolean characteristic types (on/off) — used when HomeKit doesn't provide validValues metadata
const BOOLEAN_CHARACTERISTICS = new Set(['power_state', 'on', 'obstruction_detected', 'status_active', 'in_use', 'mute', 'night_vision', 'motion_detected', 'contact_sensor_state', 'occupancy_detected', 'leak_detected', 'smoke_detected', 'carbon_monoxide_detected', 'status_fault', 'status_tampered', 'status_low_battery']);

/** Smart value input — adapts to characteristic type (boolean toggle, slider, enum select, or text) */
/**
 * The value to start from when a characteristic is chosen: what the device is
 * set to right now.
 *
 * Every control here has a resting position — a switch reads Off, a slider sits
 * at its minimum — so leaving the value unset looked exactly like a deliberate
 * choice, and saved with no value at all. Rather than flagging that after the
 * fact, there is simply always a real value: the device's own, which is both a
 * true statement and the most likely thing the user wants to nudge.
 *
 * Falls back only when the characteristic can't be read (unreachable device, a
 * group whose members disagree).
 */
export function defaultValueForCharacteristic(
  char: { value?: unknown; validValues?: number[]; minValue?: number | null } | undefined,
  characteristicType: string,
): unknown {
  const current = char?.value;
  if (current !== undefined && current !== null && current !== '') {
    // Booleans come off the bridge as true/false but are stored as 1/0.
    if (typeof current === 'boolean') return current ? 1 : 0;
    return current;
  }

  if (char?.validValues?.length) return char.validValues[0];
  if (char?.minValue != null) return char.minValue;
  if (BOOLEAN_CHARACTERISTICS.has(characteristicType)) return 1;
  return undefined;
}

function SmartValueInput({ char, value, onChange, characteristicType }: {
  char: { validValues?: number[]; minValue?: number | null; maxValue?: number | null; stepValue?: number } | undefined;
  value: unknown;
  onChange: (v: unknown) => void;
  characteristicType?: string;
}) {
  const unset = value === undefined || value === null || value === '';

  // Boolean (on/off) — from validValues metadata or known boolean characteristic names
  const isBooleanFromMeta = char?.validValues && char.validValues.length === 2 && char.validValues.includes(0) && char.validValues.includes(1);
  const isBooleanFromName = characteristicType && BOOLEAN_CHARACTERISTICS.has(characteristicType);
  if (isBooleanFromMeta || (!char?.validValues && !char?.minValue && isBooleanFromName)) {
    // Deliberately not a Switch. A switch has no "not set" position, so an
    // action nobody had configured rendered identically to one deliberately set
    // to Off — and saved with no value at all, failing at run time. Two buttons
    // show "neither chosen", and reach Off in one click rather than two.
    const isOn = value === true || value === 1 || value === '1';
    const choice = 'flex-1 px-3 py-1 text-xs rounded transition-colors';
    return (
      <div className="space-y-1">
        <div className="flex gap-0.5 rounded-md border p-0.5 max-w-[160px]">
          <button
            type="button"
            aria-pressed={!unset && !isOn}
            onClick={() => onChange(0)}
            className={cn(choice, !unset && !isOn ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
          >
            Off
          </button>
          <button
            type="button"
            aria-pressed={!unset && isOn}
            onClick={() => onChange(1)}
            className={cn(choice, !unset && isOn ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
          >
            On
          </button>
        </div>
      </div>
    );
  }
  // Numeric range (slider)
  if (char?.minValue != null && char?.maxValue != null) {
    // A slider always has a thumb somewhere, so an unset value used to sit at
    // the minimum and read as a deliberate choice. Show the readout empty.
    const parsed = typeof value === 'number' ? value : Number(value);
    const numVal = Number.isFinite(parsed) ? parsed : char.minValue;
    return (
      <div className="space-y-1">
        <Slider
          value={[numVal]}
          min={char.minValue}
          max={char.maxValue}
          step={char.stepValue ?? 1}
          onValueChange={([v]) => onChange(v)}
          className={cn('my-2', unset && 'opacity-40')}
        />
        <Input
          type="number"
          value={unset ? '' : numVal}
          placeholder="Not set"
          min={char.minValue}
          max={char.maxValue}
          step={char.stepValue ?? 1}
          onChange={(e) => onChange(e.target.value === '' ? undefined : parseFloat(e.target.value))}
          className="h-8 text-xs"
        />
      </div>
    );
  }
  // Enum (dropdown)
  if (char?.validValues && char.validValues.length > 2) {
    return (
      <Select value={String(value ?? '')} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
        <SelectContent>
          {char.validValues.map((v) => (
            <SelectItem key={v} value={String(v)}>{v}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  // Default: text input with template support
  return (
    <Input value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)} placeholder="Value or {{ expression }}" className="h-8 text-xs" />
  );
}

/** Segmented switch for a field that can be written two ways. */
function ModeSwitch<T extends string>({ options, value, onChange, testIdPrefix }: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  testIdPrefix: string;
}) {
  return (
    <div className="flex items-center bg-muted rounded-lg p-0.5 w-fit">
      {options.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-pressed={value === m.id}
          className={cn(
            'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors',
            value === m.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground',
          )}
          onClick={() => onChange(m.id)}
          data-testid={`${testIdPrefix}-${m.id}`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

const VALUE_MODES = [
  { id: 'fixed', label: 'Fixed' },
  { id: 'expression', label: 'Expression' },
] as const;

/**
 * A Set Device value: the fixed control, or an expression resolved when the
 * action runs — a brightness worked out by a Code node, a colour from an HTTP
 * response.
 *
 * The stored value decides which is shown (a template is an expression), so a
 * saved automation reopens the way it was written. The local flag only holds
 * expression mode open while the field is empty or half-typed.
 */
function ValueOrExpressionInput({ char, value, onChange, characteristicType, upstreamFields }: {
  char: { value?: unknown; validValues?: number[]; minValue?: number | null; maxValue?: number | null; stepValue?: number } | undefined;
  value: unknown;
  onChange: (v: unknown) => void;
  characteristicType: string;
  upstreamFields: UpstreamField[];
}) {
  const [expressionChosen, setExpressionChosen] = useState(() => isTemplate(value));
  const mode = expressionChosen || isTemplate(value) ? 'expression' : 'fixed';

  const switchMode = (next: typeof mode) => {
    if (next === mode) return;
    setExpressionChosen(next === 'expression');
    // Nothing carries across: a slider position is not an expression. Back on
    // the fixed control, start from the device's own value, as picking the
    // characteristic does, rather than a control that looks set but isn't.
    onChange(next === 'expression' ? undefined : defaultValueForCharacteristic(char, characteristicType));
  };

  return (
    <div className="space-y-2">
      <ModeSwitch options={VALUE_MODES} value={mode} onChange={switchMode} testIdPrefix="value-mode" />
      {mode === 'fixed' ? (
        <SmartValueInput char={char} value={value} onChange={onChange} characteristicType={characteristicType} />
      ) : (
        <>
          <Input
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(e) => onChange(e.target.value || undefined)}
            placeholder="{{ nodes['…'].data.brightness }}"
            className="h-8 text-xs font-mono"
            data-testid="value-expression"
          />
          {upstreamFields.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground">Input data <span className="font-normal">(click to use)</span></p>
              <div className="flex flex-wrap gap-1">
                {upstreamFields.map((f, i) => (
                  <button
                    key={i}
                    type="button"
                    className="px-2 py-0.5 rounded-full bg-muted text-[10px] font-mono hover:bg-muted-foreground/20 transition-colors truncate max-w-full"
                    // The whole value, not an insertion: a lone {{ … }} keeps
                    // its type, so a number arrives at the device as a number.
                    onClick={() => onChange(`{{ ${f.expression} }}`)}
                    title={f.expression}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ConfigField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p>}
    </div>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="flex gap-1">
      {DAYS.map((day, idx) => (
        <button
          key={day}
          type="button"
          className={cn(
            'w-8 h-7 rounded-md text-[10px] font-medium transition-colors',
            value.includes(idx)
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-muted-foreground hover:bg-muted/80',
          )}
          onClick={() => {
            const next = value.includes(idx)
              ? value.filter((d) => d !== idx)
              : [...value, idx].sort();
            onChange(next);
          }}
        >
          {day}
        </button>
      ))}
    </div>
  );
}

// ============================================================
// Summary builders (simplified types)
// ============================================================

function buildSummary(
  nodeType: string,
  category: string,
  config: Record<string, unknown>,
  accessories?: HomeKitAccessory[],
  serviceGroups?: HomeKitServiceGroup[],
): string {
  const getDeviceName = () => {
    if (config.accessoryName) return config.accessoryName as string;
    if (config.accessoryId && accessories) {
      const acc = accessories.find((a) => a.id === config.accessoryId);
      if (acc) return acc.name;
    }
    return config.accessoryId ? String(config.accessoryId).slice(0, 12) + '…' : '';
  };

  // Shared with the load-time builder in automationToGraph — see entity-labels.
  const names = { accessories, serviceGroups };
  const getGroupName = () => resolveEntityName(names, {
    serviceGroupId: config.serviceGroupId as string | undefined,
    fallbackName: config.serviceGroupName as string | undefined,
  });

  if (category === 'trigger') {
    switch (nodeType) {
      case 'device_changed': {
        const entityName = config.serviceGroupId
          ? getGroupName()
          : config.accessoryId ? getDeviceName() : '';
        if (!entityName) break;
        const char = config.characteristicType
          ? ` / ${characteristicLabel(config.characteristicType as string)}`
          : '';
        const filterMode = (config.filterMode as string) ?? 'any';
        let filter = '';
        if (filterMode === 'value' && config.to !== undefined) filter = ` → ${characteristicValueLabel(config.characteristicType as string, config.to)}`;
        else if (filterMode === 'above' && config.above !== undefined) filter = ` > ${config.above}`;
        else if (filterMode === 'below' && config.below !== undefined) filter = ` < ${config.below}`;
        else if (filterMode === 'range' && config.above !== undefined && config.below !== undefined) filter = ` ${config.above}–${config.below}`;
        return `${entityName}${char}${filter}`;
      }
      case 'schedule': {
        const mode = (config.scheduleMode as string) ?? 'time';
        if (mode === 'time' && config.at) return `At ${config.at}`;
        if (mode === 'interval') {
          const parts: string[] = [];
          if (config.hours) parts.push(`${config.hours}h`);
          if (config.minutes) parts.push(`${config.minutes}m`);
          return parts.length ? `Every ${parts.join(' ')}` : 'Interval';
        }
        if (mode === 'sun') return `${config.event ?? 'sunset'}${config.offsetMinutes ? ` ±${config.offsetMinutes}m` : ''}`;
        break;
      }
      case 'webhook':
        if (config.webhookId) return `ID: ${(config.webhookId as string).slice(0, 12)}`;
        break;
      case 'device_offline':
        if (config.accessoryId) {
          const state = (config.availability as string) === 'available' ? 'back online' : 'unresponsive';
          return `${getDeviceName()} ${state}`;
        }
        break;
    }
  }

  if (category === 'action') {
    switch (nodeType) {
      case 'set_device': {
        const target = config.serviceGroupId
          ? getGroupName()
          : config.accessoryId ? getDeviceName() : '';
        if (target) return `Set ${target} to ${characteristicValueLabel(config.characteristicType as string, config.value) || '?'}`;
        break;
      }
      case 'run_scene':
        if (config.sceneId) return `Scene ${(config.sceneId as string).slice(0, 12)}…`;
        break;
      case 'delay': {
        const parts: string[] = [];
        if (config.hours) parts.push(`${config.hours}h`);
        if (config.minutes) parts.push(`${config.minutes}m`);
        if (config.seconds) parts.push(`${config.seconds}s`);
        return parts.length ? `Wait ${parts.join(' ')}` : '';
      }
      case 'notify':
        if (config.message) return `${(config.message as string).slice(0, 30)}`;
        break;
      case 'agent':
        if (config.prompt) return `${(config.prompt as string).slice(0, 30)}`;
        break;
      case 'http_request':
        if (config.url) return `${config.method ?? 'POST'} ${(config.url as string).slice(0, 25)}`;
        break;
      case 'code':
        if (config.code) return `${(config.code as string).split('\n').length} lines`;
        break;
    }
  }

  if (category === 'logic') {
    switch (nodeType) {
      case 'if': {
        const summary = summarizeIfConfig(config as IfConditionConfig, names);
        if (summary) return summary;
        break;
      }
      case 'wait':
        return `Timeout: ${config.timeoutSeconds ?? 30}s`;
      case 'merge':
        return (config.mergeMode as string) ?? 'append';
      case 'sub_workflow':
        if (config.automationId) return `ID: ${(config.automationId as string).slice(0, 8)}...`;
        break;
      case 'repeat': {
        const mode = (config.mode as string) ?? 'count';
        return mode === 'count' ? `${config.count ?? 1}x` : mode.replace(/_/g, ' ');
      }
      case 'variables': {
        const vars = config.variables;
        if (vars && typeof vars === 'object') {
          const keys = Object.keys(vars as Record<string, unknown>);
          if (keys.length) return keys.join(', ');
        }
        break;
      }
      case 'stop':
        return (config.reason as string) || 'Stop';
    }
  }

  // Condition nodes (loaded from existing automations)
  if (category === 'condition') {
    switch (nodeType) {
      case 'state':
        if (config.accessoryId) return `${getDeviceName()} == ${config.value ?? '?'}`;
        break;
      case 'time': {
        const parts: string[] = [];
        if (config.after) parts.push(`after ${config.after}`);
        if (config.before) parts.push(`before ${config.before}`);
        return parts.join(', ') || 'Time window';
      }
      case 'template':
        if (config.expression) return `${(config.expression as string).slice(0, 30)}`;
        break;
    }
  }

  return '';
}

