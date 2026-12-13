import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { TileDrawing, TileProblem } from '@/tile-engine';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { ProgramTilePicture } from './ProgramTilePicture';
import { drawProgramTile } from './program';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tile whose program is shown. Its settings are what the program is tried with. */
  tile: Pick<TileDefinition, 'name' | 'program' | 'settings' | 'appearance'> & { homeId?: string };
  accessories: HomeKitAccessory[];
  /** Keep the changed program. Absent for someone who may look and not change. */
  onKeep?: (source: string) => void;
}

/** How long typing must pause before the program is tried again. */
const SETTLE_MS = 400;
const PICTURE = { width: 640, height: 360 } as const;

/** What went wrong, as one short line a person can act on. */
export function problemLine(problem: TileProblem): string {
  return problem.line ? `Line ${problem.line}: ${problem.message}` : problem.message;
}

/** Whether a program may be kept: it ran, and drew a picture. Warnings do not stop it. */
export function mayKeep(drawing: TileDrawing | null): boolean {
  return !!drawing?.picture && !drawing.problems.some((problem) => problem.kind === 'error' || problem.kind === 'too_slow');
}

/**
 * A tile's program, for those who want it (Developer Mode). The program is
 * tried as it is typed, against the home as it is now: its picture is beside
 * it as a whole tile, as Apple Home's glance and as a card, and whatever the
 * engine found wrong is listed with the line it is on. A program that does
 * not run cannot be kept, so a tile is never left unable to draw.
 */
export function ProgramCodeDialog({ open, onOpenChange, tile, accessories, onKeep }: Props) {
  const stored = tile.program?.source ?? '';
  const [source, setSource] = useState(stored);
  const [tried, setTried] = useState(stored);
  const [drawing, setDrawing] = useState<TileDrawing | null>(null);
  const settings = tile.settings;

  useEffect(() => {
    if (!open) return;
    setSource(stored);
    setTried(stored);
    setDrawing(null);
  }, [open, stored]);

  // Typing settles before the program is tried: every keystroke is a program that does not parse.
  useEffect(() => {
    if (!open || source === tried) return;
    const timer = setTimeout(() => setTried(source), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [open, source, tried]);

  const trial = useMemo(() => ({ kind: 'program' as const, name: tile.name, homeId: tile.homeId, program: { ...tile.program, source: tried }, appearance: tile.appearance, settings }), [tile.program, tile.appearance, tried, tile.name, tile.homeId, settings]);

  useEffect(() => {
    if (!open || !tried) return;
    let stale = false;
    void drawProgramTile(trial, { id: tile.homeId, accessories }, PICTURE, 'svg').then((result) => { if (!stale) setDrawing(result); });
    return () => { stale = true; };
    // The home is read when the program is tried, not each time a light changes while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trial]);

  const settled = source === tried;
  const changed = source !== stored;
  const keepable = settled && changed && !!source.trim() && mayKeep(drawing);
  const problems = drawing?.problems ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-3xl gap-3 overflow-y-auto" data-testid="tile-code-dialog">
        <DialogTitle>{tile.name || 'Tile'}: code</DialogTitle>
        <DialogDescription className="sr-only">The program that draws this tile, its picture, and anything wrong with it.</DialogDescription>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <textarea
            value={source}
            onChange={(event) => setSource(event.target.value)}
            readOnly={!onKeep}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label="The tile's program"
            data-testid="tile-code"
            className="min-h-[22rem] w-full resize-y rounded-xl border-0 bg-[#0f141b] p-3 font-mono text-[12px] leading-[1.55] text-[#e6ebf2] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex min-w-0 flex-col gap-2">
            <ProgramTilePicture tile={trial} accessories={accessories} />
            <div className="grid grid-cols-2 gap-2">
              <ProgramTilePicture tile={trial} accessories={accessories} view="room" />
              <div className="relative overflow-hidden rounded-xl" style={{ aspectRatio: '180 / 118' }}>
                <ProgramTilePicture tile={trial} accessories={accessories} view="card" />
              </div>
            </div>
            <ul className="space-y-1 text-xs" data-testid="tile-code-problems" aria-live="polite">
              {!settled && <li className="text-muted-foreground">Trying it…</li>}
              {settled && drawing && problems.length === 0 && <li className="font-medium text-emerald-600">Runs, and everything fits</li>}
              {settled && problems.map((problem, index) => (
                <li key={index} className={problem.kind === 'error' || problem.kind === 'too_slow' ? 'font-medium text-red-500' : 'text-amber-600'}>{problemLine(problem)}</li>
              ))}
            </ul>
          </div>
        </div>
        {onKeep && (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button disabled={!keepable} onClick={() => { onKeep(source); onOpenChange(false); }} data-testid="tile-code-keep">Keep</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
