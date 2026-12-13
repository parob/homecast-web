import { Blocks, ChevronRight, Folder, LayoutDashboard, Sparkles, Zap } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CREATE_OPTION_META, type CreateOptionId } from '@/lib/create-options';

/**
 * "Create" from the dashboard's top-right menu: one place to start anything new.
 *
 * A dialog rather than a submenu, for two reasons. The iOS native bar draws
 * this menu as a `UIMenu` from a flat list, so a submenu would exist on the web
 * and nowhere else. And a row here has room to say what the thing *is* — a
 * menu label never told anyone what a collection or a virtual accessory was.
 *
 * It only chooses. Each option opens the dialog that already made that thing.
 */

const ICONS: Record<CreateOptionId, typeof Zap> = {
  automation: Zap,
  scene: Sparkles,
  collection: Folder,
  'virtual-accessory': Blocks,
  tile: LayoutDashboard,
};

interface CreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the new thing will go — the home's name, or the room's. */
  contextName?: string;
  options: CreateOptionId[];
  onChoose: (id: CreateOptionId) => void;
}

export function CreateDialog({ open, onOpenChange, contextName, options, onChoose }: CreateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No autofocus: it would ring the first row as though it were chosen. */}
      <DialogContent className="grid-rows-[auto_minmax(0,1fr)] gap-0 p-0 sm:max-w-md" data-testid="create-dialog" onOpenAutoFocus={e => e.preventDefault()}>
        <DialogHeader className="px-6 pb-3 pt-6 text-left">
          <DialogTitle>Create</DialogTitle>
          <DialogDescription>{contextName ? `In ${contextName}` : 'Choose what to make'}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto overscroll-contain border-t pb-2">
          {options.map(id => {
            const Icon = ICONS[id];
            const { label, description } = CREATE_OPTION_META[id];
            return (
              <button
                key={id}
                type="button"
                data-testid={`create-${id}`}
                onClick={() => onChoose(id)}
                className="flex w-full items-center gap-3 px-6 py-3 text-left transition-colors hover:bg-muted/50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{description}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
