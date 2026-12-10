import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { HomePageId } from '@/lib/home-settings-sections';
import type { AnySettingsTab } from '@/lib/settings-nav';
import { toneGradient, type SettingsTone } from '@/lib/settings-tones';

/**
 * The parts every Settings page is built from.
 *
 * Settings grew one pane at a time, and each pane invented its own shape:
 * a 10px upper-case heading here, a bordered card there, a bare row with a
 * switch somewhere else. A page is now always the same three things — a
 * header that says what the page is for, groups under plain headings, and rows
 * inside each group's card — so two pages written a year apart still read as
 * one screen.
 *
 * Nothing in here knows what a setting is. It is layout only, which is what
 * lets the cloud-only panes (Plan, Agent, Relay) use the same file.
 *
 * **Explanations are behind ⓘ, not on the page.** A page's or a group's
 * `description`, and a row's `info`, open from a small info button beside the
 * title. Settings had become paragraphs between the controls — what a page is
 * for, what a switch does, what it costs — and the controls were hard to find
 * among them. What stays visible under a row's title is a few words at most,
 * or a value that changes (a status, a count, the chosen option).
 */

/**
 * The level a popover opened from `el` must sit at to be seen: one above the
 * dialog it is in, or the popover's own default outside one.
 *
 * Popovers are at 10020 and dialogs at 10050 or higher — a dialog opened from
 * an expanded panel climbs further (lib/overlay-elevation). Settings' own
 * dialog happens to sit at 10010, so ⓘ worked there and opened invisibly
 * behind every other dialog, including the one Settings opens on top of
 * itself. Read at open, from the dialog actually in the way.
 */
function levelAbove(el: HTMLElement | null): number | undefined {
  const dialog = el?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
  const z = dialog ? Number.parseInt(getComputedStyle(dialog).zIndex, 10) : NaN;
  return Number.isFinite(z) && z >= 10020 ? z + 1 : undefined;
}

/** ⓘ beside a title: the explanation, one tap away rather than always on screen. */
export function InfoButton({ children, label = 'More about this', className }: {
  children: ReactNode;
  /** What a screen reader calls the button. */
  label?: string;
  className?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [zIndex, setZIndex] = useState<number | undefined>();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={label}
          // Measured on the way down, not at open: Radix copies the content's
          // z-index onto its positioning wrapper once, as the content mounts,
          // so the level has to be in place before the click that opens it.
          onPointerDown={() => setZIndex(levelAbove(trigger.current))}
          onFocus={() => setZIndex(levelAbove(trigger.current))}
          data-testid="settings-info"
          className={cn(
            'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground/70 transition-colors',
            'hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className,
          )}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // Clear of the screen's edge on a phone, where it otherwise ran flush.
        collisionPadding={12}
        style={zIndex ? { zIndex } : undefined}
        className="w-72 space-y-2 p-3 text-xs font-normal leading-relaxed text-muted-foreground"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * What a page can ask of the dialog it is shown in.
 *
 * A context rather than props because the pages that need it are several
 * levels down and two of them are not in this repo: the cloud-only panes link
 * to other pages (Agent → Plan) and have no other way to reach the shell.
 */
export interface SettingsLayout {
  /**
   * The phone layout: the dialog's own bar already carries the page's name and
   * the way back, so a page header drops its title and breadcrumb.
   */
  phone: boolean;
  /**
   * Go to another page, optionally to a group on it, to one home, or to one
   * of the page's own items (a share link, on a home). An item carries its
   * title, because the dialog's bar names it on a phone and only the page
   * knows it. Takes the old page ids too: they resolve to where things went.
   */
  navigate: (tab: AnySettingsTab, target?: SettingsTarget) => void;
  /**
   * The page this one opens from, for a page inside another (Plan inside
   * Account, Integrations inside Advanced). A desktop page header draws it as
   * the breadcrumb, so a page that does not know where it is shown — the
   * cloud package's — still says how to get back.
   */
  parent?: { label: string; go: () => void };
}

export interface SettingsTarget {
  anchor?: string;
  homeId?: string;
  /** With a home: which of its pages. Without one, the first home's. */
  homePage?: HomePageId;
  /** On Homes: open the way to add one. */
  add?: boolean;
  item?: { key: string; title: string };
}

const SettingsLayoutContext = createContext<SettingsLayout>({ phone: false, navigate: () => {} });

export const SettingsLayoutProvider = SettingsLayoutContext.Provider;

/** Outside the dialog (a test, a standalone render) this is a wide page that links nowhere. */
export function useSettingsLayout(): SettingsLayout {
  return useContext(SettingsLayoutContext);
}

/**
 * A page's title, with what the page is for behind ⓘ.
 *
 * `subtitle` is for a fact about the thing the page is about ("Room in County
 * Hall · 14 accessories"), which stays visible; `description` is an
 * explanation, which does not.
 */
export function SettingsPageHeader({ title, description, subtitle, actions, breadcrumb: given, badges }: {
  title: ReactNode;
  description?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
  badges?: ReactNode;
}) {
  const { phone, parent } = useSettingsLayout();
  const breadcrumb = given ?? (parent && (
    <span className="inline-flex min-w-0 items-center gap-1">
      <button type="button" onClick={parent.go} className="hover:text-foreground hover:underline">{parent.label}</button>
      <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{title}</span>
    </span>
  ));
  if (phone) {
    // The bar above names the page, and the index row led here: what the
    // page is for is not repeated on a phone.
    if (!badges && !subtitle && !actions) return null;
    return (
      <div className="space-y-2" data-testid="settings-page-header">
        {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3" data-testid="settings-page-header">
      {/* The title keeps a reasonable width, and the actions wrap under it
          when there is not room for both — rather than the actions keeping
          their line and squeezing the title to a word or a letter a line. */}
      <div className="min-w-[min(100%,15rem)] flex-1">
        {breadcrumb && <div className="mb-1 text-xs text-muted-foreground">{breadcrumb}</div>}
        {/* The ⓘ sits beside the heading, not in it, so the heading is read
            out as its title alone. */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xl font-semibold tracking-tight">
            <span className="min-w-0 break-words">{title}</span>
            {badges}
          </h2>
          {description && <InfoButton label={typeof title === 'string' ? `About ${title}` : undefined}>{description}</InfoButton>}
        </div>
        {subtitle && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A heading and the card of rows beneath it. */
export function SettingsGroup({ title, description, action, badge, id, footer, children, className, cardClassName }: {
  title?: ReactNode;
  description?: ReactNode;
  /** Right-aligned beside the heading — the one thing you do to this group. */
  action?: ReactNode;
  badge?: ReactNode;
  /** In-page anchor, used by search and by links between pages. */
  id?: string;
  /** A line under the card. */
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  cardClassName?: string;
}) {
  return (
    <section id={id} data-settings-group={id} className={cn('scroll-mt-4 space-y-2', className)}>
      {(title || action) && (
        // In line with the rows' words, on a phone and a desktop alike.
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4">
          {title && <h3 className={GROUPED_HEADING}>{title}</h3>}
          {badge}
          {description && (
            <InfoButton label={typeof title === 'string' ? `About ${title}` : undefined}>{description}</InfoButton>
          )}
          {action && <div className="ml-auto shrink-0 text-xs">{action}</div>}
        </div>
      )}
      <SettingsCard className={cardClassName}>{children}</SettingsCard>
      {footer && <p className="px-4 text-xs text-muted-foreground">{footer}</p>}
    </section>
  );
}

/** The card on its own, for the few blocks that are not a list of rows. */
export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        // The card has no outline: it is white on a grey page, and stands
        // forward by that alone (see `.settings-grouped`). A desktop had an
        // outlined card on a white page until it was given the phone's look.
        'divide-y divide-border overflow-hidden rounded-2xl bg-card',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A group's heading: small capitals in grey, in line with the rows' words. */
export const GROUPED_HEADING = 'text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground';

/**
 * Starts a row's dividing line at its words, as iOS does.
 *
 * The line itself is the card's (`divide-y` puts it across the whole row).
 * This goes on the element holding the row's words and paints the card's own
 * colour over the line from the row's left edge up to where the words start —
 * an absolutely placed box left at its static position, so it needs no
 * knowledge of how wide the icon before the words is. The row must be
 * `relative overflow-x-clip` (`INSET_RULE_ROW`). On a first row, which has no
 * line, it paints card on card.
 */
export const INSET_RULE = "before:pointer-events-none before:absolute before:-top-px before:-ml-[100vw] before:h-px before:w-[100vw] before:bg-card before:content-['']";
export const INSET_RULE_ROW = 'relative overflow-x-clip';

/**
 * The coloured tile at the head of a row, with a page's icon in white on
 * it. `hero` is the large one at the head of a home's menu, and `rail` the
 * small one in a desktop's side menu.
 */
export function SettingsIconTile({ tone, size = 'row', children }: {
  tone: SettingsTone;
  size?: 'row' | 'hero' | 'rail';
  children: ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      data-tone={tone}
      style={{ backgroundImage: toneGradient(tone) }}
      className={cn(
        'flex shrink-0 items-center justify-center text-white',
        size === 'hero'
          ? 'h-[3.75rem] w-[3.75rem] rounded-2xl [&>svg]:h-8 [&>svg]:w-8'
          : size === 'rail'
            ? 'h-[1.375rem] w-[1.375rem] rounded-md [&>svg]:h-3 [&>svg]:w-3'
            : 'h-[1.875rem] w-[1.875rem] rounded-lg [&>svg]:h-[1.0625rem] [&>svg]:w-[1.0625rem]',
      )}
    >
      {children}
    </span>
  );
}

/**
 * A row that opens a page, on a phone: its tile, its name, how things stand
 * there, and the arrow. The index and a home's menu are both lists of these.
 *
 * `leading` replaces the tile for the one row that is an action and not a
 * page (Add a home), which is then written in the accent colour with no arrow.
 */
export function SettingsNavRow({ icon, tone, leading, label, value, onClick, testId, valueTestId, action }: {
  icon?: ReactNode;
  tone?: SettingsTone;
  leading?: ReactNode;
  label: ReactNode;
  /** A few words or a changing value; gives way to the name when the row is tight. */
  value?: ReactNode;
  onClick: () => void;
  testId?: string;
  valueTestId?: string;
  action?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(INSET_RULE_ROW, 'flex min-h-[3.125rem] w-full items-center gap-3 px-4 py-2 text-left text-[0.9375rem] transition-colors active:bg-muted/60')}
    >
      {leading ?? (tone && <SettingsIconTile tone={tone}>{icon}</SettingsIconTile>)}
      <span className={cn(INSET_RULE, 'flex min-w-0 flex-1 items-center gap-2')}>
        {/* The name wins the width; the value takes what is left and gives way first. */}
        <span className={cn('max-w-[70%] shrink-0 truncate', action && 'text-primary')}>{label}</span>
        <span className="flex min-w-0 flex-1 justify-end truncate text-sm text-muted-foreground" data-testid={valueTestId}>{value}</span>
        {!action && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />}
      </span>
    </button>
  );
}

/**
 * One setting: what it is, a line on what it does, and its control.
 *
 * `indent` is for a setting that only means something under the row above it
 * (shared-link analytics under Analytics, one automation under its home).
 */
export function SettingsRow({ title, description, info, control, leading, indent, children, className, onClick, testId }: {
  title?: ReactNode;
  /** A few words, or a value that changes. Anything longer belongs in `info`. */
  description?: ReactNode;
  /**
   * What the setting does, at length, behind ⓘ beside the title. Not drawn on
   * a row that is itself a button: a button cannot hold another.
   */
  info?: ReactNode;
  control?: ReactNode;
  leading?: ReactNode;
  indent?: boolean;
  /** Extra content under the title and description, inside the text column. */
  children?: ReactNode;
  className?: string;
  /** Makes the whole row a button — for rows that open something. */
  onClick?: () => void;
  testId?: string;
}) {
  const { phone } = useSettingsLayout();
  const body = (
    <>
      {leading && <div className="flex shrink-0 items-center">{leading}</div>}
      {/* An indented row is tinted, and the card-coloured cover would show on it: its line runs the full width. */}
      <div className={cn('min-w-0 flex-1', !indent && INSET_RULE)}>
        {title && (
          <div className={cn('flex items-center gap-1.5 text-sm', indent ? 'font-normal' : 'font-medium')}>
            <span className="min-w-0">{title}</span>
            {info && !onClick && (
              <InfoButton label={typeof title === 'string' ? `About ${title}` : undefined}>{info}</InfoButton>
            )}
          </div>
        )}
        {description && <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>}
        {children}
      </div>
      {control && <div className="flex shrink-0 items-center gap-2">{control}</div>}
    </>
  );
  const rowClass = cn(
    'flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-2.5 text-left',
    INSET_RULE_ROW,
    indent && 'min-h-[2.75rem] bg-muted/25 pl-11',
    // A touch has no hover, and a hover style there sticks to the row last
    // pressed until something else is: on a phone the row answers the press.
    onClick && (phone ? 'transition-colors active:bg-muted/60' : 'transition-colors hover:bg-muted/40'),
    className,
  );
  if (onClick) {
    return <button type="button" onClick={onClick} className={rowClass} data-testid={testId}>{body}</button>;
  }
  return <div className={rowClass} data-testid={testId}>{body}</div>;
}

/** A row whose control is a switch, with the save error the old panes showed. */
export function SettingsSwitchRow({ title, description, info, checked, onChange, disabled, failed, indent, ariaLabel, leading, testId }: {
  title: ReactNode;
  description?: ReactNode;
  info?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** The last save of this setting failed. */
  failed?: boolean;
  indent?: boolean;
  ariaLabel?: string;
  leading?: ReactNode;
  testId?: string;
}) {
  return (
    <SettingsRow
      title={title}
      description={description}
      info={info}
      indent={indent}
      leading={leading}
      testId={testId}
      control={(
        <>
          {failed && <SaveError />}
          <Switch
            checked={checked}
            disabled={disabled}
            onCheckedChange={onChange}
            aria-label={ariaLabel ?? (typeof title === 'string' ? title : undefined)}
          />
        </>
      )}
    />
  );
}

/** A fact about something: its name on the left, its value on the right. */
export function SettingsFact({ label, value, hint, mono }: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-4 px-4 py-2 text-xs">
      <div className="w-32 shrink-0 text-muted-foreground sm:w-36">{label}</div>
      <div className="min-w-0 flex-1">
        <div className={cn('break-words font-medium', mono && 'font-mono text-[11px] font-normal')}>{value}</div>
        {hint && <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
}

/** Marks something only Developer Mode shows, so it never looks like a stray. */
export function DevBadge() {
  return (
    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
      Dev
    </span>
  );
}

export function SaveError() {
  return (
    <span className="whitespace-nowrap rounded bg-destructive px-2 py-1 text-xs text-destructive-foreground shadow-lg">
      Failed to save
    </span>
  );
}

/** A two- or three-way choice, drawn as one control rather than a row of buttons. */
export function SettingsSegmented<T extends string>({ value, options, onChange, ariaLabel, disabled }: {
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map(option => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-md px-3 py-1 text-xs transition-colors disabled:opacity-50',
              // The card's colour, not the page's: on a phone the page is grey, and a
              // grey choice on a grey track is hard to tell from the others.
              selected ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** A notice inside a page: quieter than a toast, louder than helper text. */
export function SettingsNotice({ tone = 'muted', icon, children, className }: {
  tone?: 'muted' | 'amber';
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs',
        tone === 'amber'
          ? 'border-amber-500/50 bg-amber-500/5 text-foreground'
          : 'bg-muted/30 text-muted-foreground',
        className,
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
