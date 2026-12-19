// The homepage's own tiles. Each is a program like any other, written with
// the same pieces a visitor or Agent would use, and shown in place of the
// ready-made tile it is based on: in the page's pictures, in the sample home
// and in the editor a visitor opens from either.
import doors from './designs/doors.js?raw'
import lights from './designs/lights.js?raw'
import room from './designs/room.js?raw'
import week from './week.js?raw'
import {readyMadeTile} from '../../src/tile-engine/presets'

const DESIGNS: Record<string, string> = {'doors-and-locks': doors, 'lights-on': lights, 'room-now': room}

/** The program shown for an example: `week` and the three above are the page's own. */
export function exampleProgram(key: string): {source: string; readyMade?: string; basedOn?: string} | null {
 const id = key === 'week' ? 'home-temperature' : key
 const preset = readyMadeTile(id)
 if (!preset) return null
 if (key === 'week') return {source: week, basedOn: id}
 return DESIGNS[id] ? {source: DESIGNS[id], basedOn: id} : {source: preset.source, readyMade: id}
}
