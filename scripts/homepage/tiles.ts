import week from "./week.js?raw"
import { exampleProgram } from './designs'
import assert from 'node:assert/strict'
import { createCoreEngine } from '../../src/tile-engine/core'
import { readyMadeTile } from '../../src/tile-engine/presets'
import { NEW_TILE_APPEARANCE, TILE_THEMES } from '../../src/tile-engine/appearance'
import { AT, BUSY_HOME, TEST_ASSETS, input, stretch } from '../../src/tile-engine/__tests__/assets'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
export async function render(directory:string){
 const engine=createCoreEngine(TEST_ASSETS)
 // This page lists a fixed set of swatches. Catch a default change before
 // shipping an editor and example thumbnails that use different styles.
 assert.deepEqual(NEW_TILE_APPEARANCE.theme,'ember')
 const save=(name:string,bytes:string|Uint8Array)=>writeFileSync(join(directory,'new-'+name+'.jpg'),bytes)
 const themes=[NEW_TILE_APPEARANCE.theme,'daybreak','blue','garden','iris','lagoon','classic'] as const
 assert.deepEqual(Object.keys(TILE_THEMES),themes)
 const values=[20.1,20.4,20.9,21.2,21.35,21.9,22.4,22.1,21.8,21.3,21.4,21,20.4,19.7,19.2,19,18.6,18.55,18.2,18.45,18.6,18.8,19.6,20.2,20.8]
 for(const id of ['doors-and-locks','room-now','lights-on']){
  const data=id==='lights-on'?input({home:BUSY_HOME}):input()
  // Use the calm state to demonstrate the chosen style. An open door
  // intentionally switches to the engine's notice palette.
  if(id==='doors-and-locks'){
   const door=data.home.accessories.find(a=>a.name==='Back Door')!
   door.readings.open=false
  }
  // A room's day, for the tile that draws one behind its figures.
  // Lamps lit and unlit, where a home with every light on would draw one row.
  if(id==='lights-on')data.home.accessories.filter(a=>a.kind==='light').slice(5).forEach(a=>{a.readings.on=false})
  if(id==='room-now')data.history={day:stretch(24,{points:values.map((v,i)=>({t:AT.ms+(i-24)*3600000,v:v+1.6}))})}
  for (const theme of themes) {
   const r=await engine.draw({...exampleProgram(id)!,appearance:{theme}},data,{width:1280,height:720,view:'glance'},'jpeg')
   assert.deepEqual(r.problems,[])
   save(theme+'-'+id,r.picture!.data)
  }
 }
 for (const hours of [24,168]){
  const points=values.map((v,i)=>({t:AT.ms+(i-24)*3600000,v}))
  if(hours===168){
   const variation=[-.23,.38,-.4,.25,-.18,.62];
   const earlier=Array.from({length:144},(_,i)=>({t:AT.ms+(i-168)*3600000,v:values[i%24]+variation[Math.floor(i/24)]+.22*Math.sin(i*.39)}))
   points.unshift(...earlier)
  }
  const day=stretch(hours,{points})
  // Match the one temperature source in the interactive demo. The engine
  // test's default home has four rooms reporting temperatures.
  const room={id:'room-living-room',name:'Living Room'}
  const data=input({history:{day},home:{name:'Demo Home',rooms:[room],accessories:[
   {id:'acc-lr-thermo',name:'Thermostat',kind:'thermostat',roomId:room.id,room:room.name,
    reachable:true,readings:{temperature:values[values.length-1]}}
  ]}})
  const preset=readyMadeTile('home-temperature')!
  // The preset as the build hands it over, naming the room: changed here, it
  // would no longer be the ready-made tile and would lose its themed graph.
  const source=hours===24?preset.source:week
  for(const theme of themes){
   const r=await engine.draw({source,...(hours===24?{readyMade:preset.id}:{}),appearance:{theme}},data,{width:1280,height:720,view:'glance'},'jpeg')
   assert.deepEqual(r.problems,[])
   assert.ok(r.html.includes(room.name))
   save(theme+'-'+hours,r.picture!.data)
  }
 }
 engine.close()
}
