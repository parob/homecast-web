/**
 * What the flow editor's header shows at a given width.
 *
 * The header was one fixed row: a wide name field, every button with its
 * label, and the run status. It needs about 1,300px; the dialog is the window
 * less 48px (88px in the Mac app), so on most laptops and any narrow window
 * Test, Save and Close went off the right edge, where the dialog clips. It now
 * gives way in order of importance — the name field shrinks first, then:
 *
 *   1. the run status goes (it is in Runs too)
 *   2. Runs and Versions move into the ⋯ menu
 *   3. Add step and Test drop their words; the spacing tightens and the logo goes
 *   4. Test moves into the ⋯ menu
 *
 * The name, the on/off switch, undo, redo, Add step, ⋯, Save and Close stay.
 *
 * Widths are the header's own, measured — not the window's — because the
 * dialog's margins differ between the browser and the Mac app. They were found
 * by measuring each control at the app's 20px root size.
 */
export interface ToolbarLayout {
  /** The engine label and the last run, beside the name. */
  status: boolean;
  /** Runs and Versions as buttons; otherwise they are in the ⋯ menu. */
  panelsInline: boolean;
  /** "Add step" and "Test" in words, the logo, and the roomier spacing. */
  labels: boolean;
  /** Test as a button; otherwise it is in the ⋯ menu. */
  testInline: boolean;
}

export const TOOLBAR_STATUS_MIN = 1200;
export const TOOLBAR_PANELS_MIN = 1040;
export const TOOLBAR_LABELS_MIN = 860;
export const TOOLBAR_TEST_MIN = 620;

export function toolbarLayout(width: number): ToolbarLayout {
  // Before the first measurement, assume room: a desktop opens wide, and a
  // header that starts compact and then expands is a jump of its own.
  if (!(width > 0)) return { status: true, panelsInline: true, labels: true, testInline: true };
  return {
    status: width >= TOOLBAR_STATUS_MIN,
    panelsInline: width >= TOOLBAR_PANELS_MIN,
    labels: width >= TOOLBAR_LABELS_MIN,
    testInline: width >= TOOLBAR_TEST_MIN,
  };
}
