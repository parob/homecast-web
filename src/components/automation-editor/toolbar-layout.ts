/**
 * What the editor's header shows, step by step as room runs out.
 *
 * Close, the name, its Homecast label and on/off switch on the left; on the
 * right Outline/Flow, undo and redo, History, Test, ⋯ and Save. It gives way
 * in order of importance — the name field shrinks first, then:
 *
 *   1. the last run goes from History's label (it is in History too)
 *   2. Outline/Flow, History and Test drop their words
 *   3. History moves into the ⋯ menu
 *   4. Test moves into the ⋯ menu
 *   5. the Homecast label goes (the editor's own look says it)
 *   6. Save drops its word
 *   7. undo and redo move into the ⋯ menu
 *
 * Close, the name, the switch, Outline/Flow, ⋯ and Save always stay. Adding a
 * step is not in the header: every path ends in its own "+".
 *
 * Which step is chosen by measuring the header, not from fixed widths (see
 * useToolbarFit): the controls' sizes follow the app's text size and the
 * name's length, and widths fixed in advance were wrong the first time the
 * text size changed.
 */
export interface ToolbarLayout {
  /** The last run, beside History. */
  status: boolean;
  /** Words on Outline/Flow, History and Test. */
  labels: boolean;
  /** History as a button; otherwise it is in the ⋯ menu. */
  historyInline: boolean;
  /** Test as a button; otherwise it is in the ⋯ menu. */
  testInline: boolean;
  /** The Homecast label beside the name. */
  engineLabel: boolean;
  /** "Save" in words beside its icon. */
  saveLabel: boolean;
  /** Undo and redo as buttons; otherwise they are in the ⋯ menu. */
  undoInline: boolean;
}

export const TOOLBAR_TIERS = 7;

export function toolbarAtTier(tier: number): ToolbarLayout {
  const t = Math.max(0, Math.min(TOOLBAR_TIERS, Math.floor(tier) || 0));
  return {
    status: t < 1,
    labels: t < 2,
    historyInline: t < 3,
    testInline: t < 4,
    engineLabel: t < 5,
    saveLabel: t < 6,
    undoInline: t < 7,
  };
}
