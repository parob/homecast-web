import { describe, it, expect } from 'vitest';
import { stepText, type StepNames } from '../step-text';
import type { FlowNodeData, NodeCategory } from '../constants';

const names: StepNames = {
  accessories: [
    { id: 'door', name: 'Front Door', roomName: 'Hallway' },
    { id: 'lamp', name: 'Hall Lamp', roomName: 'Hallway' },
    { id: 'stat', name: 'Thermostat', roomName: 'Living Room' },
  ],
  serviceGroups: [{ id: 'windows', name: 'Windows' }],
  scenes: [{ id: 'night', name: 'Good Night' }],
  virtuals: [{ id: 'helper-home-mode', name: 'Home Mode' }],
  automations: [{ id: 'other', name: 'Lock up' }],
  ready: true,
};

const step = (category: NodeCategory, nodeType: string, config: Record<string, unknown> = {}): FlowNodeData => ({
  category, nodeType, label: nodeType, icon: 'Zap', config, isConfigured: true, enabled: true,
});

describe('a trigger reads as what happens', () => {
  it('names the accessory, what it does and where it is', () => {
    expect(stepText(step('trigger', 'device_changed', {
      accessoryId: 'door', characteristicType: 'contact_state', filterMode: 'value', to: 1,
    }), names)).toEqual({ kind: 'When', title: 'Front Door opens', detail: 'Hallway', problem: undefined });
  });

  it('adds how long it has to hold', () => {
    expect(stepText(step('trigger', 'device_changed', {
      accessoryId: 'door', characteristicType: 'contact_state', filterMode: 'value', to: 1, forMinutes: 2,
    }), names).title).toBe('Front Door opens for 2 minutes');
  });

  it('reads thresholds', () => {
    expect(stepText(step('trigger', 'device_changed', {
      accessoryId: 'stat', characteristicType: 'current_temperature', filterMode: 'above', above: 25,
    }), names).title).toMatch(/^Thermostat .* goes above 25/);
  });

  it('reads any change when no value is asked for', () => {
    expect(stepText(step('trigger', 'device_changed', {
      accessoryId: 'lamp', characteristicType: 'brightness', filterMode: 'any',
    }), names).title).toBe('Hall Lamp Brightness changes');
  });

  it('names a virtual accessory from its own list', () => {
    expect(stepText(step('trigger', 'device_changed', {
      accessoryId: 'helper-home-mode', characteristicType: 'virtual_mode', filterMode: 'value', to: 'Away',
    }), names).title).toBe('Home Mode is Away');
  });

  it('reads the three kinds of schedule', () => {
    expect(stepText(step('trigger', 'schedule', { scheduleMode: 'time', at: '07:30' })).title).toBe('Every day at 07:30');
    expect(stepText(step('trigger', 'schedule', { scheduleMode: 'interval', minutes: 5 })).title).toBe('Every 5 minutes');
    expect(stepText(step('trigger', 'schedule', { scheduleMode: 'interval', hours: '/2' })).title).toBe('Every 2 hours');
    expect(stepText(step('trigger', 'schedule', { scheduleMode: 'sun', event: 'sunset', offsetMinutes: -30 })).title)
      .toBe('30 minutes before sunset');
  });

  it('invites a choice rather than describing nothing', () => {
    expect(stepText(step('trigger', 'device_changed'))).toEqual({ kind: 'When', title: 'Choose an accessory', empty: true });
    expect(stepText(step('trigger', 'schedule', { scheduleMode: 'time' })).empty).toBe(true);
  });
});

describe('an action reads as what it does', () => {
  it('turns a switch on or off in those words', () => {
    expect(stepText(step('action', 'set_device', { accessoryId: 'lamp', characteristicType: 'on', value: true }), names))
      .toEqual({ kind: 'Set accessory', title: 'Turn on Hall Lamp', detail: 'Hallway', problem: undefined });
    expect(stepText(step('action', 'set_device', { accessoryId: 'lamp', characteristicType: 'power_state', value: 0 }), names).title)
      .toBe('Turn off Hall Lamp');
  });

  it('says what a value is being set to', () => {
    expect(stepText(step('action', 'set_device', { accessoryId: 'lamp', characteristicType: 'brightness', value: 80 }), names).title)
      .toBe('Set Hall Lamp Brightness to 80%');
  });

  it('says a value still has to be chosen', () => {
    expect(stepText(step('action', 'set_device', { accessoryId: 'lamp', characteristicType: 'brightness' }), names))
      .toMatchObject({ title: 'Set Hall Lamp', detail: 'Choose what to set it to' });
  });

  it('reads the rest', () => {
    expect(stepText(step('action', 'run_scene', { sceneId: 'night' }), names).title).toBe('Run Good Night');
    expect(stepText(step('action', 'delay', { minutes: 5 })).title).toBe('Wait 5 minutes');
    expect(stepText(step('action', 'notify', { title: 'Front door opened', message: 'The front door has opened.' })))
      .toEqual({ kind: 'Notify', title: 'Send a notification', detail: 'Front door opened: The front door has opened.' });
    expect(stepText(step('action', 'notify', { message: 'Hello' })))
      .toEqual({ kind: 'Notify', title: 'Send a notification', detail: 'Hello' });
    expect(stepText(step('action', 'agent', { prompt: 'Check the cameras' }))).toEqual({ kind: 'Agent', title: 'Ask the Agent', detail: 'Check the cameras' });
    expect(stepText(step('action', 'virtual', { accessoryId: 'helper-home-mode', operation: 'set', value: 'Home' }), names).title)
      .toBe('Set Home Mode to Home');
    expect(stepText(step('action', 'virtual', { accessoryId: 'helper-home-mode', operation: 'turn_on' }), names).title)
      .toBe('Turn on Home Mode');
  });
});

describe('a step whose accessory has gone', () => {
  const gone = { accessoryId: '84541D39-03A7-5F29-B324-308D33B3BCC5', characteristicType: 'contact_state', filterMode: 'value', to: 1 };

  it('says so, and never shows the id', () => {
    const text = stepText(step('trigger', 'device_changed', gone), names);
    expect(text.problem).toBe('This accessory is no longer in the home');
    expect(text.title).toBe('An accessory opens');
    expect(JSON.stringify(text)).not.toMatch(/84541D39/);
  });

  it('waits for the home to load before calling it gone', () => {
    const text = stepText(step('trigger', 'device_changed', gone), { ready: false });
    expect(text.problem).toBeUndefined();
    expect(JSON.stringify(text)).not.toMatch(/84541D39/);
  });

  it('uses the name captured when it was picked, until the home loads', () => {
    const text = stepText(step('action', 'set_device', { accessoryId: 'x', accessoryName: 'Porch Light', characteristicType: 'on', value: true }), { ready: false });
    expect(text.title).toBe('Turn on Porch Light');
  });

  it('says the same of a scene and a group', () => {
    expect(stepText(step('action', 'run_scene', { sceneId: 'deleted' }), names).problem).toBe('This scene is no longer in the home');
    expect(stepText(step('action', 'set_device', { serviceGroupId: 'deleted', characteristicType: 'on', value: true }), names).problem)
      .toBe('This group is no longer in the home');
  });
});

describe('logic reads as a decision', () => {
  it('reads a wait as what it waits for, and its limit', () => {
    expect(stepText(step('logic', 'wait', { accessoryId: 'door', characteristicType: 'contact_state', to: 0, filterMode: 'value', timeoutSeconds: 1800 }), names))
      .toMatchObject({ kind: 'Wait until', title: 'Wait until Front Door closes', detail: 'For up to 30 minutes' });
    expect(stepText(step('logic', 'wait', { timeoutSeconds: 30 })))
      .toMatchObject({ title: 'Choose what to wait for', empty: true });
    expect(stepText(step('logic', 'wait', { accessoryId: 'door', characteristicType: 'contact_state' }), names).detail)
      .toBe('With no time limit');
  });

  it('reads repeat, sub-automation and stop', () => {
    expect(stepText(step('logic', 'repeat', { mode: 'count', count: 3 })).title).toBe('Repeat 3 times');
    expect(stepText(step('logic', 'sub_workflow', { automationId: 'other' }), names).title).toBe('Run Lock up');
    expect(stepText(step('logic', 'stop', { reason: 'Nobody home' }))).toEqual({ kind: 'Stop', title: 'Stop here', detail: 'Nobody home' });
  });

  it('invites a condition for an empty If', () => {
    expect(stepText(step('logic', 'if'))).toEqual({ kind: 'If', title: 'Choose a condition', empty: true });
  });
});
