/**
 * A phone reaching its own home answers the server, for itself.
 *
 * The rules that keep that narrow: the few actions a conversation about a
 * home needs, for a home this device is serving from its own HomeKit right
 * now, and nothing said to the server unless there is something to say.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCAL_SERVING_ACTIONS, answersServer, describeLocalServing, mayAnswerServer, servedHomes, setLocalServingSource,
} from '../local-serving';

const SERVED = new Set(['LIVE-A']);

afterEach(() => setLocalServingSource(null));

describe('what this device answers the server for', () => {
  it('is reading a home, changing it and running a scene, and nothing else', () => {
    expect([...LOCAL_SERVING_ACTIONS].sort()).toEqual(
      ['accessories.list', 'rooms.list', 'scene.execute', 'scenes.list', 'serviceGroups.list', 'state.set']);
    for (const action of ['automations.list', 'automation.create', 'homes.list', 'characteristic.set', 'camera.snapshot', 'app.reload']) {
      expect(mayAnswerServer(action, { homeId: 'LIVE-A' }, SERVED)).toBe(false);
    }
  });

  it('is only a home it is serving itself, whatever case the id is written in', () => {
    expect(mayAnswerServer('accessories.list', { homeId: 'live-a' }, SERVED)).toBe(true);
    expect(mayAnswerServer('accessories.list', { homeId: 'LIVE-B' }, SERVED)).toBe(false);
  });

  it('is never a request that names no home', () => {
    expect(mayAnswerServer('accessories.list', {}, SERVED)).toBe(false);
    expect(mayAnswerServer('accessories.list', undefined, SERVED)).toBe(false);
    expect(mayAnswerServer('state.set', { homeId: 7 }, SERVED)).toBe(false);
  });
});

describe('what the app tells the server about this device', () => {
  const home = { id: 'LIVE-A', name: 'My Home' };

  it('is nothing when it serves no home: every browser, and every home with a relay', () => {
    expect(describeLocalServing('sess_1', [])).toBeUndefined();
  });

  it('is nothing when there is no connection to name', () => {
    expect(describeLocalServing(undefined, [home])).toBeUndefined();
  });

  it('names the connection and the homes, with the stable id only where it is known', () => {
    expect(describeLocalServing('sess_1', [home, { id: 'LIVE-B', name: 'Beach House', stableId: 'HC-B' }])).toEqual({
      connection: 'sess_1',
      homes: [{ id: 'LIVE-A', name: 'My Home' }, { id: 'LIVE-B', name: 'Beach House', stableId: 'HC-B' }],
    });
  });
});

describe('who says which homes are served', () => {
  it('is nobody until the Local Mode controller registers, so nothing is answered', () => {
    expect(servedHomes()).toEqual([]);
    expect(answersServer('accessories.list', { homeId: 'LIVE-A' })).toBe(false);
  });

  it('is asked each time, because it is true only while it is true', () => {
    let served = [{ id: 'live-a', name: 'My Home' }];
    setLocalServingSource(() => served);
    expect(answersServer('accessories.list', { homeId: 'LIVE-A' })).toBe(true);
    served = [];
    expect(answersServer('accessories.list', { homeId: 'LIVE-A' })).toBe(false);
  });

  it('answers nothing if asking fails', () => {
    setLocalServingSource(() => { throw new Error('bridge gone'); });
    expect(answersServer('accessories.list', { homeId: 'LIVE-A' })).toBe(false);
  });
});
