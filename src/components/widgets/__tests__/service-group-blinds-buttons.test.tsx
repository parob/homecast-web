// @vitest-environment jsdom
//
// A group of blinds can be opened and closed from the group.
//
// It could not: a single blind's tile had Open / Close and its panel had Open,
// Close and Stop, while a group of the same blinds had only the bar in its
// panel. A closed group showed no Open anywhere.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { ServiceGroupWidget } from '../ServiceGroupWidget';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const STOPPED = 2;

interface BlindOpts {
  /** RAW position, as the device reports it. */
  at: number;
  /** Counts openness (Eve) instead of coverage (nearly everything else). */
  standard?: boolean;
  writable?: boolean;
  reachable?: boolean;
}

/** A roller blind. Coverage-reporting by default: 100 raw is fully shut. */
function blind(id: string, { at, standard = false, writable = true, reachable = true }: BlindOpts) {
  return {
    id, name: id, isReachable: reachable, roomName: 'Lounge',
    services: [
      {
        id: `${id}:info`, name: 'Info', serviceType: 'accessory_information',
        characteristics: [
          { id: `${id}:mk`, characteristicType: 'manufacturer', value: standard ? 'Eve Systems' : 'Aqara', isReadable: true, isWritable: false },
          { id: `${id}:md`, characteristicType: 'model', value: 'Roller', isReadable: true, isWritable: false },
        ],
      },
      {
        id: `${id}:wc`, name: id, serviceType: 'window_covering',
        characteristics: [
          { id: `${id}:cp`, characteristicType: 'current_position', value: at, isReadable: true, isWritable: false },
          { id: `${id}:tp`, characteristicType: 'target_position', value: at, isReadable: true, isWritable: writable },
          { id: `${id}:ps`, characteristicType: 'position_state', value: STOPPED, isReadable: true, isWritable: false },
        ],
      },
    ],
  };
}

function renderGroup(accessories: ReturnType<typeof blind>[], overrides: Record<string, unknown> = {}) {
  const onSlider = vi.fn();
  const onAccessorySlider = vi.fn();
  const props = {
    group: { id: 'grp-1', name: 'Lounge Blinds', serviceIds: [], accessoryIds: accessories.map(a => a.id) },
    accessories,
    onToggle: vi.fn(),
    onSlider,
    onAccessorySlider,
    onAccessoryToggle: vi.fn(),
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    compact: true,
    iconStyle: 'colourful',
    ...overrides,
  };
  const result = render(<ServiceGroupWidget {...(props as unknown as Parameters<typeof ServiceGroupWidget>[0])} />);
  const rerender = (next: ReturnType<typeof blind>[]) =>
    result.rerender(<ServiceGroupWidget {...({ ...props, accessories: next } as unknown as Parameters<typeof ServiceGroupWidget>[0])} />);
  return { onSlider, onAccessorySlider, rerender };
}

const button = (name: 'Open' | 'Close' | 'Stop') => screen.queryByRole('button', { name }) as HTMLButtonElement | null;
/** The group's open panel, which a pin renders directly. */
const PANEL = { compact: false, expanded: true };

beforeEach(() => { __resetTransits(); });
afterEach(cleanup);

describe('the group tile', () => {
  it('offers Open on a closed group, and opens every blind', () => {
    const { onSlider } = renderGroup([blind('a', { at: 100 }), blind('b', { at: 100 })]);
    expect(button('Close')).toBeNull();
    fireEvent.click(button('Open')!);
    // Coverage-reporting blinds: fully open is raw 0.
    expect(onSlider).toHaveBeenCalledWith('target_position', 0);
  });

  it('offers Close on an open group', () => {
    const { onSlider } = renderGroup([blind('a', { at: 0 }), blind('b', { at: 0 })]);
    expect(button('Open')).toBeNull();
    fireEvent.click(button('Close')!);
    expect(onSlider).toHaveBeenCalledWith('target_position', 100);
  });

  it('offers Close when only some are open', () => {
    renderGroup([blind('a', { at: 0 }), blind('b', { at: 100 })]);
    expect(button('Close')).toBeTruthy();
  });

  it('writes each blind its own number when they count differently', () => {
    const { onSlider, onAccessorySlider } = renderGroup([
      blind('a', { at: 100 }),               // coverage: 100 is shut
      blind('b', { at: 0, standard: true }), // openness: 0 is shut
    ]);
    fireEvent.click(button('Open')!);
    expect(onSlider).not.toHaveBeenCalled();
    expect(onAccessorySlider).toHaveBeenCalledWith('a', 'target_position', 0);
    expect(onAccessorySlider).toHaveBeenCalledWith('b', 'target_position', 100);
  });

  it('is on the full-size tile too', () => {
    renderGroup([blind('a', { at: 100 })], { compact: false });
    expect(button('Open')).toBeTruthy();
  });

  it('does not open the group when the button is pressed', () => {
    renderGroup([blind('a', { at: 100 }), blind('b', { at: 100 })]);
    fireEvent.click(button('Open')!);
    // The panel's own pair would add a second Open.
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(1);
  });

  it('has no button while the layout is being edited', () => {
    renderGroup([blind('a', { at: 100 })], { editMode: true });
    expect(button('Open')).toBeNull();
  });

  it('has no button when none of the blinds takes orders', () => {
    renderGroup([blind('a', { at: 100, writable: false })]);
    expect(button('Open')).toBeNull();
  });

  it('greys the button when nothing in the group is answering', () => {
    renderGroup([blind('a', { at: 100, reachable: false })]);
    expect(button('Open')!.disabled).toBe(true);
  });

  it('leaves a group of lights with its Off | On and no Open', () => {
    const lamp = {
      id: 'l', name: 'l', isReachable: true, roomName: 'Lounge',
      services: [{ id: 'l:svc', name: 'l', serviceType: 'switch', characteristics: [
        { id: 'l:p', characteristicType: 'power_state', value: false, isReadable: true, isWritable: true },
      ] }],
    };
    renderGroup([lamp as unknown as ReturnType<typeof blind>]);
    expect(button('Open')).toBeNull();
    expect(screen.getByRole('button', { name: 'On' })).toBeTruthy();
  });
});

describe('the group panel', () => {
  it('has Open and Close under the bar, Close greyed on a closed group', () => {
    const { onSlider } = renderGroup([blind('a', { at: 100 }), blind('b', { at: 100 })], PANEL);
    expect(button('Close')!.disabled).toBe(true);
    expect(button('Open')!.disabled).toBe(false);
    fireEvent.click(button('Open')!);
    expect(onSlider).toHaveBeenCalledWith('target_position', 0);
  });

  it('greys Open on an open group and closes it', () => {
    const { onSlider } = renderGroup([blind('a', { at: 0 }), blind('b', { at: 0 })], PANEL);
    expect(button('Open')!.disabled).toBe(true);
    fireEvent.click(button('Close')!);
    expect(onSlider).toHaveBeenCalledWith('target_position', 100);
  });

  it('offers both ends when the group is part-way', () => {
    renderGroup([blind('a', { at: 0 }), blind('b', { at: 100 })], PANEL);
    expect(button('Open')!.disabled).toBe(false);
    expect(button('Close')!.disabled).toBe(false);
  });

  it('offers Stop while any blind travels, and halts only the ones travelling', () => {
    const a = blind('a', { at: 100 });
    const b = blind('b', { at: 100 });
    const { onAccessorySlider, rerender } = renderGroup([a, b], PANEL);

    // Blind a is told to open and reports itself half-way; b stays shut.
    const read = (type: string) => (type === 'position_state' ? STOPPED : 100);
    act(() => {
      noteCharacteristic('a', 'target_position', 0, read);
      noteCharacteristic('a', 'current_position', 50, read);
    });
    const moving = blind('a', { at: 50 });
    moving.services[1].characteristics[1].value = 0;
    rerender([moving, b]);

    expect(button('Open')).toBeNull();
    fireEvent.click(button('Stop')!);
    // The position it is passing through, raw.
    expect(onAccessorySlider).toHaveBeenCalledTimes(1);
    expect(onAccessorySlider).toHaveBeenCalledWith('a', 'target_position', 50);
  });

  it('keeps Open and Close where nothing can halt one blind at a time', () => {
    const { rerender } = renderGroup([blind('a', { at: 100 })], { ...PANEL, onAccessorySlider: undefined });
    const read = (type: string) => (type === 'position_state' ? STOPPED : 100);
    act(() => {
      noteCharacteristic('a', 'target_position', 0, read);
      noteCharacteristic('a', 'current_position', 50, read);
    });
    const moving = blind('a', { at: 50 });
    moving.services[1].characteristics[1].value = 0;
    rerender([moving]);
    expect(button('Stop')).toBeNull();
    expect(button('Close')).toBeTruthy();
  });
});
