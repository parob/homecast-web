// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SetupState } from '../SetupState';
import { ingestHomeServingPush, resetHomeServing } from '@/server/home-serving';
import type { HomeKitHome } from '@/lib/graphql/types';

vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: 'good' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { accountType: 'standard' } }) }));
// The plan no longer says whose relay it is; the account's cloud-relay homes do.
vi.mock('@/hooks/useHasCloudRelayHome', () => ({ useHasCloudRelayHome: () => true }));
vi.mock('@/lib/pricing', () => ({ usePricing: () => ({ standard: { formatted: '£5' } }) }));
vi.mock('@/lib/relay-diagnostics', () => ({ buildRelayOfflineSnapshot: vi.fn(), logRelayOfflineBanner: vi.fn(), buildDiagnosticsBundle: vi.fn() }));
// jsdom's page is on localhost, which reads as Community; these are cloud pages.
const openDemoHome = vi.fn();
vi.mock('@/demo/entry', async (original) => ({
  ...(await original<typeof import('@/demo/entry')>()),
  canOfferDemoHome: (isInMacApp: boolean) => !isInMacApp,
  openDemoHome: () => openDemoHome(),
}));
const sendMacSetupLink = vi.fn();
const recordSetupEvent = vi.fn();
vi.mock('@/lib/setup-events', () => ({
  sendMacSetupLink: () => sendMacSetupLink(),
  recordSetupEvent: (event: string) => recordSetupEvent(event),
}));
const home = { id: 'HOME-A', name: 'Test Home', isCloudManaged: true, role: 'owner' } as HomeKitHome;
function fact(id: string, state: string) {
  ingestHomeServingPush({ homeId: id, serving: { state, by: state === 'served' ? 'mini' : null,
    kind: state === 'served' ? 'cloud' : null,
    graceEndsAt: state === 'waiting' ? new Date(Date.now() + 180_000).toISOString() : null } });
}
function page(homes = [home]) {
  return render(<SetupState homes={homes} selectedHomeId={home.id} accountType="cloud" isDarkBackground={false} isInMacApp={false} />);
}
beforeEach(resetHomeServing);
afterEach(() => { cleanup(); vi.useRealTimers(); openDemoHome.mockClear(); });

it('explains a takeover wait rather than declaring the cloud relay offline', () => {
  fact(home.id, 'waiting');
  page();
  expect(screen.getByText('Waiting for backup')).toBeTruthy();
  expect(screen.getByText(/takes over in 3 min/)).toBeTruthy();
  expect(screen.queryByText('Cloud relay offline')).toBeNull();
  expect(screen.queryByText(/been notified/)).toBeNull();
});

it('does not assign another home’s outage to the selected working home', () => {
  fact(home.id, 'served'); fact('HOME-B', 'offline');
  page([home, { ...home, id: 'HOME-B', name: 'Other Home' }]);
  expect(screen.getByText('Test Home is working')).toBeTruthy();
  expect(screen.queryByText('Cloud relay offline')).toBeNull();
});

it('keeps a known home with no current route fact checking instead of claiming a past relay outage', () => {
  page();
  expect(screen.getByText('Checking the route to Test Home…')).toBeTruthy();
  expect(screen.queryByText(/offline now/)).toBeNull();
});

it('updates the waiting countdown and route without remounting the card', () => {
  vi.useFakeTimers(); fact(home.id, 'waiting'); page();
  act(() => { vi.advanceTimersByTime(61_000); });
  expect(screen.getByText(/takes over in 2 min/)).toBeTruthy();
  act(() => fact(home.id, 'served'));
  expect(screen.getByText('Test Home is working')).toBeTruthy();
  expect(screen.queryByText('Waiting for backup')).toBeNull();
});

it('keeps the first-run chooser for an account that has no homes', () => {
  render(<SetupState homes={[]} accountType="standard" isDarkBackground={false} isInMacApp={false} onSetupMac={() => {}} />);
  expect(screen.getByRole('heading', { name: 'What do you have at home?' })).toBeTruthy();
  expect(screen.getByText('A Mac')).toBeTruthy();
});

it('offers the chooser in the welcome dialog\'s own words, and only answers that lead somewhere', () => {
  render(<SetupState homes={[]} accountType="standard" isDarkBackground={false} isInMacApp={false}
    onSetupMac={() => {}} onSetupCloud={() => {}} />);
  expect(screen.getByRole('button', { name: /An Apple TV or HomePod/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /A Mac/ })).toBeTruthy();
  // No handler for it, so it stays a line of advice rather than a dead button.
  expect(screen.queryByRole('button', { name: /An invitation/ })).toBeNull();
  expect(screen.getByText('Invited to a home?')).toBeTruthy();
  expect(screen.queryByText('Self-hosted relay')).toBeNull();
  expect(document.body.textContent).not.toMatch(/[$£€]/);
});

it('answers "None of these yet" with the demo home on the empty dashboard too', () => {
  render(<SetupState homes={[]} accountType="free" isDarkBackground isInMacApp={false} onSetupMac={() => {}} onSetupCloud={() => {}} />);
  const demo = screen.getByRole('button', { name: /None of these yet/ });
  fireEvent.click(demo);
  expect(openDemoHome).toHaveBeenCalledTimes(1);
});

it('offers a look around a demo home while waiting for the Mac, but not in the Mac app', () => {
  render(<SetupState setupPath="mac-relay" homes={[]} accountType="free" isDarkBackground={false} isInMacApp={false} onSetupCloud={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Finish on your Mac' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Look around a demo home' }));
  expect(openDemoHome).toHaveBeenCalledTimes(1);
  cleanup();

  render(<SetupState setupPath="mac-relay" homes={[]} accountType="free" isDarkBackground={false} isInMacApp onSetupCloud={() => {}} />);
  expect(screen.queryByRole('button', { name: 'Look around a demo home' })).toBeNull();
  cleanup();
  render(<SetupState homes={[]} accountType="free" isDarkBackground={false} isInMacApp onSetupMac={() => {}} />);
  expect(screen.queryByRole('button', { name: /None of these yet/ })).toBeNull();
});

function waiting(props: Record<string, unknown> = {}) {
  return render(<SetupState setupPath="mac-relay" homes={[]} accountType="free" userEmail="me@example.com"
    isDarkBackground={false} isInMacApp={false} onSetupCloud={() => {}} {...props} />);
}

it('emails the Mac link from a phone, and says where it went', async () => {
  sendMacSetupLink.mockResolvedValue(null);
  waiting();
  expect(screen.queryByRole('button', { name: /App Store/ })).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Email me the Mac link' })); });
  expect(screen.getByRole('status').textContent).toContain('Sent to me@example.com');
});

it('says why when the link could not be sent, and can be tried again', async () => {
  sendMacSetupLink.mockResolvedValue('The email could not be sent. Please try again.');
  waiting();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Email me the Mac link' })); });
  expect(screen.getByRole('alert').textContent).toContain('could not be sent');
  expect(screen.getByRole('button', { name: 'Email me the Mac link' })).toHaveProperty('disabled', false);
});

it('offers someone with no Mac the hub, with the trial only when there is one', () => {
  const onSwitchToCloud = vi.fn();
  waiting({ onSwitchToCloud, trialDays: 14 });
  expect(screen.getByText('14 days free, then £5/mo')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Use an Apple TV or HomePod' }));
  expect(onSwitchToCloud).toHaveBeenCalledTimes(1);
  expect(recordSetupEvent).toHaveBeenCalledWith('chose_hub');
  cleanup();
  waiting();
  expect(screen.getByText('With Standard, £5/mo')).toBeTruthy();
});
