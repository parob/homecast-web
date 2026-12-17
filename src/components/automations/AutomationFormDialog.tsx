import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Clock, Lightbulb, Radio, Sunrise, Plus, X, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EngineLabel } from './EngineLabel';
import { accessoryEvent, actionPhrase, conditionSentence, type AutomationGlyph } from './summary';
import { AUTOMATION_GLYPHS } from './glyphs';
import { AccessoryPicker } from '@/components/AccessoryPicker';
import { GET_ACCESSORIES, GET_HOMES } from '@/lib/graphql/queries';
import { CREATE_AUTOMATION, DELETE_AUTOMATION, SET_AUTOMATION_ENABLED, UPDATE_AUTOMATION } from '@/lib/graphql/mutations';
import { charLabel, formatValue } from './format';
import { CharacteristicValueInput } from './CharacteristicValueInput';
import { canonicalCharacteristic } from '@/lib/characteristic-aliases';
import { defaultValueFor, findAccessoryById, getWritableCharacteristics, isHiddenChar } from './characteristics';
import { translateHomeKitError, homeEditPermissionFix, HOMEKIT_EDIT_PERMISSION_ALIAS } from '@/lib/homekit-errors';
import { useHomeRelayKind } from '@/hooks/useRelayCannotEdit';
import { InfoButton } from '@/components/settings/kit';
import { changedAutomationParts, type AutomationEditParts } from '@/lib/automation-edit';
import { ConditionTree } from './ConditionTree';
import {
  canRewriteConditions, conditionsCombinationUnknown, editableAsRows, fromGraphQLConditions,
  rowComparison, ROW_OPERATORS, type HomeKitCondition,
} from './conditions';
import type { HomeKitAutomation, HomeKitAccessory, HomeKitHome, CreateAutomationResponse, DeleteAutomationResponse, SetAutomationEnabledResponse, UpdateAutomationResponse } from '@/lib/graphql/types';

type TriggerCategory = 'time' | 'accessory' | 'sensor';
/**
 * What the editor does with an automation's conditions.
 * - rows: a plain all-of list of accessory conditions, edited row by row.
 * - kept: anything the rows can't show — "any of" groups, times, the sun —
 *   shown as read and sent back exactly so.
 * - locked: conditions that can't be sent back unchanged (an older relay that
 *   can't say whether several are all-of or any-of, or one Homecast can't
 *   build). A trigger is always sent whole, so its When can't change either.
 */
type ConditionMode = 'rows' | 'kept' | 'locked';
type TimeSubType = 'specific' | 'sun';

const SENSOR_TYPES = ['motion_sensor', 'occupancy_sensor', 'temperature_sensor',
  'humidity_sensor', 'contact_sensor', 'light_sensor', 'smoke_sensor',
  'carbon_monoxide_sensor', 'carbon_dioxide_sensor', 'leak_sensor', 'air_quality_sensor'];

function isSensorAccessory(acc: HomeKitAccessory): boolean {
  return acc.services.some(s => SENSOR_TYPES.includes(s.serviceType));
}

interface ActionData {
  accessoryId: string;
  accessoryName: string;
  characteristicType: string;
  targetValue: unknown;
}

interface ConditionData {
  accessoryId: string;
  accessoryName: string;
  characteristicType: string;
  operator: 'equal' | 'greater' | 'less';
  value: unknown;
}

function getCurrentCharValue(accessory: HomeKitAccessory | undefined, charType: string): unknown {
  if (!accessory) return null;
  for (const service of accessory.services) {
    for (const char of service.characteristics) {
      if (char.characteristicType === charType && char.value != null) {
        return char.value;
      }
    }
  }
  return null;
}

function getReadableChars(accessory: HomeKitAccessory | undefined) {
  if (!accessory) return [];
  const chars: Array<{ type: string; label: string; isBool: boolean }> = [];
  const seen = new Set<string>();
  for (const service of accessory.services) {
    for (const char of service.characteristics) {
      if (!char.isReadable || isHiddenChar(char.characteristicType) || seen.has(char.characteristicType)) continue;
      seen.add(char.characteristicType);
      const isBool = char.characteristicType === 'power_state' || char.characteristicType === 'on' ||
        char.characteristicType === 'lock_target_state' || char.characteristicType === 'active' ||
        char.characteristicType === 'motion_detected' || char.characteristicType === 'occupancy_detected';
      chars.push({ type: char.characteristicType, label: charLabel(char.characteristicType), isBool });
    }
  }
  return chars;
}

/** The picture for what an action sets, by the same rule a trigger's is chosen. */
function glyphForAction(characteristicType: string | undefined): AutomationGlyph {
  if (!characteristicType) return 'accessory';
  return conditionSentence('', characteristicType, null).glyph;
}

/**
 * In place of a row's controls when its accessory isn't in the home's list.
 * They are built from the accessory, so without it they could only be an
 * empty menu — which is what this row used to show.
 */
function AccessoryNotHere({ ready }: { ready: boolean }) {
  return (
    <p className="text-xs text-muted-foreground" data-testid="accessory-not-here">
      {ready
        ? 'This accessory is no longer in the home. Remove it, or add the accessory again.'
        : 'Loading this accessory…'}
    </p>
  );
}

function Plate({ children }: { children: React.ReactNode }) {
  return <div className="overflow-hidden rounded-[1.4rem] bg-muted/50 ring-1 ring-inset ring-border/50">{children}</div>;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="px-1.5 text-xs font-semibold text-muted-foreground">{children}</h3>;
}

/**
 * One line of the editor: what has been chosen, as a sentence, and a chevron
 * that opens the controls which chose it.
 */
function EditorRow({ icon: Icon, title, detail, value, empty, open, onClick, testId }: {
  icon: React.ElementType;
  title: string;
  detail?: string;
  /** Said on the right: what an action does to its accessory. */
  value?: string;
  empty?: boolean;
  open: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} data-testid={testId} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground">
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block break-words text-sm font-semibold ${empty && !value ? 'font-medium text-muted-foreground' : ''}`}>{title}</span>
        {detail && <span className="block break-words text-xs text-muted-foreground">{detail}</span>}
      </span>
      {value && <span className={`max-w-[45%] shrink-0 text-right text-xs ${empty ? 'text-muted-foreground' : 'font-medium'}`}>{value}</span>}
      {open
        ? <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground/70" />
        : <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground/70" />}
    </button>
  );
}

function AddLine({ label, onClick, testId }: { label: string; onClick: () => void; testId?: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} className="flex w-full items-center gap-3 px-3.5 py-3 text-left text-sm font-semibold text-primary">
      <span className="flex w-8 shrink-0 justify-center"><Plus className="h-4 w-4" strokeWidth={2.4} /></span>
      {label}
    </button>
  );
}

interface AutomationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homeId: string;
  automation?: HomeKitAutomation | null;
  /** Something was saved, switched or deleted. `keepOpen` asks the caller to refresh without closing. */
  onSaved?: (options?: { keepOpen?: boolean }) => void;
}

export function AutomationFormDialog({ open, onOpenChange, homeId, automation, onSaved }: AutomationFormDialogProps) {
  const isEditing = !!automation;

  const [name, setName] = useState('');
  const [triggerCategory, setTriggerCategory] = useState<TriggerCategory | null>(null);
  const [timeSubType, setTimeSubType] = useState<TimeSubType>('specific');
  // Time fields
  const [hour, setHour] = useState(7);
  const [minute, setMinute] = useState(0);
  // Additional firing times for daily/weekly triggers (HomeKit allows
  // multiple calendar events per trigger, e.g. "every 2 hours 9am–9pm")
  const [extraTimes, setExtraTimes] = useState<Array<{ hour: number; minute: number }>>([]);
  const [recurrenceType, setRecurrenceType] = useState<'once' | 'daily' | 'weekly' | 'weekdays'>('daily');
  const [triggerDate, setTriggerDate] = useState(() => new Date().toISOString().split('T')[0]);
  // Sun fields
  const [sigEvent, setSigEvent] = useState<'sunrise' | 'sunset'>('sunset');
  const [offsetMinutes, setOffsetMinutes] = useState(0);
  // Device/sensor fields
  // Separate state for accessory and sensor triggers
  const [accessoryTrigger, setAccessoryTrigger] = useState({ id: '', name: '', charType: '', value: true as unknown, operator: 'equal' as 'equal' | 'greater' | 'less' });
  const [sensorTrigger, setSensorTrigger] = useState({ id: '', name: '', charType: '', value: true as unknown, operator: 'equal' as 'equal' | 'greater' | 'less' });
  // Active trigger based on category
  const activeTrigger = triggerCategory === 'sensor' ? sensorTrigger : accessoryTrigger;
  const setActiveTrigger = triggerCategory === 'sensor' ? setSensorTrigger : setAccessoryTrigger;
  // Aliases for compatibility
  const triggerAccessoryId = activeTrigger.id;
  const triggerAccessoryName = activeTrigger.name;
  const triggerCharType = activeTrigger.charType;
  const triggerValue = activeTrigger.value;
  const triggerOperator = activeTrigger.operator;
  const setTriggerAccessoryId = (v: string) => setActiveTrigger(prev => ({ ...prev, id: v }));
  const setTriggerAccessoryName = (v: string) => setActiveTrigger(prev => ({ ...prev, name: v }));
  const setTriggerCharType = (v: string) => setActiveTrigger(prev => ({ ...prev, charType: v }));
  const setTriggerValue = (v: unknown) => setActiveTrigger(prev => ({ ...prev, value: v }));
  const setTriggerOperator = (v: 'equal' | 'greater' | 'less') => setActiveTrigger(prev => ({ ...prev, operator: v }));
  // Actions + conditions
  const [actions, setActions] = useState<ActionData[]>([]);
  const [conditions, setConditions] = useState<ConditionData[]>([]);
  const [conditionMode, setConditionMode] = useState<ConditionMode>('rows');
  // The conditions as the relay read them, for kept and locked.
  const [conditionsRead, setConditionsRead] = useState<HomeKitCondition[]>([]);
  const [addingDevice, setAddingDevice] = useState(false);
  const [addingConditionDevice, setAddingConditionDevice] = useState(false);
  const [pickingTriggerDevice, setPickingTriggerDevice] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Which row is showing its controls. One at a time, so the page stays a
  // page of sentences with one of them open, not a wall of fields.
  const [openPart, setOpenPart] = useState<string | null>(null);
  const togglePart = (part: string) => setOpenPart(prev => (prev === part ? null : part));
  const [enabledOverride, setEnabledOverride] = useState<boolean | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const isEnabled = enabledOverride ?? automation?.isEnabled ?? true;
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);
  // What the automation serialised to when the dialog opened, so a save sends only what changed
  const initialPartsRef = useRef<AutomationEditParts | null>(null);

  const { data: accessoriesData } = useQuery<{ accessories: HomeKitAccessory[] }>(GET_ACCESSORIES, { variables: { homeId }, skip: !open || !homeId, fetchPolicy: 'cache-first' });
  const { data: homesData } = useQuery<{ homes: HomeKitHome[] }>(GET_HOMES, { skip: !open, fetchPolicy: 'cache-first' });
  const accessories = accessoriesData?.accessories || [];
  // Until the list has arrived, an accessory that isn't in it is still on its
  // way; after, it has gone from the home.
  const accessoriesReady = !!accessoriesData;
  const homes = homesData?.homes || [];

  const [createAutomation] = useMutation<CreateAutomationResponse>(CREATE_AUTOMATION);
  const [updateAutomation] = useMutation<UpdateAutomationResponse>(UPDATE_AUTOMATION);
  const [setAutomationEnabled] = useMutation<SetAutomationEnabledResponse>(SET_AUTOMATION_ENABLED);
  const [deleteAutomation] = useMutation<DeleteAutomationResponse>(DELETE_AUTOMATION);


  // Whether an accessory trigger is a sensor is read from the accessory, and on
  // a cold cache the list arrives after the form has filled in. Holds the
  // trigger's accessory id until that is settled.
  const unsettledTriggerRef = useRef<string | null>(null);

  // Edit pre-population. A layout effect, so the dialog's first paint is the
  // automation: as an effect, it painted one frame of the last form opened (or
  // an empty one) and then jumped.
  useLayoutEffect(() => {
    if (!open) return;
    unsettledTriggerRef.current = null;
    setTriggerCategory(null); setTimeSubType('specific'); setHour(7); setMinute(0); setExtraTimes([]); setRecurrenceType('daily');
    setTriggerDate(new Date().toISOString().split('T')[0]); setSigEvent('sunset'); setOffsetMinutes(0);
    setAccessoryTrigger({ id: '', name: '', charType: '', value: true, operator: 'equal' });
    setSensorTrigger({ id: '', name: '', charType: '', value: true, operator: 'equal' });
    setConditions([]); setConditionMode('rows'); setConditionsRead([]);
    setAddingDevice(false); setAddingConditionDevice(false); setPickingTriggerDevice(false); setErrors({});
    // A new automation opens on its first question; an existing one opens as
    // a page of what it already says.
    setOpenPart(automation ? null : 'when'); setEnabledOverride(null); setConfirmingDelete(false);

    if (automation) {
      setName(automation.name);
      const firstEvent = automation.trigger?.events?.[0];

      if (automation.trigger?.type === 'timer' || firstEvent?.type === 'calendar') {
        setTriggerCategory('time'); setTimeSubType('specific');
        if (automation.trigger?.fireDate) {
          try { const d = new Date(automation.trigger.fireDate); setHour(d.getHours()); setMinute(d.getMinutes()); } catch {}
        }
        if (firstEvent?.type === 'calendar' && firstEvent.calendarComponents) {
          try {
            const parseCC = (raw: unknown) => (typeof raw === 'string' ? JSON.parse(raw) : raw) as { hour?: number; minute?: number };
            // All calendar events = firing times; sort so the earliest is primary
            const times = (automation.trigger?.events ?? [])
              .filter(e => e.type === 'calendar' && e.calendarComponents)
              .map(e => {
                try {
                  const c = parseCC(e.calendarComponents);
                  return { hour: c.hour ?? 0, minute: c.minute ?? 0 };
                } catch { return null; }
              })
              .filter((t): t is { hour: number; minute: number } => t !== null)
              .sort((a, b) => (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute));
            if (times.length > 0) {
              setHour(times[0].hour);
              setMinute(times[0].minute);
              setExtraTimes(times.slice(1));
            }
          } catch {}
        }
      } else if (firstEvent?.type === 'significantTime') {
        setTriggerCategory('time'); setTimeSubType('sun');
        setSigEvent(firstEvent.significantEvent === 'sunrise' ? 'sunrise' : 'sunset');
        setOffsetMinutes(firstEvent.offsetMinutes ?? 0);
      } else if (firstEvent?.type === 'characteristic') {
        // Determine if this is a sensor or accessory and write to the correct state
        const acc = findAccessoryById(accessories, firstEvent.accessoryId);
        const isSensor = acc ? isSensorAccessory(acc) : false;
        if (!acc) unsettledTriggerRef.current = firstEvent.accessoryId ?? null;
        setTriggerCategory(isSensor ? 'sensor' : 'accessory');
        let tv: unknown = true;
        if (firstEvent.triggerValue != null) { try { tv = typeof firstEvent.triggerValue === 'string' ? JSON.parse(firstEvent.triggerValue) : firstEvent.triggerValue; } catch { tv = firstEvent.triggerValue; } }
        const triggerState = { id: firstEvent.accessoryId ?? '', name: firstEvent.accessoryName ?? '', charType: canonicalCharacteristic(firstEvent.characteristicType ?? ''), value: tv, operator: 'equal' as const };
        if (isSensor) setSensorTrigger(triggerState); else setAccessoryTrigger(triggerState);
      } else if (automation.trigger?.type === 'event') {
        setTriggerCategory('accessory'); // Predicate-based — best guess
      }

      setActions((automation.actions ?? []).map(a => ({ accessoryId: a.accessoryId, accessoryName: a.accessoryName, characteristicType: canonicalCharacteristic(a.characteristicType), targetValue: a.targetValue != null ? (typeof a.targetValue === 'string' ? JSON.parse(a.targetValue) : a.targetValue) : null })));

      // Conditions. The rows used to take every condition as an accessory
      // equality, so a save dropped times and sun conditions and turned "any
      // of" into "all of". Now what the rows can't show is kept as read.
      const read = fromGraphQLConditions(automation.trigger?.conditions);
      const mode: ConditionMode = !canRewriteConditions(automation.trigger) ? 'locked' : editableAsRows(read) ? 'rows' : 'kept';
      setConditionsRead(read);
      setConditionMode(mode);
      if (mode === 'rows' && read.length > 0) {
        setConditions(read.map(c => ({
          accessoryId: c.accessoryId ?? '',
          accessoryName: c.accessoryName ?? '',
          characteristicType: canonicalCharacteristic(c.characteristicType ?? ''),
          operator: rowComparison(c.operator) ?? 'equal',
          value: c.value ?? null,
        })));
      }

    } else {
      setName(''); setActions([]);
    }
  }, [open, automation]);

  // Dirty tracking — snapshot current form state as a string for comparison
  const currentSnapshot = useMemo(() => JSON.stringify({
    name, triggerCategory, timeSubType, hour, minute, extraTimes, recurrenceType, triggerDate,
    sigEvent, offsetMinutes, accessoryTrigger, sensorTrigger, actions, conditions,
  }), [name, triggerCategory, timeSubType, hour, minute, extraTimes, recurrenceType, triggerDate,
    sigEvent, offsetMinutes, accessoryTrigger, sensorTrigger, actions, conditions]);

  // Capture initial snapshot on first render after open
  useEffect(() => {
    if (open && initialSnapshot === null) {
      // Defer to next tick so state from the open effect has settled
      const timer = setTimeout(() => {
        setInitialSnapshot(currentSnapshot);
        initialPartsRef.current = isEditing ? buildParts() : null;
      }, 0);
      return () => clearTimeout(timer);
    }
    if (!open) { setInitialSnapshot(null); initialPartsRef.current = null; }
  // buildParts reads the same state currentSnapshot is built from
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSnapshot, currentSnapshot, isEditing]);

  const isDirty = isEditing ? (initialSnapshot !== null && currentSnapshot !== initialSnapshot) : true;

  // The list has arrived: a trigger read as an accessory may be a sensor, whose
  // "what does it detect" choices are its readings, not its controls. Move it,
  // and take the snapshot again if nothing has been touched, so the move is
  // not mistaken for an edit.
  useEffect(() => {
    const id = unsettledTriggerRef.current;
    if (!open || !id) return;
    const acc = findAccessoryById(accessories, id);
    if (!acc) return;
    unsettledTriggerRef.current = null;
    if (!isSensorAccessory(acc)) return;
    const untouched = initialSnapshot === null || initialSnapshot === currentSnapshot;
    setTriggerCategory('sensor');
    setSensorTrigger(accessoryTrigger);
    setAccessoryTrigger({ id: '', name: '', charType: '', value: true, operator: 'equal' });
    if (untouched) { setInitialSnapshot(null); initialPartsRef.current = null; }
  // Runs when the list arrives; the rest is read at that moment.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accessories]);

  const buildTrigger = () => {
    if (triggerCategory === 'time' && timeSubType === 'specific') {
      const fireDate = new Date();
      fireDate.setHours(hour, minute, 0, 0);
      if (recurrenceType === 'once') {
        // Use calendar event with date
        const [y, m, d] = triggerDate.split('-').map(Number);
        return { type: 'event', events: [{ type: 'calendar', calendarComponents: { hour, minute, ...(y && { year: y }), ...(m && { month: m }), ...(d && { day: d }) } }] };
      }
      // HMEventTrigger recurrences use weekday components (1=Sun..7=Sat) to restrict firing days.
      // Daily needs no recurrences — HMCalendarEvent with just {hour, minute} already fires every day.
      let recurrences: Array<Record<string, number>> | null = null;
      if (recurrenceType === 'weekdays') {
        recurrences = [{ weekday: 2 }, { weekday: 3 }, { weekday: 4 }, { weekday: 5 }, { weekday: 6 }];
      } else if (recurrenceType === 'weekly') {
        const jsDay = new Date().getDay(); // 0=Sun..6=Sat
        recurrences = [{ weekday: jsDay + 1 }]; // Apple: 1=Sun..7=Sat
      }
      // One calendar event per firing time, de-duplicated and sorted
      const seen = new Set<string>();
      const events = [{ hour, minute }, ...extraTimes]
        .filter(t => { const k = `${t.hour}:${t.minute}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute))
        .map(t => ({ type: 'calendar', calendarComponents: { hour: t.hour, minute: t.minute } }));
      return { type: 'event', events, ...(recurrences && { recurrences }) };
    }
    if (triggerCategory === 'time' && timeSubType === 'sun') {
      return { type: 'event', events: [{ type: 'significantTime', significantEvent: sigEvent, ...(offsetMinutes !== 0 && { offsetMinutes }) }] };
    }
    if (triggerCategory === 'accessory' || triggerCategory === 'sensor') {
      return { type: 'event', events: [{ type: 'characteristic', accessoryId: triggerAccessoryId, characteristicType: triggerCharType, triggerValue, ...(triggerOperator !== 'equal' && { operator: triggerOperator }) }] };
    }
    return { type: 'event', events: [] };
  };

  const validActionsOf = () => actions.filter(a => a.accessoryId && a.characteristicType);

  /** The automation as the mutations send it: the trigger carries its conditions. */
  const buildParts = (): AutomationEditParts => {
    const payload: Record<string, unknown> = { ...buildTrigger() };
    if (conditionMode === 'rows') {
      const validConditions = conditions.filter(c => c.accessoryId && c.characteristicType);
      if (validConditions.length > 0) {
        payload.conditions = validConditions.map(c => ({ type: 'characteristic', accessoryId: c.accessoryId, characteristicType: c.characteristicType, operator: ROW_OPERATORS[c.operator], value: c.value }));
      }
    } else if (conditionsRead.length > 0) {
      payload.conditions = conditionsRead;
    }
    return { name, trigger: JSON.stringify(payload), actions: JSON.stringify(validActionsOf()) };
  };

  const handleSave = async () => {
    if (!name.trim()) { setErrors({ name: 'Name is required' }); return; }
    if (validActionsOf().length === 0) { setErrors({ actions: 'Add at least one thing to do' }); return; }
    setSaving(true);
    try {
      const parts = buildParts();
      if (isEditing && automation) {
        // Only what the user changed — see automation-edit.ts for why the rest must not be resent
        const changed = changedAutomationParts(initialPartsRef.current, parts);
        // Locked conditions can't be sent back unchanged, and a trigger is
        // sent whole — so it isn't sent at all.
        if (conditionMode === 'locked') delete changed.trigger;
        if (Object.keys(changed).length > 0) {
          await updateAutomation({ variables: { automationId: automation.id, homeId, ...changed } });
        }
      } else {
        await createAutomation({ variables: { homeId, ...parts } });
      }
      onOpenChange(false); onSaved?.();
    } catch (error) { setErrors({ save: translateHomeKitError(error) }); } finally { setSaving(false); }
  };

  // Proactive: relay's Apple ID is view-only in this home (undefined = unknown/old relay)
  const relayCannotEdit = homes.find(h => h.id === homeId)?.isAdmin === false;
  const relayKind = useHomeRelayKind(relayCannotEdit ? homeId : undefined);

  const triggerAccessory = findAccessoryById(accessories, triggerAccessoryId);
  const triggerChars = triggerCategory === 'sensor' ? getReadableChars(triggerAccessory) : getWritableCharacteristics(triggerAccessory);
  const selectedActionIdKeys = useMemo(() => new Set(actions.map(a => a.accessoryId?.toLowerCase()).filter(Boolean)), [actions]);
  const selectedConditionIdKeys = useMemo(() => new Set(conditions.map(c => c.accessoryId?.toLowerCase()).filter(Boolean)), [conditions]);
  // AccessoryPicker compares IDs as supplied by the accessory query. Keep
  // those display IDs while using normalized keys for saved automation data.
  const selectedActionIds = useMemo(() => new Set(accessories.filter(a => selectedActionIdKeys.has(a.id.toLowerCase())).map(a => a.id)), [accessories, selectedActionIdKeys]);
  const selectedConditionIds = useMemo(() => new Set(accessories.filter(a => selectedConditionIdKeys.has(a.id.toLowerCase())).map(a => a.id)), [accessories, selectedConditionIdKeys]);

  const filteredTriggerAccessories = useMemo(() => {
    if (triggerCategory === 'sensor') return accessories.filter(a => a.isReachable && isSensorAccessory(a));
    if (triggerCategory === 'accessory') return accessories.filter(a => a.isReachable && !isSensorAccessory(a));
    return accessories.filter(a => a.isReachable);
  }, [accessories, triggerCategory]);

  const handlePickDevice = (accessoryId: string) => {
    const acc = accessories.find(a => a.id === accessoryId);
    if (!acc) return;
    if (selectedActionIdKeys.has(accessoryId.toLowerCase())) setActions(actions.filter(a => a.accessoryId.toLowerCase() !== accessoryId.toLowerCase()));
    else { setActions([...actions, { accessoryId, accessoryName: acc.name, characteristicType: '', targetValue: null }]); setOpenPart(`do-${accessoryId.toLowerCase()}`); }
  };

  const handlePickConditionDevice = (accessoryId: string) => {
    const acc = accessories.find(a => a.id === accessoryId);
    if (!acc) return;
    if (selectedConditionIdKeys.has(accessoryId.toLowerCase())) setConditions(conditions.filter(c => c.accessoryId.toLowerCase() !== accessoryId.toLowerCase()));
    else { setConditions([...conditions, { accessoryId, accessoryName: acc.name, characteristicType: '', operator: 'equal', value: true }]); setOpenPart(`cond-${conditions.length}`); }
  };

  // ── What each row says ────────────────────────────────────────────────────
  // A row is a sentence about what has been chosen; opening it shows the
  // controls that chose it. The sentence is built from the same state the
  // controls write, so it cannot say something other than what will be saved.
  const clock = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const whenRow: { title: string; detail: string; glyph: AutomationGlyph; empty?: boolean } = (() => {
    if (triggerCategory === 'time') {
      if (timeSubType === 'sun') {
        const amount = Math.abs(offsetMinutes);
        return {
          title: offsetMinutes === 0 ? `At ${sigEvent}` : `${amount} minute${amount === 1 ? '' : 's'} ${offsetMinutes < 0 ? 'before' : 'after'} ${sigEvent}`,
          detail: 'Sunrise or sunset',
          glyph: sigEvent === 'sunrise' ? 'sunrise' : 'sunset',
        };
      }
      const times = [{ hour, minute }, ...(recurrenceType === 'once' ? [] : extraTimes)].map(t => clock(t.hour, t.minute)).join(', ');
      const repeats = recurrenceType === 'once' ? `On ${triggerDate}` : recurrenceType === 'daily' ? 'Every day' : recurrenceType === 'weekly' ? 'Every week' : 'Weekdays';
      return { title: `${repeats} at ${times}`, detail: 'A time of day', glyph: 'clock' };
    }
    if (triggerCategory === 'accessory' || triggerCategory === 'sensor') {
      const kind = triggerCategory === 'sensor' ? 'A sensor' : 'An accessory';
      const accessoryName = triggerAccessory?.name || triggerAccessoryName;
      if (!accessoryName) return { title: triggerCategory === 'sensor' ? 'Choose a sensor' : 'Choose an accessory', detail: kind, glyph: 'accessory', empty: true };
      if (!triggerCharType) return { title: accessoryName, detail: 'Choose what it does', glyph: 'accessory', empty: true };
      const sentence = accessoryEvent(accessoryName, triggerCharType, triggerValue, triggerOperator);
      return {
        title: sentence.text.replace(/^When /, ''),
        detail: [triggerAccessory?.roomName, kind].filter(Boolean).join(' · '),
        glyph: sentence.glyph,
      };
    }
    return { title: 'Choose when it runs', detail: 'A time, an accessory or a sensor', glyph: 'none', empty: true };
  })();

  const toggleEnabled = async (checked: boolean) => {
    if (!automation) return;
    setEnabledOverride(checked);
    try {
      await setAutomationEnabled({ variables: { automationId: automation.id, enabled: checked, homeId } });
      onSaved?.({ keepOpen: true });
    } catch (error) {
      setEnabledOverride(null);
      toast.error('Could not update automation', { description: translateHomeKitError(error) });
    }
  };

  const handleDelete = async () => {
    if (!automation) return;
    try {
      await deleteAutomation({ variables: { automationId: automation.id, homeId } });
      setConfirmingDelete(false);
      onOpenChange(false);
      onSaved?.();
    } catch (error) {
      setConfirmingDelete(false);
      toast.error('Could not delete automation', { description: translateHomeKitError(error) });
    }
  };

  const WhenGlyph = AUTOMATION_GLYPHS[whenRow.glyph];
  const deviceIds = [...new Map(actions.filter(a => a.accessoryId).map(a => [a.accessoryId.toLowerCase(), a.accessoryId])).values()];

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No focus on open. Radix focused the first field — the name — and
          selected it, so on a phone the tap that opened an automation also
          raised the keyboard over it. The flow editor already opens this way. */}
      <DialogContent
        className="sm:max-w-lg max-h-[90vh] flex flex-col p-0 gap-0 bg-background text-foreground"
        data-testid="home-automation-editor"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogTitle className="sr-only">{isEditing ? 'Edit Automation' : 'Create Automation'}</DialogTitle>

        {/* Whose automation this is. The ✕ is DialogContent's own, top right,
            where every dialog in the app closes from; the row is padded to
            clear it. */}
        <div className="shrink-0 px-5 pt-4 pb-2 pr-14">
          <div className="text-base font-semibold">{isEditing ? 'Automation' : 'New automation'}</div>
          <div className="mt-0.5 flex items-center gap-1">
            <EngineLabel kind="homekit" />
            <InfoButton label="About Apple Home automations" className="h-4 w-4">
              <p>Runs on your home hub, so it keeps working when the Homecast relay is off.</p>
              {!isEditing && <p>Apple Home keeps what it does as a scene, which is made for you.</p>}
            </InfoButton>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-5 pt-2 space-y-5">
          {relayCannotEdit && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
              {/* The user is mid-save here, so the reason has to be present —
                  but one line, with the full path on hover. */}
              <p
                className="text-xs text-amber-700 dark:text-amber-300"
                title={`${homeEditPermissionFix(relayKind)} ${HOMEKIT_EDIT_PERMISSION_ALIAS}`}
              >
                View-only in Apple Home — can't save.
              </p>
            </div>
          )}

          <div>
            <Plate>
              <div className="flex items-center gap-3 px-4 py-3">
                <label className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-muted-foreground">Name</span>
                  <input
                    value={name}
                    onChange={(e) => { setName(e.target.value); setErrors({}); }}
                    placeholder="Name this automation"
                    aria-label="Automation name"
                    className="w-full bg-transparent text-sm font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
                  />
                </label>
                {isEditing && (
                  <Switch checked={isEnabled} onCheckedChange={toggleEnabled} disabled={relayCannotEdit} aria-label="Automation on" />
                )}
              </div>
            </Plate>
            {errors.name && <p className="mt-1.5 px-1 text-xs text-red-500">{errors.name}</p>}
          </div>

          {/* WHEN */}
          <section className="space-y-2" data-testid="home-automation-when">
            <SectionTitle>When</SectionTitle>
            <Plate>
              <EditorRow
                icon={WhenGlyph}
                title={whenRow.title}
                detail={conditionMode === 'locked' ? "Can't be changed here" : whenRow.detail}
                empty={whenRow.empty}
                open={openPart === 'when'}
                onClick={() => { if (conditionMode !== 'locked') togglePart('when'); }}
                testId="home-when-row"
              />
              {openPart === 'when' && conditionMode !== 'locked' && (
                <div className="space-y-4 border-t border-border/60 p-3">
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'time' as const, icon: Clock, label: 'A Time of Day', desc: 'Time or sunrise/sunset' },
                  { id: 'accessory' as const, icon: Lightbulb, label: 'An Accessory', desc: 'Is controlled' },
                  { id: 'sensor' as const, icon: Radio, label: 'A Sensor', desc: 'Detects something' },
                ]).map(({ id, icon: Icon, label, desc }) => (
                  <button key={id} onClick={() => setTriggerCategory(id)}
                    className={`flex flex-col items-center gap-1 p-3 rounded-xl border text-center transition-colors ${triggerCategory === id ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'}`}>
                    <Icon className={`h-5 w-5 ${triggerCategory === id ? 'text-primary' : 'text-muted-foreground'}`} />
                    <span className="text-[11px] font-medium leading-tight">{label}</span>
                    <span className="text-[10px] text-muted-foreground leading-tight">{desc}</span>
                  </button>
                ))}
              </div>

              {/* TIME TRIGGER CONFIG */}
              {triggerCategory === 'time' && (
                <div className="space-y-3 pt-1">
                  {/* Sub-type toggle */}
                  <div className="flex gap-1.5">
                    <Button variant={timeSubType === 'specific' ? 'default' : 'outline'} size="sm" className="flex-1 h-8 text-xs" onClick={() => setTimeSubType('specific')}>Specific Time</Button>
                    <Button variant={timeSubType === 'sun' ? 'default' : 'outline'} size="sm" className="flex-1 h-8 text-xs" onClick={() => setTimeSubType('sun')}>Sunrise / Sunset</Button>
                  </div>

                  {timeSubType === 'specific' && (
                    <>
                      <div className="flex items-center gap-2 justify-center">
                        <Select value={String(hour)} onValueChange={(v) => setHour(Number(v))}><SelectTrigger className="h-10 w-20 text-center"><SelectValue /></SelectTrigger><SelectContent>{Array.from({ length: 24 }, (_, i) => (<SelectItem key={i} value={String(i)}>{String(i).padStart(2, '0')}</SelectItem>))}</SelectContent></Select>
                        <span className="font-bold">:</span>
                        <Select value={String(minute)} onValueChange={(v) => setMinute(Number(v))}><SelectTrigger className="h-10 w-20 text-center"><SelectValue /></SelectTrigger><SelectContent>{Array.from({ length: 60 }, (_, i) => (<SelectItem key={i} value={String(i)}>{String(i).padStart(2, '0')}</SelectItem>))}</SelectContent></Select>
                        {/* Spacer matching the extras' remove button keeps the columns aligned */}
                        {recurrenceType !== 'once' && extraTimes.length > 0 && <span className="w-6" />}
                      </div>
                      {recurrenceType !== 'once' && extraTimes.map((t, idx) => (
                        <div key={idx} className="flex items-center gap-2 justify-center">
                          <Select value={String(t.hour)} onValueChange={(v) => setExtraTimes(prev => prev.map((p, i) => i === idx ? { ...p, hour: Number(v) } : p))}><SelectTrigger className="h-10 w-20 text-center"><SelectValue /></SelectTrigger><SelectContent>{Array.from({ length: 24 }, (_, i) => (<SelectItem key={i} value={String(i)}>{String(i).padStart(2, '0')}</SelectItem>))}</SelectContent></Select>
                          <span className="font-bold">:</span>
                          <Select value={String(t.minute)} onValueChange={(v) => setExtraTimes(prev => prev.map((p, i) => i === idx ? { ...p, minute: Number(v) } : p))}><SelectTrigger className="h-10 w-20 text-center"><SelectValue /></SelectTrigger><SelectContent>{Array.from({ length: 60 }, (_, i) => (<SelectItem key={i} value={String(i)}>{String(i).padStart(2, '0')}</SelectItem>))}</SelectContent></Select>
                          <button onClick={() => setExtraTimes(prev => prev.filter((_, i) => i !== idx))} className="p-1 w-6 text-muted-foreground hover:text-red-500" title="Remove time">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                      {recurrenceType !== 'once' && (
                        <Button variant="ghost" size="sm" className="h-7 text-xs w-full"
                          onClick={() => setExtraTimes(prev => [...prev, { hour: Math.min(23, (prev.length > 0 ? prev[prev.length - 1].hour : hour) + 1), minute }])}>
                          <Plus className="h-3 w-3 mr-1" /> Add time
                        </Button>
                      )}
                      <div className="flex gap-1.5">
                        {(['once', 'daily', 'weekly', 'weekdays'] as const).map(r => (
                          <Button key={r} variant={recurrenceType === r ? 'default' : 'outline'} size="sm" className="flex-1 h-8 text-xs" onClick={() => setRecurrenceType(r)}>
                            {r === 'once' ? 'Once' : r === 'daily' ? 'Daily' : r === 'weekly' ? 'Weekly' : 'Weekdays'}
                          </Button>
                        ))}
                      </div>
                      {recurrenceType === 'once' && (
                        <Input type="date" value={triggerDate} onChange={(e) => setTriggerDate(e.target.value)} className="h-10" />
                      )}
                    </>
                  )}

                  {timeSubType === 'sun' && (
                    <>
                      <div className="flex gap-2">
                        <button onClick={() => setSigEvent('sunrise')} className={`flex-1 flex flex-col items-center gap-1 p-3 rounded-xl border transition-colors ${sigEvent === 'sunrise' ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'}`}>
                          <Sunrise className={`h-5 w-5 ${sigEvent === 'sunrise' ? 'text-orange-500' : 'text-muted-foreground'}`} /><span className="text-xs font-medium">Sunrise</span>
                        </button>
                        <button onClick={() => setSigEvent('sunset')} className={`flex-1 flex flex-col items-center gap-1 p-3 rounded-xl border transition-colors ${sigEvent === 'sunset' ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'}`}>
                          <Sunrise className={`h-5 w-5 rotate-180 ${sigEvent === 'sunset' ? 'text-orange-500' : 'text-muted-foreground'}`} /><span className="text-xs font-medium">Sunset</span>
                        </button>
                      </div>
                      <Slider value={[offsetMinutes]} min={-60} max={60} step={5} onValueChange={([v]) => setOffsetMinutes(v)} />
                      <p className="text-xs text-center text-muted-foreground">{offsetMinutes === 0 ? `At ${sigEvent}` : `${Math.abs(offsetMinutes)} min ${offsetMinutes < 0 ? 'before' : 'after'} ${sigEvent}`}</p>
                    </>
                  )}
                </div>
              )}

              {/* ACCESSORY / SENSOR TRIGGER CONFIG */}
              {(triggerCategory === 'accessory' || triggerCategory === 'sensor') && (
                <div className="space-y-3 pt-1">
                  {isEditing && !triggerAccessoryId && !triggerAccessoryName && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-50/80 dark:bg-amber-950/20 p-2.5">
                      <span className="text-amber-500 shrink-0 text-sm">!</span>
                      <p className="text-xs text-amber-700 dark:text-amber-300">Set in Apple Home — details hidden</p>
                      <InfoButton label="About this trigger" className="h-4 w-4">
                        <p>This trigger was made in the Apple Home app, which does not share its details with other apps. Choose a new {triggerCategory} below to replace it.</p>
                      </InfoButton>
                    </div>
                  )}
                  <button
                    onClick={() => setPickingTriggerDevice(true)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm text-left hover:bg-muted/50 transition-colors"
                  >
                    {triggerAccessory?.name || triggerAccessoryName || <span className="text-muted-foreground">Select {triggerCategory === 'sensor' ? 'a sensor' : 'an accessory'}...</span>}
                  </button>
                  {triggerAccessoryId && (() => {
                    const BOOL_CHAR_TYPES = ['power_state', 'on', 'active', 'lock_target_state', 'lock_current_state',
                      'motion_detected', 'occupancy_detected', 'smoke_detected', 'carbon_monoxide_detected',
                      'leak_detected', 'contact_sensor_state', 'obstruction_detected', 'status_low_battery', 'mute'];
                    const isBoolChar = triggerCharType ? BOOL_CHAR_TYPES.includes(triggerCharType) : false;
                    const isSensorBool = triggerCategory === 'sensor' && isBoolChar;
                    const isAccessoryBool = triggerCategory === 'accessory' && isBoolChar;

                    return (
                      <>
                        <Select value={triggerCharType} onValueChange={(type) => {
                          setTriggerCharType(type);
                          const isBool = BOOL_CHAR_TYPES.includes(type);
                          const currentVal = getCurrentCharValue(triggerAccessory, type);
                          setTriggerValue(isBool ? (currentVal ?? true) : (currentVal ?? null));
                        }}>
                          <SelectTrigger className="h-10"><SelectValue placeholder={triggerCategory === 'sensor' ? 'What does it detect?' : 'What changes?'} /></SelectTrigger>
                          <SelectContent>
                            {triggerChars.length > 0
                              ? triggerChars.map(c => (<SelectItem key={c.type} value={c.type}>{c.label}</SelectItem>))
                              : triggerCharType
                                ? <SelectItem value={triggerCharType}>{charLabel(triggerCharType)}</SelectItem>
                                : null}
                          </SelectContent>
                        </Select>
                        {triggerCharType && (isSensorBool || isAccessoryBool) && (
                          <div className="flex gap-2">
                            <Button variant={triggerValue === true || triggerValue === 1 ? 'default' : 'outline'} size="sm" className="flex-1 h-9" onClick={() => setTriggerValue(true)}>
                              {isSensorBool ? 'Detected' : 'Turns On'}
                            </Button>
                            <Button variant={triggerValue === false || triggerValue === 0 ? 'default' : 'outline'} size="sm" className="flex-1 h-9" onClick={() => setTriggerValue(false)}>
                              {isSensorBool ? 'Not Detected' : 'Turns Off'}
                            </Button>
                          </div>
                        )}
                        {triggerCharType && !isBoolChar && (
                          <div className="space-y-2">
                            <Label className="text-xs text-muted-foreground">Runs when the value is</Label>
                            <div className="flex gap-1.5">
                              {([
                                { id: 'greater' as const, label: 'Above' },
                                { id: 'equal' as const, label: 'Equal to' },
                                { id: 'less' as const, label: 'Below' },
                              ]).map(({ id, label }) => (
                                <Button key={id} variant={triggerOperator === id ? 'default' : 'outline'} size="sm" className="flex-1 h-8 text-xs" onClick={() => setTriggerOperator(id)}>
                                  {label}
                                </Button>
                              ))}
                            </div>
                            <Input
                              type="number"
                              value={String(triggerValue ?? '')}
                              onChange={(e) => setTriggerValue(e.target.value ? Number(e.target.value) : null)}
                              placeholder="e.g. 25"
                              className="h-10"
                            />
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}
                </div>
              )}
            </Plate>
          </section>

          {/* ONLY IF */}
          <section className="space-y-2" data-testid="home-automation-only-if">
            <SectionTitle>Only if</SectionTitle>
            {conditionMode !== 'rows' ? (
              <Plate>
                <div className="space-y-2 px-4 py-3" data-testid="home-conditions-kept" data-mode={conditionMode}>
                  <div className="flex items-center gap-1">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {conditionMode === 'locked'
                        ? (conditionsCombinationUnknown(automation?.trigger) ? 'All or any of these — unknown' : 'Set in Apple Home')
                        : conditionsRead.length > 1 ? 'All of these' : 'Set in Apple Home'}
                    </p>
                    <InfoButton label="About these conditions" className="h-4 w-4">
                      {conditionMode === 'kept' && (
                        <p>Homecast keeps these exactly as they are when you save. Change them in the Apple Home app.</p>
                      )}
                      {conditionMode === 'locked' && conditionsCombinationUnknown(automation?.trigger) && (
                        <p>The Homecast app on the relay Mac is too old to say whether all of these must be true or just one, so when this runs can't be changed here. Update Homecast on the Mac, or change it in the Apple Home app. Its name and what it does can still be changed.</p>
                      )}
                      {conditionMode === 'locked' && !conditionsCombinationUnknown(automation?.trigger) && (
                        <p>Homecast can't save these conditions back as they are, so when this runs can only be changed in the Apple Home app. Its name and what it does can still be changed here.</p>
                      )}
                    </InfoButton>
                  </div>
                  <ConditionTree conditions={conditionsRead} />
                </div>
              </Plate>
            ) : (
            <Plate>
              {conditions.length === 0 && (
                <p className="px-4 pt-3 text-xs text-muted-foreground">None</p>
              )}
              {conditions.map((cond, i) => {
                const acc = findAccessoryById(accessories, cond.accessoryId);
                const chars = getReadableChars(acc);
                const selectedChar = chars.find(c => c.type === cond.characteristicType);
                const BOOL_COND_TYPES = ['power_state', 'on', 'active', 'lock_target_state', 'lock_current_state',
                  'motion_detected', 'occupancy_detected', 'smoke_detected', 'carbon_monoxide_detected',
                  'leak_detected', 'contact_sensor_state', 'obstruction_detected', 'status_low_battery', 'mute'];
                const isBoolCond = cond.characteristicType ? BOOL_COND_TYPES.includes(cond.characteristicType) : selectedChar?.isBool ?? false;
                const updateCond = (updates: Partial<ConditionData>) => { const next = [...conditions]; next[i] = { ...next[i], ...updates }; setConditions(next); };

                const part = `cond-${i}`;
                const sentence = conditionSentence(acc?.name || cond.accessoryName, cond.characteristicType, cond.value, cond.operator);
                const ConditionGlyph = AUTOMATION_GLYPHS[sentence.glyph];

                return (
                  <div key={i} className={i > 0 ? 'border-t border-border/60' : ''}>
                    <EditorRow
                      icon={ConditionGlyph}
                      title={cond.characteristicType ? sentence.text : (acc?.name || cond.accessoryName)}
                      detail={cond.characteristicType ? (acc?.roomName ?? '') : 'Choose what has to be true'}
                      empty={!cond.characteristicType}
                      open={openPart === part}
                      onClick={() => togglePart(part)}
                      testId="home-condition-row"
                    />
                    {openPart === part && (
                      <div className="space-y-3 border-t border-border/60 p-3">
                    {!acc && <AccessoryNotHere ready={accessoriesReady} />}
                    {acc && <Select value={cond.characteristicType} onValueChange={(type) => {
                      const isBool = BOOL_COND_TYPES.includes(type);
                      const currentVal = getCurrentCharValue(acc, type);
                      updateCond({ characteristicType: type, value: isBool ? (currentVal ?? true) : (currentVal ?? null) });
                    }}>
                      <SelectTrigger className="h-10"><SelectValue placeholder="Property" /></SelectTrigger>
                      <SelectContent>
                        {chars.map(c => (<SelectItem key={c.type} value={c.type}>{c.label}</SelectItem>))}
                        {cond.characteristicType && !selectedChar && (
                          <SelectItem value={cond.characteristicType}>{charLabel(cond.characteristicType)}</SelectItem>
                        )}
                      </SelectContent>
                    </Select>}
                    {acc && cond.characteristicType && isBoolCond && (
                      <div className="flex gap-2">
                        <Button variant={cond.value === true || cond.value === 1 ? 'default' : 'outline'} size="sm" className="flex-1 h-9" onClick={() => updateCond({ value: true })}>On</Button>
                        <Button variant={cond.value === false || cond.value === 0 ? 'default' : 'outline'} size="sm" className="flex-1 h-9" onClick={() => updateCond({ value: false })}>Off</Button>
                      </div>
                    )}
                    {acc && cond.characteristicType && !isBoolCond && (
                      <div className="space-y-2">
                        <div className="flex gap-1.5">
                          {([
                            { id: 'greater' as const, label: 'Above' },
                            { id: 'equal' as const, label: 'Equal to' },
                            { id: 'less' as const, label: 'Below' },
                          ]).map(({ id, label }) => (
                            <Button key={id} variant={cond.operator === id ? 'default' : 'outline'} size="sm" className="flex-1 h-8 text-xs" onClick={() => updateCond({ operator: id })}>
                              {label}
                            </Button>
                          ))}
                        </div>
                        <Input
                          type="number"
                          value={String(cond.value ?? '')}
                          onChange={(e) => updateCond({ value: e.target.value ? Number(e.target.value) : null })}
                          placeholder="e.g. 25"
                          className="h-10"
                        />
                      </div>
                    )}
                        <button type="button" onClick={() => { setConditions(conditions.filter((_, j) => j !== i)); setOpenPart(null); }} className="text-xs font-semibold text-destructive">
                          Remove this condition
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              <div className={conditions.length > 0 ? 'border-t border-border/60' : ''}>
                <AddLine label="Add a condition" onClick={() => setAddingConditionDevice(true)} testId="home-add-condition" />
              </div>
            </Plate>
            )}
          </section>

          {/* DO */}
          <section className="space-y-2" data-testid="home-automation-do">
            <SectionTitle>Do</SectionTitle>
            <Plate>
              {deviceIds.map((deviceId, d) => {
                  const deviceActions = actions.filter(a => a.accessoryId.toLowerCase() === deviceId.toLowerCase());
                  const acc = findAccessoryById(accessories, deviceId);
                  const chars = getWritableCharacteristics(acc);
                  const usedCharTypes = new Set(deviceActions.map(a => a.characteristicType).filter(Boolean));
                  const availableChars = chars.filter(c => !usedCharTypes.has(c.type));

                const part = `do-${deviceId.toLowerCase()}`;
                const does = deviceActions.map(a => actionPhrase(a.characteristicType, a.targetValue)).filter(Boolean).join(', ');
                const ActionGlyph = AUTOMATION_GLYPHS[glyphForAction(deviceActions[0]?.characteristicType)];

                return (
                  <div key={deviceId} className={d > 0 ? 'border-t border-border/60' : ''}>
                    <EditorRow
                      icon={ActionGlyph}
                      title={acc?.name || deviceActions[0]?.accessoryName || 'Unknown accessory'}
                      detail={acc?.roomName ?? ''}
                      value={does || 'Choose what to do'}
                      empty={!does}
                      open={openPart === part}
                      onClick={() => togglePart(part)}
                      testId="home-action-row"
                    />
                    {openPart === part && (
                      <div className="space-y-2 border-t border-border/60 p-3">
                      {!acc && <AccessoryNotHere ready={accessoriesReady} />}
                      {acc && deviceActions.map((action, j) => {
                        const idx = actions.indexOf(action);
                        const selectedChar = chars.find(c => c.type === action.characteristicType);
                        const updateAction = (updates: Partial<ActionData>) => { const next = [...actions]; next[idx] = { ...next[idx], ...updates }; setActions(next); setErrors({}); };

                        return (
                          <div key={j} className="flex items-center gap-2 flex-wrap">
                            <Select value={action.characteristicType} onValueChange={(type) => { const c = chars.find(x => x.type === type); updateAction({ characteristicType: type, targetValue: defaultValueFor(c) }); }}>
                              <SelectTrigger className="h-7 text-xs w-auto min-w-[120px]"><SelectValue placeholder="Property" /></SelectTrigger>
                              <SelectContent>
                                {chars.map(c => (<SelectItem key={c.type} value={c.type} className="text-xs">{c.label}</SelectItem>))}
                                {/* What it sets now, even if the accessory no longer offers it — never a blank menu. */}
                                {action.characteristicType && !selectedChar && (
                                  <SelectItem value={action.characteristicType} className="text-xs">{charLabel(action.characteristicType)}</SelectItem>
                                )}
                              </SelectContent>
                            </Select>
                            {selectedChar && (
                              <div className="ml-auto min-w-[140px] flex-1">
                                <CharacteristicValueInput char={selectedChar} value={action.targetValue} onChange={(v) => updateAction({ targetValue: v })} />
                              </div>
                            )}
                            {deviceActions.length > 1 && (
                              <button onClick={() => setActions(actions.filter((_, k) => k !== idx))} className="text-muted-foreground hover:text-foreground"><X className="h-3 w-3" /></button>
                            )}
                          </div>
                        );
                      })}

                      {acc && availableChars.length > 0 && (
                        <button onClick={() => setActions([...actions, { accessoryId: deviceId, accessoryName: deviceActions[0]?.accessoryName || '', characteristicType: availableChars[0].type, targetValue: defaultValueFor(availableChars[0]) }])}
                          className="text-xs text-muted-foreground hover:text-foreground transition-colors">+ Add property</button>
                      )}
                        <div>
                          <button type="button" onClick={() => { setActions(actions.filter(a => a.accessoryId.toLowerCase() !== deviceId.toLowerCase())); setOpenPart(null); }} className="text-xs font-semibold text-destructive">
                            Remove this accessory
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <div className={deviceIds.length > 0 ? 'border-t border-border/60' : ''}>
                <AddLine label="Add an accessory" onClick={() => setAddingDevice(true)} testId="home-add-action" />
              </div>
            </Plate>
            {errors.actions && <p className="px-1 text-xs text-red-500">{errors.actions}</p>}
            {errors.save && <p className="px-1 text-xs text-red-500">{errors.save}</p>}
          </section>
        </div>

        {/* Delete on the left, well away from Save. Save is always here: it
            used to appear only on the last of three tabs. */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-t border-border/60 px-4 py-3">
          {isEditing ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={relayCannotEdit}
              className="text-sm font-semibold text-red-500 disabled:opacity-40 dark:text-red-400"
              data-testid="home-delete-automation"
            >
              Delete Automation
            </button>
          ) : <span />}
          <Button size="sm" className="rounded-full px-5" onClick={handleSave} disabled={saving || relayCannotEdit || (isEditing && !isDirty)}>
            {saving && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
            {isEditing ? 'Save' : 'Create'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this automation?</AlertDialogTitle>
          <AlertDialogDescription>
            “{name}” is removed from Apple Home as well. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={handleDelete}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    {/* Picker dialogs */}
    <Dialog open={pickingTriggerDevice} onOpenChange={setPickingTriggerDevice}>
      <DialogContent className="max-w-[95%] sm:max-w-[500px] max-h-[85vh] flex flex-col p-0 gap-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">Choose the accessory to watch</DialogTitle>
        <AccessoryPicker accessories={filteredTriggerAccessories} homes={homes} selectedIds={new Set(triggerAccessoryId ? [triggerAccessoryId] : [])} onToggle={(id) => {
          if (triggerAccessoryId === id) { setTriggerAccessoryId(''); setTriggerAccessoryName(''); }
          else { setTriggerAccessoryId(id); setTriggerAccessoryName(accessories.find(a => a.id === id)?.name ?? ''); }
          setTriggerCharType(''); setPickingTriggerDevice(false);
        }} />
      </DialogContent>
    </Dialog>

    <Dialog open={addingDevice} onOpenChange={setAddingDevice}>
      <DialogContent className="max-w-[95%] sm:max-w-[500px] max-h-[85vh] flex flex-col p-0 gap-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">Add accessories</DialogTitle>
        <AccessoryPicker accessories={accessories} homes={homes} selectedIds={selectedActionIds} onToggle={handlePickDevice} />
        <div className="shrink-0 px-4 py-3 border-t flex justify-end">
          <Button size="sm" onClick={() => setAddingDevice(false)}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={addingConditionDevice} onOpenChange={setAddingConditionDevice}>
      <DialogContent className="max-w-[95%] sm:max-w-[500px] max-h-[85vh] flex flex-col p-0 gap-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">Choose an accessory for the condition</DialogTitle>
        <AccessoryPicker accessories={accessories} homes={homes} selectedIds={selectedConditionIds} onToggle={handlePickConditionDevice} />
        <div className="shrink-0 px-4 py-3 border-t flex justify-end">
          <Button size="sm" onClick={() => setAddingConditionDevice(false)}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
