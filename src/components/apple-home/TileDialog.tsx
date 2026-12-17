import { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GripVertical, MoreHorizontal, Plus, X } from 'lucide-react';
import { AgentIcon } from '@/components/icons/AgentIcon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { InfoButton } from '@/components/settings/kit';
import { tileContent } from '@/lib/apple-home/tile-render';
import {
  addableParts, asPartsTile, describePart, partKey, partsOf, suggestedTiles, tileAutoName, whyNotSaveable,
  type AddablePart, type NamedRoom, type TileDraft,
} from '@/lib/apple-home/tiles';
import { TILE_PART_LIMIT, type TileDefinition, type TilePart } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { TileAppearanceEditor } from './TileAppearanceEditor';
import { TilePicture } from './TilePicture';
import { KIT_VERSION, NEW_TILE_APPEARANCE, READY_MADE_TILES, readyMadeTile, type TileAppearance, type TileManifest } from '@/tile-engine';
import { chosenSettings, isProgramTile, manifestOf, storedSetting } from '@/tiles/program';
import { ProgramCodeDialog } from '@/tiles/ProgramCodeDialog';
import { launchAgent, useAgentAvailable, type AgentLaunch } from '@/lib/agent-launch';
import { askAgentForTile, changePartsWithAgent, changeReadyMadeWithAgent, changeTileWithAgent } from '@/lib/apple-home/tile-agent';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homeId: string;
  /** The home's accessories, with their values: what a tile is drawn from. */
  accessories: HomeKitAccessory[];
  /** The home's rooms, for the Room row. */
  rooms?: NamedRoom[];
  /** The room a new tile starts in: the one it was made from inside. */
  defaultRoomId?: string;
  /** The tile to change. None means a new one, which starts empty. */
  tile: TileDefinition | null;
  /** Whether the "Show in Apple Home" switch is offered for this home, to this person. */
  appleHomeOffered: boolean;
  /** Developer Mode: a tile's program can be looked at and changed by hand. */
  developer?: boolean;
  /** Save it. Resolves with why not, or null. */
  onSave: (tile: TileDraft) => Promise<string | null>;
  onDelete?: (tile: TileDefinition) => void;
}

/** A part while it is being edited: its own handle, so two alike can be told apart and moved. */
interface Held {
  id: string;
  part: TilePart;
}

const CARD = 'divide-y divide-border/70 overflow-hidden rounded-xl border bg-card';
const ROW = 'flex min-h-12 items-center gap-3 px-4 py-2 text-sm';
const FIELD = 'h-8 border-0 bg-transparent px-0 text-right shadow-none focus-visible:ring-0';
const sameId = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toUpperCase() === b.toUpperCase();

let nextHandle = 0;
const hold = (part: TilePart): Held => ({ id: `part-${nextHandle += 1}`, part });

/** One thing the tile shows, as a row: drag it, open it to say what it is called, or take it off. */
function PartRow({ held, accessories, open, first, last, onOpen, onChange, onMove, onRemove }: {
  held: Held;
  accessories: HomeKitAccessory[];
  open: boolean;
  first: boolean;
  last: boolean;
  onOpen: () => void;
  onChange: (part: TilePart) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const sortable = useSortable({ id: held.id });
  const { part } = held;
  const { title, detail } = describePart(part, accessories);
  const typed = part.type === 'text' && !part.accessoryId;
  return (
    <div
      ref={sortable.setNodeRef}
      style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
      className={`bg-card ${sortable.isDragging ? 'relative z-10 shadow-lg' : ''}`}
      data-testid="tile-part"
    >
      <div className="flex min-h-12 items-center gap-1 pl-1 pr-2 text-sm">
        <button
          type="button"
          aria-label={`Move ${title}`}
          className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground"
          {...sortable.attributes}
          {...sortable.listeners}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" className="min-w-0 flex-1 py-2 text-left" aria-expanded={open} onClick={onOpen} data-testid="tile-part-open">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{detail}</span>
        </button>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground" aria-label={`Remove ${title}`} onClick={onRemove}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      {open && (
        <div className="space-y-1 border-t border-border/50 bg-muted/30 px-4 py-2 text-sm" data-testid="tile-part-settings">
          {typed && (
            <label className="flex items-center gap-3">
              <span className="font-medium">Words</span>
              <Input
                autoFocus
                value={part.text ?? ''}
                maxLength={120}
                placeholder="What it says"
                onChange={(event) => onChange({ ...part, text: event.target.value })}
                className={`${FIELD} ml-auto w-52`}
                data-testid="tile-part-words"
              />
            </label>
          )}
          {(part.type === 'reading' || part.type === 'timer' || part.type === 'summary') && (
            <label className="flex items-center gap-3">
              <span className="font-medium">Label</span>
              <Input
                value={part.label ?? ''}
                maxLength={30}
                placeholder={title}
                onChange={(event) => onChange({ ...part, label: event.target.value || undefined })}
                className={`${FIELD} ml-auto w-44`}
                data-testid="tile-part-label"
              />
            </label>
          )}
          {part.type === 'reading' && (
            <label className="flex items-center gap-3">
              <span className="font-medium">Unit</span>
              <Input
                value={part.unit ?? ''}
                maxLength={6}
                onChange={(event) => onChange({ ...part, unit: event.target.value || undefined })}
                className={`${FIELD} ml-auto w-24`}
                data-testid="tile-part-unit"
              />
            </label>
          )}
          <div className="flex items-center gap-3">
            <span className="font-medium">Order</span>
            <div className="ml-auto flex gap-1">
              <Button variant="ghost" size="icon" className="h-8 w-8" disabled={first} aria-label={`Move ${title} up`} onClick={() => onMove(-1)}>
                <ChevronUp className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" disabled={last} aria-label={`Move ${title} down`} onClick={() => onMove(1)}>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Making a tile, and changing one.
 *
 * A tile is whatever is put on it: readings, a timer, words, the time, and
 * counts the home works out for itself, in any mix. There is one screen. The
 * picture at the top is the tile as it stands and redraws as things are added,
 * moved and taken off; nothing is chosen from a list of kinds. A new tile
 * starts from one the home suggests for itself, or from nothing.
 */
export function TileDialog({
  open, onOpenChange, homeId, accessories, rooms = [], defaultRoomId, tile, appleHomeOffered, developer, onSave, onDelete,
}: Props) {
  const [step, setStep] = useState<'edit' | 'add'>('edit');
  const [held, setHeld] = useState<Held[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  /** What the person typed as the name. Empty means the tile is named for what it shows. */
  const [typedName, setTypedName] = useState('');
  const [roomId, setRoomId] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState(false);
  /** A tile drawn by its own program: the program, and what was chosen for the things it asks. */
  const [program, setProgram] = useState<TileDefinition['program'] | null>(null);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [chosenAppearance, setAppearance] = useState<TileAppearance>();
  // A starting point for the preview and save, not an instruction to Agent.
  const appearance = chosenAppearance ?? (tile ? undefined : NEW_TILE_APPEARANCE);
  const [manifest, setManifest] = useState<TileManifest | null>();
  const [codeOpen, setCodeOpen] = useState(false);
  const agentAvailable = useAgentAvailable();
  // Agent's pane sits under this sheet, so the sheet goes first.
  const handToAgent = (launch: AgentLaunch) => {
    onOpenChange(false);
    launchAgent(launch);
  };
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // A save can now be requested from the preview, far above the error.
    if (problem) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [problem]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
  );

  // Only when it opens, or opens on another tile: the tile is a new object
  // each time the home's tiles are asked for again, and that must not throw
  // away what is being typed.
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      openedFor.current = null;
      return;
    }
    const key = tile?.id ?? 'new';
    if (openedFor.current === key) return;
    openedFor.current = key;
    setProblem(null);
    setSearch('');
    setSaving(false);
    setOpened(null);
    setStep('edit');
    setHeld(tile ? partsOf(tile).map(hold) : []);
    setProgram(tile && isProgramTile(tile) ? tile.program ?? null : null);
    setAppearance(tile?.appearance);
    setSettings(tile?.settings ?? {});
    setTypedName(tile && !tile.nameIsAutomatic ? tile.name : '');
    setRoomId(tile ? tile.roomId : defaultRoomId);
    setShown(tile ? tile.appleHome === true : appleHomeOffered);
  }, [open, tile, defaultRoomId, appleHomeOffered]);

  const parts = useMemo(() => held.map((entry) => entry.part), [held]);
  // What the program asks to be told, read from the program itself.
  useEffect(() => {
    setManifest(undefined);
    if (!program?.source) return;
    let stale = false;
    void manifestOf(program.source).then((read) => { if (!stale) setManifest(read); });
    return () => { stale = true; };
  }, [program?.source]);
  const addable = useMemo(() => addableParts(accessories), [accessories]);
  const suggestions = useMemo(() => suggestedTiles(homeId, accessories), [homeId, accessories]);
  const partsName = useMemo(() => tileAutoName(parts, accessories, rooms), [parts, accessories, rooms]);
  const autoName = program ? readyMadeTile(program.readyMade ?? '')?.name ?? 'Tile' : partsName;

  // Once Apple Home has said where a shown tile is and what it is called, those are Apple Home's.
  const roomFromAppleHome = !!tile && shown && !!tile.appleHomeRoomId;
  const nameFromAppleHome = !!tile && shown && tile.nameFromAppleHome === true;
  const name = nameFromAppleHome ? tile.name : typedName.trim() || autoName;

  const draft = useMemo<TileDraft>(() => {
    const kept = {
      ...(tile ?? { homeId, kind: 'parts' as const }),
      name,
      appearance,
      homeId: tile?.homeId ?? homeId,
      nameIsAutomatic: nameFromAppleHome || typedName.trim() ? undefined : true,
      roomId: roomId || undefined,
      appleHome: appleHomeOffered ? shown : tile?.appleHome,
    };
    // A program tile keeps its program and what was chosen for it, and none of a parts tile's fields.
    if (program) return { ...kept, kind: 'program' as const, program, settings, parts: undefined };
    return asPartsTile({ ...kept, program: undefined, settings: undefined }, parts);
  }, [tile, homeId, name, nameFromAppleHome, typedName, roomId, appleHomeOffered, shown, parts, program, settings, appearance]);
  const preview = useMemo(() => ({ ...draft, id: draft.id ?? 'draft' }) as TileDefinition, [draft]);
  const asks = Object.values(manifest?.history ?? {});
  const chart = program?.readyMade === 'reading-with-its-day' || (asks.length === 1 && asks[0].as !== 'each');
  // A custom drawing can opt into the picker with a customDesign switch.
  // The original Ember programs predate the built-in theme and already
  // provide this exact fallback. Leave unrelated program settings alone.
  const options = manifest?.settings;
  const legacyEmber = options?.ember?.kind === 'switch' && options.ember.label === 'Use Ember'
    && options.lineColour?.label === 'Ember line colour';
  const designKey = options?.customDesign?.kind === 'switch' ? 'customDesign' : legacyEmber ? 'ember' : undefined;
  const custom = designKey ? {
    active: (settings[designKey] ?? options?.[designKey].default) === true,
    select: (active: boolean) => setSettings(was => ({ ...was, [designKey]: active })),
  } : undefined;
  const fields = Object.entries(options ?? {}).filter(([key]) =>
    key !== designKey && !(legacyEmber && key === 'lineColour' && !custom?.active));
  const opensApart = !!program && !!manifest?.views?.includes('opened');
  const content = useMemo(() => tileContent({ ...draft, id: draft.id ?? 'draft' }, accessories), [draft, accessories]);
  const notSaveable = whyNotSaveable(draft);

  const change = (id: string, part: TilePart) => setHeld((list) => list.map((entry) => (entry.id === id ? { ...entry, part } : entry)));
  const remove = (id: string) => setHeld((list) => list.filter((entry) => entry.id !== id));
  const move = (id: string, by: -1 | 1) => setHeld((list) => {
    const from = list.findIndex((entry) => entry.id === id);
    const to = from + by;
    return from < 0 || to < 0 || to >= list.length ? list : arrayMove(list, from, to);
  });
  const dropped = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setHeld((list) => {
      const from = list.findIndex((entry) => entry.id === active.id);
      const to = list.findIndex((entry) => entry.id === over.id);
      return from < 0 || to < 0 ? list : arrayMove(list, from, to);
    });
  };

  const keys = held.map((entry) => partKey(entry.part));
  /** Put one thing on the tile, or take it off again. */
  const toggle = (option: AddablePart) => {
    const at = keys.indexOf(option.key);
    if (at >= 0) {
      remove(held[at].id);
      return;
    }
    if (held.length >= TILE_PART_LIMIT) return;
    const added = hold(option.part);
    setHeld((list) => [...list, added]);
    // Words are typed on the tile's own row, so that is where to go next.
    if (option.key === 'words') {
      setOpened(added.id);
      setSearch('');
      setStep('edit');
    }
  };

  const startFromReadyMade = (id: string) => {
    const ready = readyMadeTile(id);
    if (!ready) return;
    setHeld([]);
    setAppearance(undefined);
    setSettings({});
    setProgram({ source: ready.source, readyMade: ready.id, kit: KIT_VERSION });
  };

  const startFrom = (suggested: TileDraft) => {
    setAppearance(suggested.appearance);
    const suggestedParts = partsOf(suggested);
    setHeld(suggestedParts.map(hold));
    setOpened(null);
    // A suggestion that has a better name than could be worked out keeps it, as if typed.
    if (!typedName.trim() && suggested.name !== tileAutoName(suggestedParts, accessories, rooms)) setTypedName(suggested.name);
  };

  const persist = async (copy = false): Promise<boolean> => {
    if (saving) return false;
    if (notSaveable) {
      setProblem(notSaveable);
      return false;
    }
    setSaving(true);
    setProblem(null);
    try {
      // A recovered draft is a new Homecast-only tile. It must never reclaim
      // the old Apple Home identity or silently publish another accessory.
      const whyNot = await onSave(copy ? {
        ...draft, id: undefined, updatedAt: undefined, appleHome: false,
        appleHomeRoomId: undefined, nameFromAppleHome: undefined,
      } : draft);
      if (whyNot) setProblem(whyNot);
      return !whyNot;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not save this tile.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (await persist()) onOpenChange(false);
  };

  // What the person has changed here since the tile was opened, as one comparison.
  const edited = !!tile && JSON.stringify({
    name: typedName.trim(), roomId: roomId || null, shown, parts, program: program ?? null, settings, appearance,
  }) !== JSON.stringify({
    name: tile.nameIsAutomatic ? '' : tile.name.trim(), roomId: tile.roomId || null, shown: tile.appleHome === true,
    parts: partsOf(tile), program: isProgramTile(tile) ? tile.program ?? null : null, settings: tile.settings ?? {}, appearance: tile.appearance,
  });
  /**
   * Hand an existing tile to Agent. What was changed here is kept first: Agent
   * reads the tile as it is stored, and a change left in this sheet would be
   * lost without a word. If it cannot be kept, the sheet stays and says why.
   */
  const changeWithAgent = async () => {
    if (!tile) return;
    if (edited && !(await persist())) return;
    handToAgent(changeTileWithAgent({ ...tile, name: draft.name }));
  };

  const hasPreview = !!program || held.length > 0;
  const ready = readyMadeTile(program?.readyMade ?? '');
  const wanted = search.trim().toLowerCase();
  const listed = addable.filter((option) => !wanted || `${option.title} ${option.detail ?? ''} ${option.group}`.toLowerCase().includes(wanted));
  const groups = [...new Set(listed.map((option) => option.group))];
  const full = held.length >= TILE_PART_LIMIT;
  const roomName = (id: string | undefined) => rooms.find((room) => sameId(room.id, id))?.name;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`max-h-[90dvh] max-w-sm overflow-y-auto ${step === 'edit' ? 'flex flex-col gap-0 p-0' : ''}`}
        data-testid="tile-dialog"
      >
        {/* Only the settings scroll. On short screens the whole sheet scrolls together. */}
        {step === 'edit' && (
          <div className="shrink-0 border-b border-border/60 px-6 pb-3 pt-5" data-testid="tile-editor-header">
            <div className="flex items-center gap-1.5 pr-8">
              <DialogTitle>{tile ? 'Tile' : 'New tile'}</DialogTitle>
              <InfoButton label="About tiles">
                A tile is a picture Homecast draws from your accessories. Put anything on it, in any mix, and it lays
                itself out. It sits in a room on your home in Homecast, and can be shown in the Apple Home app as well.
              </InfoButton>
              {tile && onDelete && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label={`More for ${tile.name}`}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem className="text-red-500 focus:text-red-500" onSelect={() => { onOpenChange(false); onDelete(tile); }}>
                      Delete tile
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <DialogDescription className="sr-only">What the tile shows, its name, its room, and whether it is in Apple Home.</DialogDescription>

            {hasPreview && (
              // A tile is one picture: the one a room in Apple Home shows, and the one it opens to.
              // Two are shown only for a program that draws its opened view apart.
              <div className="mt-3 flex items-end justify-center gap-3" data-testid="tile-previews">
                <figure className={`flex flex-col gap-1.5 ${opensApart ? 'w-[46%]' : 'w-[80%] max-w-[32dvh]'}`}>
                  {program ? <TilePicture tile={preview} accessories={accessories} view="room" /> : <TilePicture content={content} view="room" />}
                  {opensApart && <figcaption className="text-xs font-medium text-muted-foreground">In a room</figcaption>}
                </figure>
                {opensApart && (
                  <figure className="flex w-[50%] flex-col gap-1.5">
                    <TilePicture tile={preview} accessories={accessories} />
                    <figcaption className="text-xs font-medium text-muted-foreground">Opened</figcaption>
                  </figure>
                )}
              </div>
            )}
            {agentAvailable && (tile || held.length > 0 || ready) && (
              <button
                type="button"
                data-testid="tile-change-with-agent"
                className="mx-auto mt-1 flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                disabled={saving}
                onClick={() => tile
                  ? void changeWithAgent()
                  : handToAgent(ready
                    ? changeReadyMadeWithAgent(ready, roomName(roomId), settings, chosenAppearance)
                    : changePartsWithAgent(parts, roomName(roomId), chosenAppearance, typedName.trim()))}
              >
                <AgentIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {edited ? 'Save and edit with Agent' : 'Edit with Agent'}
              </button>
            )}
          </div>
        )}
        {step === 'edit' && (
          <div
            key={hasPreview ? 'settings' : 'gallery'}
            className="grid min-h-0 auto-rows-max grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto px-6 pb-6 pt-4 [@media(max-height:540px)]:shrink-0 [@media(max-height:540px)]:overflow-visible"
            data-testid="tile-editor-body"
          >
            {!hasPreview && (
              <>
              {agentAvailable && !tile && (
                <button
                  type="button"
                  data-testid="tile-ask-agent"
                  onClick={() => handToAgent(askAgentForTile(roomName(roomId)))}
                  className={`${CARD} flex w-full items-center gap-3 px-3 py-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">Ask Agent</span>
                    <span className="block text-xs text-muted-foreground">Describe what to show and how it should look</span>
                  </span>
                  <ChevronRight className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
                </button>
              )}
              <section className="space-y-2" data-testid="tile-ready-made">
                <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ready-made</h3>
                <div className="grid grid-cols-2 gap-3">
                  {READY_MADE_TILES.map((ready) => (
                    <button
                      key={ready.id}
                      type="button"
                      data-testid="tile-ready-made-choice"
                      onClick={() => startFromReadyMade(ready.id)}
                      className="flex flex-col gap-1 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <TilePicture tile={{ appearance: NEW_TILE_APPEARANCE, id: ready.id, name: ready.name, homeId, kind: 'program', program: { source: ready.source, readyMade: ready.id } }} accessories={accessories} />
                      <span className="truncate text-sm font-semibold">{ready.name}</span>
                    </button>
                  ))}
                </div>
              </section>
              {suggestions.length > 0 && (
              <section className="space-y-2" data-testid="tile-suggestions">
                <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Start from</h3>
                <div className="grid max-h-64 grid-cols-2 gap-3 overflow-y-auto">
                  {suggestions.map(({ key, draft: suggested }) => (
                    <button
                      key={key}
                      type="button"
                      data-testid="tile-suggestion"
                      onClick={() => startFrom(suggested)}
                      className="flex flex-col gap-1 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <TilePicture content={tileContent({ appearance: NEW_TILE_APPEARANCE, ...suggested, id: key }, accessories)} />
                      <span className="truncate text-sm font-semibold">{suggested.name}</span>
                    </button>
                  ))}
                </div>
              </section>
              )}
              </>
            )}

            {(program ? !!program.readyMade || manifest !== undefined : held.length > 0) && (
              <TileAppearanceEditor key={tile?.id ?? 'new'} appearance={appearance} canReset={!!chosenAppearance} custom={custom} preset={program?.readyMade ?? program?.basedOn} program={!!program} chart={chart} onChange={setAppearance} />
            )}

            {program && (
              <section className="space-y-2" data-testid="tile-settings">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{ready?.name ?? 'This tile'}</h3>
                  <span className="ml-auto flex flex-wrap gap-x-3 gap-y-1">
                    {developer && (
                      <button type="button" className="text-xs font-medium text-primary" onClick={() => setCodeOpen(true)} data-testid="tile-view-code">
                        View code
                      </button>
                    )}
                    {!tile && (
                      <button type="button" className="text-xs font-medium text-primary" onClick={() => { setProgram(null); setSettings({}); setAppearance(undefined); }} data-testid="tile-choose-another">
                        Choose another
                      </button>
                    )}
                  </span>
                </div>
                {!ready && (
                  // A tile nobody picked from the gallery: Agent wrote it, or changed a ready-made one.
                  <p className="px-0.5 text-xs text-muted-foreground" data-testid="tile-program-origin">
                    {readyMadeTile(program.basedOn ?? '') ? `Started as ${readyMadeTile(program.basedOn ?? '')!.name}` : 'Drawn by a program'}
                  </p>
                )}
                {fields.length > 0 && (
                  <div className={CARD}>
                    {fields.map(([key, setting]) => {
                      const value = chosenSettings(settings)[key] ?? setting.default ?? '';
                      // A room or an accessory is stored under a key the server knows to rewrite for the relay.
                      const set = (next: unknown) => setSettings((was) => ({ ...was, [key]: typeof next === 'string' ? storedSetting(setting.kind, next) ?? next : next }));
                      const title = setting.label ?? key;
                      const picker = 'ml-auto h-8 max-w-[11rem] rounded-md border-0 bg-transparent text-right text-sm focus:outline-none';
                      return (
                        <label key={key} className={ROW} data-testid="tile-setting">
                          <span className="font-medium">{title}</span>
                          {setting.kind === 'switch' ? (
                            <Switch className="ml-auto" checked={value === true} onCheckedChange={set} aria-label={title} />
                          ) : setting.kind === 'room' ? (
                            <select className={picker} value={String(value ?? '')} onChange={(event) => set(event.target.value || undefined)}>
                              <option value="">Automatic</option>
                              {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                            </select>
                          ) : setting.kind === 'accessory' ? (
                            <select className={picker} value={String(value ?? '')} onChange={(event) => set(event.target.value || undefined)}>
                              <option value="">Choose</option>
                              {accessories.map((accessory) => <option key={accessory.id} value={accessory.id}>{accessory.name}</option>)}
                            </select>
                          ) : setting.kind === 'choice' ? (
                            <select className={picker} value={String(value ?? '')} onChange={(event) => set(event.target.value)}>
                              {(setting.choices ?? []).map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                            </select>
                          ) : (
                            <Input
                              value={String(value ?? '')}
                              type={setting.kind === 'number' ? 'number' : 'text'}
                              maxLength={80}
                              onChange={(event) => set(setting.kind === 'number' ? (event.target.value === '' ? undefined : Number(event.target.value)) : event.target.value)}
                              className={`${FIELD} ml-auto w-44`}
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {!program && (
            <section className="space-y-2">
              <div className="flex items-baseline px-0.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shows</h3>
                {held.length > 0 && <span className="ml-auto text-xs text-muted-foreground" data-testid="tile-part-count">{held.length} of {TILE_PART_LIMIT}</span>}
              </div>
              <div className={CARD}>
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dropped}>
                  <SortableContext items={held.map((entry) => entry.id)} strategy={verticalListSortingStrategy}>
                    {held.map((entry, index) => (
                      <PartRow
                        key={entry.id}
                        held={entry}
                        accessories={accessories}
                        open={opened === entry.id}
                        first={index === 0}
                        last={index === held.length - 1}
                        onOpen={() => setOpened((was) => (was === entry.id ? null : entry.id))}
                        onChange={(part) => change(entry.id, part)}
                        onMove={(by) => move(entry.id, by)}
                        onRemove={() => remove(entry.id)}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
                <button
                  type="button"
                  disabled={full}
                  className={`${ROW} w-full text-left font-medium text-primary disabled:text-muted-foreground`}
                  onClick={() => { setSearch(''); setStep('add'); }}
                  data-testid="tile-add"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {full ? 'Full' : 'Add'}
                </button>
              </div>
            </section>
            )}

            <div className={CARD}>
              <label className={ROW}>
                <span className="font-medium">Name</span>
                {nameFromAppleHome ? (
                  <span className="ml-auto min-w-0 text-right">
                    <span className="block truncate">{tile.name}</span>
                    <span className="block text-[11px] text-muted-foreground" data-testid="tile-name-apple-home">Set in Apple Home</span>
                  </span>
                ) : (
                  <Input
                    value={typedName}
                    maxLength={40}
                    placeholder={held.length > 0 || program ? autoName : ''}
                    onChange={(event) => setTypedName(event.target.value)}
                    className={`${FIELD} ml-auto w-44`}
                    data-testid="tile-name"
                  />
                )}
              </label>
              <label className={ROW}>
                <span className="font-medium">Room</span>
                {roomFromAppleHome ? (
                  <span className="ml-auto min-w-0 text-right">
                    <span className="block truncate">{roomName(tile.appleHomeRoomId) ?? 'In Apple Home'}</span>
                    <span className="block text-[11px] text-muted-foreground" data-testid="tile-room-apple-home">Set in Apple Home</span>
                  </span>
                ) : (
                  <select
                    className="ml-auto h-8 max-w-[11rem] rounded-md border-0 bg-transparent text-right text-sm focus:outline-none"
                    value={roomId ?? ''}
                    onChange={(event) => setRoomId(event.target.value || undefined)}
                    data-testid="tile-room"
                  >
                    <option value="">Automatic</option>
                    {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                  </select>
                )}
              </label>
              {appleHomeOffered && (
                <div className={ROW}>
                  <span className="font-medium">Show in Apple Home</span>
                  <Switch className="ml-auto" checked={shown} onCheckedChange={setShown} aria-label="Show in Apple Home" />
                </div>
              )}
            </div>

            {problem && <p ref={errorRef} className="text-xs text-red-500" role="alert">{problem}</p>}
            {tile && problem && /This tile has (changed|been deleted)/.test(problem) && (
              <Button className="w-full" variant="outline" disabled={saving || !!notSaveable}
                onClick={async () => { if (await persist(true)) onOpenChange(false); }}>
                Save as a new Homecast tile
              </Button>
            )}
            <Button className="w-full" disabled={saving || !!notSaveable} onClick={() => void save()} data-testid="tile-save">
              {saving ? 'Saving…' : notSaveable ?? 'Save'}
            </Button>
          </div>
        )}

        {program && (
          <ProgramCodeDialog
            open={codeOpen}
            onOpenChange={setCodeOpen}
            tile={preview}
            accessories={accessories}
            // A program changed by hand is no longer the ready-made one it began as.
            onKeep={(source) => setProgram({ source, ...(program.basedOn ?? program.readyMade ? { basedOn: program.basedOn ?? program.readyMade } : {}), kit: KIT_VERSION })}
          />
        )}

        {step === 'add' && (
          <>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="-ml-2 h-7 w-7" aria-label="Back" onClick={() => { setSearch(''); setStep('edit'); }}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <DialogTitle>Add</DialogTitle>
              <span className="ml-auto pr-8 text-xs text-muted-foreground">{held.length} of {TILE_PART_LIMIT}</span>
            </div>
            <DialogDescription className="sr-only">Choose what the tile shows.</DialogDescription>
            <Input placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search what to add" />
            {listed.length === 0 ? (
              <p className="rounded-xl border bg-card px-4 py-6 text-center text-sm text-muted-foreground">Nothing to add</p>
            ) : (
              <div className="space-y-4" data-testid="tile-choices">
                {groups.map((group) => (
                  <section key={group} className="space-y-2">
                    <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h3>
                    <div className={CARD}>
                      {listed.filter((option) => option.group === group).map((option) => {
                        const chosen = keys.includes(option.key);
                        return (
                          <button
                            key={option.key}
                            type="button"
                            role="checkbox"
                            aria-checked={chosen}
                            disabled={!chosen && full}
                            className={`${ROW} w-full text-left disabled:opacity-50`}
                            onClick={() => toggle(option)}
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{option.title}</span>
                              {option.detail && <span className="block truncate text-xs text-muted-foreground">{option.detail}</span>}
                            </span>
                            {chosen && <Check className="ml-auto h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
            {/* Stays in reach under a long list, on the dialog's own ground so rows do not show through. */}
            <div className="sticky -bottom-6 -mx-6 -mb-6 bg-background px-6 pb-6 pt-3">
              <Button className="w-full" onClick={() => { setSearch(''); setStep('edit'); }} data-testid="tile-add-done">Done</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
