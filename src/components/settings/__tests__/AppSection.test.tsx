// @vitest-environment jsdom
//
// App gathers what used to trail off the end of Account (startup, tutorial,
// developer tools, version), Local Mode's own page, and — in Community — the
// "about" half of the page that sat in the Plan slot. Pinned: each of those is
// still here, under a heading, behind the gate it always had.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ community: false, relayCapable: false }));

vi.mock('@/lib/config', () => ({
  get isCommunity() { return state.community; },
  config: { version: '52aae9ae' },
}));
vi.mock('@/native/homekit-bridge', () => ({
  default: { setLaunchAtLogin: vi.fn(async (launchAtLogin: boolean) => ({ launchAtLogin })) },
  isRelayCapable: () => state.relayCapable,
}));
vi.mock('@/lib/request-log', () => ({ isRequestPanelEnabled: () => false, setRequestPanelEnabled: vi.fn() }));
vi.mock('../LocalModeSection', () => ({ LocalModeGroup: () => <section data-settings-group="local-mode" /> }));

import { AppSection } from '../AppSection';
import { setRequestPanelEnabled } from '@/lib/request-log';

function renderApp(over: Record<string, unknown> = {}) {
  const noop = vi.fn();
  return render(
    <AppSection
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

beforeEach(() => { Object.assign(state, { community: false, relayCapable: false }); });
afterEach(cleanup);

describe('AppSection', () => {
  it('puts each setting under its heading', () => {
    renderApp();
    expect(within(group('startup')!).getByText('Open at Login')).toBeTruthy();
    expect(within(group('help')!).getByText('App Tutorial')).toBeTruthy();
    expect(within(group('help')!).getByText('Connection Setup')).toBeTruthy();
    expect(within(group('developer')!).getByText('Developer Mode')).toBeTruthy();
    expect(group('about')).toBeTruthy();
  });

  it('leaves out Startup where the app cannot open at login, and Help where there is nothing to replay', () => {
    renderApp({ showLaunchAtLogin: false, onReplayTutorial: undefined, onReplaySetup: undefined });
    expect(group('startup')).toBeNull();
    expect(group('help')).toBeNull();
  });

  it('replays the tutorial and the setup chooser', () => {
    const onReplayTutorial = vi.fn();
    const onReplaySetup = vi.fn();
    renderApp({ onReplayTutorial, onReplaySetup });
    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(onReplayTutorial).toHaveBeenCalled();
    expect(onReplaySetup).toHaveBeenCalled();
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
