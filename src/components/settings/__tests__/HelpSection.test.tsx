// @vitest-environment jsdom
//
// Help & About is what was left of Advanced once the pages that opened from
// inside it (Integrations, Agent, the relay page) moved into the menu: the
// tutorial, the version — what the App page held — the developer tools, Local
// Mode, and, in Community, the "about" half of the page that sat in the Plan
// slot. Pinned: each of those is still here, under a heading, behind the gate
// it always had; they come in the order people look for them, with the
// developer tools last; and Open at Login is drawn here only where the Mac has
// no page of its own to carry it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  community: false,
  relayCapable: false,
  /** What the Mac answers when asked to open at login; null is a refusal. */
  setLaunchAtLogin: vi.fn(async (launchAtLogin: boolean) => ({ launchAtLogin })),
}));

vi.mock('@/lib/config', () => ({
  get isCommunity() { return state.community; },
  config: { version: '52aae9ae' },
}));
vi.mock('@/native/homekit-bridge', () => ({
  default: { setLaunchAtLogin: (value: boolean) => state.setLaunchAtLogin(value) },
  isRelayCapable: () => state.relayCapable,
}));
vi.mock('@/lib/request-log', () => ({ isRequestPanelEnabled: () => false, setRequestPanelEnabled: vi.fn() }));
vi.mock('../LocalModeSection', () => ({ LocalModeGroup: () => <section data-settings-group="local-mode" /> }));

import { HelpSection, StartupGroup } from '../HelpSection';
import { setRequestPanelEnabled } from '@/lib/request-log';

function renderApp(over: Record<string, unknown> = {}) {
  const noop = vi.fn();
  return render(
    <HelpSection
      developerMode={false}
      toggleDeveloperMode={noop}
      sendActivityLogs={false}
      toggleSendActivityLogs={noop}
      settingSaveError={null}
      serverVersion="eeb9f75"
      onReplayTutorial={noop}
      onReplaySetup={noop}
      showLaunchAtLogin
      launchAtLogin={false}
      setLaunchAtLogin={noop}
      showLocalMode={false}
      {...over}
    />,
  );
}

const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement | null;

beforeEach(() => {
  Object.assign(state, { community: false, relayCapable: false });
  state.setLaunchAtLogin.mockReset();
  state.setLaunchAtLogin.mockImplementation(async (launchAtLogin: boolean) => ({ launchAtLogin }));
});
afterEach(cleanup);

const groupIds = () => Array.from(document.querySelectorAll('[data-settings-group]')).map(el => el.getAttribute('data-settings-group'));

describe('HelpSection', () => {
  it('is called Help & About, and nothing on it is called Advanced', () => {
    renderApp();
    expect(screen.getByTestId('help-settings')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Help & About' })).toBeTruthy();
    expect(screen.queryByText('Advanced')).toBeNull();
  });

  it('opens no other page: Integrations, Agent and the relay page are in the menu now', () => {
    renderApp({ developerMode: true, showLocalMode: true });
    expect(group('pages')).toBeNull();
    expect(document.querySelector('[data-testid^="advanced-page-"]')).toBeNull();
    for (const gone of ['Integrations', 'Agent', 'This Mac', 'Connected apps']) {
      expect(screen.queryByRole('button', { name: gone })).toBeNull();
    }
  });

  it('runs Help, About, Startup, then the developer tools last', () => {
    renderApp();
    expect(groupIds()).toEqual(['help', 'about', 'startup', 'developer']);
    cleanup();
    // Local Mode is a developer tool, and follows the switch that reveals it.
    renderApp({ developerMode: true, showLocalMode: true });
    expect(groupIds()).toEqual(['help', 'about', 'startup', 'developer', 'local-mode']);
  });

  it('puts each setting under its heading', () => {
    renderApp();
    expect(within(group('startup')!).getByRole('heading', { name: 'Startup' })).toBeTruthy();
    expect(within(group('startup')!).getByText('Open at Login')).toBeTruthy();
    expect(within(group('help')!).getByRole('heading', { name: 'Help' })).toBeTruthy();
    expect(within(group('help')!).getByText('App Tutorial')).toBeTruthy();
    expect(within(group('help')!).getByText('Connection Setup')).toBeTruthy();
    expect(within(group('developer')!).getByRole('heading', { name: 'Developer' })).toBeTruthy();
    expect(within(group('developer')!).getByText('Developer Mode')).toBeTruthy();
    expect(within(group('about')!).getByRole('heading', { name: 'About' })).toBeTruthy();
  });

  it('says nothing under the two help rows: their names and buttons are enough', () => {
    renderApp();
    expect(screen.queryByText('Learn how to use Homecast')).toBeNull();
    expect(screen.queryByText('Choose how Homecast connects to your homes')).toBeNull();
    // What Connection Setup is for is one tap away, behind its ⓘ; the tutorial
    // needs none.
    const help = within(group('help')!);
    expect(help.getAllByTestId('settings-info')).toHaveLength(1);
    fireEvent.click(help.getByTestId('settings-info'));
    expect(screen.getByText('Choose again how Homecast connects to your homes.')).toBeTruthy();
  });

  it('leaves out Startup where it is drawn elsewhere or not offered, and Help where there is nothing to replay', () => {
    // `showLaunchAtLogin` is false both where the app cannot open at login and
    // where the Mac's own page ("This Mac") carries the switch instead.
    renderApp({ showLaunchAtLogin: false, onReplayTutorial: undefined, onReplaySetup: undefined });
    expect(group('startup')).toBeNull();
    expect(screen.queryByText('Open at Login')).toBeNull();
    expect(group('help')).toBeNull();
    expect(groupIds()).toEqual(['about', 'developer']);
  });

  it('keeps one help row when only one thing can be replayed', () => {
    renderApp({ onReplaySetup: undefined });
    const help = within(group('help')!);
    expect(help.getByText('App Tutorial')).toBeTruthy();
    expect(help.queryByText('Connection Setup')).toBeNull();
  });

  it('replays the tutorial and the setup chooser', () => {
    const onReplayTutorial = vi.fn();
    const onReplaySetup = vi.fn();
    renderApp({ onReplayTutorial, onReplaySetup });
    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
    expect(onReplayTutorial).toHaveBeenCalledTimes(1);
    expect(onReplaySetup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onReplaySetup).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Show' })).toBeNull();
  });

  it('keeps the developer tools behind Developer Mode', () => {
    renderApp();
    expect(screen.queryByText('Send activity logs')).toBeNull();
    expect(screen.queryByText('Request Log')).toBeNull();
    cleanup();
    const toggleSendActivityLogs = vi.fn();
    renderApp({ developerMode: true, toggleSendActivityLogs });
    fireEvent.click(screen.getByRole('switch', { name: 'Send activity logs' }));
    expect(toggleSendActivityLogs).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Request Log' }));
    expect(setRequestPanelEnabled).toHaveBeenCalledWith(true);
  });

  it('turns Developer Mode on and off', () => {
    const toggleDeveloperMode = vi.fn();
    renderApp({ toggleDeveloperMode });
    fireEvent.click(screen.getByRole('switch', { name: 'Developer Mode' }));
    expect(toggleDeveloperMode).toHaveBeenCalledWith(true);
  });

  it('says what Developer Mode adds by the names those pages have now', () => {
    renderApp();
    fireEvent.click(within(group('developer')!).getByTestId('settings-info'));
    const said = document.body.textContent ?? '';
    expect(said).toContain('access tokens and webhooks to Connected apps');
    expect(said).toContain('Local Mode below');
    expect(said).not.toContain('Integrations');
  });

  it('shows a failed save beside Developer Mode', () => {
    renderApp({ settingSaveError: 'developerMode' });
    expect(within(group('developer')!).getByText('Failed to save')).toBeTruthy();
  });

  it('shows Local Mode only when told to', () => {
    renderApp();
    expect(group('local-mode')).toBeNull();
    cleanup();
    renderApp({ showLocalMode: true });
    expect(group('local-mode')).toBeTruthy();
  });

  it('reports every version it knows', () => {
    (window as Window & { homecastAppVersion?: string }).homecastAppVersion = '1.2.7';
    renderApp();
    const versions = screen.getByTestId('app-versions');
    expect(versions.textContent).toContain('1.2.7');
    expect(versions.textContent).toContain('52aae9ae');
    expect(versions.textContent).toContain('eeb9f75');
    delete (window as Window & { homecastAppVersion?: string }).homecastAppVersion;
  });

  it('links to the terms and the privacy policy', () => {
    renderApp();
    expect(screen.getByRole('link', { name: 'Terms of Use' }).getAttribute('href')).toBe('https://homecast.cloud/terms');
    expect(screen.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')).toBe('https://homecast.cloud/privacy');
  });

  it('says nothing about Community in Cloud', () => {
    renderApp();
    expect(screen.queryByText('Homecast Community')).toBeNull();
    expect(screen.queryByText('Homecast Cloud')).toBeNull();
  });

  describe('in Community', () => {
    beforeEach(() => { state.community = true; });

    it('says what Developer Mode adds there, with no webhooks or Local Mode to promise', () => {
      renderApp();
      fireEvent.click(within(group('developer')!).getByTestId('settings-info'));
      const said = document.body.textContent ?? '';
      expect(said).toContain('endpoints and access tokens to Connected apps, and MQTT to each home');
      expect(said).not.toContain('webhooks');
      expect(said).not.toContain('Integrations');
    });

    it('carries what the Community page said, and the way to Cloud', () => {
      renderApp();
      expect(within(group('about')!).getByText('Homecast Community')).toBeTruthy();
      expect(screen.getByText('Support Homecast')).toBeTruthy();
      expect(screen.getByRole('button', { name: /Switch this device to Cloud/ })).toBeTruthy();
    });

    it('speaks of this Mac only on the relay Mac', () => {
      state.relayCapable = true;
      renderApp();
      expect(screen.getByRole('button', { name: /Switch this Mac to Cloud/ })).toBeTruthy();
    });

    it('resets through the confirmation, not on the first click', () => {
      const resetAndUninstall = vi.fn(async () => {});
      renderApp({ resetAndUninstall });
      fireEvent.click(screen.getByRole('button', { name: /Switch this device to Cloud/ }));
      expect(resetAndUninstall).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Switch to Cloud' }));
      expect(resetAndUninstall).toHaveBeenCalled();
    });
  });
});

// Open at Login is the Mac's own switch. It is one group, drawn on "This Mac"
// where that page exists and on Help & About where it does not, so both draw
// this.
describe('StartupGroup', () => {
  const show = (launchAtLogin: boolean) => {
    const setLaunchAtLogin = vi.fn();
    render(<StartupGroup launchAtLogin={launchAtLogin} setLaunchAtLogin={setLaunchAtLogin} />);
    return setLaunchAtLogin;
  };
  const toggle = () => screen.getByRole('switch', { name: 'Open at Login' });

  it('is one switch under a Startup heading, findable by its group', () => {
    show(false);
    expect(within(group('startup')!).getByRole('heading', { name: 'Startup' })).toBeTruthy();
    expect(within(group('startup')!).getAllByRole('switch')).toHaveLength(1);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    cleanup();
    show(true);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('moves at once, tells the Mac, and settles on what the Mac says', async () => {
    const setLaunchAtLogin = show(false);
    fireEvent.click(toggle());
    expect(setLaunchAtLogin).toHaveBeenNthCalledWith(1, true);
    expect(state.setLaunchAtLogin).toHaveBeenCalledWith(true);
    await vi.waitFor(() => expect(setLaunchAtLogin).toHaveBeenCalledTimes(2));
    expect(setLaunchAtLogin).toHaveBeenNthCalledWith(2, true);
  });

  it('takes the Mac at its word when it does not do as asked', async () => {
    // macOS can decline (a managed Mac, a login item the person removed).
    state.setLaunchAtLogin.mockImplementation(async () => ({ launchAtLogin: false }));
    const setLaunchAtLogin = show(false);
    fireEvent.click(toggle());
    await vi.waitFor(() => expect(setLaunchAtLogin).toHaveBeenCalledTimes(2));
    expect(setLaunchAtLogin).toHaveBeenNthCalledWith(2, false);
  });

  it('goes back when the Mac cannot be asked at all', async () => {
    state.setLaunchAtLogin.mockImplementation(async () => { throw new Error('bridge unavailable'); });
    const setLaunchAtLogin = show(true);
    fireEvent.click(toggle());
    expect(setLaunchAtLogin).toHaveBeenNthCalledWith(1, false);
    await vi.waitFor(() => expect(setLaunchAtLogin).toHaveBeenCalledTimes(2));
    expect(setLaunchAtLogin).toHaveBeenNthCalledWith(2, true);
  });

  it('is the same group Help & About draws', () => {
    renderApp({ showLaunchAtLogin: true, launchAtLogin: true });
    expect(within(group('startup')!).getByRole('switch', { name: 'Open at Login' }).getAttribute('aria-checked')).toBe('true');
  });
});
