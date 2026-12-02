// @vitest-environment jsdom
//
// A cloud relay home that is not finished being set up. Every state the server
// can put an enrolment in has to say where it stands and offer what the old
// card offered — the redesign changed how it is drawn, not what it can do.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EnrollmentSetupCard } from '../EnrollmentSetupCard';
import type { CustomerEnrollmentInfo } from '@/lib/graphql/types';

const enrollment = (over: Partial<CustomerEnrollmentInfo> = {}): CustomerEnrollmentInfo => ({
  id: 'e1', homeName: 'New home', status: 'pending', inviteEmail: 'relay-eu-3@homecast.example',
  matchedHomeId: null, matchedHomeName: null, needsHomeId: false, createdAt: '', matchedAt: null,
  region: 'eu', codeEntryAvailable: false, customerAppleId: 'alex@icloud.example', ...over,
});

function renderCard(over: Partial<CustomerEnrollmentInfo> = {}, props: Record<string, unknown> = {}) {
  const handlers = {
    onCancel: vi.fn(),
    onConfirmInvite: vi.fn(),
    onResetInvite: vi.fn(),
    onVerifyCode: vi.fn(async () => ({ success: false, error: 'Wrong code' })),
    onEditAppleId: vi.fn(async () => ({ success: true })),
    onRestart: vi.fn(),
  };
  render(<EnrollmentSetupCard enrollment={enrollment(over)} {...handlers} {...props} />);
  return handlers;
}

const currentStep = () => document.querySelector('[aria-current="step"]')?.textContent ?? null;

afterEach(cleanup);

describe('EnrollmentSetupCard', () => {
  it('pending: asks for the invite, from the right Apple ID, and takes "sent"', () => {
    const h = renderCard();
    expect(screen.getByText('New cloud home')).toBeTruthy();
    expect(currentStep()).toContain('Invite the relay');
    expect(screen.getByText('relay-eu-3@homecast.example')).toBeTruthy();
    expect(screen.getByText('Resident')).toBeTruthy();
    expect(document.body.textContent).toMatch(/Send the invitation from alex@icloud\.example/);
    fireEvent.click(screen.getByRole('button', { name: 'How to invite' }));
    expect(screen.getByText(/Add People/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "I've sent the invite" }));
    expect(h.onConfirmInvite).toHaveBeenCalled();
  });

  it('pending without a relay address yet: says it is being set up', () => {
    renderCard({ inviteEmail: null });
    expect(screen.getByText('Setting up cloud relay…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "I've sent the invite" })).toBeNull();
  });

  it('invite sent: waits on the relay, with the way back to the instructions', () => {
    const h = renderCard({ status: 'invite_sent' });
    expect(currentStep()).toContain('Relay accepts');
    expect(document.body.textContent).toMatch(/usually within a few hours/);
    fireEvent.click(screen.getByRole('button', { name: /Review invite instructions/ }));
    expect(h.onResetInvite).toHaveBeenCalled();
  });

  it('code entry: takes the four characters and shows a refusal', async () => {
    const h = renderCard({ status: 'invite_sent', codeEntryAvailable: true });
    expect(currentStep()).toContain('Verify your home');
    const verify = screen.getByRole('button', { name: 'Verify Home' }) as HTMLButtonElement;
    expect(verify.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Homecast Code'), { target: { value: '4f2k' } });
    fireEvent.click(verify);
    expect(h.onVerifyCode).toHaveBeenCalledWith('4F2K');
    await waitFor(() => expect(screen.getByText('Wrong code')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Where do I find the code?' }));
    expect(screen.getByText(/It's empty and does nothing/)).toBeTruthy();
  });

  it('needs a home id: says why it is stuck', () => {
    renderCard({ status: 'needs_home_id' });
    expect(screen.getByText('Action needed')).toBeTruthy();
    expect(screen.getByText('Multiple homes found with this name')).toBeTruthy();
    expect(currentStep()).toContain('Verify your home');
  });

  it('awaiting a relay: is on no step yet, and says what happens next', () => {
    renderCard({ status: 'awaiting_relay' });
    expect(currentStep()).toBeNull();
    expect(screen.getByText('Awaiting relay')).toBeTruthy();
    expect(document.body.textContent).toMatch(/we'll email you when it's ready/);
  });

  it('expired: offers to start again, and has no steps left to show', () => {
    const h = renderCard({ status: 'expired' });
    expect(screen.queryByLabelText('Setup steps')).toBeNull();
    expect(screen.getByText(/has expired/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restart Setup' }));
    expect(h.onRestart).toHaveBeenCalled();
    // An expired setup is not one you are still inviting from.
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });

  it('an unknown state is shown as it is rather than hidden', () => {
    renderCard({ status: 'something_new' });
    expect(screen.getByText('Cloud relay · something_new')).toBeTruthy();
  });

  it('lets the Apple ID be corrected while setup is in flight', async () => {
    const h = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    const input = screen.getByPlaceholderText('you@icloud.com');
    fireEvent.change(input, { target: { value: 'not-an-address' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'New@iCloud.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.onEditAppleId).toHaveBeenCalledWith('new@icloud.example');
    await waitFor(() => expect(screen.queryByPlaceholderText('you@icloud.com')).toBeNull());
  });

  it('cancels only after being asked twice', () => {
    const h = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel setup' }));
    expect(h.onCancel).not.toHaveBeenCalled();
    expect(screen.getByText('Cancel setup?')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel setup' }).at(-1)!);
    expect(h.onCancel).toHaveBeenCalled();
  });

  it('shows the region only with Developer Mode on', () => {
    renderCard();
    expect(screen.queryByText(/^Region:/)).toBeNull();
    cleanup();
    renderCard({}, { developerMode: true });
    expect(screen.getByText(/^Region:/)).toBeTruthy();
  });
});
