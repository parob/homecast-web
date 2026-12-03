// @vitest-environment jsdom
//
// One bubble for three facts that used to be three pills. The invariants below
// carried over wholesale from ConnectionBadge.test.tsx, because they are what
// makes the badge worth having and none of them changed in the merge:
//
// Nothing to say, nothing drawn (Rob, 2026-12-03). It used to be present at
// every state, a muted dot even at `good`; now a badge appears only with words,
// and the card is reached from ⋯ → Connection (`ConnectionDialog`) while all is
// well. The other invariants carried over: once it speaks it is a labelled
// pill, it moves only while not responding, and it never contradicts itself.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import type { ConnectionQuality } from '@/server/connection-quality';
import { RECONNECTED_VISIBLE_MS } from '@/lib/connection-presentation';
import {
  ingestHomeServingPush,
  resetHomeServing,
  setDeviceServing,
  setThisDevice,
  type HomeServing,
} from '@/server/home-serving';

let mockQuality: ConnectionQuality = 'good';
let mockIsCommunity = false;
let mockRelayCapable = false;
let mockRelayEnabled = false;
let mockLocalMode = { active: false, identityState: 'mapped', reason: null as string | null, matched: 0, reported: 0 };

const HOME = 'D08CB174';
const ME = 'mac_d6de42ce';
const MINI = 'mac_8ca2d5a2';
const fact = (over: Partial<HomeServing>): HomeServing =>
  ({ state: 'served', by: MINI, kind: 'self_hosted', since: null, graceEndsAt: null, ...over });
/** The store is real, not mocked: the badge is fed the way the app feeds it. */
const heard = (serving: HomeServing) => ingestHomeServingPush({ homeId: HOME, serving });

vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ quality: mockQuality }),
}));

vi.mock('@/hooks/useLocalMode', () => ({
  useLocalMode: () => mockLocalMode,
}));

let mockHomes: Array<{ id: string; name: string; isCloudManaged: boolean }> = [];
vi.mock('@/hooks/useHomeKitData', () => ({
  useHomes: () => ({ data: mockHomes }),
}));

vi.mock('@/server/connection', () => ({
  serverConnection: {
    getState: () => ({ relayStatus: null, relayRoles: null, connectionState: 'connected' }),
    subscribe: () => () => {},
    getLastRttMs: () => 42,
    getLastRttAt: () => Date.now(),
    // Read by ConnectionSection's reason line. Absent from this mock until the
    // popover was actually opened by a test — the badge alone never rendered
    // the section, so nothing here reached them.
    getOldestInFlightMs: () => null,
    getPendingPingMs: () => null,
    getConnectedAt: () => Date.now(),
    getLastConnectedAt: () => Date.now(),
    getSubscriberStatus: () => null,
    getActivityHistory: () => new Array(60).fill(0),
    reconnect: vi.fn(),
    claimRelay: vi.fn(),
  },
}));

vi.mock('@/lib/config', () => ({
  get isCommunity() { return mockIsCommunity; },
}));

vi.mock('@/native/homekit-bridge', () => ({
  isRelayCapable: () => mockRelayCapable,
  isRelayEnabled: () => mockRelayEnabled,
  HomeKit: { getStats: () => Promise.resolve(null) },
}));

// The Reliability row is an Apollo query; here it would only demand a provider
// the popover tests do not need, so it answers "checking…".
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ data: undefined }),
}));

import { ConnectionDialog, StatusBadge } from '../StatusBadge';

beforeEach(() => {
  mockQuality = 'good';
  mockIsCommunity = false;
  mockRelayCapable = false;
  mockRelayEnabled = false;
  mockLocalMode = { active: false, identityState: 'mapped', reason: null, matched: 0, reported: 0 };
  mockHomes = [];
  resetHomeServing();
  setThisDevice(ME);
});
afterEach(cleanup);

const ALL: ConnectionQuality[] = ['good', 'unknown', 'connecting', 'slow', 'stalled', 'offline'];

describe('StatusBadge', () => {
  it('draws nothing while there is nothing to say, and a labelled badge otherwise', () => {
    for (const q of ALL) {
      mockQuality = q;
      const { unmount } = render(<StatusBadge />);
      const btn = screen.queryByRole('button');
      if (q === 'good' || q === 'unknown') {
        expect(btn).toBeNull();
      } else {
        expect(btn!.textContent!.length).toBeGreaterThan(0);
      }
      unmount();
    }
  });

  it('speaks up once something is actually wrong', () => {
    for (const q of ['slow', 'stalled', 'offline'] as const) {
      mockQuality = q;
      const { unmount } = render(<StatusBadge />);
      expect(screen.getByRole('button').textContent!.length).toBeGreaterThan(0);
      unmount();
    }
  });

  it('animates only while not responding, and only when motion is welcome', () => {
    mockQuality = 'stalled';
    render(<StatusBadge />);
    expect(screen.getByRole('button').innerHTML).toContain('motion-safe:animate-pulse');
  });
});

describe('shape', () => {
  it('is a labelled pill whenever it is drawn', () => {
    mockQuality = 'slow';
    render(<StatusBadge />);
    const cls = screen.getByRole('button').className;
    expect(cls).toContain('px-2');
    expect(cls).not.toContain('w-7');
  });
});

describe('⋯ → Connection', () => {
  it('opens the same card while the badge is quiet', () => {
    // The route to the card now that a home that works shows no badge.
    render(<ConnectionDialog open onOpenChange={() => {}} />);
    expect(screen.queryByRole('button', { name: /connection is good/i })).toBeNull();
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Connection');
    // The card itself, not an empty frame: its verdict is a heading-sized line.
    expect(dialog.textContent!.length).toBeGreaterThan('Connection'.length);
  });

  it('renders nothing while closed', () => {
    render(<ConnectionDialog open={false} onOpenChange={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// The reason the three pills became one.
describe('the merge', () => {
  it('says Standing in rather than Offline when both are true', () => {
    // These co-occur by design — Local Mode engages *because* the cloud is
    // unreachable. The app used to render them as a red pill and a green pill
    // on the same row, contradicting each other, separated by the Guest pill.
    mockQuality = 'offline';
    mockLocalMode = { ...mockLocalMode, active: true };
    render(<StatusBadge />);
    expect(screen.getByRole('button').textContent).toBe('Standing in');
  });

  it('says Standing in for the home on screen when this device serves it in place of a dead relay', () => {
    // The composed fact: the server says the relay is gone, this device says
    // it is serving the home itself, and the second outranks the first.
    mockLocalMode = { ...mockLocalMode, active: true };
    setDeviceServing((id) => ({ active: id === HOME }));
    heard(fact({ state: 'offline', by: null, kind: null }));
    render(<StatusBadge homeId={HOME} />);
    expect(screen.getByRole('button').textContent).toBe('Standing in');
  });

  it('says Local Mode, green, when it was switched on by hand', () => {
    mockLocalMode = { ...mockLocalMode, active: true, reason: 'manual' };
    setDeviceServing((id) => ({ active: id === HOME }));
    heard(fact({ by: MINI }));
    render(<StatusBadge homeId={HOME} />);
    expect(screen.getByRole('button').textContent).toBe('Local Mode');
    expect(screen.getByRole('button').innerHTML).toContain('bg-green-500');
  });

  it('stays quiet when another of your Macs is the relay (homecast-cloud#109)', () => {
    // This was an amber "Standby" pill over a home that worked perfectly. Duty
    // is what this machine is doing, not whether you can reach anything; it is
    // a row in the popover now.
    mockRelayCapable = true;
    mockRelayEnabled = true;
    mockHomes = [{ id: HOME, name: 'County Hall', isCloudManaged: false }];
    heard(fact({ by: MINI }));
    render(<StatusBadge homeId={HOME} />);
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    // The duty is still one tap away, from ⋯ → Connection.
    render(<ConnectionDialog open onOpenChange={() => {}} homeId={HOME} />);
    expect(screen.getByText('This Mac')).toBeTruthy();
    expect(screen.getByText('Standing by')).toBeTruthy();
  });

  it('stays quiet on a healthy active relay', () => {
    // The standing "Relay" word is gone deliberately: when all is well the
    // bubble says nothing, and the popover still reports Active Relay.
    mockRelayCapable = true;
    mockRelayEnabled = true;
    heard(fact({ by: ME }));
    render(<StatusBadge homeId={HOME} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the relay is offline while the link is perfect, and follows the push', () => {
    // homecast-cloud#99. The dot used to sit on quiet emerald here.
    heard(fact({ state: 'offline', by: null, kind: null }));
    render(<StatusBadge homeId={HOME} />);
    expect(screen.getByRole('button').textContent).toBe('Relay offline');
    act(() => { heard(fact({ by: MINI })); });
    expect(screen.queryByRole('button')).toBeNull();
  });
});

// parob/homecast-cloud#103: the popover, in the state the report was filed
// from — a cloud-plan account on an iPhone, the cloud relay gone, Local Mode
// carrying the home — said the same thing three times and ran off the bottom
// of the screen. #109: it still did, one layer down, as four sections. It is
// one answer now.
describe('the popover in Local Mode (#103, #109)', () => {
  const reported = (over: Partial<typeof mockLocalMode> = {}) => {
    mockLocalMode = { ...mockLocalMode, active: true, reason: 'relay-offline', identityState: 'partial', matched: 728, reported: 751, ...over };
    setDeviceServing((id) => ({ active: id === HOME }));
    heard(fact({ state: 'offline', by: null, kind: null }));
    render(<StatusBadge homeId={HOME} homeName="County Hall" hasCloudRelayHome />);
    fireEvent.click(screen.getByRole('button', { name: /Standing in/ }));
  };

  it('leads with the verdict, says why once, and draws the relay as the broken node', () => {
    reported();
    expect(screen.getByText('County Hall is working')).toBeTruthy();
    expect(screen.getByText("The cloud relay isn't answering, so this device is talking to your home directly.")).toBeTruthy();
    expect(screen.queryByText('no answer')).toBeNull();
    expect(screen.getByText('no relay')).toBeTruthy();
  });

  it('has no section headings, no relay stats, and no second live status', () => {
    reported();
    expect(screen.queryByText('Local Mode')).toBeNull();
    expect(screen.queryByText('Relay Status')).toBeNull();
    expect(screen.queryByText('Uptime')).toBeNull();
    expect(screen.queryByText(/Offline/)).toBeNull();
    // The identity count that only the Local Mode section reported is gone
    // with it — the one caveat that survives is the unmapped one.
    expect(screen.queryByText(/728 of 751/)).toBeNull();
  });

  it('keeps the one caveat with nowhere else to live', () => {
    reported({ identityState: 'unmapped' });
    expect(screen.getByText(/Some devices show their Apple Home names/)).toBeTruthy();
  });

  it('leaves the reference material to Settings (#107)', () => {
    reported();
    expect(screen.queryByRole('button', { name: /What works in Local Mode/ })).toBeNull();
    expect(screen.queryByText('Lights, switches and plugs')).toBeNull();
    expect(screen.queryByText(/Automations keep running on your relay/)).toBeNull();
    expect(screen.queryByText('Local Mode settings')).toBeNull();
  });

  it('says it was a choice when it was, and draws no chain', () => {
    mockLocalMode = { ...mockLocalMode, active: true, reason: 'manual' };
    setDeviceServing((id) => ({ active: id === HOME }));
    heard(fact({ by: MINI }));
    render(<StatusBadge homeId={HOME} homeName="County Hall" />);
    fireEvent.click(screen.getByRole('button', { name: /Local Mode/ }));
    expect(screen.getByText('This device is talking to your home directly — Local Mode is switched on in Settings.')).toBeTruthy();
    expect(screen.queryByText('Homecast')).toBeNull();
  });

  it('shows the reliability row only when there is a home and a link', () => {
    heard(fact({ by: MINI }));
    render(<ConnectionDialog open onOpenChange={() => {}} homeId={HOME} homeName="County Hall" />);
    expect(screen.getByText('Reliability')).toBeTruthy();
    cleanup();
    mockQuality = 'offline';
    render(<StatusBadge homeId={HOME} homeName="County Hall" />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByText('Reliability')).toBeNull();
    expect(screen.getByText("This device can't reach Homecast")).toBeTruthy();
    expect(screen.getByRole('button', { name: /Reconnect now/ })).toBeTruthy();
  });
});

describe('the Community relay Mac', () => {
  it('does not report a hop that does not exist', () => {
    // Apple Home is served in-process there and no socket is ever opened, so
    // quality sits on `unknown` for ever. Reporting the truth of that setup —
    // the home is reachable, because this machine is its server — beats a dot
    // permanently saying "checking".
    mockIsCommunity = true;
    mockRelayCapable = true;
    mockRelayEnabled = true;
    mockQuality = 'unknown';
    render(<StatusBadge />);
    // Pinned to good, which is nothing to say — not a "checking" badge.
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('disappears entirely when the relay is switched off too', () => {
    mockIsCommunity = true;
    mockRelayCapable = true;
    mockRelayEnabled = false;
    const { container } = render(<StatusBadge />);
    expect(container.firstChild).toBeNull();
  });

  it('opens on the chain rather than an empty box', () => {
    // The Community path shape — This Mac -> Local server -> Home, no cloud
    // node — existed, was tested, shipped in the bundle, and was the one shape
    // that never reached a screen: the whole connection section was gated out
    // here. A Community user tapping the badge got an empty box, and the one
    // fact no other surface states went unsaid.
    mockIsCommunity = true;
    mockRelayCapable = true;
    mockRelayEnabled = true;
    mockQuality = 'unknown';
    render(<ConnectionDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(/Nothing is going through the cloud/i)).toBeTruthy();
  });

  it('says the home works and offers no cloud hop, relay row or reliability row', () => {
    mockIsCommunity = true;
    mockRelayCapable = true;
    mockRelayEnabled = true;
    render(<ConnectionDialog open onOpenChange={() => {}} homeName="County Hall" />);
    expect(screen.getByText('County Hall is working')).toBeTruthy();
    // Nothing is broken, so the drawing stays hidden; and Community has no
    // uptime record and no Settings → Relay pane to link to.
    expect(screen.queryByText(/Homecast cloud/i)).toBeNull();
    expect(screen.queryByText('Reliability')).toBeNull();
    expect(screen.queryByText('This Mac')).toBeNull();
  });

  it('is still shown in cloud mode on a relay-capable Mac', () => {
    mockIsCommunity = false;
    mockRelayCapable = true;
    mockQuality = 'offline';
    render(<StatusBadge />);
    expect(screen.getByRole('button').textContent).toBe('Offline');
  });
});

// The connection toasts used to live in toast-bus and fired once for four
// seconds. They are now text beside the dot, which is where a condition
// belongs — but the recovery half keeps the toast's rule exactly: only confirm
// a recovery the user was warned about.
describe('the connection message, which replaced the toasts', () => {
  it('says "Connecting…" beside the dot', () => {
    mockQuality = 'connecting';
    render(<StatusBadge />);
    expect(screen.getByRole('button').textContent).toBe('Connecting…');
  });

  it('confirms a recovery the user was warned about', () => {
    vi.useFakeTimers();
    mockQuality = 'offline';
    const { rerender } = render(<StatusBadge />);
    expect(screen.getByRole('button').textContent).toBe('Offline');

    mockQuality = 'good';
    act(() => { rerender(<StatusBadge />); });
    expect(screen.getByRole('button').textContent).toBe('Reconnected');
    vi.useRealTimers();
  });

  it('gets out of the way again', () => {
    vi.useFakeTimers();
    mockQuality = 'connecting';
    const { rerender } = render(<StatusBadge />);
    mockQuality = 'good';
    act(() => { rerender(<StatusBadge />); });
    expect(screen.getByRole('button').textContent).toBe('Reconnected');

    act(() => { vi.advanceTimersByTime(RECONNECTED_VISIBLE_MS); });
    expect(screen.queryByRole('button')).toBeNull();
    vi.useRealTimers();
  });

  it('does not announce a recovery from a blip nobody saw', () => {
    vi.useFakeTimers();
    mockQuality = 'unknown';
    const { rerender } = render(<StatusBadge />);
    expect(screen.queryByRole('button')).toBeNull();

    mockQuality = 'good';
    act(() => { rerender(<StatusBadge />); });
    expect(screen.queryByRole('button')).toBeNull();
    vi.useRealTimers();
  });

  it('drops the confirmation immediately if it drops again', () => {
    vi.useFakeTimers();
    mockQuality = 'offline';
    const { rerender } = render(<StatusBadge />);
    mockQuality = 'good';
    act(() => { rerender(<StatusBadge />); });
    expect(screen.getByRole('button').textContent).toBe('Reconnected');

    mockQuality = 'connecting';
    act(() => { rerender(<StatusBadge />); });
    expect(screen.getByRole('button').textContent).toBe('Connecting…');
    vi.useRealTimers();
  });
});

describe('one home’s route across the badge, popover and native header', () => {
  it('keeps the takeover explanation visible while client latency changes', async () => {
    const native = await import('@/native/native-header');
    const publish = vi.spyOn(native, 'publishHeaderState');
    heard(fact({ state: 'waiting', by: null, kind: null, graceEndsAt: new Date(Date.now() + 120_000).toISOString() }));
    const props = { homeId: HOME, homeName: 'County Hall', hasCloudRelayHome: true };
    const { rerender } = render(<StatusBadge {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Waiting for backup/i }));
    for (const quality of ['slow', 'stalled', 'good'] as const) {
      mockQuality = quality;
      rerender(<StatusBadge {...props} />);
      expect(screen.getByRole('button', { name: /Waiting for backup/i })).toBeTruthy();
      expect(screen.getByText("County Hall can't be reached right now")).toBeTruthy();
      expect(screen.getByText(/Your own relay takes over/)).toBeTruthy();
      expect(publish.mock.calls.at(-1)?.[0]).toMatchObject({ subtitle: 'Waiting for backup' });
      if (quality !== 'good') expect(screen.getByText(/connection to Homecast is also/)).toBeTruthy();
      else expect(screen.queryByText(/connection to Homecast is also/)).toBeNull();
    }
    publish.mockRestore();
  });

  it('follows normal → waiting → backup → normal without inventing a socket failure', async () => {
    const native = await import('@/native/native-header');
    const publish = vi.spyOn(native, 'publishHeaderState').mockReturnValue(true);
    mockHomes = [{ id: HOME, name: 'County Hall', isCloudManaged: true }];
    heard(fact({ by: 'cloud-mini', kind: 'cloud' }));
    const { rerender } = render(<StatusBadge homeId={HOME} homeName="County Hall" hasCloudRelayHome />);
    // Nothing to say: no dot on the web, and none drawn natively.
    expect(screen.queryByRole('button')).toBeNull();
    expect(publish).toHaveBeenLastCalledWith({ statusColor: null, subtitle: '' });
    act(() => heard(fact({ state: 'waiting', by: null, kind: null, graceEndsAt: new Date(Date.now() + 180000).toISOString() })));
    expect(screen.getByRole('button').textContent).toBe('Waiting for backup');
    expect(publish).toHaveBeenLastCalledWith({ statusColor: '#f59e0b', subtitle: 'Waiting for backup' });
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText("County Hall can't be reached right now")).toBeTruthy();
    expect(screen.getByText(/takes over in 3 min/)).toBeTruthy();
    act(() => heard(fact({ by: 'another-backup-mac', kind: 'self_hosted' })));
    expect(screen.getByText('County Hall is working')).toBeTruthy();
    expect(screen.getByText(/Your backup relay is serving/)).toBeTruthy();
    expect(publish).toHaveBeenLastCalledWith({ statusColor: '#f59e0b', subtitle: 'Standing in' });
    act(() => heard(fact({ by: 'cloud-mini', kind: 'cloud' })));
    expect(publish).toHaveBeenLastCalledWith({ statusColor: null, subtitle: '' });
    // Quiet again, but its card is open: it stays until closed, rather than
    // being pulled out from under the person reading it.
    expect(screen.getByText('County Hall is working')).toBeTruthy();
    // Switching to an unmeasured home must not inherit the previous verdict.
    rerender(<StatusBadge homeId="other-home" homeName="George Street" hasCloudRelayHome />);
    expect(screen.getByText('Checking the route to George Street…')).toBeTruthy();
    expect(publish.mock.calls.at(-1)?.[0].statusColor).toBeNull();
    publish.mockRestore();
  });
});
