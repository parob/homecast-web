// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  SettingsCard, SettingsGroup, SettingsIconTile, SettingsLayoutProvider, SettingsNavRow, SettingsRow,
} from '../kit';

afterEach(cleanup);

const on = (phone: boolean, children: React.ReactNode) =>
  render(<SettingsLayoutProvider value={{ phone, navigate: () => {} }}>{children}</SettingsLayoutProvider>);

describe('the kit on a phone', () => {
  it('draws a card with no outline, where a desktop has one', () => {
    on(true, <SettingsCard><div data-testid="in" /></SettingsCard>);
    const phoneCard = screen.getByTestId('in').parentElement!;
    expect(phoneCard.className.split(/\s+/)).not.toContain('border');
    cleanup();
    on(false, <SettingsCard><div data-testid="in" /></SettingsCard>);
    expect(screen.getByTestId('in').parentElement!.className.split(/\s+/)).toContain('border');
  });

  it('writes a group heading in small capitals, in line with the rows', () => {
    on(true, <SettingsGroup title="Homes"><div /></SettingsGroup>);
    const heading = screen.getByRole('heading', { name: 'Homes' });
    expect(heading.className).toContain('uppercase');
    expect(heading.parentElement!.className).toContain('px-4');
    cleanup();
    on(false, <SettingsGroup title="Homes"><div /></SettingsGroup>);
    expect(screen.getByRole('heading', { name: 'Homes' }).className).not.toContain('uppercase');
  });

  it("starts a row's line at its words, except on an indented row, and never on a desktop", () => {
    const words = (id: string) => screen.getByTestId(id).querySelector('.min-w-0.flex-1')!.className;
    on(true, <><SettingsRow testId="plain" title="Text size" /><SettingsRow testId="under" indent title="Request Log" /></>);
    expect(words('plain')).toContain('before:bg-card');
    expect(screen.getByTestId('plain').className).toContain('overflow-x-clip');
    expect(words('under')).not.toContain('before:bg-card');
    cleanup();
    on(false, <SettingsRow testId="plain" title="Text size" />);
    expect(words('plain')).not.toContain('before:bg-card');
  });
});

describe('SettingsIconTile', () => {
  it('fills with its tone, behind a glyph that is not read out', () => {
    render(<SettingsIconTile tone="red"><svg data-testid="glyph" /></SettingsIconTile>);
    const tile = screen.getByTestId('glyph').parentElement!;
    expect(tile.getAttribute('data-tone')).toBe('red');
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.style.backgroundImage).toContain('linear-gradient');
  });
});

describe('SettingsNavRow', () => {
  it('is its tile, its name, how things stand, and an arrow', () => {
    const onClick = vi.fn();
    render(<SettingsNavRow testId="row" valueTestId="value" tone="green" icon={<svg />} label="Plan" value="Standard" onClick={onClick} />);
    const row = screen.getByTestId('row');
    expect(row.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('green');
    expect(screen.getByTestId('value').textContent).toBe('Standard');
    expect(row.querySelectorAll('svg')).toHaveLength(2);
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('as an action has its own mark, the accent colour and no arrow', () => {
    render(<SettingsNavRow testId="row" action leading={<span data-testid="mark" />} label="Add a home" onClick={() => {}} />);
    const row = screen.getByTestId('row');
    expect(row.querySelector('[data-tone]')).toBeNull();
    expect(screen.getByText('Add a home').className).toContain('text-primary');
    expect(row.querySelector('svg')).toBeNull();
  });
});
