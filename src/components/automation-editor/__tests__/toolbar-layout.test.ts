// The flow editor's header gives way in order of importance as it narrows:
// status first, then Runs and Versions into the ⋯ menu, then the words on Add
// step and Test, then Test itself into the menu. Save and Close are not in the
// rule — they never go.
import { describe, it, expect } from 'vitest';
import {
  toolbarLayout, TOOLBAR_LABELS_MIN, TOOLBAR_PANELS_MIN, TOOLBAR_STATUS_MIN, TOOLBAR_TEST_MIN,
} from '../toolbar-layout';

const all = { status: true, panelsInline: true, labels: true, testInline: true };

describe('toolbarLayout', () => {
  it('shows everything when there is room', () => {
    expect(toolbarLayout(1600)).toEqual(all);
  });

  it('drops the status first', () => {
    expect(toolbarLayout(TOOLBAR_STATUS_MIN - 1)).toEqual({ ...all, status: false });
  });

  it('then folds Runs and Versions into the menu', () => {
    expect(toolbarLayout(TOOLBAR_PANELS_MIN - 1)).toEqual({ ...all, status: false, panelsInline: false });
  });

  it('then takes the words off Add step and Test', () => {
    expect(toolbarLayout(TOOLBAR_LABELS_MIN - 1)).toEqual({ status: false, panelsInline: false, labels: false, testInline: true });
  });

  it('then moves Test into the menu', () => {
    expect(toolbarLayout(TOOLBAR_TEST_MIN - 1)).toEqual({ status: false, panelsInline: false, labels: false, testInline: false });
    // The Mac app's dialog at its narrowest, a 640px window less 88px.
    expect(toolbarLayout(552).testInline).toBe(false);
  });

  it('gives way in that order, never the other way round', () => {
    expect(TOOLBAR_STATUS_MIN).toBeGreaterThan(TOOLBAR_PANELS_MIN);
    expect(TOOLBAR_PANELS_MIN).toBeGreaterThan(TOOLBAR_LABELS_MIN);
    expect(TOOLBAR_LABELS_MIN).toBeGreaterThan(TOOLBAR_TEST_MIN);
  });

  it('assumes room before the header has been measured', () => {
    expect(toolbarLayout(0)).toEqual(all);
    expect(toolbarLayout(Number.NaN)).toEqual(all);
  });
});
