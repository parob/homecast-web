// Text that can carry values from earlier in the run: "Back home. In the
// garage: [Agent's answer]". The engine reads `{{ nodes['ag'].data.text }}`;
// a person sees the value's name, as a chip, and picks it by name.
//
// The text is still saved as the engine's template, so anything written
// before — or by an agent, or by hand — opens as it was, with the values this
// automation can name shown as chips and anything else shown as written.

import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { chipFor, type EarlierValue } from '../outline/earlier-values';

const TOKEN = /\{\{\s*([\s\S]+?)\s*\}\}/g;

/** Split template text into plain runs and `{{ … }}` values. */
export function splitTemplate(text: string): { text?: string; expression?: string }[] {
  const parts: { text?: string; expression?: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index! > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ expression: match[1] });
    last = match.index! + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

const CHIP = 'mx-0.5 inline-flex items-center rounded-md bg-violet-100 px-1.5 text-[0.92em] font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-200';

/** Template text for reading: values by name, as chips. */
export function TemplateText({ text, values, className }: { text: string; values: EarlierValue[]; className?: string }) {
  return (
    <span className={className}>
      {splitTemplate(text).map((part, i) => {
        if (part.text !== undefined) return <span key={i}>{part.text}</span>;
        const name = chipFor(part.expression!, values);
        return name
          ? <span key={i} className={CHIP} data-chip>{name}</span>
          : <code key={i} className="rounded bg-muted px-1 text-[0.85em]">{`{{ ${part.expression} }}`}</code>;
      })}
    </span>
  );
}

// ── Editing ──────────────────────────────────────────────────────────────────

function serialize(root: Node): string {
  let out = '';
  root.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) out += node.textContent ?? '';
    else if (node instanceof HTMLElement) {
      if (node.dataset.expr) out += `{{ ${node.dataset.expr} }}`;
      else if (node.tagName === 'BR') out += '\n';
      else out += (node.tagName === 'DIV' && out && !out.endsWith('\n') ? '\n' : '') + serialize(node);
    }
  });
  return out;
}

function chipNode(expression: string, values: EarlierValue[]): HTMLElement {
  const name = chipFor(expression, values);
  const el = document.createElement('span');
  el.contentEditable = 'false';
  el.dataset.expr = expression;
  el.className = name ? CHIP : 'mx-0.5 rounded bg-muted px-1 font-mono text-[0.85em]';
  el.textContent = name ?? `{{ ${expression} }}`;
  return el;
}

function build(root: HTMLElement, text: string, values: EarlierValue[]) {
  root.replaceChildren(...splitTemplate(text).map((part) => (
    part.text !== undefined ? document.createTextNode(part.text) : chipNode(part.expression!, values)
  )));
}

export interface TemplateFieldHandle {
  insert: (expression: string) => void;
}

interface TemplateFieldProps {
  value: string;
  onChange: (value: string) => void;
  values: EarlierValue[];
  multiline?: boolean;
  placeholder?: string;
  ariaLabel: string;
  testId?: string;
}

export const TemplateField = forwardRef<TemplateFieldHandle, TemplateFieldProps>(function TemplateField(
  { value, onChange, values, multiline, placeholder, ariaLabel, testId }, ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);

  // Draw the text when it changes from outside; leave it alone while it is the
  // person's own typing, or the caret would jump.
  useLayoutEffect(() => {
    if (!el.current) return;
    if (serialize(el.current) !== value) build(el.current, value, values);
  }, [value, values]);

  const remember = () => {
    const selection = window.getSelection();
    if (selection?.rangeCount && el.current?.contains(selection.anchorNode)) saved.current = selection.getRangeAt(0).cloneRange();
  };

  useImperativeHandle(ref, () => ({
    insert: (expression: string) => {
      const root = el.current;
      if (!root) return;
      const chip = chipNode(expression, values);
      const range = saved.current && root.contains(saved.current.startContainer) ? saved.current : null;
      if (range) {
        range.deleteContents();
        range.insertNode(chip);
        range.setStartAfter(chip);
        range.collapse(true);
      } else {
        root.appendChild(chip);
      }
      const space = document.createTextNode(' ');
      chip.after(space);
      onChange(serialize(root));
      // Carry on typing after it.
      const after = document.createRange();
      after.setStartAfter(space);
      after.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(after);
      saved.current = after.cloneRange();
      root.focus();
    },
  }), [values, onChange]);

  return (
    <div
      ref={el}
      role="textbox"
      aria-label={ariaLabel}
      aria-multiline={multiline || undefined}
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder}
      data-testid={testId}
      onInput={() => { if (el.current) onChange(serialize(el.current)); remember(); }}
      onKeyUp={remember}
      onMouseUp={remember}
      onBlur={remember}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (multiline) document.execCommand('insertText', false, '\n');
      }}
      onPaste={(e) => {
        // Words only: a pasted page would otherwise bring its markup along.
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
      }}
      className={cn(
        'w-full whitespace-pre-wrap break-words rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring',
        'empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]',
        multiline ? 'min-h-[4.5rem]' : 'min-h-9',
      )}
    />
  );
});

/** "Insert a value from an earlier step": the values by step, then a way to write a formula. */
export function EarlierValuePicker({ values, onPick, onFormula }: {
  values: EarlierValue[];
  onPick: (expression: string) => void;
  onFormula?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, EarlierValue[]>();
    for (const v of values) {
      // Filtering a list by what it shows, not reading meaning into words.
      if (q && !`${v.group} ${v.label}`.toLowerCase().includes(q)) continue;
      map.set(v.group, [...(map.get(v.group) ?? []), v]);
    }
    return [...map.entries()];
  }, [values, query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 py-0.5 text-xs font-semibold text-primary hover:underline"
          data-testid="insert-earlier-value"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
          Insert a value from an earlier step
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-[10070] w-80 p-2" data-picker-surface>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search values"
          aria-label="Search values"
          className="mb-1 h-8 w-full rounded-md bg-muted px-2.5 text-sm outline-none"
        />
        <div className="max-h-72 overflow-y-auto" data-testid="earlier-values">
          {groups.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">Nothing has happened before this step that it could use.</p>}
          {groups.map(([group, items]) => (
            <div key={group} className="py-1">
              <p className="truncate px-2 pb-0.5 text-[11px] font-semibold text-muted-foreground">{group}</p>
              {items.map((v) => (
                <button
                  key={v.expression}
                  type="button"
                  onClick={() => { onPick(v.expression); setOpen(false); }}
                  className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                >
                  {v.label}
                </button>
              ))}
            </div>
          ))}
        </div>
        {onFormula && (
          <button type="button" onClick={() => { onFormula(); setOpen(false); }} className="mt-1 w-full border-t px-2 pt-2 text-left text-xs font-semibold text-primary">
            Write a formula instead
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
