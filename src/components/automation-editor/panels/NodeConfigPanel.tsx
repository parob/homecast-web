// Automation Editor - Node Config Panel (right tray)
// Opens on double-click, has Done/Cancel/Delete buttons

import { useCallback, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { VIRTUAL_OPERATIONS } from '@/automation/virtual-accessories/catalogue';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { Trash2, Copy, X, ChevronDown, ArrowUp, ArrowDown } from 'lucide-react';
import { toast } from 'sonner';
import { STEP_TITLES } from '../step-titles';
import { stepText } from '../step-text';
import { useStepNames } from '../step-names-context';
import { eventChoices } from '@/components/automations/summary';
import { resolveEntityName, characteristicLabel, characteristicValueLabel } from '../entity-labels';
import { cn } from '@/lib/utils';
import { getNodeIcon } from '../icons';
import { EditorHomeContext } from '../editor-home';
import { getAutomationEngine } from '@/automation';
import { CATEGORY_STYLES, NODE_OUTPUT_SCHEMAS, isNodeConfigured, type FlowNodeData } from '../constants';
import { isTemplate } from '@/automation/expression/template';
import { NodeInfoPopover } from './NodeInfoPopover';
import { InfoButton } from '@/components/settings/kit';
import { NotificationIconField } from './NotificationIconField';
import { DevicePicker, DeviceOrGroupPicker, CharacteristicPicker, ScenePicker } from './EntityPicker';
import type { HomeKitAccessory, HomeKitHome, HomeKitScene, HomeKitServiceGroup } from '@/lib/graphql/types';
import {
  summarizeIfConfig, isCompleteRow,
  type IfConditionConfig, type IfConditionRow, type IfRowOperator,
} from '../serialization/if-condition';
import { methodTakesBody, DEFAULT_API_KEY_HEADER } from '../serialization/http-request';
import type { EarlierValue } from '../outline/earlier-values';
import { TemplateField, EarlierValuePicker, type TemplateFieldHandle } from './TemplateField';
import { isWebhookId, newWebhookId, webhookUrl } from '@/lib/automation-webhook';
import type { OutlinePath } from '../outline/model';
import { pathLabel, type LabelContext } from '../outline/labels';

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

/**
 * What a step can use from earlier in the run, in the shape the value pickers
 * take. Built from the outline (outline/earlier-values.ts): the trigger, and
 * the steps that ran before this one, named by what they say.
 */
function upstreamFrom(values: EarlierValue[]): UpstreamField[] {
  return [
    ...values.map((v) => ({
      label: `${v.group.replace(/^[^·]+· /, '')} → ${v.label}`,
      expression: v.expression,
      nodeLabel: v.expression.startsWith('trigger.') ? 'Trigger data' : v.group,
      accessoryId: v.accessoryId,
      characteristicType: v.characteristicType,
    })),
    { label: 'Current hour', expression: 'now().hour', nodeLabel: 'Time' },
  ];
}

// ============================================================
// Main component
// ============================================================

/** What a block's settings need to manage its paths. */
export interface BlockPathControls {
  paths: OutlinePath[];
  labels: LabelContext;
  onAddPath: (kind: 'choice' | 'branch' | 'default' | 'timeout') => void;
  onRemovePath: (pathId: string) => void;
  onMovePath: (pathId: string, by: -1 | 1) => void;
  onUpdatePath: (pathId: string, updates: Partial<Pick<OutlinePath, 'condition'>>) => void;
}

interface NodeConfigPanelProps {
  /** The step: its saved id and what its settings edit. */
  node: { id: string; data: FlowNodeData };
  onUpdateData: (updates: Partial<FlowNodeData>) => void;
  /** Remove the step. A block's own steps stay where it was. */
  onDelete: () => void;
  /** How many steps a block holds; with any, it can also go with all of them. */
  stepsInside?: number;
  onDeleteWithContents?: () => void;
  onClose?: () => void;
  accessories?: HomeKitAccessory[];
  homes?: HomeKitHome[];
  scenes?: HomeKitScene[];
  serviceGroups?: HomeKitServiceGroup[];
  availableAutomations?: { id: string; name: string }[];
  availableHelpers?: VirtualAccessoryDefinition[];
  /** Values from the trigger and the steps that ran before this one. */
  earlier?: EarlierValue[];
  /** For a block: its paths. */
  block?: BlockPathControls;
  /** A phone shows the settings full screen, with a way back to the steps. */
  variant?: 'panel' | 'screen';
}

export function NodeConfigPanel({ node, onUpdateData, onDelete, stepsInside = 0, onDeleteWithContents, onClose, accessories = [], homes = [], scenes = [], serviceGroups = [], availableAutomations = [], availableHelpers = [], earlier = [], block, variant = 'panel' }: NodeConfigPanelProps) {
  const data = node.data as FlowNodeData;
  const styles = CATEGORY_STYLES[data.category] ?? CATEGORY_STYLES.action;
  const upstream = useMemo(() => upstreamFrom(earlier), [earlier]);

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
        <div className={cn('border-b flex items-center gap-2 px-3 shrink-0', variant === 'screen' ? 'h-14' : 'h-12')}>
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

        {/* Config form — scrollable. What used to be a "Use this step" switch
            above every form, and error handling in milliseconds below it, is
            under More: most steps never need either. */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="p-4 space-y-4">
            {renderConfigForm(data.category, data.nodeType, data.config, updateConfig, updateConfigBatch, accessories, homes, scenes, node.id, upstream, serviceGroups, availableAutomations, availableHelpers, block, earlier)}
            <MoreSection data={data} onUpdateData={onUpdateData} updateConfigBatch={updateConfigBatch} />
          </div>
        </div>

        {/* Footer: remove. A block keeps its steps unless asked otherwise. */}
        <div className="p-3 border-t flex flex-wrap items-center gap-x-2 shrink-0">
          <Button variant="ghost" size="sm" onClick={onDelete} className="h-8 px-2 text-red-500 hover:text-red-500 dark:text-red-400 dark:hover:text-red-400" data-testid="remove-step">
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            <span className="text-xs font-semibold">{stepsInside > 0 ? 'Remove, keep its steps' : 'Remove step'}</span>
          </Button>
          {stepsInside > 0 && onDeleteWithContents && (
            <Button variant="ghost" size="sm" onClick={onDeleteWithContents} className="h-8 px-2 text-muted-foreground hover:text-red-500" data-testid="remove-step-with-contents">
              <span className="text-xs font-semibold">Remove with its {stepsInside === 1 ? 'step' : `${stepsInside} steps`}</span>
            </Button>
          )}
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
  nodeId: string,
  upstream: UpstreamField[],
  serviceGroups?: HomeKitServiceGroup[],
  availableAutomations?: { id: string; name: string }[],
  availableHelpers?: VirtualAccessoryDefinition[],
  block?: BlockPathControls,
  earlier: EarlierValue[] = [],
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
                    <ConfigField label={config.waitFor ? 'Until it' : 'Runs when it'}>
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
                <ConfigField label={config.waitFor ? 'Until it' : 'Runs when it'}>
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
                costs a delay-switch chain plus a fake contact sensor. A Wait
                has its own time limit instead. */}
            {!config.waitFor && <div className="mt-3 border-t pt-3">
              <ConfigField
                label="And stays that way for"
                hint="Optional"
                info="Leave empty to run straight away. If the accessory changes back before the time is up, nothing runs."
              >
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
            </div>}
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
            <ConfigField
              label="After it stays that way for"
              hint="Default 5 min"
              info="Accessories can drop out of Apple Home for a moment, so a short wait stops a brief blip raising a false alarm."
            >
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
                <SunLocationNote />
              </>
            )}
          </>
        );
      }

      case 'webhook':
        return <WebhookAddress webhookId={(config.webhookId as string) || ''} onNewId={(id) => updateConfig('webhookId', id)} />;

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
                  upstreamFields={upstream}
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
            <TemplateTextField label="Title" value={(config.title as string) ?? ''} onChange={(v) => updateConfig('title', v)} earlier={earlier} placeholder="Optional" testId="notify-title" />
            <TemplateTextField label="Message" value={(config.message as string) ?? ''} onChange={(v) => updateConfig('message', v)} earlier={earlier} placeholder="What it should say" multiline testId="notify-message" />
            <ConfigField label="Icon">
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
            <TemplateTextField
              label="What should Agent do?"
              info="Its answer is this step's output: a later step can use it as “Agent's answer”."
              value={(config.prompt as string) ?? ''}
              onChange={(v) => updateConfig('prompt', v)}
              earlier={earlier}
              placeholder="Check whether anything was left on downstairs"
              multiline
              testId="agent-prompt"
            />
            <ConfigField
              label="It may"
              hint="Never unlocks, opens, disarms, deletes or runs scenes"
              info="Agent runs here in the background, where those are never allowed. Each run uses the same daily allowance as your own messages."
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
            {upstream.length > 1 && (
              <div className="border-t pt-3 mt-3">
                <p className="text-[10px] text-muted-foreground mb-2">Available input data</p>
                <div className="flex flex-wrap gap-1">
                  {upstream.slice(0, 10).map((f, i) => (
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
          <ConfigField label="Formula">
            <Textarea value={(config.expression as string) ?? ''} onChange={(e) => updateConfig('expression', e.target.value)} placeholder="{{ states('…', 'current_temperature') > 25 }}" className="text-xs font-mono min-h-[80px]" />
          </ConfigField>
        );
      case 'numeric_state': {
        const acc = accessories.find((a) => a.id === config.accessoryId);
        const chars = acc?.services?.flatMap((sv) => sv.characteristics)?.filter((c) => c.isReadable) ?? [];
        return (
          <>
            <ConfigField label="Accessory">
              <DevicePicker value={config.accessoryId as string | undefined} accessories={accessories} homes={homes} onChange={(id, name) => updateConfigBatch({ accessoryId: id, accessoryName: name, characteristicType: '' })} />
            </ConfigField>
            {config.accessoryId && (
              <ConfigField label="Reading">
                <CharacteristicPicker value={config.characteristicType as string | undefined} characteristics={chars.map((c) => ({ type: c.characteristicType, meta: getCharMeta(c) }))} onChange={(v) => updateConfig('characteristicType', v)} />
              </ConfigField>
            )}
            <div className="grid grid-cols-2 gap-2">
              <ConfigField label="Above"><Input type="number" value={(config.above as number) ?? ''} onChange={(e) => updateConfig('above', e.target.value === '' ? undefined : Number(e.target.value))} className="h-9 text-sm" /></ConfigField>
              <ConfigField label="Below"><Input type="number" value={(config.below as number) ?? ''} onChange={(e) => updateConfig('below', e.target.value === '' ? undefined : Number(e.target.value))} className="h-9 text-sm" /></ConfigField>
            </div>
          </>
        );
      }
      case 'sun':
        return <SunConditionFields config={config} updateConfigBatch={updateConfigBatch} />;
      case 'trigger':
        return <p className="text-xs text-muted-foreground">Only when a particular trigger started the automation. It is kept as saved.</p>;
      case 'condition_group':
        return (
          <IfNodeConfig config={config} updateConfig={updateConfig} updateConfigBatch={updateConfigBatch} upstream={upstream} accessories={accessories} homes={homes} />
        );
      default:
        return <p className="text-xs text-muted-foreground">Kept as saved.</p>;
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
            upstream={upstream}
            accessories={accessories}
            homes={homes}
          />
        );

      case 'wait':
      case 'wait_for_template':
        return (
          <>
            {nodeType === 'wait_for_template' ? (
              <ConfigField label="Until this formula is true">
                <Textarea value={(config.expression as string) ?? ''} onChange={(e) => updateConfig('expression', e.target.value)} placeholder="{{ states('…', 'contact_state') == 0 }}" className="text-xs font-mono min-h-[70px]" />
              </ConfigField>
            ) : config.waitTriggersCustom ? (
              <p className="rounded-lg bg-muted/60 p-2.5 text-xs text-muted-foreground">It waits for something set up outside the editor. That is kept as saved.</p>
            ) : (
              <div className="space-y-4" data-testid="wait-for">
                <p className="text-xs font-semibold text-muted-foreground">Wait until</p>
                {renderConfigForm('trigger', 'device_changed', { ...config, waitFor: true }, updateConfig, updateConfigBatch, accessories, homes, scenes, nodeId, upstream, serviceGroups)}
              </div>
            )}
            <TimeoutFields config={config} updateConfigBatch={updateConfigBatch} block={block} />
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
          </>
        );

      case 'repeat': {
        const mode = (config.mode as string) ?? 'count';
        const condition = (config.repeatCondition as IfConditionConfig | undefined) ?? { conditionMode: 'simple', conditionLogic: 'and', conditions: [] };
        const setCondition = (updates: Record<string, unknown>) => updateConfig('repeatCondition', { ...condition, ...updates });
        return (
          <>
            <ConfigField label="Repeat">
              <Select value={mode} onValueChange={(v) => updateConfig('mode', v)}>
                <SelectTrigger className="h-9 text-sm" data-testid="repeat-mode"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="count">A number of times</SelectItem>
                  <SelectItem value="while">While something is true</SelectItem>
                  <SelectItem value="until">Until something is true</SelectItem>
                  <SelectItem value="for_each">Once for each item in a list</SelectItem>
                </SelectContent>
              </Select>
            </ConfigField>
            {mode === 'count' && (
              <ConfigField label="How many times">
                <Input type="number" min={1} max={1000} value={(config.count as number) ?? 1} onChange={(e) => updateConfig('count', Number(e.target.value))} className="h-9 text-sm" />
              </ConfigField>
            )}
            {(mode === 'while' || mode === 'until') && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">{mode === 'while' ? 'Keep going while' : 'Stop once'}</p>
                <IfNodeConfig
                  config={condition as Record<string, unknown>}
                  updateConfig={(k, v) => setCondition({ [k]: v })}
                  updateConfigBatch={setCondition}
                  upstream={upstream}
                  accessories={accessories}
                  homes={homes}
                />
              </div>
            )}
            {mode === 'for_each' && (
              <ConfigField label="The list" hint='A list like ["Hall", "Porch"], or a value from an earlier step'>
                <Textarea value={(config.forEachItems as string) ?? ''} onChange={(e) => updateConfig('forEachItems', e.target.value)} className="text-xs font-mono min-h-[60px]" />
              </ConfigField>
            )}
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              At most 1,000 times
              <InfoButton label="About Repeat" className="h-4 w-4">
                <p>The steps under “Each time” run once per repeat. Inside them, <code>{'{{ repeat.index }}'}</code> counts from 0 and <code>{'{{ repeat.item }}'}</code> is the current item.</p>
              </InfoButton>
            </div>
          </>
        );
      }

      case 'variables':
        return (
          <>
            <ConfigField
              label="Variables (JSON)"
              info={<>Later steps read these with <code>{'{{ variables.name }}'}</code>. Values may themselves be templates.</>}
            >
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
          </>
        );

      case 'stop':
        return (
          <>
            <ConfigField label="Reason (optional)" hint="Shown in the run history">
              <Input
                value={(config.reason as string) ?? ''}
                onChange={(e) => updateConfig('reason', e.target.value)}
                placeholder="e.g., Nobody home"
                className="h-8 text-xs"
              />
            </ConfigField>
          </>
        );

      case 'choose':
        return block ? <ChoosePaths block={block} upstream={upstream} accessories={accessories} homes={homes} /> : null;

      case 'parallel':
        return block ? <ParallelPaths block={block} /> : null;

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
  const kind = row.kind ?? 'accessory';
  const removeButton = (
    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive" onClick={onRemove} aria-label="Remove this condition" data-testid="remove-condition-row">
      <X className="h-3.5 w-3.5" />
    </Button>
  );
  const kindSwitch = (
    <div role="group" aria-label="What it checks" className="flex flex-1 rounded-md bg-muted p-0.5">
      {([['accessory', 'Accessory'], ['time', 'Time'], ['sun', 'Daylight']] as const).map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={kind === id}
          onClick={() => onChange(id === 'accessory'
            ? { kind: undefined, after: undefined, before: undefined, sunAfter: undefined, sunBefore: undefined }
            : { kind: id, accessoryId: '', characteristicType: '', value: undefined, threshold: undefined })}
          className={cn('flex-1 rounded px-2 py-1 text-xs font-medium', kind === id ? 'bg-background shadow-sm' : 'text-muted-foreground')}
          data-testid={`condition-kind-${id}`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (kind === 'time') {
    return (
      <div className="rounded-lg border p-2 space-y-2" data-testid="if-condition-row">
        <div className="flex items-center gap-1.5">{kindSwitch}{removeButton}</div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1"><span className="text-xs text-muted-foreground">After</span>
            <Input type="time" value={row.after ?? ''} onChange={(e) => onChange({ after: e.target.value || undefined })} className="h-8 text-xs" /></label>
          <label className="space-y-1"><span className="text-xs text-muted-foreground">Before</span>
            <Input type="time" value={row.before ?? ''} onChange={(e) => onChange({ before: e.target.value || undefined })} className="h-8 text-xs" /></label>
        </div>
      </div>
    );
  }

  if (kind === 'sun') {
    const sunSelect = (value: string | undefined, set: (v: 'sunrise' | 'sunset' | undefined) => void, label: string) => (
      <label className="space-y-1"><span className="text-xs text-muted-foreground">{label}</span>
        <Select value={value ?? 'none'} onValueChange={(v) => set(v === 'none' ? undefined : v as 'sunrise' | 'sunset')}>
          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">—</SelectItem>
            <SelectItem value="sunset">Sunset</SelectItem>
            <SelectItem value="sunrise">Sunrise</SelectItem>
          </SelectContent>
        </Select>
      </label>
    );
    return (
      <div className="rounded-lg border p-2 space-y-2" data-testid="if-condition-row">
        <div className="flex items-center gap-1.5">{kindSwitch}{removeButton}</div>
        <div className="grid grid-cols-2 gap-2">
          {sunSelect(row.sunAfter, (v) => onChange({ sunAfter: v }), "It's after")}
          {sunSelect(row.sunBefore, (v) => onChange({ sunBefore: v }), 'And before')}
        </div>
        <SunLocationNote />
      </div>
    );
  }

  return (
    <div className="rounded-lg border p-2 space-y-2" data-testid="if-condition-row">
      <div className="flex items-center gap-1.5">{kindSwitch}</div>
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
        {removeButton}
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
  { id: 'expression', label: 'Formula' },
] as const;

function IfNodeConfig({
  config,
  updateConfig,
  updateConfigBatch,
  upstream = [],
  accessories,
  homes,
}: {
  config: Record<string, unknown>;
  updateConfig: (key: string, value: unknown) => void;
  updateConfigBatch?: (updates: Record<string, unknown>) => void;
  upstream?: UpstreamField[];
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
  const upstreamFields = upstream;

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
  { id: 'fixed', label: 'A value' },
  { id: 'expression', label: 'From an earlier step' },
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

/**
 * A labelled field. `hint` is a few words that stay under the control (a
 * default, a limit); `info` is the explanation, behind ⓘ beside the label.
 */
// ============================================================
// More: what most steps never need, out of the way until they do
// ============================================================

const FAIL_WORDS: Record<string, string> = {
  stop: 'Stops the automation if it fails',
  continue: 'Carries on if it fails',
  retry: 'Tries again if it fails',
};

function MoreSection({ data, onUpdateData, updateConfigBatch }: {
  data: FlowNodeData;
  onUpdateData: (updates: Partial<FlowNodeData>) => void;
  updateConfigBatch: (updates: Record<string, unknown>) => void;
}) {
  const isTrigger = data.category === 'trigger';
  // Error handling applies to the steps that do something; a fork, a stop or a
  // condition cannot fail in a way worth handling.
  const canFail = data.category === 'action' || data.nodeType === 'sub_workflow';
  const onError = (data.config.onError as string) || 'stop';
  const retries = Number(data.config.maxRetries) || 3;
  const off = data.enabled === false;
  const [open, setOpen] = useState(off || !!data.note || onError !== 'stop');
  const summary = [
    off ? (isTrigger ? 'Turned off' : 'Skipped') : null,
    canFail ? FAIL_WORDS[onError] ?? FAIL_WORDS.stop : null,
    data.note ? 'Has a note' : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="border-t pt-1" data-testid="step-more">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-full items-center gap-2 text-left text-sm font-semibold"
        data-testid="step-more-toggle"
      >
        <span className="flex-1">More</span>
        {!open && summary && <span className="truncate text-xs font-medium text-muted-foreground">{summary}</span>}
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
      </button>
      {open && (
        <div className="space-y-4 pb-1 pt-1">
          {canFail && (
            <ConfigField label="If this step fails">
              <Select
                value={onError}
                onValueChange={(v) => updateConfigBatch({
                  onError: v === 'stop' ? undefined : v,
                  maxRetries: v === 'retry' ? retries : undefined,
                  // The engine's own pause between tries; not a thing to ask a person in milliseconds.
                  retryDelayMs: undefined,
                })}
              >
                <SelectTrigger className="h-9 text-sm" data-testid="if-step-fails"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="stop">Stop the automation</SelectItem>
                  <SelectItem value="continue">Carry on with the next step</SelectItem>
                  <SelectItem value="retry">Try again</SelectItem>
                </SelectContent>
              </Select>
              {onError === 'retry' && (
                <div className="mt-2 flex items-center gap-2 text-sm">
                  Up to
                  <Input type="number" min={1} max={10} value={retries} onChange={(e) => updateConfigBatch({ maxRetries: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} className="h-8 w-16 text-sm" aria-label="Times to try again" />
                  times
                </div>
              )}
            </ConfigField>
          )}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <Label className="text-sm">{isTrigger ? 'Turn this trigger off' : 'Skip this step'}</Label>
              <p className="text-xs text-muted-foreground">{isTrigger ? 'Keep it, but don’t start on it' : 'Keep it, but don’t run it'}</p>
            </div>
            <Switch checked={off} onCheckedChange={(v) => onUpdateData({ enabled: !v })} aria-label={isTrigger ? 'Turn this trigger off' : 'Skip this step'} data-testid="skip-step" />
          </div>
          <ConfigField label="Note">
            <Textarea
              value={data.note ?? ''}
              onChange={(e) => onUpdateData({ note: e.target.value })}
              placeholder="Why it is here, for whoever reads it next"
              className="min-h-[60px] text-sm"
              data-testid="step-note"
            />
          </ConfigField>
        </div>
      )}
    </div>
  );
}

// ============================================================
// A wait's time limit, and what happens when it runs out
// ============================================================

const TIME_UNITS = [
  { id: 'seconds', label: 'seconds', factor: 1 },
  { id: 'minutes', label: 'minutes', factor: 60 },
  { id: 'hours', label: 'hours', factor: 3600 },
] as const;

function TimeoutFields({ config, updateConfigBatch, block }: {
  config: Record<string, unknown>;
  updateConfigBatch: (updates: Record<string, unknown>) => void;
  block?: BlockPathControls;
}) {
  const seconds = Number(config.timeoutSeconds) || 0;
  // The unit the person chose, while the number still divides into it; else the largest that does.
  const preferred = TIME_UNITS.find((u) => u.id === config.timeoutUnit);
  const unit = preferred && seconds % preferred.factor === 0
    ? preferred
    : !seconds ? (preferred ?? TIME_UNITS[1])
      : seconds % 3600 === 0 ? TIME_UNITS[2]
        : seconds % 60 === 0 ? TIME_UNITS[1]
          : TIME_UNITS[0];
  const amount = seconds ? seconds / unit.factor : '';
  const timeoutPath = block?.paths.find((p) => p.kind === 'timeout');
  const choice = timeoutPath ? 'path' : config.continueOnTimeout === false ? 'stop' : 'carry';

  const choose = (next: string) => {
    if (next === 'path') {
      block?.onAddPath('timeout');
      updateConfigBatch({ continueOnTimeout: undefined });
      return;
    }
    if (timeoutPath) block?.onRemovePath(timeoutPath.id);
    updateConfigBatch({ continueOnTimeout: next === 'stop' ? false : undefined });
  };

  return (
    <div className="space-y-4" data-testid="wait-timeout">
      <ConfigField label="For up to">
        <div className="flex gap-2">
          <Input
            type="number"
            min={0}
            value={amount}
            placeholder="No limit"
            onChange={(e) => updateConfigBatch({ timeoutSeconds: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) * unit.factor, timeoutUnit: unit.id })}
            className="h-9 w-24 text-sm"
            aria-label="Time limit"
          />
          <Select value={unit.id} onValueChange={(id) => {
            const next = TIME_UNITS.find((u) => u.id === id) ?? TIME_UNITS[1];
            updateConfigBatch({ timeoutUnit: next.id, timeoutSeconds: amount === '' ? undefined : Number(amount) * next.factor });
          }}>
            <SelectTrigger className="h-9 flex-1 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>{TIME_UNITS.map((u) => <SelectItem key={u.id} value={u.id}>{u.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </ConfigField>
      {seconds > 0 && (
        <ConfigField label="If it times out">
          <div role="radiogroup" aria-label="If it times out" className="overflow-hidden rounded-lg ring-1 ring-border">
            {[
              { id: 'carry', label: 'Carry on' },
              { id: 'stop', label: 'Stop the automation' },
              ...(block ? [{ id: 'path', label: 'Do something first, then carry on' }] : []),
            ].map((option, i) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={choice === option.id}
                onClick={() => choose(option.id)}
                className={cn('flex w-full items-center justify-between px-3 py-2 text-left text-sm', i > 0 && 'border-t', choice === option.id && 'bg-primary/5 font-semibold')}
                data-testid={`timeout-${option.id}`}
              >
                {option.label}
                {choice === option.id && <span className="text-primary">✓</span>}
              </button>
            ))}
          </div>
          {choice === 'path' && <p className="mt-1.5 text-xs text-muted-foreground">Add its steps under “If it times out” in the list.</p>}
        </ConfigField>
      )}
    </div>
  );
}

// ============================================================
// Choose one path, and At the same time: their paths
// ============================================================

function PathControls({ path, block, index, count }: { path: OutlinePath; block: BlockPathControls; index: number; count: number }) {
  return (
    <div className="flex items-center">
      <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index === 0} onClick={() => block.onMovePath(path.id, -1)} aria-label="Move path up"><ArrowUp className="h-3.5 w-3.5" /></Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index === count - 1} onClick={() => block.onMovePath(path.id, 1)} aria-label="Move path down"><ArrowDown className="h-3.5 w-3.5" /></Button>
      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-red-600" onClick={() => block.onRemovePath(path.id)} aria-label="Remove path"><Trash2 className="h-3.5 w-3.5" /></Button>
    </div>
  );
}

function stepCount(path: OutlinePath): string {
  return `${path.steps.length} step${path.steps.length === 1 ? '' : 's'}`;
}

function ChoosePaths({ block, upstream, accessories, homes }: { block: BlockPathControls; upstream: UpstreamField[]; accessories: HomeKitAccessory[]; homes: HomeKitHome[] }) {
  const choices = block.paths.filter((p) => p.kind === 'choice');
  const fallback = block.paths.find((p) => p.kind === 'default');
  return (
    <div className="space-y-3" data-testid="choose-paths">
      <p className="text-sm text-muted-foreground">Checked from the top. The first path that matches runs; the rest are skipped.</p>
      {choices.map((path, i) => {
        const condition = path.condition ?? { conditionMode: 'simple', conditionLogic: 'and', conditions: [] };
        const set = (updates: Record<string, unknown>) => block.onUpdatePath(path.id, { condition: { ...condition, ...updates } });
        return (
          <div key={path.id} className="space-y-2 rounded-xl p-3 ring-1 ring-border" data-testid="choose-path">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-800 dark:bg-violet-950 dark:text-violet-200">{i + 1}</span>
              <span className="flex-1 text-xs font-semibold text-muted-foreground">Path {i + 1} · {stepCount(path)}</span>
              <PathControls path={path} block={block} index={i} count={choices.length} />
            </div>
            <IfNodeConfig config={condition as Record<string, unknown>} updateConfig={(k, v) => set({ [k]: v })} updateConfigBatch={set} upstream={upstream} accessories={accessories} homes={homes} />
          </div>
        );
      })}
      <div className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Otherwise</span>
          <span className="block text-xs text-muted-foreground">When none of the above match{fallback ? ` · ${stepCount(fallback)}` : ''}</span>
        </span>
        <Switch
          checked={!!fallback}
          onCheckedChange={(on) => (on ? block.onAddPath('default') : fallback && block.onRemovePath(fallback.id))}
          aria-label="Have an Otherwise path"
          data-testid="choose-otherwise"
        />
      </div>
      <Button variant="outline" size="sm" className="h-8" onClick={() => block.onAddPath('choice')} data-testid="choose-add-path">+ Add a path</Button>
      <p className="text-xs text-muted-foreground">A path’s steps are added in the list, under the path.</p>
    </div>
  );
}

function ParallelPaths({ block }: { block: BlockPathControls }) {
  const branches = block.paths.filter((p) => p.kind === 'branch');
  return (
    <div className="space-y-3" data-testid="parallel-paths">
      <p className="text-sm text-muted-foreground">Every path runs at once. The automation carries on when all of them are done.</p>
      <div className="overflow-hidden rounded-xl ring-1 ring-border">
        {branches.map((path, i) => (
          <div key={path.id} className={cn('flex items-center gap-2 px-3 py-2', i > 0 && 'border-t')}>
            <span className="flex-1 text-sm font-semibold">Path {i + 1} <span className="font-normal text-muted-foreground">· {stepCount(path)}</span></span>
            {branches.length > 2 && <PathControls path={path} block={block} index={i} count={branches.length} />}
          </div>
        ))}
      </div>
      <Button variant="outline" size="sm" className="h-8" onClick={() => block.onAddPath('branch')} data-testid="parallel-add-path">+ Add a path</Button>
    </div>
  );
}

// ============================================================
// Daylight: after sunset, before sunrise
// ============================================================

/**
 * What sunrise and sunset need, said where they are chosen.
 *
 * The engine runs on the relay. Where this is the relay it can say for certain;
 * anywhere else nothing reports whether the relay knows, so it says what is
 * needed and does not claim that it is missing.
 */
function SunLocationNote() {
  const engine = getAutomationEngine();
  const homeId = useContext(EditorHomeContext);
  if (engine?.hasLocation(homeId)) return null;
  return (
    <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="sun-location-note">
      Sunrise and sunset need the home&apos;s location.{' '}
      {engine ? 'This relay does not know it, so this will not run.' : 'If the relay does not know it, this will not run.'}
    </p>
  );
}

function SunConditionFields({ config, updateConfigBatch }: { config: Record<string, unknown>; updateConfigBatch: (updates: Record<string, unknown>) => void }) {
  const row = (side: 'after' | 'before', label: string) => (
    <ConfigField label={label}>
      <div className="flex gap-2">
        <Select value={(config[side] as string) ?? 'none'} onValueChange={(v) => updateConfigBatch({ [side]: v === 'none' ? undefined : v })}>
          <SelectTrigger className="h-9 flex-1 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">—</SelectItem>
            <SelectItem value="sunset">Sunset</SelectItem>
            <SelectItem value="sunrise">Sunrise</SelectItem>
          </SelectContent>
        </Select>
        {config[side] && (
          <Input
            type="number"
            value={(config[`${side}OffsetMinutes`] as number) ?? ''}
            onChange={(e) => updateConfigBatch({ [`${side}OffsetMinutes`]: e.target.value === '' ? undefined : Number(e.target.value) })}
            placeholder="± min"
            className="h-9 w-24 text-sm"
            aria-label={`Minutes ${side === 'after' ? 'after' : 'before'} it; negative for earlier`}
          />
        )}
      </div>
    </ConfigField>
  );
  return (
    <>
      {row('after', "It's after")}
      {row('before', "And before")}
      <p className="text-xs text-muted-foreground">Minutes move it: −30 is half an hour earlier.</p>
      <SunLocationNote />
    </>
  );
}

/** Text a person writes that can include values from earlier steps, picked by name. */
function TemplateTextField({ label, info, value, onChange, earlier, placeholder, multiline, testId }: {
  label: string;
  info?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  earlier: EarlierValue[];
  placeholder?: string;
  multiline?: boolean;
  testId?: string;
}) {
  const field = useRef<TemplateFieldHandle>(null);
  return (
    <ConfigField label={label} info={info}>
      <TemplateField ref={field} value={value} onChange={onChange} values={earlier} multiline={multiline} placeholder={placeholder} ariaLabel={label} testId={testId} />
      {earlier.length > 0 && (
        <div className="pt-1">
          <EarlierValuePicker values={earlier} onPick={(expression) => field.current?.insert(expression)} />
        </div>
      )}
    </ConfigField>
  );
}

/**
 * A webhook trigger's address: what another service calls to start it. The id
 * in it is the only credential, so it is minted, never typed, and one too
 * short to be safe (from an older editor) is offered a new one.
 */
function WebhookAddress({ webhookId, onNewId }: { webhookId: string; onNewId: (id: string) => void }) {
  // undefined while it is being worked out; null when there is none to give.
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const strong = isWebhookId(webhookId);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    if (strong) {
      webhookUrl(webhookId)
        .then((u) => { if (live) setUrl(u); })
        .catch(() => { if (live) setUrl(null); });
    }
    return () => { live = false; };
  }, [webhookId, strong]);

  if (!strong) {
    return (
      <div className="space-y-2 rounded-lg bg-amber-500/10 p-3 text-sm" data-testid="webhook-weak">
        <p>{webhookId ? 'This address is too easy to guess, so it is switched off.' : 'It needs a web address.'}</p>
        <Button size="sm" variant="outline" className="h-8" onClick={() => onNewId(newWebhookId())} data-testid="webhook-new-address">
          Make a new address
        </Button>
      </div>
    );
  }
  return (
    <ConfigField
      label="Its web address"
      info="Call it with POST, GET or PUT from another service. Whatever is sent is there for later steps as “What was sent to the web address”. Anyone with the address can start this automation, so keep it private."
    >
      <div className="flex items-center gap-2 rounded-lg bg-muted/60 p-2">
        <code className="min-w-0 flex-1 break-all text-xs" data-testid="webhook-url">{url === undefined ? 'Working out the address…' : url ?? 'Not available here'}</code>
        {url && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 shrink-0"
            onClick={() => { void navigator.clipboard?.writeText(url).then(() => toast.success('Address copied')); }}
            aria-label="Copy the address"
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
      <Button size="sm" variant="ghost" className="mt-1 h-7 px-0 text-xs text-muted-foreground hover:text-foreground" onClick={() => onNewId(newWebhookId())}>
        Make a new address (the old one stops working)
      </Button>
    </ConfigField>
  );
}

function ConfigField({ label, hint, info, children }: { label: string; hint?: string; info?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      {info ? (
        <div className="flex items-center gap-1">
          <Label className="text-xs font-medium">{label}</Label>
          <InfoButton label={`About ${label}`} className="h-4 w-4">{info}</InfoButton>
        </div>
      ) : (
        <Label className="text-xs font-medium">{label}</Label>
      )}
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

