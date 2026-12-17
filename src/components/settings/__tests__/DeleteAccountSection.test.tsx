// @vitest-environment jsdom
//
// In-app account deletion — App Store guideline 5.1.1(v), homecast-cloud#214.
// Pinned: the password is required, a refusal keeps the dialog open with the
// server's reason, success hands over to sign-out, and an App Store
// subscriber is told before deleting that we cannot cancel Apple's billing.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { DeleteAccountView, type DeleteAccountViewProps } from '../DeleteAccountSection';

afterEach(cleanup);

function setup(over: Partial<DeleteAccountViewProps> = {}) {
  const props: DeleteAccountViewProps = {
    subscriptionSource: null,
    onDelete: vi.fn().mockResolvedValue({ success: true }),
    onDeleted: vi.fn(),
    onManageAppleSubscription: vi.fn(),
    ...over,
  };
  render(<DeleteAccountView {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
  return props;
}

const confirmButton = () => screen.getByRole('button', { name: /delete account/i });
const passwordField = () => screen.getByLabelText(/enter your password/i);

describe('DeleteAccountView', () => {
  it('cannot be confirmed without a password', () => {
    setup();
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends the password and signs out once the account is gone', async () => {
    const props = setup();
    fireEvent.change(passwordField(), { target: { value: 'hunter2' } });
    fireEvent.click(confirmButton());
    await waitFor(() => expect(props.onDeleted).toHaveBeenCalled());
    expect(props.onDelete).toHaveBeenCalledWith('hunter2');
  });

  it("keeps the dialog open with the server's reason when refused", async () => {
    const props = setup({
      onDelete: vi.fn().mockResolvedValue({ success: false, error: 'That password is not correct.' }),
    });
    fireEvent.change(passwordField(), { target: { value: 'wrong' } });
    fireEvent.click(confirmButton());
    expect((await screen.findByRole('alert')).textContent).toContain('That password is not correct.');
    expect(props.onDeleted).not.toHaveBeenCalled();
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('reports a failed request rather than hanging', async () => {
    setup({ onDelete: vi.fn().mockRejectedValue(new Error('Network down')) });
    fireEvent.change(passwordField(), { target: { value: 'pw' } });
    fireEvent.click(confirmButton());
    expect((await screen.findByRole('alert')).textContent).toContain('Network down');
  });

  it('warns an App Store subscriber that Apple billing is theirs to cancel', () => {
    const props = setup({ subscriptionSource: 'apple' });
    expect(screen.getByTestId('apple-subscription-warning').textContent).toMatch(/does not cancel/i);
    fireEvent.click(screen.getByRole('button', { name: /manage subscription/i }));
    expect(props.onManageAppleSubscription).toHaveBeenCalled();
    expect(screen.queryByTestId('stripe-subscription-note')).toBeNull();
  });

  it('tells a Stripe subscriber the subscription ends now', () => {
    setup({ subscriptionSource: 'stripe' });
    expect(screen.getByTestId('stripe-subscription-note')).toBeTruthy();
    expect(screen.queryByTestId('apple-subscription-warning')).toBeNull();
  });

  it('tells a customer with a home on the cloud relay to remove the relay from Apple Home', () => {
    setup({ hasCloudRelayHome: true });
    expect(screen.getByTestId('cloud-relay-note').textContent).toMatch(/Apple Home/);
  });

  // The plan covers a relay on your own Mac too, so paying is not the signal.
  it('says nothing about the cloud relay to a customer who is not using it', () => {
    setup({ subscriptionSource: 'stripe' });
    expect(screen.queryByTestId('cloud-relay-note')).toBeNull();
  });
});

describe('DeleteAccountView on the waitlist screen', () => {
  // 104 of 117 production accounts were waitlisted on 2026-10-02, and the
  // waitlist screen has no Settings — so this button is their only route.
  it('is a bare button that opens the same confirmation', async () => {
    const onDelete = vi.fn().mockResolvedValue({ success: true });
    const onDeleted = vi.fn();
    render(
      <DeleteAccountView
        variant="button"
        subscriptionSource={null}
        onDelete={onDelete}
        onDeleted={onDeleted}
        onManageAppleSubscription={vi.fn()}
      />,
    );
    expect(screen.queryByText(/permanently delete your account and all its data/i)).toBeNull();
    const open = screen.getAllByRole('button', { name: /delete account/i });
    expect(open).toHaveLength(1);
    fireEvent.click(open[0]);
    fireEvent.change(screen.getByLabelText(/enter your password/i), { target: { value: 'pw' } });
    const buttons = screen.getAllByRole('button', { name: /delete account/i });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(onDelete).toHaveBeenCalledWith('pw');
  });
});

describe('DeleteAccountView on Settings → Account', () => {
  // The thing nobody came to the page for: last on it, and a line of text
  // rather than a row with a red button under a heading of its own.
  const link = (over: Partial<DeleteAccountViewProps> = {}) => {
    const props: DeleteAccountViewProps = {
      variant: 'link',
      subscriptionSource: null,
      onDelete: vi.fn().mockResolvedValue({ success: true }),
      onDeleted: vi.fn(),
      onManageAppleSubscription: vi.fn(),
      ...over,
    };
    render(<DeleteAccountView {...props} />);
    return props;
  };

  it('is a quiet line of text: no heading, no row, no sentence about what it does', () => {
    link();
    const open = screen.getByTestId('delete-account-link');
    expect(open.tagName).toBe('BUTTON');
    expect(open.textContent).toBe('Delete account');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByText(/permanently delete your account and all its data/i)).toBeNull();
    // Nothing is asked until it is pressed.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is still found by search and old links, as the Delete group was', () => {
    link();
    const group = document.querySelector('[data-settings-group="delete"]') as HTMLElement;
    expect(group.id).toBe('delete');
    expect(group.contains(screen.getByTestId('delete-account-link'))).toBe(true);
  });

  it('opens the same confirmation, which still needs the password', async () => {
    const props = link();
    fireEvent.click(screen.getByTestId('delete-account-link'));
    const dialog = within(screen.getByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: /delete account/i }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText(/enter your password/i), { target: { value: 'hunter2' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(props.onDeleted).toHaveBeenCalled());
    expect(props.onDelete).toHaveBeenCalledWith('hunter2');
  });

  it('carries the same warnings into that confirmation', () => {
    link({ subscriptionSource: 'apple', hasCloudRelayHome: true });
    fireEvent.click(screen.getByTestId('delete-account-link'));
    expect(screen.getByTestId('apple-subscription-warning').textContent).toMatch(/does not cancel/i);
    expect(screen.getByTestId('cloud-relay-note').textContent).toMatch(/Apple Home/);
  });

  it('forgets a half-typed password when the confirmation is cancelled', () => {
    link();
    fireEvent.click(screen.getByTestId('delete-account-link'));
    fireEvent.change(screen.getByLabelText(/enter your password/i), { target: { value: 'half' } });
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('delete-account-link'));
    expect((screen.getByLabelText(/enter your password/i) as HTMLInputElement).value).toBe('');
  });
});
