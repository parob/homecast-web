// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { getPricing } from '@/lib/pricing';

/**
 * The onboarding dialog is the first screen a new account sees, and its copy is
 * the only thing on it. These tests pin the wording rules rather than the
 * sentences: an em dash anywhere in it, and a reader has to work out whether the
 * clause after it is an aside, a consequence or a second thought.
 *
 * Scanning the whole rendered dialog rather than named strings is deliberate —
 * it covers copy added later without anyone remembering to come back here.
 */

let community = false;
/** What HomeKit on this device lists; null where there is no HomeKit to ask. */
let localHomes: unknown[] | null = null;

vi.mock('@/lib/config', () => ({
  get isCommunity() { return community; },
  config: { appStoreUrl: 'https://apps.apple.com/app/homecast' },
  getRelayAddress: () => null,
}));

vi.mock('@/lib/relay-probe', () => ({
  probeRelay: () => Promise.resolve(null),
}));

vi.mock('@/native/homekit-bridge', () => ({
  isRelayCapable: () => true,
  isLocalCapable: () => localHomes !== null,
  HomeKit: { listHomes: () => Promise.resolve(localHomes) },
}));

// The intent, mac and cloud steps issue no queries; the shared-home step needs
// an invitations result to get past its spinner.
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ data: { pendingInvitations: [] }, loading: false, refetch: vi.fn() }),
  useMutation: () => [vi.fn(), {}],
}));

// Choosing the demo navigates the page; here it only needs to be asked to.
const openDemoHome = vi.fn();
vi.mock('@/demo/entry', async (original) => ({
  ...(await original<typeof import('@/demo/entry')>()),
  openDemoHome: () => openDemoHome(),
}));

const recordSetupEvent = vi.fn();
vi.mock('@/lib/setup-events', () => ({
  recordSetupEvent: (event: string) => recordSetupEvent(event),
  sendMacSetupLink: () => Promise.resolve(null),
}));

const { OnboardingOverlay } = await import('../OnboardingOverlay');

type Step = 'intent' | 'mac-setup' | 'cloud-setup' | 'shared-home';

function renderStep(step: Step, props: Record<string, unknown> = {}) {
  render(
    <OnboardingOverlay
      isInMacApp={false}
      onComplete={() => {}}
      onUpgradeStandard={() => {}}
      userEmail="someone@example.com"
      initialStep={step}
      {...props}
    />
  );
  return document.body.textContent ?? '';
}

/** Every dash a reader would see as punctuation rather than a minus sign. */
const PROSE_DASH = /[–—]/;

afterEach(() => {
  community = false;
  localHomes = null;
  openDemoHome.mockClear();
  cleanup();
});

describe('OnboardingOverlay copy', () => {
  const steps: Step[] = ['intent', 'mac-setup', 'cloud-setup', 'shared-home'];

  for (const step of steps) {
    it(`uses no em or en dashes on the ${step} step`, () => {
      const text = renderStep(step);
      expect(text).not.toMatch(PROSE_DASH);
    });
  }

  // Each of these swaps a branch of the intent step for its other half, and
  // every branch is copy a real account sees.
  it('uses no em or en dashes in the Mac-app and paid-plan variants', () => {
    for (const props of [
      { isInMacApp: true },
      { accountType: 'standard' },
      { accountType: 'cloud', hasHomes: true, onAddHomeInSettings: () => {} },
      { cloudSignupsAvailable: false },
    ]) {
      const text = renderStep('intent', props);
      expect(text, `variant ${JSON.stringify(props)}`).not.toMatch(PROSE_DASH);
      cleanup();
    }
  });

  it('uses no em or en dashes in the Community first-run step', () => {
    community = true;
    const text = renderStep('intent');
    expect(text).not.toMatch(PROSE_DASH);
  });

  // The first screen is a question and three answers. What each costs is on
  // the step the answer leads to, so no variant of it may quote a price.
  it('asks what you have at home, and quotes no price on the first screen', () => {
    for (const props of [
      {},
      { isInMacApp: true },
      { accountType: 'standard' },
      { accountType: 'cloud', hasHomes: true, onAddHomeInSettings: () => {} },
      { cloudSignupsAvailable: false },
    ]) {
      const text = renderStep('intent', props);
      expect(text, `variant ${JSON.stringify(props)}`).toContain('What do you have at home?');
      expect(text, `variant ${JSON.stringify(props)}`).not.toMatch(/[$£€]|\/mo/);
      cleanup();
    }
  });

  it('offers a Mac, an Apple TV or HomePod, an invitation, and a demo home for none of them', () => {
    renderStep('intent');
    const titles = [...document.querySelectorAll('[data-testid^="setup-option-"]')]
      .map(el => el.getAttribute('data-testid'));
    expect(titles.slice(0, 3).sort()).toEqual(['setup-option-hub', 'setup-option-invitation', 'setup-option-mac']);
    expect(titles[3]).toBe('setup-option-demo');
    expect(document.body.textContent).not.toContain('Skip for now');
  });

  // "Skip" used to put the same question back on an empty dashboard. Its
  // replacement leads somewhere, and answers nothing on the account's behalf.
  it('opens the demo home from "None of these yet" without finishing setup', () => {
    const onComplete = vi.fn();
    renderStep('intent', { onComplete });
    fireEvent.click(document.querySelector('[data-testid="setup-option-demo"]')!);
    expect(openDemoHome).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  // The Mac app is the relay: its page is never sent to the sandbox.
  it('offers no demo home inside the Mac app', () => {
    renderStep('intent', { isInMacApp: true });
    expect(document.querySelector('[data-testid="setup-option-demo"]')).toBeNull();
  });

  // The price and the requirement moved; they did not go away.
  it('states both plans on the Mac step and the one price on the hub step', () => {
    // The price is the web price for wherever the tests run, so it is read
    // from the same place the dialog reads it rather than written down twice.
    const price = `${getPricing().standard.formatted}/mo`;
    const mac = renderStep('mac-setup');
    expect(mac).toContain('Free');
    expect(mac).toContain(price);
    expect(mac).toContain('Your Mac must stay on');
    cleanup();
    // The cloud relay is part of Standard, so the hub step sells Standard.
    const cloud = renderStep('cloud-setup');
    expect(cloud).toContain('Standard');
    expect(cloud).toContain(price);
    expect(cloud).toContain('cloud relay included');
    expect(cloud).toContain('Requires an Apple Home Hub');
  });
});

describe('the home hub, before paying for the cloud relay', () => {
  const home = (homeHub?: string) => ({ id: 'h', name: 'Beach House', isAdmin: true, homeHub });

  it('states the requirement where it cannot be checked', async () => {
    expect(renderStep('cloud-setup')).toContain('Requires an Apple Home Hub');
    cleanup();
    localHomes = [home()]; // an app from before the hub was reported
    renderStep('cloud-setup');
    await Promise.resolve();
    expect(document.body.textContent).toContain('Requires an Apple Home Hub');
  });

  it('says a home has no hub, and still lets the person subscribe', async () => {
    localHomes = [home('none')];
    renderStep('cloud-setup');
    expect(await screen.findByText(/No home hub/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(PROSE_DASH);
    expect((screen.getByRole('button', { name: 'Subscribe' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says when the hub is connected', async () => {
    localHomes = [home('connected')];
    renderStep('cloud-setup');
    expect(await screen.findByText('Home hub connected')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Requires an Apple Home Hub');
  });
});

describe('the free trial', () => {
  it('is offered with what it costs afterwards and that a card is needed', () => {
    const text = renderStep('cloud-setup', { trialDays: 14 });
    expect(text).toMatch(/14 days free, then [$£]/);
    expect(text).toContain('Card needed.');
    expect(screen.getByRole('button', { name: 'Start free trial' })).toBeTruthy();
    expect(text).not.toMatch(PROSE_DASH);
  });

  it('is not mentioned to an account that gets none', () => {
    const text = renderStep('cloud-setup');
    expect(text).not.toContain('free');
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeTruthy();
  });
});

describe('setup steps', () => {
  it('notes the first screen, the answer, and closing it without one', () => {
    recordSetupEvent.mockClear();
    const onComplete = vi.fn();
    renderStep('intent', { onComplete });
    expect(recordSetupEvent.mock.calls).toEqual([['welcome_shown']]);
    fireEvent.click(document.querySelector('[data-testid="setup-option-mac"]')!);
    expect(recordSetupEvent).toHaveBeenLastCalledWith('chose_mac');
    cleanup();
    renderStep('intent', { onComplete });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(recordSetupEvent).toHaveBeenLastCalledWith('welcome_closed');
    expect(onComplete).toHaveBeenCalledWith('skipped');
  });
});
