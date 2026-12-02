import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Check, FlaskConical, Loader2, Plus, Trash2, X, Zap } from 'lucide-react';
import { AccessoryPicker, getAccessoryIcon } from '@/components/AccessoryPicker';
import { CharacteristicValueInput } from '@/components/automations/CharacteristicValueInput';
import {
  defaultValueFor, describeValue, findAccessoryById, getWritableCharacteristics,
  primaryWritableChar, type WritableChar,
} from '@/components/automations/characteristics';
import { charLabel } from '@/components/automations/format';
import { cn } from '@/lib/utils';
import { isBuiltInScene } from '@/lib/scenes';
import { inferSceneRoom } from '@/lib/scene-rooms';
import {
  SCENE_COLOR_ORDER, SCENE_ICON_ORDER, type SceneStyle,
} from '@/lib/scene-style';
import {
  SCENE_COLOR_NAMES, SCENE_ICON_NAMES, SCENE_ICONS, sceneColors,
} from './scene-icons';
import {
  canJoinScene, defaultSceneStyle, parseSceneActions, withCurrentValues, type SceneActionData,
} from './scene-state';
import { GET_ACCESSORIES, GET_HOMES } from '@/lib/graphql/queries';
import { CREATE_SCENE, UPDATE_SCENE } from '@/lib/graphql/mutations';
import { translateHomeKitError, homeEditPermissionFix } from '@/lib/homekit-errors';
import { useHomeRelayKind } from '@/hooks/useRelayCannotEdit';
import { getDisplayName } from '@/lib/graphql/types';
import type { HomeKitAccessory, HomeKitHome, HomeKitScene } from '@/lib/graphql/types';

type ActionData = SceneActionData;

/** How a scene is drawn and where — Homecast's own, saved to the home's layout. */
export interface SceneAppearance {
  /** What the user picked, or undefined to keep following the scene's contents. */
  style?: SceneStyle;
  /** The default at the moment of saving, so only a real choice is stored. */
  fallback: SceneStyle;
  /** 'automatic', 'home', or a room id. */
  place: string;
}

interface SceneFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homeId: string;
  /** When set, edit this scene; otherwise create a new one. */
  scene?: HomeKitScene | null;
  /** A new scene's starting actions — "From how the home is now". */
  initialActions?: ActionData[];
  onSaved?: () => void;
  /** Shown as a Delete button when editing a deletable scene. */
  onDelete?: () => void;
  /** Rooms the scene can be shown in. */
  rooms?: { id: string; name: string }[];
  /** The icon and colour already chosen for this scene, if any were. */
  pickedStyle?: SceneStyle | null;
  /** Where it is shown now: 'automatic', 'home', or a room id. */
  place?: string;
  /**
   * Save the icon, colour and placement. Absent where the home's layout cannot
   * be written — then none of the three is offered.
   */
  onSaveAppearance?: (sceneId: string, appearance: SceneAppearance) => void;
  /** Run the actions as they stand, without saving. Absent ⇒ no Test button. */
  onTest?: (name: string, actions: ActionData[]) => Promise<void>;
}

/**
 * One card per accessory, listing the properties this scene sets on it.
 * Grouping by accessory matches how people describe a scene ("kitchen lights
 * at 30%") and keeps repeat trips through the picker down to one. The cards
 * sit under their room's heading, which is why the room is not repeated on
 * each.
 */
function DeviceActionCard({ accessory, accessoryId, actions, chars, readOnly, onChange, onRemove }: {
  accessory: HomeKitAccessory | undefined;
  accessoryId: string;
  actions: ActionData[];
  chars: WritableChar[];
  readOnly: boolean;
  onChange: (next: ActionData[]) => void;
  onRemove: () => void;
}) {
  const Icon = accessory ? getAccessoryIcon(accessory) : Zap;
  const usedTypes = new Set(actions.map(a => a.characteristicType));
  const unusedChars = chars.filter(c => !usedTypes.has(c.type));
  const name = accessory
    ? getDisplayName(accessory.name, accessory.roomName)
    : actions.find(a => a.accessoryName)?.accessoryName ?? 'Unknown accessory';

  const updateAction = (index: number, updates: Partial<ActionData>) => {
    onChange(actions.map((a, i) => i === index ? { ...a, ...updates } : a));
  };

  return (
    <div className="rounded-xl border p-3 space-y-2.5">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{name}</p>
        {!readOnly && (
          <button
            onClick={onRemove}
            aria-label={`Remove ${accessory?.name ?? name}`}
            className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {actions.map((action, index) => {
        const char = chars.find(c => c.type === action.characteristicType);

        if (readOnly) {
          return (
            <div key={index} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">{char?.label ?? charLabel(action.characteristicType)}</span>
              <span className="font-medium">{describeValue(char, action.targetValue, action.characteristicType)}</span>
            </div>
          );
        }

        return (
          <div key={index} className="flex items-center gap-2">
            {chars.length > 1 ? (
              <Select
                value={action.characteristicType}
                onValueChange={(type) => {
                  const next = chars.find(c => c.type === type);
                  updateAction(index, { characteristicType: type, targetValue: defaultValueFor(next) });
                }}
              >
                <SelectTrigger className="h-7 w-auto min-w-[130px] text-xs" data-testid="characteristic-select">
                  <SelectValue placeholder="Property" />
                </SelectTrigger>
                <SelectContent>
                  {chars.map(c => (
                    <SelectItem
                      key={c.type}
                      value={c.type}
                      className="text-xs"
                      disabled={c.type !== action.characteristicType && usedTypes.has(c.type)}
                    >
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-xs text-muted-foreground">{char?.label ?? charLabel(action.characteristicType)}</span>
            )}
            <div className="ml-auto min-w-[140px] flex-1">
              <CharacteristicValueInput
                char={char}
                value={action.targetValue}
                onChange={(v) => updateAction(index, { targetValue: v })}
              />
            </div>
            {actions.length > 1 && (
              <button
                onClick={() => onChange(actions.filter((_, i) => i !== index))}
                aria-label={`Remove ${char?.label ?? 'property'}`}
                className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      })}

      {!readOnly && unusedChars.length > 0 && (
        <button
          onClick={() => onChange([...actions, {
            accessoryId,
            characteristicType: unusedChars[0].type,
            targetValue: defaultValueFor(unusedChars[0]),
            accessoryName: actions.find(a => a.accessoryName)?.accessoryName,
          }])}
          className="text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          + Add property
        </button>
      )}
    </div>
  );
}

/** Icon and colour, as two rows of buttons. */
function StylePicker({ style, onChange }: { style: SceneStyle; onChange: (next: SceneStyle) => void }) {
  return (
    <div className="space-y-2.5 rounded-xl border p-3" data-testid="scene-style-picker">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
        {SCENE_ICON_ORDER.map(icon => {
          const Icon = SCENE_ICONS[icon];
          const chosen = icon === style.icon;
          return (
            <button
              key={icon}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={SCENE_ICON_NAMES[icon]}
              title={SCENE_ICON_NAMES[icon]}
              onClick={() => onChange({ ...style, icon })}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-full transition-colors',
                chosen ? 'bg-foreground text-background' : 'bg-muted text-foreground hover:bg-muted/70',
              )}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
        {SCENE_COLOR_ORDER.map(color => {
          const chosen = color === style.color;
          const colors = sceneColors(color);
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={SCENE_COLOR_NAMES[color]}
              title={SCENE_COLOR_NAMES[color]}
              onClick={() => onChange({ ...style, color })}
              className={cn(
                'flex h-6 w-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow',
                colors.bg, colors.text,
                chosen && 'ring-2 ring-foreground',
              )}
            >
              {/* A tick as well as the ring, so the choice does not rest on
                  telling two rings apart. */}
              {chosen && <Check className="h-3.5 w-3.5" aria-hidden />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SceneFormDialog({
  open, onOpenChange, homeId, scene, initialActions, onSaved, onDelete,
  rooms = [], pickedStyle = null, place: initialPlace = 'automatic', onSaveAppearance, onTest,
}: SceneFormDialogProps) {
  const isEditing = !!scene;
  // Automation-owned and built-in scenes can't be modified — show actions read-only
  const builtIn = isBuiltInScene(scene);
  const [name, setName] = useState('');
  const [actions, setActions] = useState<ActionData[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [pickingDevices, setPickingDevices] = useState(false);
  /** What the user has picked, or null while the icon still follows the scene's contents. */
  const [picked, setPicked] = useState<SceneStyle | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [place, setPlace] = useState('automatic');

  const { data: accessoriesData } = useQuery<{ accessories: HomeKitAccessory[] }>(GET_ACCESSORIES, {
    variables: { homeId },
    skip: !open || !homeId,
    fetchPolicy: 'cache-first',
  });
  const { data: homesData } = useQuery<{ homes: HomeKitHome[] }>(GET_HOMES, {
    skip: !open,
    fetchPolicy: 'cache-first',
  });
  const accessories = useMemo(() => accessoriesData?.accessories ?? [], [accessoriesData]);
  // Scenes are scoped to one home, so the picker only ever filters within it.
  const homes = useMemo(
    () => (homesData?.homes ?? []).filter(h => h.id === homeId),
    [homesData, homeId],
  );

  // Third reason a scene is read-only, alongside built-in and automation-owned:
  // the relay's Apple ID only has view-only access to the home. Reuses the
  // query the accessory picker already runs, so it costs no extra fetch.
  // `=== false` only — older relays don't report isAdmin at all.
  const relayCannotEdit = homes[0]?.isAdmin === false;
  const readOnly = !!scene?.automationName || builtIn || relayCannotEdit;
  // Which relay serves this home decides who the user grants access to.
  const relayKind = useHomeRelayKind(relayCannotEdit ? homeId : undefined);

  const [createScene] = useMutation(CREATE_SCENE);
  const [updateScene] = useMutation(UPDATE_SCENE);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPickingDevices(false);
    setPicked(pickedStyle);
    setPlace(initialPlace);
    setPickerOpen(false);
    if (scene) {
      setName(scene.name);
      setActions(parseSceneActions(scene));
    } else {
      setName('');
      setActions(initialActions ?? []);
    }
    // Only when the dialog opens or its subject changes: the picked style and
    // placement are seeds, and re-seeding on every layout echo would throw
    // away what is being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scene]);

  // Writable characteristics per accessory, computed once for the accessories in play
  const charsByAccessory = useMemo(() => {
    const map = new Map<string, WritableChar[]>();
    for (const accessory of accessories) map.set(accessory.id, getWritableCharacteristics(accessory));
    return map;
  }, [accessories]);

  // A scene sets accessory state, so anything with nothing settable — sensors,
  // bridges — would just be a dead row in the picker. So would a virtual
  // accessory: it is not in Apple Home, where the scene is saved.
  const controllableAccessories = useMemo(
    () => accessories.filter(a => canJoinScene(a) && (charsByAccessory.get(a.id)?.length ?? 0) > 0),
    [accessories, charsByAccessory],
  );

  const deviceIds = useMemo(
    () => [...new Set(actions.map(a => a.accessoryId).filter(Boolean))],
    [actions],
  );
  const selectedIds = useMemo(() => new Set(deviceIds), [deviceIds]);

  /**
   * The accessories in the scene, under the room each is in.
   *
   * Rooms in the order they first appear, so adding a lamp does not reshuffle
   * the form; an accessory with no room, or one the list does not hold, goes
   * in an unheaded group at the end.
   */
  const groups = useMemo(() => {
    const byRoom = new Map<string, string[]>();
    for (const deviceId of deviceIds) {
      const room = findAccessoryById(accessories, deviceId)?.roomName ?? '';
      byRoom.set(room, [...(byRoom.get(room) ?? []), deviceId]);
    }
    return [...byRoom.entries()].sort((a, b) => Number(a[0] === '') - Number(b[0] === ''));
  }, [deviceIds, accessories]);

  // The scene as the form currently has it, for everything that is derived
  // from a scene's contents: its default icon, and where Automatic puts it.
  const draft = useMemo(() => ({
    id: scene?.id ?? '', name, actionCount: actions.length, actions,
    actionSetType: scene?.actionSetType,
  }) as unknown as HomeKitScene, [scene?.id, scene?.actionSetType, name, actions]);
  const fallbackStyle = useMemo(() => defaultSceneStyle(draft, accessories), [draft, accessories]);
  const style = picked ?? fallbackStyle;
  const automaticRoom = useMemo(() => {
    const roomId = inferSceneRoom(draft, accessories, rooms);
    return rooms.find(r => r.id === roomId)?.name ?? 'Scenes';
  }, [draft, accessories, rooms]);

  const StyleIcon = SCENE_ICONS[style.icon];
  const styleColors = sceneColors(style.color);

  /** Swap an accessory's actions in place so its card doesn't jump on every edit. */
  const replaceDeviceActions = (accessoryId: string, next: ActionData[]) => {
    setActions(prev => {
      const out: ActionData[] = [];
      let inserted = false;
      for (const action of prev) {
        if (action.accessoryId !== accessoryId) { out.push(action); continue; }
        if (!inserted) { out.push(...next); inserted = true; }
      }
      if (!inserted) out.push(...next);
      return out;
    });
  };

  const toggleDevice = (accessoryId: string) => {
    if (selectedIds.has(accessoryId)) {
      setActions(prev => prev.filter(a => a.accessoryId !== accessoryId));
      return;
    }
    const chars = charsByAccessory.get(accessoryId) ?? [];
    const primary = primaryWritableChar(chars);
    if (!primary) return;
    setActions(prev => [...prev, {
      accessoryId,
      characteristicType: primary.type,
      targetValue: defaultValueFor(primary),
    }]);
    setError(null);
  };

  const validActions = () => actions
    .filter(a => a.accessoryId && a.characteristicType && a.targetValue != null);

  const saveAppearance = (sceneId: string | undefined) => {
    if (!sceneId || !onSaveAppearance) return;
    onSaveAppearance(sceneId, { style: picked ?? undefined, fallback: fallbackStyle, place });
  };

  const handleSave = async () => {
    // A scene whose contents belong to Apple Home still has an icon and a
    // place, and those are the only things there are to save here.
    if (readOnly) {
      saveAppearance(scene?.id);
      onOpenChange(false);
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) { setError('Name is required'); return; }
    // HomeKit rejects names not ending with a letter or number
    if (!/[\p{L}\p{N}]$/u.test(trimmed)) {
      setError('Scene names must end with a letter or number (no trailing punctuation)');
      return;
    }
    // `accessoryName` is display-only — the relay names the accessory itself.
    const toSend = validActions()
      .map(({ accessoryId, characteristicType, targetValue }) => ({ accessoryId, characteristicType, targetValue }));
    if (toSend.length === 0) { setError('Add at least one accessory'); return; }

    setSaving(true);
    setError(null);
    try {
      if (isEditing && scene) {
        await updateScene({ variables: {
          sceneId: scene.id,
          homeId,
          ...(trimmed !== scene.name && { name: trimmed }),
          actions: JSON.stringify(toSend),
        } });
        saveAppearance(scene.id);
      } else {
        const result = await createScene({ variables: { homeId, name: trimmed, actions: JSON.stringify(toSend) } });
        // A new scene has no id until Apple Home gives it one, so its icon and
        // place can only be saved once it does.
        saveAppearance((result.data as { createScene?: { id?: string } } | null | undefined)?.createScene?.id);
      }
      onOpenChange(false);
      onSaved?.();
    } catch (e: any) {
      const message = String(e?.message ?? e);
      if (/UNKNOWN_METHOD|Unknown method/i.test(message)) {
        setError('Creating and editing scenes needs a newer version of the Homecast relay app.');
      } else {
        setError(translateHomeKitError(e, 'scene'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!onTest) return;
    const toRun = validActions();
    if (toRun.length === 0) { setError('Add at least one accessory'); return; }
    setTesting(true);
    try {
      await onTest(name.trim() || 'This scene', toRun);
    } finally {
      setTesting(false);
    }
  };

  const actionsUnavailable = isEditing && scene?.actions == null;
  const heading = readOnly ? 'Scene' : isEditing ? 'Edit scene' : 'New scene';
  const busy = saving || testing;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col p-0 gap-0">
          <DialogTitle className="sr-only">{heading}</DialogTitle>
          <div className="shrink-0 px-6 pt-5 pb-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{heading}</p>
            <div className="flex items-center gap-3 pr-8">
              {onSaveAppearance ? (
                <button
                  type="button"
                  onClick={() => setPickerOpen(o => !o)}
                  aria-expanded={pickerOpen}
                  aria-label="Change icon and colour"
                  title="Change icon and colour"
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm transition-transform hover:scale-105',
                    styleColors.bg, styleColors.text,
                  )}
                >
                  <StyleIcon className="h-5 w-5" />
                </button>
              ) : (
                <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm', styleColors.bg, styleColors.text)}>
                  <StyleIcon className="h-5 w-5" />
                </div>
              )}
              {readOnly ? (
                <p className="min-w-0 break-words text-lg font-semibold">{scene?.name}</p>
              ) : (
                <Input
                  value={name}
                  onChange={(e) => { setName(e.target.value); setError(null); }}
                  placeholder="Scene name"
                  aria-label="Scene name"
                  className="h-auto text-lg font-semibold placeholder:text-muted-foreground/40 border-0 p-0 shadow-none focus-visible:ring-0"
                />
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-6 pb-4 space-y-3">
            {onSaveAppearance && pickerOpen && (
              <StylePicker style={style} onChange={setPicked} />
            )}

            {onSaveAppearance && (
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Show in</span>
                <Select value={place} onValueChange={setPlace}>
                  <SelectTrigger className="h-8 w-auto min-w-[170px] text-xs" aria-label="Scene location">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Says where Automatic lands, because "automatic" alone
                        answers nothing: a scene that sets one room is shown in
                        that room, anything wider on the home's Scenes shelf. */}
                    <SelectItem value="automatic" className="text-xs">Automatic · {automaticRoom}</SelectItem>
                    <SelectItem value="home" className="text-xs">Scenes (home)</SelectItem>
                    {rooms.map(room => (
                      <SelectItem key={room.id} value={room.id} className="text-xs">{room.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            )}

            {readOnly && (
              <p className="rounded-lg bg-muted px-3 py-2.5 text-xs leading-snug">
                {scene?.automationName
                  ? `This scene belongs to the automation "${scene.automationName}" — edit that automation to change what it sets.`
                  : builtIn
                    ? 'This scene is built into Apple Home, so what it sets is changed in the Home app.'
                    : `Homecast can view this home but not change it, so this scene is read-only. ${homeEditPermissionFix(relayKind)}`}
                {onSaveAppearance && ' Its icon and where it shows are yours to set here.'}
              </p>
            )}

            {actionsUnavailable ? (
              <p className="text-xs text-muted-foreground/70 rounded-lg border border-dashed p-3">
                Viewing what a scene sets needs a newer version of the Homecast relay app.
              </p>
            ) : deviceIds.length === 0 ? (
              <p className="text-xs text-muted-foreground/70 rounded-lg border border-dashed p-3">
                {readOnly ? 'This scene sets nothing.' : 'No accessories yet. Add the ones this scene should set.'}
              </p>
            ) : (
              groups.map(([roomName, ids]) => (
                <div key={roomName || 'no-room'} className="space-y-2">
                  {roomName && (
                    <p className="pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{roomName}</p>
                  )}
                  {ids.map(deviceId => {
                    // Loose match: hc_ids arrive uppercase while plenty of stored
                    // references are lowercase, and a UUID is case-insensitive.
                    const accessory = findAccessoryById(accessories, deviceId);
                    return (
                      <DeviceActionCard
                        key={deviceId}
                        accessoryId={deviceId}
                        accessory={accessory}
                        actions={actions.filter(a => a.accessoryId === deviceId)}
                        chars={(accessory && charsByAccessory.get(accessory.id)) ?? []}
                        readOnly={readOnly}
                        onChange={(next) => replaceDeviceActions(deviceId, next)}
                        onRemove={() => setActions(prev => prev.filter(a => a.accessoryId !== deviceId))}
                      />
                    );
                  })}
                </div>
              ))
            )}

            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setPickingDevices(true)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:border-muted-foreground/30 hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" /> Add accessories
                </button>
                {deviceIds.length > 0 && (
                  // Set the room how you like it by hand, then press once,
                  // instead of copying each value across.
                  <button
                    onClick={() => setActions(prev => withCurrentValues(prev, accessories))}
                    title="Set every value here to what the accessory is doing right now"
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:border-muted-foreground/30 hover:text-foreground"
                  >
                    Use what is on now
                  </button>
                )}
              </div>
            )}
            {error && <p className="text-xs text-red-500">{error}</p>}
            {!readOnly && (
              <p className="text-xs text-muted-foreground">
                Saved in Apple Home, so it also appears in the Home app and works with Siri.
              </p>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center gap-2 border-t px-6 py-3">
            {isEditing && !readOnly && onDelete && (
              <Button variant="ghost" size="sm" className="text-red-500 hover:text-red-600" onClick={onDelete} disabled={busy}>
                <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete
              </Button>
            )}
            {!readOnly && onTest && (
              <Button variant="outline" size="sm" onClick={handleTest} disabled={busy || deviceIds.length === 0} title="Run it now without saving">
                {testing
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  : <FlaskConical className="h-3.5 w-3.5 mr-1.5" />}
                Test
              </Button>
            )}
            <div className="flex-1" />
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
              {readOnly && !onSaveAppearance ? 'Close' : 'Cancel'}
            </Button>
            {(!readOnly || onSaveAppearance) && (
              <Button size="sm" onClick={handleSave} disabled={busy}>
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
                {isEditing ? 'Save' : 'Create'}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={pickingDevices} onOpenChange={setPickingDevices}>
        <DialogContent
          className="max-w-[95%] sm:max-w-[500px] max-h-[85vh] flex flex-col p-0 gap-0"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogTitle className="sr-only">Add accessories</DialogTitle>
          <AccessoryPicker
            accessories={controllableAccessories}
            homes={homes}
            selectedIds={selectedIds}
            onToggle={toggleDevice}
          />
          <div className="shrink-0 px-4 py-3 border-t flex justify-end">
            <Button size="sm" onClick={() => setPickingDevices(false)}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
