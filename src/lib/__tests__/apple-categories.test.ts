import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { deriveHomeActions } from '@/components/actions/catalog';
import { appleCategoryOf, appleChips, isAppleView } from '../apple-categories';

const make = (serviceType: string, characteristics: Record<string, unknown> = {}, extra: Partial<HomeKitAccessory> = {}) => ({
  id: serviceType, name: serviceType, isReachable: true,
  services: [{ id: 's', name: 's', serviceType, characteristics: Object.entries(characteristics).map(([characteristicType, value]) => ({ id: characteristicType, characteristicType, value })) }],
  ...extra,
}) as unknown as HomeKitAccessory;
const chips = (...list: HomeKitAccessory[]) => Object.fromEntries(appleChips(list, c => c.toFixed(1)).map(c => [c.label, c.value]));

describe('appleCategoryOf', () => {
  it('follows the tile each accessory draws', () => {
    expect(appleCategoryOf(make('lightbulb'))).toBe('lights');
    expect(appleCategoryOf(make('thermostat'))).toBe('climate');
    expect(appleCategoryOf(make('window_covering'))).toBe('climate');
    expect(appleCategoryOf(make('lock'))).toBe('security');
    expect(appleCategoryOf(make('speaker'))).toBe('speakers');
    expect(appleCategoryOf(make('outlet'))).toBeNull();
  });
  it('splits sensors by what they sense', () => {
    expect(appleCategoryOf(make('temperature_sensor', { current_temperature: 20 }))).toBe('climate');
    expect(appleCategoryOf(make('motion_sensor', { motion_detected: false }))).toBe('security');
  });
  it('puts a camera in Security whatever its services say', () => {
    expect(appleCategoryOf(make('lightbulb', {}, { camera: { snapshot: true, stream: false } } as Partial<HomeKitAccessory>))).toBe('security');
  });
});

describe('appleChips', () => {
  it('has a chip only for what the home has', () => {
    expect(chips(make('outlet'))).toEqual({});
    expect(chips(make('lightbulb', { on: false }))).toEqual({ Lights: 'All Off' });
  });
  it('says the temperature range once when it is one temperature', () => {
    expect(chips(make('thermostat', { current_temperature: 4.5 }), make('thermostat', { current_temperature: '20' }))).toEqual({ Climate: '4.5–20.0°' });
    expect(chips(make('thermostat', { current_temperature: 20 }))).toEqual({ Climate: '20.0°' });
  });
  it('counts what is on, reading JSON-encoded values too', () => {
    expect(chips(make('lightbulb', { on: 'true' }), make('lightbulb', { on: true }), make('lightbulb', { on: false }))).toEqual({ Lights: '2 On' });
  });
  it('counts the light on a camera, as the Lights scene does', () => {
    const home = [make('lightbulb', { on: true }), make('lightbulb', { on: true }, { id: 'floodlight', camera: { snapshot: true, stream: true } as HomeKitAccessory['camera'] })];
    expect(appleCategoryOf(home[1])).toBe('security');
    expect(chips(...home).Lights).toBe('2 On');
    for (const c of home.flatMap(a => a.services ?? []).flatMap(x => x.characteristics ?? [])) c.isWritable = true;
    expect(deriveHomeActions(home as never).find(a => a.id === 'lights')?.toggle?.onCount).toBe(2);
  });
  it('does not count an accessory that is not answering', () => {
    expect(chips(make('lightbulb', { on: true }, { isReachable: false }))).toEqual({ Lights: 'All Off' });
  });
  it('lets the alarm speak for Security, then the locks', () => {
    expect(chips(make('security_system', { security_system_current_state: 1 }), make('lock', { lock_current_state: 0 }))).toEqual({ Security: 'Away' });
    expect(chips(make('lock', { lock_current_state: 1 }), make('lock', { lock_current_state: 0 }))).toEqual({ Security: '1 Unlocked' });
    expect(chips(make('lock', { lock_current_state: 1 }))).toEqual({ Security: 'Locked' });
  });
  it('says what is playing', () => {
    expect(chips(make('speaker', { current_media_state: 0 }))).toEqual({ 'Speakers & TVs': '1 Playing' });
    expect(chips(make('speaker', { current_media_state: 1 }))).toEqual({ 'Speakers & TVs': 'None Playing' });
  });
});

it('knows its own pages from anything else in the address', () => {
  expect(isAppleView('climate')).toBe(true);
  expect(isAppleView('cameras')).toBe(true);
  expect(isAppleView('toString')).toBe(false);
  expect(isAppleView(null)).toBe(false);
});
