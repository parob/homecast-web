// @vitest-environment jsdom
//
// "User Editable" has to mean something for every virtual accessory type.
//
// The widget drew a control per characteristic in a switch whose `default`
// branch returned nothing, so `input_text` and `input_datetime` rendered as a
// value with no way to change it — indistinguishable from the read-only setting
// being stuck on. A type added later would fail the same silent way, so the
// coverage assertion below runs over the whole characteristic list rather than
// naming the two that were missing.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { VirtualAccessoryWidget } from '../VirtualAccessoryWidget';
import { VirtualAccessoryEditProvider } from '../VirtualAccessoryEditContext';
import type { WidgetProps } from '../types';

// The widget tree reaches lib/config, which reads localStorage at import time.
vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

// jsdom has no matchMedia, and the widget tree reaches a breakpoint hook.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

afterEach(cleanup);

/** Every characteristic the relay can publish for a virtual accessory. */
const VIRTUAL_CHARS = [
  'virtual_mode', 'virtual_count', 'virtual_number',
  'virtual_timer', 'virtual_text', 'virtual_datetime',
] as const;

function accessoryFor(characteristicType: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'va-1',
    name: 'Test Value',
    category: 'Other',
    isReachable: true,
    isVirtual: true,
    isUserEditable: true,
    services: [{
      id: 'va-1:service',
      name: 'Test Value',
      serviceType: 'virtual',
      characteristics: [{
        id: `va-1:${characteristicType}`,
        characteristicType,
        value: characteristicType === 'virtual_count' ? 2 : '',
        isReadable: true,
        isWritable: true,
      }],
    }],
    ...extra,
  };
}

/** Renders with a live timer reading, as the dashboard's context provides it. */
function renderWithTimer(accessory: Record<string, unknown>, timer: Record<string, unknown>) {
  render(
    <VirtualAccessoryEditProvider
      value={{
        edit: () => undefined,
        remove: () => undefined,
        definition: () => undefined,
        timer: () => timer as never,
      } as never}
    >
      <VirtualAccessoryWidget
        {...({
          accessory,
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />
    </VirtualAccessoryEditProvider>,
  );
}

function renderWidget(characteristicType: string, extra: Record<string, unknown> = {}) {
  const writes: unknown[][] = [];
  const props = {
    accessory: accessoryFor(characteristicType, extra),
    getEffectiveValue: (_id: string, _c: string, v: unknown) => v,
    onSetValue: (...args: unknown[]) => { writes.push(args); },
    onSlider: (...args: unknown[]) => { writes.push(args); },
    onToggle: () => {},
  } as unknown as WidgetProps;
  render(<VirtualAccessoryWidget {...props} />);
  return writes;
}

describe('virtual accessory controls', () => {
  it('offers a control for every characteristic type when user-editable', () => {
    const missing: string[] = [];
    for (const char of VIRTUAL_CHARS) {
      cleanup();
      renderWidget(char);
      if (!screen.queryByLabelText(/^(Set|Increase|Start|Stop) /)) missing.push(char);
    }

    expect(missing).toEqual([]);
  });

  // Characteristic values are JSON-encoded in the cache, as HomeKit sends them.
  // This widget read them raw while every other one decodes, so a string came
  // back wearing its quotes: the tile showed `"yo"`, editing it wrote
  // `"\"yo\""`, and each round added another layer.
  it('shows the value, not its JSON encoding', () => {
    cleanup();
    const encoded = accessoryFor('virtual_text');
    encoded.services[0].characteristics[0].value = JSON.stringify('how are you');

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: encoded,
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect((screen.getByLabelText('Set Test Value') as HTMLInputElement).value)
      .toBe('how are you');
  });

  it('treats a JSON-encoded "active" as a running timer', () => {
    cleanup();
    const encoded = accessoryFor('virtual_timer');
    encoded.services[0].characteristics[0].value = JSON.stringify('active');

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: encoded,
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect(screen.getByLabelText('Stop Test Value')).toBeTruthy();
  });

  it('writes the text a user types, on Enter', () => {
    const writes = renderWidget('virtual_text');
    const input = screen.getByLabelText('Set Test Value');

    fireEvent.change(input, { target: { value: 'on holiday' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(writes).toEqual([['va-1', 'virtual_text', 'on holiday']]);
  });

  it('keeps what is being typed even as the polled value changes underneath', () => {
    renderWidget('virtual_text');
    const input = screen.getByLabelText('Set Test Value') as HTMLInputElement;

    fireEvent.change(input, { target: { value: 'half-typ' } });

    // A re-render with the old value must not clobber the draft.
    expect(input.value).toBe('half-typ');
  });

  // A native date input is drawn by the platform: WebKit on Mac Catalyst gave
  // back `31 Jul 2026 at 15:25` where Chrome gave `31/07/2026, 15:25`, and no
  // CSS reaches inside either. The segments are ours now, so the definition
  // decides which of them exist rather than which `type` attribute is set.
  it('offers the date-time segments the definition actually needs', () => {
    const cases: [Record<string, unknown>, string[]][] = [
      [{ virtualHasDate: true, virtualHasTime: true }, ['Day', 'Month', 'Year', 'Hour', 'Minute']],
      [{ virtualHasDate: true, virtualHasTime: false }, ['Day', 'Month', 'Year']],
      [{ virtualHasDate: false, virtualHasTime: true }, ['Hour', 'Minute']],
    ];

    for (const [extra, expected] of cases) {
      cleanup();
      renderWidget('virtual_datetime', extra);
      const shown = ['Day', 'Month', 'Year', 'Hour', 'Minute'].filter(s => screen.queryByLabelText(s));
      expect(shown.sort()).toEqual([...expected].sort());
    }
  });

  it('writes a whole date-time only once every segment is filled', () => {
    const writes = renderWidget('virtual_datetime', { virtualHasDate: true, virtualHasTime: true });

    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '31' } });
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
    // A half-typed date must never reach the relay — a write here would set the
    // value to a day the user never chose.
    expect(writes).toEqual([]);

    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Minute'), { target: { value: '25' } });
    fireEvent.keyDown(screen.getByLabelText('Minute'), { key: 'Enter' });

    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-31T15:25']]);
  });

  it('keeps the storage format each date-time shape had before', () => {
    cleanup();
    const dateOnly = renderWidget('virtual_datetime', { virtualHasDate: true, virtualHasTime: false });
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '01' } });
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '02' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
    fireEvent.keyDown(screen.getByLabelText('Year'), { key: 'Enter' });
    expect(dateOnly).toEqual([['va-1', 'virtual_datetime', '2026-02-01']]);

    cleanup();
    const timeOnly = renderWidget('virtual_datetime', { virtualHasDate: false, virtualHasTime: true });
    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '09' } });
    fireEvent.change(screen.getByLabelText('Minute'), { target: { value: '05' } });
    fireEvent.keyDown(screen.getByLabelText('Minute'), { key: 'Enter' });
    expect(timeOnly).toEqual([['va-1', 'virtual_datetime', '09:05']]);
  });

  // The picker is ours. Keeping a native date input behind the segments for
  // `showPicker()` did nothing whatsoever in Mac Catalyst's WKWebView, which
  // left the Mac app with a field you could only type into — and no native
  // input may come back, because that is what drew `31 Jul 2026 at 15:25`.
  it('opens a picker of our own from the field, with no native input involved', () => {
    cleanup();
    renderWidget('virtual_datetime', { virtualHasDate: true, virtualHasTime: true });

    expect(document.querySelector('input[type="datetime-local"]')).toBeNull();
    expect(document.querySelector('input[type="date"]')).toBeNull();
    expect(screen.queryByRole('grid')).toBeNull();

    // Clicking the digits counts: that is where a hand goes, and when it did
    // nothing the field read as typing-only.
    fireEvent.click(screen.getByLabelText('Day'));
    expect(screen.getByRole('grid')).toBeTruthy();
    expect(screen.getByLabelText('Increase hour')).toBeTruthy();
  });

  it('writes the day pressed in the calendar', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';
    const writes: unknown[][] = [];

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: (...args: unknown[]) => { writes.push(args); },
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.click(screen.getByLabelText('Set Test Value'));
    // The calendar opens on the month already selected, so the 3rd is July's.
    // react-day-picker names its days by their number alone.
    fireEvent.click(screen.getAllByRole('gridcell', { name: '3' })[0]);

    // Nothing yet: a pick is a draft. Writing each step of choosing a date
    // sent values the user had not finished expressing.
    expect(writes).toEqual([]);

    fireEvent.click(screen.getByText('Done'));
    // The time it already had is kept — picking a day is not clearing a time.
    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-03T15:25']]);
  });

  it('sends one change for a whole date-and-time choice, not one per press', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';
    const writes: unknown[][] = [];

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: (...args: unknown[]) => { writes.push(args); },
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.click(screen.getByLabelText('Set Test Value'));
    fireEvent.click(screen.getAllByRole('gridcell', { name: '3' })[0]);
    fireEvent.click(screen.getByLabelText('Increase hour'));
    fireEvent.click(screen.getByLabelText('Increase hour'));
    expect(writes).toEqual([]);

    fireEvent.click(screen.getByText('Done'));
    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-03T17:25']]);
  });

  it('commits a pending pick when the picker is left rather than dismissed', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';
    const writes: unknown[][] = [];

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: (...args: unknown[]) => { writes.push(args); },
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.click(screen.getByLabelText('Set Test Value'));
    fireEvent.click(screen.getAllByRole('gridcell', { name: '3' })[0]);
    // Pressing away from the panel is how it closes on a tile with no Done in
    // reach — deferring the write must not mean losing it.
    fireEvent.pointerDown(document.body);

    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-03T15:25']]);
  });

  it('steps the time from the panel, and keeps the date', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';
    const writes: unknown[][] = [];

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: (...args: unknown[]) => { writes.push(args); },
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.click(screen.getByLabelText('Set Test Value'));
    fireEvent.click(screen.getByLabelText('Increase hour'));
    expect(writes).toEqual([]);

    fireEvent.click(screen.getByText('Done'));
    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-31T16:25']]);
  });

  it('completes a half-filled date instead of throwing the edit away', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';
    const writes: unknown[][] = [];

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: (...args: unknown[]) => { writes.push(args); },
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    // Set an hour, leave the minutes alone, then leave the field. The whole
    // entry used to be discarded, so the hour went with it and the tile
    // snapped back to what it held before.
    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '09' } });
    fireEvent.change(screen.getByLabelText('Minute'), { target: { value: '' } });
    fireEvent.blur(screen.getByLabelText('Hour'), { relatedTarget: document.body });

    // A blank time segment is zero — `09:` is nine o'clock, not a question.
    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-31T09:00']]);
  });

  it('keeps the date it already had when only the time is retyped', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';
    const writes: unknown[][] = [];

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: (...args: unknown[]) => { writes.push(args); },
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '08' } });
    fireEvent.blur(screen.getByLabelText('Hour'), { relatedTarget: document.body });

    // A blank day cannot mean zero, so it keeps the one already stored.
    expect(writes).toEqual([['va-1', 'virtual_datetime', '2026-07-31T08:25']]);
  });

  it('closes the expanded tile when Enter finishes a text edit', () => {
    cleanup();
    const onFinishEditing = vi.fn();
    const saved = accessoryFor('virtual_text');

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: saved,
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
          onFinishEditing,
          expanded: true,
        } as unknown as WidgetProps)}
      />,
    );

    const input = screen.getByLabelText('Set Test Value');
    fireEvent.change(input, { target: { value: 'hello' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    // Enter means finished, so the tile that opened for the edit closes —
    // the same thing it does for a number and for a date.
    expect(onFinishEditing).toHaveBeenCalledTimes(1);
  });

  it('shows when a timer last ran out, from the polled countdown', () => {
    cleanup();
    const saved = accessoryFor('virtual_timer');
    saved.services[0].characteristics[0].value = 'idle';
    const finishedAt = new Date('2026-08-09T14:32:00').getTime();

    render(
      <VirtualAccessoryEditProvider
        value={{
          edit: () => undefined,
          remove: () => undefined,
          definition: () => undefined,
          // The live channel, which is where a finish actually shows up: the
          // accessory itself is as old as the last accessories.list.
          timer: () => ({ state: 'idle' as const, durationMs: 20_000, finishedAt }),
        }}
      >
        <VirtualAccessoryWidget
          {...({
            accessory: saved,
            getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
            onSetValue: () => {}, onSlider: () => {}, onToggle: () => {},
          } as unknown as WidgetProps)}
        />
      </VirtualAccessoryEditProvider>,
    );

    expect(screen.getByText(/Finished/)).toBeTruthy();
    expect(screen.queryByText('Idle')).toBeNull();
  });

  it('still says Idle for a timer that has never run', () => {
    cleanup();
    const saved = accessoryFor('virtual_timer');
    saved.services[0].characteristics[0].value = 'idle';

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: saved,
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {}, onSlider: () => {}, onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect(screen.getByText('Idle')).toBeTruthy();
  });

  it('offers only the half of the picker each shape needs', () => {
    cleanup();
    renderWidget('virtual_datetime', { virtualHasDate: true, virtualHasTime: false });
    fireEvent.click(screen.getByLabelText('Set Test Value'));
    expect(screen.getByRole('grid')).toBeTruthy();
    expect(screen.queryByLabelText('Increase hour')).toBeNull();

    cleanup();
    renderWidget('virtual_datetime', { virtualHasDate: false, virtualHasTime: true });
    fireEvent.click(screen.getByLabelText('Set Test Value'));
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.getByLabelText('Increase hour')).toBeTruthy();
  });

  it('shows a stored date-time in the segments it was saved from', () => {
    cleanup();
    const saved = accessoryFor('virtual_datetime');
    saved.services[0].characteristics[0].value = '2026-07-31T15:25';

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...saved, virtualHasDate: true, virtualHasTime: true },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect((screen.getByLabelText('Day') as HTMLInputElement).value).toBe('31');
    expect((screen.getByLabelText('Month') as HTMLInputElement).value).toBe('07');
    expect((screen.getByLabelText('Year') as HTMLInputElement).value).toBe('2026');
    expect((screen.getByLabelText('Hour') as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText('Minute') as HTMLInputElement).value).toBe('25');
  });

  // A running timer reported only `active`, and the tile's `isOn` compared the
  // characteristic against `helper_timer` — a name that stopped existing at the
  // rename — so nothing about the tile changed when you started it. It was
  // reported as "the timer doesn't start"; it had started every time.
  it('shows a started timer is running, and how long is left', () => {
    cleanup();
    const running = accessoryFor('virtual_timer');
    running.services[0].characteristics[0].value = 'active';

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...running, id: 'timer-ends', virtualEndsAt: Date.now() + 125_000, virtualDurationMs: 300_000 },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect(screen.getByText('2:05 left')).toBeTruthy();
    expect(screen.getByLabelText('Stop Test Value')).toBeTruthy();
  });

  // A compact tile is a glance. A text field or a date picker crammed into that
  // row dominated it and read as a stray white box sitting on the glass — so
  // the control belongs to the expanded body, and the compact tile keeps only
  // the value.
  it('keeps controls out of the compact tile', () => {
    cleanup();
    const props = {
      accessory: accessoryFor('virtual_text'),
      getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
      onSetValue: () => {},
      onSlider: () => {},
      onToggle: () => {},
      compact: true,
    } as unknown as WidgetProps;
    render(<VirtualAccessoryWidget {...props} />);

    expect(screen.queryByLabelText('Set Test Value')).toBeNull();
    // ...but it still says what it holds.
    expect(screen.getByText('Test Value')).toBeTruthy();
  });

  // The tile collapses when the pointer leaves it, which unmounts the field.
  // `blur` does not fire on unmount, so anything typed and not yet confirmed
  // simply disappeared — you edited the text and nothing happened.
  it('commits a half-typed value if the field is torn down', () => {
    cleanup();
    const writes: unknown[][] = [];
    const props = {
      accessory: accessoryFor('virtual_text'),
      getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
      onSetValue: (...args: unknown[]) => { writes.push(args); },
      onSlider: () => {},
      onToggle: () => {},
    } as unknown as WidgetProps;
    const { unmount } = render(<VirtualAccessoryWidget {...props} />);

    fireEvent.change(screen.getByLabelText('Set Test Value'), { target: { value: 'back monday' } });
    unmount();

    expect(writes).toEqual([['va-1', 'virtual_text', 'back monday']]);
  });

  // Clicking + forty times to reach 40 is not a control, so a number can be
  // configured to offer a field instead of a stepper.
  it('gives a number a box to type in, and a counter its buttons', () => {
    cleanup();
    // A number holds a value someone has in mind; nudging to it was forty
    // presses to reach 40. The counter keeps its buttons — counting is the
    // whole point of one.
    renderWidget('virtual_count');
    expect(screen.getByLabelText('Increase Test Value')).toBeTruthy();

    cleanup();
    const writes = renderWidget('virtual_number');
    expect(screen.queryByLabelText('Increase Test Value')).toBeNull();

    const input = screen.getByLabelText('Set Test Value');
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(writes).toEqual([['va-1', 'virtual_number', 40]]);
  });

  // The accessory the homepage calls a slider had no slider anywhere: the
  // dashboard drew every number as a box to type in, whatever its author chose.
  it('gives a number a slider when its author chose one', () => {
    cleanup();
    const slider = (extra: Record<string, unknown> = {}) => {
      const accessory = accessoryFor('virtual_number', { virtualControl: 'slider', virtualUnit: '°C', ...extra });
      const characteristic = accessory.services[0].characteristics[0] as Record<string, unknown>;
      Object.assign(characteristic, { value: 20, minValue: 19, maxValue: 21, stepValue: 1 });
      return accessory;
    };
    const writes: unknown[][] = [];
    const props = {
      accessory: slider(),
      getEffectiveValue: (_id: string, _c: string, v: unknown) => v,
      onSetValue: (...args: unknown[]) => { writes.push(args); },
      onSlider: () => {},
      onToggle: () => {},
    } as unknown as WidgetProps;
    render(<VirtualAccessoryWidget {...props} />);

    // A slider, and no box: two controls for one value is one too many.
    const thumb = screen.getByRole('slider') as HTMLInputElement;
    expect([thumb.min, thumb.max, thumb.value]).toEqual(['19', '21', '20']);
    expect(screen.queryByLabelText('Set Test Value')).toBeNull();
    // The reading says what the number is a number of.
    expect(screen.getAllByText('20°C').length).toBeGreaterThan(0);

    // One write for the whole drag: automations read this value, and every
    // position passed through on the way would have run them.
    vi.useFakeTimers();
    try {
      fireEvent.change(thumb, { target: { value: '21' } });
      vi.advanceTimersByTime(2000);
      expect(writes).toEqual([]);
      fireEvent.mouseUp(thumb);
      expect(writes).toEqual([['va-1', 'virtual_number', 21]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the box for a slider with no range to slide across', () => {
    cleanup();
    // A source that carries no bounds (an MQTT payload) cannot draw a bar.
    renderWidget('virtual_number', { virtualControl: 'slider' });
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByLabelText('Set Test Value')).toBeTruthy();
  });

  it('never writes a number for a box left empty or half-typed', () => {
    cleanup();
    const writes = renderWidget('virtual_number');
    const input = screen.getByLabelText('Set Test Value');

    for (const value of ['', '-', 'abc']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }

    expect(writes).toEqual([]);
  });

  // Pressing start updates the tile optimistically, but the remaining time it
  // holds was read while the timer was idle — zero. It read 0:00 on start.
  it('counts a just-started timer down from its configured duration', () => {
    cleanup();
    // Pressing start is what licenses a local anchor: this browser watched the
    // run begin, so "now" is genuinely when it began. No endsAt yet — that is
    // exactly what the relay reports for the moment after the press.
    const idle = accessoryFor('virtual_timer');
    idle.services[0].characteristics[0].value = 'idle';
    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...idle, id: 'timer-optimistic', virtualDurationMs: 300_000 },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));

    expect(screen.getByText('5:00 left')).toBeTruthy();
  });

  it('will not invent a countdown for a run it did not see start', () => {
    cleanup();
    // A page opened while the timer was already going. Nothing here knows when
    // it began — the payload carries no start and no end — and guessing "now"
    // made the tile count down the full duration again on every reload, which
    // is what an MQTT topic holding a bare `active` looked like.
    const running = accessoryFor('virtual_timer');
    running.services[0].characteristics[0].value = 'active';
    render(
      <VirtualAccessoryWidget
        {...({
          accessory: { ...running, id: 'timer-mid-run', virtualDurationMs: 300_000 },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect(screen.getByText('Running')).toBeTruthy();
    expect(screen.queryByText('5:00 left')).toBeNull();
  });

  // The countdown is anchored to when the timer ENDS, not to how much was left
  // when someone last looked. A span is only true at the instant it was
  // measured, and the accessory list is fetched minutes apart — so an end that
  // has been sitting in a cache for a while still reads correctly.
  it('reads a cached end time correctly however old it is', () => {
    cleanup();
    const running = accessoryFor('virtual_timer');
    running.services[0].characteristics[0].value = 'active';

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: {
            ...running,
            id: 'timer-cached',
            virtualEndsAt: Date.now() + 90_000,
            // A remaining span from when the list was fetched, long stale, and
            // deliberately disagreeing. The end time is what counts.
            virtualRemainingMs: 300_000,
            virtualDurationMs: 300_000,
          },
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          onSetValue: () => {},
          onSlider: () => {},
          onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    expect(screen.getByText('1:30 left')).toBeTruthy();
  });

  // The compact tile and the expanded tile are separate instances of this
  // widget rendering the same accessory. With the anchor held per instance,
  // expanding a timer that had been counting down for two minutes pinned a
  // fresh end and restarted it at five.
  it('does not restart the countdown when a second tile mounts', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const running = accessoryFor('virtual_timer');
      running.services[0].characteristics[0].value = 'active';
      // No endsAt — the relay hasn't reported one, so the end is pinned locally.
      const props = {
        accessory: { ...running, id: 'timer-two-tiles', virtualDurationMs: 300_000 },
        getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
        onSetValue: () => {},
        onSlider: () => {},
        onToggle: () => {},
      } as unknown as WidgetProps;

      // Started here, so a local anchor exists for the second tile to share.
      // Built fresh rather than copied: a shallow copy shares the services
      // array, so editing the value would change both.
      const idle = accessoryFor('virtual_timer', { id: 'timer-two-tiles', virtualDurationMs: 300_000 });
      idle.services[0].characteristics[0].value = 'idle';
      const first = render(<VirtualAccessoryWidget {...({ ...props, accessory: idle } as WidgetProps)} />);
      fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
      expect(screen.getByText('5:00 left')).toBeTruthy();

      vi.advanceTimersByTime(60_000);
      first.unmount();

      // A second tile for the same accessory, mounted a minute later.
      render(<VirtualAccessoryWidget {...props} />);
      expect(screen.getByText('4:00 left')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // The whole point of start-plus-duration: it is two facts that don't decay,
  // so a tile mounted at any moment computes the same answer. A remaining span
  // could only ever be right at the instant it was measured.
  it('reads the same remaining time whenever a tile renders', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const running = accessoryFor('virtual_timer');
      running.services[0].characteristics[0].value = 'active';
      const startedAt = Date.now();
      const props = {
        accessory: {
          ...running, id: 'timer-derived', virtualStartedAt: startedAt, virtualDurationMs: 300_000,
        },
        getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
        onSetValue: () => {},
        onSlider: () => {},
        onToggle: () => {},
      } as unknown as WidgetProps;

      for (const [advance, expected] of [[0, '5:00 left'], [90_000, '3:30 left'], [180_000, '2:00 left']] as const) {
        cleanup();
        vi.setSystemTime(startedAt + advance);
        render(<VirtualAccessoryWidget {...props} />);
        expect(screen.getByText(expected)).toBeTruthy();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  /** A timer tile, at a given state, for an id of its own. */
  function timerProps(id: string, value: string, extra: Record<string, unknown> = {}) {
    const a = accessoryFor('virtual_timer', { id, ...extra });
    a.services[0].characteristics[0].value = value;
    return {
      accessory: a,
      getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
      onSetValue: () => {},
      onSlider: () => {},
      onToggle: () => {},
    } as unknown as WidgetProps;
  }

  // The alert is triggered by watching the countdown reach zero, not by a
  // reported finish instant: every reported one arrives on a 10s poll, and the
  // alert lasts 5s, so it would almost always land after the window had shut.
  it('announces that a timer is up when its countdown runs out', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const at = { virtualStartedAt: startedAt, virtualDurationMs: 20_000 };
      const view = render(<VirtualAccessoryWidget {...timerProps('t-up', 'active', at)} />);
      expect(screen.getByText('0:20 left')).toBeTruthy();

      vi.setSystemTime(startedAt + 20_000);
      view.rerender(<VirtualAccessoryWidget
        {...timerProps('t-up', 'idle', { ...at, virtualFinishedAt: startedAt + 20_000 })} />);
      expect(screen.getByRole('status').textContent).toBe('Time’s up');

      // Green and loud for the whole window — the shake alone was easy to miss
      // on a tile across a room.
      expect(screen.getByRole('status').className).toContain('timer-finished');

      // Still shouting at nine seconds; done by eleven.
      act(() => { vi.advanceTimersByTime(9_000); });
      expect(screen.queryByRole('status')).not.toBeNull();

      act(() => { vi.advanceTimersByTime(2_000); });
      expect(screen.queryByRole('status')).toBeNull();
      expect(document.querySelector('[data-tile-reading]')?.textContent).toMatch(/^Finished /);
    } finally {
      vi.useRealTimers();
    }
  });

  // Cancelling leaves time on the clock. By the time either reaches this
  // browser both are simply 'idle', so that gap is the only thing telling them
  // apart — and a cancelled timer has nothing to announce.
  it('counts down from now when the reported start is a previous run', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const now = Date.now();
      // The accessory still carries the last run's start — the list it came
      // from is minutes old. Pressing start used to point the countdown at an
      // instant already past, so the tile sat at 0:00 until the next poll.
      const stale = { virtualStartedAt: now - 600_000, virtualDurationMs: 20_000 };
      const view = render(<VirtualAccessoryWidget {...timerProps('t-stale', 'idle', stale)} />);
      // Pressing start with a stale reported instant still pointed the
      // countdown at a moment already past, so the tile sat at 0:00 and the
      // button looked dead.
      fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
      view.rerender(<VirtualAccessoryWidget {...timerProps('t-stale', 'active', stale)} />);

      expect(screen.getByText('0:20 left')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not restart the clock when a run reaches zero', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const at = { virtualStartedAt: startedAt, virtualDurationMs: 20_000 };
      const view = render(<VirtualAccessoryWidget {...timerProps('t-once', 'active', at)} />);
      expect(screen.getByText('0:20 left')).toBeTruthy();

      // The countdown reaches zero. For a moment the tile still sees 'active',
      // because the relay has not said otherwise yet — and that window used to
      // look exactly like a stale start, so the clock began again and the timer
      // visibly ran through twice.
      // advanceTimersByTime, not setSystemTime: the readout only recomputes on
      // its own interval, so moving the clock without firing it changes nothing.
      act(() => { vi.advanceTimersByTime(20_500); });
      view.rerender(<VirtualAccessoryWidget {...timerProps('t-once', 'active', at)} />);

      // The regression signature is the clock jumping back to a full run.
      expect(screen.queryByText('0:20 left')).toBeNull();
      expect(document.body.textContent).toMatch(/0:0\d left/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a timer as running the instant Start is pressed', () => {
    cleanup();
    // Its own id: the intent store is module-level and keyed by accessory, so
    // sharing an id with another test would leak a press into it.
    const saved = { ...accessoryFor('virtual_timer'), id: 't-intent-a' };
    saved.services[0].characteristics[0].value = 'idle';

    render(
      <VirtualAccessoryWidget
        {...({
          accessory: saved,
          getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
          // Deliberately does NOT feed the new value back: that is the real
          // situation, where it returns seconds later through the cache.
          onSetValue: () => {},
          onSlider: () => {}, onToggle: () => {},
        } as unknown as WidgetProps)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /start/i }));

    // The press is believed at once, without waiting to be told what the tile
    // already knows.
    expect(screen.getByRole('button', { name: /^stop/i })).toBeTruthy();
  });

  it('hands back to the reported value once it agrees', () => {
    cleanup();
    const saved = { ...accessoryFor('virtual_timer'), id: 't-intent-b' };
    saved.services[0].characteristics[0].value = 'idle';
    const props = (value: string) => ({
      accessory: {
        ...saved,
        services: [{ ...saved.services[0],
          characteristics: [{ ...saved.services[0].characteristics[0], value }] }],
      },
      getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
      onSetValue: () => {}, onSlider: () => {}, onToggle: () => {},
    } as unknown as WidgetProps);

    const view = render(<VirtualAccessoryWidget {...props('idle')} />);
    fireEvent.click(screen.getByRole('button', { name: /start/i }));
    expect(screen.getByRole('button', { name: /^stop/i })).toBeTruthy();

    // The relay confirms. From here the reported value is in charge again —
    // the press has been believed and is no longer needed.
    view.rerender(<VirtualAccessoryWidget {...props('active')} />);
    expect(screen.getByRole('button', { name: /^stop/i })).toBeTruthy();

    // And a later stop is reflected, which it would not be if the press were
    // still being held onto.
    view.rerender(<VirtualAccessoryWidget {...props('idle')} />);
    expect(screen.getByRole('button', { name: /start/i })).toBeTruthy();
  });

  it('stays quiet when a timer is cancelled rather than run down', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const at = { virtualStartedAt: startedAt, virtualDurationMs: 20_000 };
      const view = render(<VirtualAccessoryWidget {...timerProps('t-cancel', 'active', at)} />);

      vi.setSystemTime(startedAt + 5_000);
      view.rerender(<VirtualAccessoryWidget {...timerProps('t-cancel', 'idle', at)} />);

      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByText('Idle')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // startedAt is stamped on the relay Mac, `now` read from this browser, and in
  // cloud mode those are different machines. Skew must not make a timer read
  // longer than it is.
  it('never shows more than the timer’s own length, whatever the clocks say', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      // Relay clock 600ms ahead of this browser's.
      render(<VirtualAccessoryWidget {...timerProps('t-skew', 'active', {
        virtualStartedAt: Date.now() + 600, virtualDurationMs: 20_000,
      })} />);
      expect(screen.getByText('0:20 left')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // Every number holds the screen for a full second. Rounding changed the
  // display on the half-second, so the first and last flashed by in half the
  // time the rest took.
  it('shows each second for its whole second', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const props = timerProps('t-ceil', 'active', {
        virtualStartedAt: startedAt, virtualDurationMs: 20_000,
      });
      for (const [advance, expected] of [[0, '0:20'], [900, '0:20'], [1_000, '0:19'], [19_100, '0:01']] as const) {
        cleanup();
        vi.setSystemTime(startedAt + advance);
        render(<VirtualAccessoryWidget {...props} />);
        expect(screen.getByText(`${expected} left`)).toBeTruthy();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  // Ticks land on the countdown's own second boundary. A free-running 1s
  // interval samples at whatever phase it started at and drifts against that
  // boundary, which is what skipped a second — 21, then 19.
  it('updates on the second boundary rather than one second after mounting', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      // Mount 400ms in: 19.6s left, so the display changes in 600ms, not 1000.
      vi.setSystemTime(startedAt + 400);
      render(<VirtualAccessoryWidget {...timerProps('t-phase', 'active', {
        virtualStartedAt: startedAt, virtualDurationMs: 20_000,
      })} />);
      expect(screen.getByText('0:20 left')).toBeTruthy();

      act(() => { vi.advanceTimersByTime(650); });
      expect(screen.getByText('0:19 left')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays quiet about a timer that finished long ago', () => {
    cleanup();
    renderWidget('virtual_timer', { virtualFinishedAt: Date.now() - 3_600_000 });
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.querySelector('[data-tile-reading]')?.textContent).toMatch(/^Finished /);
  });

  // cancelTimer leaves finishedAt alone on purpose, so a cancelled timer has
  // nothing to announce and nothing to report.
  it('stays quiet about a cancelled timer', () => {
    cleanup();
    renderWidget('virtual_timer', {});
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Idle')).toBeTruthy();
  });

  // A finish instant outlives the run after it. Starting again within the
  // window must not leave the tile shouting over a live countdown.
  it('stops announcing once the timer is started again', () => {
    cleanup();
    vi.useFakeTimers();
    try {
      const restarted = accessoryFor('virtual_timer', {
        virtualFinishedAt: Date.now() - 1_000,
        virtualStartedAt: Date.now(),
        virtualDurationMs: 300_000,
      });
      restarted.services[0].characteristics[0].value = 'active';
      render(<VirtualAccessoryWidget {...({
        accessory: restarted,
        getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
        onSetValue: () => {},
        onSlider: () => {},
        onToggle: () => {},
      } as unknown as WidgetProps)} />);

      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByText('5:00 left')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // A virtual state change announces onto the engine's own trigger bus, not
  // outward to clients, so the characteristic is only as fresh as the last
  // accessories.list — minutes. The tile therefore has to believe the live
  // poll about whether a timer is still running, or a finished one goes on
  // claiming it is, parks its countdown at 0:00, and never alerts.
  it('believes the live poll over a stale characteristic', () => {
    cleanup();
    const stale = accessoryFor('virtual_timer');
    // The characteristic still says active; the poll knows it finished.
    stale.services[0].characteristics[0].value = 'active';

    renderWithTimer(
      { ...stale, id: 'timer-stale-char' },
      { state: 'idle', durationMs: 20_000, finishedAt: Date.now() - 1_000 },
    );

    expect(screen.getByText('Time’s up')).toBeTruthy();
  });

  it('still alerts for a finish this tile was not mounted for', () => {
    cleanup();
    const finished = accessoryFor('virtual_timer');
    finished.services[0].characteristics[0].value = 'idle';

    // Nothing was watching when it ran out two seconds ago — only the report.
    renderWithTimer(
      { ...finished, id: 'timer-unwatched' },
      { state: 'idle', durationMs: 20_000, finishedAt: Date.now() - 2_000 },
    );

    expect(screen.getByText('Time’s up')).toBeTruthy();
  });

  it('stays quiet for a finish that is old news', () => {
    cleanup();
    const finished = accessoryFor('virtual_timer');
    finished.services[0].characteristics[0].value = 'idle';

    renderWithTimer(
      { ...finished, id: 'timer-old-news' },
      { state: 'idle', durationMs: 20_000, finishedAt: Date.now() - 60_000 },
    );

    expect(screen.queryByText('Time’s up')).toBeNull();
  });

  it('offers nothing when the accessory is not user-editable', () => {
    cleanup();
    renderWidget('virtual_text', { isUserEditable: false });

    expect(screen.queryByLabelText('Set Test Value')).toBeNull();
  });
});

describe('compact tile actions', () => {
  const compactProps = (charType: string, extra: Record<string, unknown>, onSetValue: (...a: unknown[]) => void) => ({
    accessory: { ...accessoryFor(charType, extra), id: `c-${charType}` },
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    onSetValue,
    onSlider: () => {}, onToggle: () => {},
    compact: true,
  } as unknown as WidgetProps);

  it('starts a timer without opening the tile', () => {
    cleanup();
    const writes: unknown[][] = [];
    render(<VirtualAccessoryWidget {...compactProps('virtual_timer', {}, (...a) => writes.push(a))} />);

    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));

    expect(writes).toEqual([['c-virtual_timer', 'virtual_timer', 'active']]);
  });

  it('counts up and down without opening the tile', () => {
    cleanup();
    const writes: unknown[][] = [];
    render(<VirtualAccessoryWidget {...compactProps('virtual_count', {}, (...a) => writes.push(a))} />);

    fireEvent.click(screen.getByRole('button', { name: /^Increase/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Decrease/ }));

    expect(writes.map(w => w[2])).toEqual([3, 1]);
  });

  it('offers a short mode list inline', () => {
    cleanup();
    const writes: unknown[][] = [];
    render(<VirtualAccessoryWidget
      {...compactProps('virtual_mode', { virtualOptions: ['Home', 'Away'] }, (...a) => writes.push(a))} />);

    fireEvent.click(screen.getByRole('button', { name: 'Set Test Value to Away' }));

    expect(writes).toEqual([['c-virtual_mode', 'virtual_mode', 'Away']]);
  });

  it('fills in the mode it is already in rather than ringing it', () => {
    cleanup();
    const away = accessoryFor('virtual_mode', { virtualOptions: ['Home', 'Away'] });
    away.services[0].characteristics[0].value = 'Away';
    render(<VirtualAccessoryWidget {...{
      ...compactProps('virtual_mode', { virtualOptions: ['Home', 'Away'] }, () => {}),
      accessory: { ...away, id: 'c-mode-selected' },
    }} />);

    const selected = screen.getByRole('button', { name: 'Set Test Value to Away' });
    const other = screen.getByRole('button', { name: 'Set Test Value to Home' });

    // Filled, not merely outlined — a ring on a translucent pill over a photo
    // is what this replaced.
    expect(selected.className).toMatch(/bg-(blue|primary)/);
    expect(selected.getAttribute('aria-pressed')).toBe('true');
    // And it is shown, not offered: pressing it would also expand the tile.
    expect((selected as HTMLButtonElement).disabled).toBe(true);
    expect((other as HTMLButtonElement).disabled).toBe(false);
  });

  it('offers a long mode list as a menu rather than four stubs', () => {
    cleanup();
    render(<VirtualAccessoryWidget
      {...compactProps('virtual_mode', { virtualOptions: ['A', 'B', 'C', 'D'] }, () => {})} />);

    // Four pills cannot be read in a tile header — but changing the mode is the
    // point of the tile, so it becomes a menu rather than nothing.
    expect(screen.queryByRole('button', { name: /^Set Test Value to/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Set Test Value' })).toBeTruthy();
  });

  it('measures the labels, not just how many there are', () => {
    cleanup();
    // Three options, same as the pill case above — but these are the words that
    // ran off the edge of the header and left the last pill sliced in half.
    const dryer = accessoryFor('virtual_mode', { virtualOptions: ['Idle', 'Running', 'Cancelled'] });
    dryer.services[0].characteristics[0].value = 'Idle';
    render(<VirtualAccessoryWidget {...{
      ...compactProps('virtual_mode', { virtualOptions: ['Idle', 'Running', 'Cancelled'] }, () => {}),
      accessory: { ...dryer, id: 'c-mode-long' },
    }} />);

    expect(screen.queryByRole('button', { name: 'Set Test Value to Running' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Set Test Value' });
    // It still says which mode it is in — that is what the pills were for.
    expect(trigger.textContent).toContain('Idle');
  });

  it('writes the mode picked from the menu', async () => {
    cleanup();
    const writes: unknown[][] = [];
    render(<VirtualAccessoryWidget {...compactProps(
      'virtual_mode',
      { virtualOptions: ['Idle', 'Running', 'Cancelled'] },
      (...a) => writes.push(a),
    )} />);

    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Set Test Value' }),
      { ctrlKey: false, button: 0 },
    );
    const item = await screen.findByRole('menuitem', { name: 'Running' });
    fireEvent.click(item);

    expect(writes).toEqual([['c-virtual_mode', 'virtual_mode', 'Running']]);
  });

  // The small tile showed a slider's value and made you open it to move it.
  it('slides a slider without opening the tile', () => {
    cleanup();
    const writes: unknown[][] = [];
    const props = compactProps('virtual_number', { virtualControl: 'slider', virtualUnit: '°C' }, (...a) => writes.push(a));
    Object.assign((props.accessory as never as { services: { characteristics: Record<string, unknown>[] }[] }).services[0].characteristics[0],
      { value: 20, minValue: 19, maxValue: 21, stepValue: 1 });
    let opened = 0;
    render(<div onClick={() => { opened++; }}><VirtualAccessoryWidget {...props} /></div>);

    const thumb = screen.getByRole('slider', { name: 'Set Test Value' }) as HTMLInputElement;
    expect([thumb.min, thumb.max, thumb.value]).toEqual(['19', '21', '20']);

    // The reading follows the thumb while it is held; the write waits for release.
    fireEvent.change(thumb, { target: { value: '21' } });
    expect(screen.getAllByText('21°C').length).toBeGreaterThan(0);
    expect(writes).toEqual([]);
    fireEvent.mouseUp(thumb);
    fireEvent.click(thumb);

    expect(writes).toEqual([['c-virtual_number', 'virtual_number', 21]]);
    // Dragging is not pressing the tile: the dashboard opens one from a click.
    expect(opened).toBe(0);
  });

  it('gives a typed number no compact control', () => {
    cleanup();
    render(<VirtualAccessoryWidget {...compactProps('virtual_number', {}, () => {})} />);
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('gives text no compact control — it needs the room', () => {
    cleanup();
    render(<VirtualAccessoryWidget {...compactProps('virtual_text', {}, () => {})} />);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
