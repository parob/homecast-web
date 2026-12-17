/**
 * The ready-made tiles. Each is a program like any other, kept as a file of
 * its own and read as text, with a name and a line for the gallery.
 */
import batteries from './batteries.js?raw';
import clock from './clock.js?raw';
import doorsAndLocks from './doors-and-locks.js?raw';
import homeTemperature from './home-temperature.js?raw';
import lightsOn from './lights-on.js?raw';
import note from './note.js?raw';
import readingWithItsDay from './reading-with-its-day.js?raw';
import roomNow from './room-now.js?raw';
import roomTemperatures from './room-temperatures.js?raw';
import roomsCompared from './rooms-compared.js?raw';
import warmestRooms from './warmest-rooms.js?raw';
import whatNeedsMe from './what-needs-me.js?raw';

export interface ReadyMadeTile {
  id: string;
  name: string;
  about: string;
  source: string;
}

export const READY_MADE_TILES: readonly ReadyMadeTile[] = [
  { id: 'what-needs-me', name: 'What needs me', about: 'The most pressing thing in the home', source: whatNeedsMe },
  { id: 'room-now', name: 'Room now', about: 'One room at a glance', source: roomNow },
  { id: 'warmest-rooms', name: 'Warmest rooms', about: 'Which rooms are warmest', source: warmestRooms },
  { id: 'doors-and-locks', name: 'Doors and locks', about: 'What is open or unlocked', source: doorsAndLocks },
  { id: 'lights-on', name: 'Lights', about: 'How many lights are on', source: lightsOn },
  { id: 'room-temperatures', name: 'Rooms', about: 'Every room, by how warm it is', source: roomTemperatures },
  { id: 'batteries', name: 'Batteries', about: 'Every battery, lowest first', source: batteries },
  { id: 'home-temperature', name: 'Home temperature', about: 'The average across rooms over a day', source: homeTemperature },
  { id: 'rooms-compared', name: 'Rooms compared', about: 'Three rooms over a week', source: roomsCompared },
  { id: 'reading-with-its-day', name: 'Reading with its day', about: 'One reading and its last day', source: readingWithItsDay },
  { id: 'clock', name: 'Clock', about: 'The time and the date', source: clock },
  { id: 'note', name: 'A note', about: 'A few words for the home', source: note },
];

export function readyMadeTile(id: string): ReadyMadeTile | undefined {
  return READY_MADE_TILES.find((tile) => tile.id === id);
}
