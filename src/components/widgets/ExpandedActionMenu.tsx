import { Check, House, Info, LineChart, MoreHorizontal, Pencil, Share2, Tag, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AgentIcon } from '@/components/icons/AgentIcon';

/**
 * What you can do with an accessory from its open panel — Analytics, Price &
 * Deals, Edit, Share, Ask Agent, Delete — behind one ⋯ in the panel's top
 * corner, on every panel.
 *
 * **One place.** These used to live in two: behind ⋯ on the tall panels and
 * cameras, and as a row of words at the foot of everything else, groups
 * included, where a group dropped them altogether once its accessories were
 * folded away. Reported as "sometimes under 3 dots sometimes at the bottom left
 * sometimes not there at all" (Rob, 2026-12-05), and he chose ⋯ everywhere
 * from a mock (https://claude.ai/artifact/C8bzU7d8wTMWM3UQ66nMfe, option A).
 * It is the rule the scene sheets already follow (`SheetMenu`): a panel is for
 * its control, and the things done once in a while are a tap further.
 *
 * **Words, not glyphs, inside.** The row these replace was icon-only circles
 * once, reported as unreadable (homecast-cloud#162: "the buttons on the screen
 * are just icons it's not clear enough what they'll do"). So the menu names
 * each action in full — `ariaLabel` where there is a fuller phrasing ("Price &
 * Deals", "Delete Virtual Accessory"), else the word — and the glyph beside it
 * only ties it to the same action in the right-click menu.
 *
 * Delete stands apart at the end, in red, under a separator: it is the one
 * action here that cannot be undone, and it should never be the next item down
 * from Share.
 *
 * There is deliberately no Pin and no Size. Both were here once and both were
 * reported as a third route to one setting (homecast-cloud#173 and #162): Edit
 * Layout's badge pins and resizes on a phone, and the desktop context menu
 * resizes. One route per platform is the rule.
 */
export interface ExpandedAction {
  key: string;
  icon: 'analytics' | 'prices' | 'edit' | 'share' | 'agent' | 'delete' | 'info' | 'appleHome';
  /** The action in a word, for a screen reader when there is no fuller phrasing. */
  label: string;
  /**
   * The full phrasing — "Price & Deals" behind `Prices`, "Delete Virtual
   * Accessory" behind `Delete`. The menu shows this when it is present.
   */
  ariaLabel?: string;
  /**
   * For an action that is a switch ("Show in Apple Home"): whether it is on.
   * The item is then a checkbox, ticked when it is, and says the same words
   * either way, as a switch does.
   */
  checked?: boolean;
  onClick: () => void;
}

// `prices` takes the same Tag as the context menu's Price & Deals item: the two
// menus offer the same actions and should be recognisable as each other.
const ICONS = {
  analytics: LineChart,
  prices: Tag,
  edit: Pencil,
  share: Share2,
  // The same mark as Agent's own header button and panel.
  agent: AgentIcon,
  delete: Trash2,
  // What this thing is — a Homecast scene's panel opens its details from here.
  info: Info,
  appleHome: House,
} as const;

export function ExpandedActionMenu({ actions, title, onDark }: {
  actions: ExpandedAction[];
  /** The accessory's name, for the button's accessible name. */
  title: string;
  onDark: boolean;
}) {
  if (actions.length === 0) return null;
  const everyday = actions.filter(a => a.icon !== 'delete');
  const destructive = actions.filter(a => a.icon === 'delete');
  return (
    // The panel around this closes on a click, and a menu item's click reaches
    // it through the portal (React bubbles along the component tree, not the
    // DOM's). Stopping it here keeps the panel open under whatever the item
    // opened, the way the tall panel's own wrapper already did, without
    // asking every panel to remember.
    <div className="shrink-0" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild plain>
          <button
            type="button"
            aria-label={`More for ${title}`}
            data-panel-menu=""
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-current ${
              onDark ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-black/[0.07] text-slate-900 hover:bg-black/[0.12]'
            }`}
          >
            <MoreHorizontal className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent native align="end">
          {everyday.map(action => {
            const Icon = ICONS[action.icon];
            return (
              <DropdownMenuItem
                key={action.key}
                onSelect={() => action.onClick()}
                {...(action.checked === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': action.checked })}
              >
                <Icon aria-hidden /> {action.ariaLabel ?? action.label}
                {action.checked && <Check aria-hidden className="ml-auto" />}
              </DropdownMenuItem>
            );
          })}
          {destructive.length > 0 && everyday.length > 0 && <DropdownMenuSeparator />}
          {destructive.map(action => {
            const Icon = ICONS[action.icon];
            return (
              <DropdownMenuItem key={action.key} onSelect={() => action.onClick()} className="text-destructive focus:text-destructive">
                <Icon aria-hidden /> {action.ariaLabel ?? action.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
