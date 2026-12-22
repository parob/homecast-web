import React from 'react';
import type { TriState } from './powerState';
import { AppleArt } from './appleArt';

/**
 * The Home app's switch in an opened accessory: a tall slab with a block that
 * sits at the foot when it is off and at the top when it is on.
 */
export const AppleToggle: React.FC<{
  state: TriState;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
  description?: string;
  /** Which of our icons, and what to draw for a kind that has none. */
  type?: string | null;
  fallback?: React.ReactNode;
}> = ({ state, onChange, disabled, busy, label, description, type, fallback }) => (
  <button
    type="button"
    role="switch"
    aria-checked={state === 'mixed' ? 'mixed' : state === 'on'}
    aria-label={label}
    aria-description={description}
    aria-busy={busy || undefined}
    disabled={disabled}
    onClick={(e) => { e.stopPropagation(); onChange(state !== 'on'); }}
    className="ah-toggle"
  >
    <i className="ah-toggle-knob"><AppleArt type={type} fallback={fallback} /></i>
  </button>
);

/** One of a few, stacked in the same slab: an alarm's modes. */
export const AppleChoice: React.FC<{
  label: string;
  options: ReadonlyArray<{ value: number; label: string }>;
  value: number | null;
  onSelect: (value: number) => void;
  disabled?: boolean;
}> = ({ label, options, value, onSelect, disabled }) => {
  const at = options.findIndex(o => o.value === value);
  return (
    <div role="radiogroup" aria-label={label} className="ah-choice" style={{ ['--n' as string]: options.length, ['--at' as string]: Math.max(0, at) }}>
      {at >= 0 && <span aria-hidden className="ah-choice-block" />}
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          onClick={(e) => { e.stopPropagation(); if (o.value !== value) onSelect(o.value); }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};
