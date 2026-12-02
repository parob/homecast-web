import { useMemo, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  SETTINGS_PAGE_META, searchSettings, type SettingsNavFlags, type SettingsSearchEntry,
} from '@/lib/settings-nav';

/**
 * Find a setting by the name it has on screen.
 *
 * A filter, not an interpreter: it narrows the list of settings to the ones
 * whose own name, group or page contains what was typed, and the person picks.
 * `inline` lays the results out in the page (the phone's index); otherwise they
 * drop down under the field.
 */
export function SettingsSearch({ flags, onPick, inline = false, className, onActiveChange }: {
  flags: SettingsNavFlags;
  onPick: (entry: SettingsSearchEntry) => void;
  inline?: boolean;
  className?: string;
  /** Tells the phone index whether to step aside for the results. */
  onActiveChange?: (searching: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const [focused, setFocused] = useState(false);
  const results = useMemo(() => searchSettings(query, flags), [query, flags]);
  const searching = query.trim().length > 0;
  const open = searching && (inline || focused);

  const update = (value: string) => {
    setQuery(value);
    setHighlighted(0);
    onActiveChange?.(value.trim().length > 0);
  };

  const pick = (entry: SettingsSearchEntry) => {
    update('');
    onPick(entry);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted(i => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[highlighted]) {
      e.preventDefault();
      pick(results[highlighted]);
    } else if (e.key === 'Escape' && searching) {
      // Clear the query first; a second Escape closes the dialog as usual.
      e.preventDefault();
      e.stopPropagation();
      update('');
    }
  };

  const list = open && (
    <ul
      role="listbox"
      aria-label="Matching settings"
      data-testid="settings-search-results"
      className={cn(
        inline
          ? 'mt-3 divide-y divide-border/70 overflow-hidden rounded-xl border bg-card'
          : 'absolute left-0 right-0 top-full z-20 mt-1.5 max-h-80 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg',
      )}
    >
      {results.length === 0 && (
        <li className="px-3 py-2.5 text-xs text-muted-foreground">No settings match “{query.trim()}”.</li>
      )}
      {results.map((entry, index) => {
        const page = SETTINGS_PAGE_META[entry.tab].label;
        return (
          <li key={`${entry.tab}:${entry.label}`} role="option" aria-selected={index === highlighted}>
            <button
              type="button"
              // mousedown, not click: the field's blur would close the list first.
              onMouseDown={e => { e.preventDefault(); pick(entry); }}
              onMouseEnter={() => setHighlighted(index)}
              className={cn(
                'flex w-full items-baseline gap-2 text-left text-sm',
                inline ? 'px-4 py-2.5' : 'rounded-lg px-2.5 py-1.5',
                index === highlighted && 'bg-muted',
              )}
            >
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {entry.group && entry.group !== entry.label ? `${page} › ${entry.group}` : page}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-[0.5625rem] h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
      <input
        type="text"
        role="combobox"
        aria-expanded={!!open}
        aria-controls={undefined}
        aria-label="Search settings"
        placeholder="Search settings"
        value={query}
        onChange={e => update(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoComplete="off"
        spellCheck={false}
        className="h-8 w-full rounded-lg border bg-muted/40 pl-8 pr-8 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:bg-background"
      />
      {searching && (
        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); update(''); }}
          aria-label="Clear search"
          className="absolute right-1.5 top-1.5 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      )}
      {list}
    </div>
  );
}
