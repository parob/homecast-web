import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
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
  LIST_TILE_LIMIT, TILE_KINDS, listChoices, readingChoices, readingDraft, sampleTile, tileKindInfo, whyNotSaveable,
  type ReadingChoice, type TileDraft,
} from '@/lib/apple-home/tiles';
import type { TileDefinition, TileKind } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { TilePicture } from './TilePicture';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homeId: string;
  /** The home's accessories, with their values: what a tile is drawn from. */
  accessories: HomeKitAccessory[];
  /** The tile to change. None means a new one, which starts at the gallery. */
  tile: TileDefinition | null;
  /** Whether the "Show in Apple Home" switch is offered for this home, to this person. */
  appleHomeOffered: boolean;
  /** Save it. Resolves with why not, or null. */
  onSave: (tile: TileDraft) => Promise<string | null>;
  onDelete?: (tile: TileDefinition) => void;
}

type Step = 'gallery' | 'edit' | 'shows';

const CARD = 'divide-y divide-border/70 overflow-hidden rounded-xl border bg-card';
const ROW = 'flex min-h-12 items-center gap-3 px-4 py-2 text-sm';

const sameId = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toUpperCase() === b.toUpperCase();

/** What the tile shows, in the words of the row that opens the picker. */
function showsLabel(draft: TileDraft, readings: ReadingChoice[], accessories: HomeKitAccessory[]): string {
  if (draft.kind === 'list') {
    const names = (draft.accessoryIds ?? []).flatMap((id) => {
      const accessory = accessories.find((entry) => sameId(entry.id, id));
      return accessory ? [accessory.name] : [];
    });
    if (names.length === 0) return 'Choose';
    return names.length <= 2 ? names.join(', ') : `${names.length} accessories`;
  }
  const choice = readings.find((entry) => sameId(entry.accessoryId, draft.accessoryId) && entry.characteristicType === draft.characteristicType);
  return choice ? choice.label : draft.accessoryId ? 'No longer in this home' : 'Choose';
}

/**
 * Making a tile, and changing one.
 *
 * A new tile starts at the gallery: each kind drawn from this home's own
 * accessories, so the picture a person picks from is the one they would get.
 * Then one screen finishes it: what it shows, its name, and whether it is in
 * Apple Home as well. Changing a tile opens straight on that screen.
 *
 * Two previews on that screen, because Apple Home shows a tile twice: cropped
 * to its middle in a room, and whole when it is opened.
 */
export function TileDialog({ open, onOpenChange, homeId, accessories, tile, appleHomeOffered, onSave, onDelete }: Props) {
  const [step, setStep] = useState<Step>('gallery');
  const [draft, setDraft] = useState<TileDraft | null>(null);
  // Until a person types a name, it follows what the tile shows.
  const [named, setNamed] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setProblem(null);
    setSearch('');
    setSaving(false);
    if (tile) {
      setDraft({ ...tile });
      setNamed(true);
      setStep('edit');
    } else {
      setDraft(null);
      setNamed(false);
      setStep('gallery');
    }
  }, [open, tile]);

  const readings = useMemo(() => readingChoices(accessories), [accessories]);
  const listable = useMemo(() => listChoices(accessories), [accessories]);
  const samples = useMemo(
    () => TILE_KINDS.map((info) => ({ info, sample: sampleTile(info.kind, homeId, accessories) })),
    [homeId, accessories],
  );

  const pick = (kind: TileKind) => {
    const sample = samples.find((entry) => entry.info.kind === kind)?.sample;
    if (!sample) return;
    setDraft({ ...sample, appleHome: appleHomeOffered });
    setNamed(false);
    setStep('edit');
  };

  const chooseReading = (choice: ReadingChoice) => {
    setDraft((current) => {
      if (!current) return current;
      const next = readingDraft(homeId, choice);
      return { ...current, accessoryId: next.accessoryId, characteristicType: next.characteristicType, unit: next.unit, name: named ? current.name : next.name };
    });
    setSearch('');
    setStep('edit');
  };

  const toggleListed = (accessory: HomeKitAccessory) => {
    setDraft((current) => {
      if (!current) return current;
      const ids = current.accessoryIds ?? [];
      const listed = ids.some((id) => sameId(id, accessory.id));
      if (!listed && ids.length >= LIST_TILE_LIMIT) return current;
      return { ...current, accessoryIds: listed ? ids.filter((id) => !sameId(id, accessory.id)) : [...ids, accessory.id] };
    });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setProblem(null);
    const whyNot = await onSave({ ...draft, name: draft.name.trim() });
    setSaving(false);
    if (whyNot) setProblem(whyNot);
    else onOpenChange(false);
  };

  const wanted = search.trim().toLowerCase();
  const matches = (text: string) => !wanted || text.toLowerCase().includes(wanted);
  const notSaveable = draft ? whyNotSaveable(draft) : null;
  const content = draft ? tileContent({ ...draft, id: draft.id ?? 'draft' }, accessories) : null;
  const kind = draft ? tileKindInfo(draft.kind) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-sm gap-4 overflow-y-auto" data-testid="tile-dialog">
        {step === 'gallery' && (
          <>
            <div className="flex items-center gap-1.5">
              <DialogTitle>New tile</DialogTitle>
              <InfoButton label="About tiles">
                A tile is a picture Homecast draws from your accessories. It lives on your home in Homecast, and can
                be shown in the Apple Home app as well. Each one here is drawn from this home, so it is the picture
                you would get.
              </InfoButton>
            </div>
            <DialogDescription className="sr-only">Choose what kind of tile to make.</DialogDescription>
            <div className="grid grid-cols-2 gap-3">
              {samples.map(({ info, sample }) => (
                <button
                  key={info.kind}
                  type="button"
                  disabled={!sample}
                  data-testid={`tile-kind-${info.kind}`}
                  onClick={() => pick(info.kind)}
                  className="flex flex-col gap-1.5 rounded-xl text-left transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {sample
                    ? <TilePicture content={tileContent({ ...sample, id: 'sample' }, accessories)} />
                    : <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed text-xs text-muted-foreground">Nothing to show yet</div>}
                  <span className="text-sm font-semibold">{info.name}</span>
                  <span className="text-xs text-muted-foreground">{info.detail}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 'edit' && draft && content && kind && (
          <>
            <div className="flex items-center gap-1.5 pr-8">
              <DialogTitle>{kind.name}</DialogTitle>
              <InfoButton label="About the two pictures">
                Apple Home shows a tile twice: cropped to its middle in a room, and whole when you open it. So a tile
                keeps what matters in the middle. On your home in Homecast it is always shown whole.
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
            <DialogDescription className="sr-only">What the tile shows, its name, and whether it is in Apple Home.</DialogDescription>

            <div className="flex items-end justify-center gap-3" data-testid="tile-previews">
              <figure className="flex w-[38%] flex-col gap-1.5">
                <TilePicture content={content} view="room" />
                <figcaption className="text-xs font-medium text-muted-foreground">In a room</figcaption>
              </figure>
              <figure className="flex w-[54%] flex-col gap-1.5">
                <TilePicture content={content} />
                <figcaption className="text-xs font-medium text-muted-foreground">Opened</figcaption>
              </figure>
            </div>

            <div className={CARD}>
              <button type="button" className={`${ROW} w-full text-left`} onClick={() => setStep('shows')} data-testid="tile-shows">
                <span className="font-medium">Shows</span>
                <span className="ml-auto min-w-0 truncate text-muted-foreground">{showsLabel(draft, readings, accessories)}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
              <label className={ROW}>
                <span className="font-medium">Name</span>
                <Input
                  value={draft.name}
                  maxLength={40}
                  onChange={(event) => { setNamed(true); setDraft({ ...draft, name: event.target.value }); }}
                  className="ml-auto h-8 w-44 border-0 bg-transparent px-0 text-right shadow-none focus-visible:ring-0"
                  data-testid="tile-name"
                />
              </label>
              {draft.kind === 'reading' && (
                <label className={ROW}>
                  <span className="font-medium">Unit</span>
                  <Input
                    value={draft.unit ?? ''}
                    maxLength={6}
                    onChange={(event) => setDraft({ ...draft, unit: event.target.value })}
                    className="ml-auto h-8 w-24 border-0 bg-transparent px-0 text-right shadow-none focus-visible:ring-0"
                    data-testid="tile-unit"
                  />
                </label>
              )}
              {appleHomeOffered && (
                <div className={ROW}>
                  <span className="font-medium">Show in Apple Home</span>
                  <Switch
                    className="ml-auto"
                    checked={draft.appleHome === true}
                    onCheckedChange={(shown) => setDraft({ ...draft, appleHome: shown })}
                    aria-label="Show in Apple Home"
                  />
                </div>
              )}
            </div>

            {problem && <p className="text-xs text-red-500" role="alert">{problem}</p>}
            <Button className="w-full" disabled={saving || !!notSaveable} onClick={() => void save()} data-testid="tile-save">
              {saving ? 'Saving…' : notSaveable ?? 'Save'}
            </Button>
          </>
        )}

        {step === 'shows' && draft && (
          <>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="-ml-2 h-7 w-7" aria-label="Back" onClick={() => { setSearch(''); setStep('edit'); }}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <DialogTitle>Shows</DialogTitle>
              {draft.kind === 'list' && (
                <span className="ml-auto pr-8 text-xs text-muted-foreground">
                  {(draft.accessoryIds ?? []).length} of {LIST_TILE_LIMIT}
                </span>
              )}
            </div>
            <DialogDescription className="sr-only">Choose what the tile shows.</DialogDescription>
            <Input placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search accessories" />
            {draft.kind === 'reading' ? (
              <div className={CARD} data-testid="tile-choices">
                {readings.filter((choice) => matches(`${choice.label} ${choice.roomName ?? ''}`)).map((choice) => {
                  const chosen = sameId(choice.accessoryId, draft.accessoryId) && choice.characteristicType === draft.characteristicType;
                  return (
                    <button
                      key={`${choice.accessoryId}|${choice.characteristicType}`}
                      type="button"
                      className={`${ROW} w-full text-left`}
                      onClick={() => chooseReading(choice)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{choice.accessoryName}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {choice.roomName ? `${choice.roomName} · ${choice.readingName}` : choice.readingName}
                        </span>
                      </span>
                      {chosen && <Check className="ml-auto h-4 w-4 shrink-0 text-primary" aria-label="Chosen" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <div className={CARD} data-testid="tile-choices">
                  {listable.filter((accessory) => matches(`${accessory.name} ${accessory.roomName ?? ''}`)).map((accessory) => {
                    const listed = (draft.accessoryIds ?? []).some((id) => sameId(id, accessory.id));
                    const full = !listed && (draft.accessoryIds ?? []).length >= LIST_TILE_LIMIT;
                    return (
                      <button
                        key={accessory.id}
                        type="button"
                        role="checkbox"
                        aria-checked={listed}
                        disabled={full}
                        className={`${ROW} w-full text-left disabled:opacity-50`}
                        onClick={() => toggleListed(accessory)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{accessory.name}</span>
                          {accessory.roomName && <span className="block truncate text-xs text-muted-foreground">{accessory.roomName}</span>}
                        </span>
                        {listed && <Check className="ml-auto h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <Button className="w-full" onClick={() => { setSearch(''); setStep('edit'); }}>Done</Button>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
