/**
 * Which engine runs an automation, as a coloured label.
 *
 * Apple Home's automations and Homecast's share one list, and the engine was a
 * grey word under the name — the same weight as everything else in the row, so
 * the two kinds read as one. Each now has its own colour, taken from its own
 * app icon: Apple Home's orange house, Homecast's blue. The same label heads
 * each editor, so the colour follows the automation from the list into it.
 */

export type AutomationEngineKind = 'homekit' | 'homecast';

const NAMES: Record<AutomationEngineKind, string> = {
  homekit: 'Apple Home',
  homecast: 'Homecast',
};

/**
 * Tints for a light surface and for the dashboard's dark glass. Each pairs a
 * faint fill with ink a few steps further along the same hue, so the label
 * holds its contrast on either.
 */
const TINTS: Record<AutomationEngineKind, { light: string; dark: string }> = {
  homekit: {
    light: 'bg-orange-500/15 text-orange-700',
    dark: 'bg-orange-400/20 text-orange-200',
  },
  homecast: {
    light: 'bg-blue-500/15 text-blue-700',
    dark: 'bg-blue-400/20 text-blue-200',
  },
};

export function engineName(kind: AutomationEngineKind): string {
  return NAMES[kind];
}

export function EngineLabel({ kind, onDark, className = '' }: {
  kind: AutomationEngineKind;
  /** Drawn over the dashboard's dark glass rather than a light surface. */
  onDark?: boolean;
  className?: string;
}) {
  const tint = onDark ? TINTS[kind].dark : TINTS[kind].light;
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-1.5 py-px text-[0.66rem] font-semibold leading-[0.95rem] ${tint} ${className}`}
      data-engine={kind}
    >
      {NAMES[kind]}
    </span>
  );
}
