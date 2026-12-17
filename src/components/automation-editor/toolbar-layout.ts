/**
 * What the editor's header shows, step by step as room runs out.
 *
 * Close, the name, its Homecast label and on/off switch on the left; on the
 * right Delete (a saved automation), Outline/Flow, undo and redo, History,
 * Test, ⋯ and Save. It gives way
 * in order of importance — the name field shrinks first, then:
 *
 *   1. the last run goes from History's label (it is in History too)
 *   2. Delete moves into the ⋯ menu (it is rarely wanted, and asks first)
 *   3. Outline/Flow, History and Test drop their words
 *   4. History moves into the ⋯ menu
 *   5. Test moves into the ⋯ menu
 *   6. the Homecast label goes (the editor's own look says it)
 *   7. Save drops its word
 *   8. undo and redo move into the ⋯ menu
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
  /** Delete as a button; otherwise it is in the ⋯ menu. */
  deleteInline: boolean;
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

export const TOOLBAR_TIERS = 8;

export function toolbarAtTier(tier: number): ToolbarLayout {
  const t = Math.max(0, Math.min(TOOLBAR_TIERS, Math.floor(tier) || 0));
  return {
    status: t < 1,
    deleteInline: t < 2,
    labels: t < 3,
    historyInline: t < 4,
    testInline: t < 5,
    engineLabel: t < 6,
    saveLabel: t < 7,
    undoInline: t < 8,
  };
}
