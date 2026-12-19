import {demoCameraFrame} from '@/demo/cameras'
import {exampleProgram} from './designs'
import {defaultVirtualAccessory} from '@/automation/virtual-accessories/catalogue'
import {HOME_ID} from '@/demo/fixtures'
import {demoAddHcAutomation,demoGraphQL,demoSaveTile,demoTile,demoDeleteTile,DEMO_TILES_CHANGED,demoSandbox} from '@/demo/backend'
import {setDemoAgentPace} from '@/demo/agent'
import {NEW_TILE_APPEARANCE,readyMadeTile} from '@/tile-engine'

const {view,theme,program}=window.__EXAMPLE__
const requests={
 bed:['bedtime'], checked:['unlocked'], sunset:['sunset'], night:['nightly'], created:['automation','nightly'],
 chart:['warm-today'], made:['warm','warm-today','tile-graph'],desktop:['warm','warm-today','tile-graph']
}
const helper={
 setup:{ ...defaultVirtualAccessory('input_boolean','',HOME_ID,'Guest Mode'),appleHome:true },
 modeSetup:{ ...defaultVirtualAccessory('input_select','',HOME_ID,'Home Mode'),appleHome:true },
 targetSetup:{ ...defaultVirtualAccessory('input_number','',HOME_ID,'Comfort target'),min:19,max:21,initialValue:20,unit:'°C',control:'slider',appleHome:true }
}
const checks={
 outline:['Bedtime check',{type:'time',at:'23:00'},'Bedtime check','The bedside lamp is still on.'],
 heat:['Room temperature',{type:'numeric_state',accessoryId:'acc-lr-thermo',characteristicType:'current_temperature',above:24},'Living room','The living room is warmer than 24°C.'],
 motion:['Front door motion',{type:'state',accessoryId:'acc-fd-motion',characteristicType:'motion_detected',to:true},'Front door','Motion detected at the front door.']
}
const trigger=({message:'outline',heatMessage:'heat',motionMessage:'motion'})[view]??view
function automation(){
 const [name,when,title,message]=checks[trigger]
 return {
  id:'preview-notification',name,homeId:HOME_ID,enabled:true,mode:'single',
  triggers:[{...when,id:'trigger-1'}],
  conditions:{operator:'and',conditions:trigger==='outline'?[{type:'state',id:'condition-1',accessoryId:'acc-br-light',characteristicType:'power_state',value:true}]:[]},
  actions:[{type:'notify',id:'notify-1',title,message}],
  metadata:{createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),triggerCount:0}
 }
}
// Switching prompts reuses the mounted sandbox. Restore the few readings
// changed by the bedtime and sunset examples without touching the main demo.
const threadReadings=[
 ['acc-lr-ceiling','power_state'],['acc-lr-lamp','power_state'],
 ['acc-br-blinds','target_position'],['acc-br-blinds','current_position']
].map(([id,key])=>({id,key,value:demoSandbox.get(id,key)}))
export function selectConversation(next:string){
 if(!['bed','checked','sunset','night'].includes(next))return false
 const state=window.__EXAMPLE__
 if(state.saved)demoGraphQL('DeleteAutomation',{homeId:HOME_ID,automationId:state.saved.id})
 for(const {id,key,value} of threadReadings)if(value!=null)demoSandbox.set(id,key,fromReading(value))
 Object.assign(state,{view:next,requests:requests[next],speaking:false,spoken:false,saved:null})
 return true
}
export function prepare(){
 const state=window.__EXAMPLE__
 // Seed with the same current programs and defaults offered by New Tile.
 for(const [id,key,roomId] of [
  ['tile-home','lights-on'],['tile-temperature','room-now','room-living-room'],
  ['demo-tile-temperature','home-temperature'],['tile-doors','doors-and-locks','room-front-door']
 ]){
  const tile=readyMadeTile(key)!
  demoSaveTile({id,homeId:HOME_ID,roomId,name:tile.name,nameIsAutomatic:true,
   // The graph is the page's opening example, in the style it opens on.
   kind:'program',appleHome:true,appearance:key==='home-temperature'?{theme:'daybreak'}:NEW_TILE_APPEARANCE,
   ...(roomId&&key==='room-now'?{settings:{room:roomId}}:{}),
   program:exampleProgram(key)})
 }
 state.helper=helper[view]
 state.requests=requests[view]||[]
 state.agent=!!requests[view]&&view!=='desktop'
 if(view==='routines'||state.thread){
  state.saveSunset=()=>demoGraphQL('CreateAutomation',{
    homeId:HOME_ID,name:'Close Blinds at Sunset',
    trigger:JSON.stringify({type:'event',events:[{type:'significantTime',significantEvent:'sunset'}]}),
    // The HomeKit automation editor uses openness. The demo dashboard shows coverage.
    actions:JSON.stringify([{accessoryId:'acc-br-blinds',accessoryName:'Bedroom Blinds',characteristicType:'target_position',targetValue:'0'}])
  })?.createAutomation
  if(view==='routines')state.schedule=state.saveSunset()
 }
 if(checks[trigger]){
  state.routine=automation()
  state.message=trigger!==view
  demoAddHcAutomation(state.routine)
 }
 if(view==='advanced'){
  // Use the same bedroom blinds as the HomeKit schedule. The dashboard
  // reports coverage for these blinds, so 100 means fully closed.
  state.routine={
   id:'preview-sunset',name:'Sunset with Guest Mode',homeId:HOME_ID,enabled:true,mode:'single',
   triggers:[{id:'sunset',type:'sun',event:'sunset'}],
   conditions:{operator:'and',conditions:[
    {id:'guest-check',type:'state',accessoryId:'guest-demo',characteristicType:'power_state',value:false}
   ]},
   actions:[
    {id:'pause',type:'delay',duration:{minutes:10}},
    {id:'close-blinds',type:'set_characteristic',accessoryId:'acc-br-blinds',characteristicType:'target_position',value:100},
    {id:'sunset-alert',type:'notify',title:'Bedroom',message:'The bedroom blinds are closed.'}
   ],
   metadata:{createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),triggerCount:0}
  }
  demoAddHcAutomation(state.routine)
 }
 if(state.shared||state.thread||state.widgets||['desktop','mobile','hero','inline'].includes(view)){
  const controls=[{...helper.setup,id:'guest-demo'},
   {...helper.modeSetup,id:'mode-demo'},
   {...helper.targetSetup,id:'target-demo'}]
  for(const item of controls)demoGraphQL('SaveVirtualAccessory',{homeId:HOME_ID,accessoryId:item.id,data:JSON.stringify(item)})
 }
 if(view==='done'||view==='webDone'){
  demoSandbox.set('acc-lr-ceiling','power_state',false)
  demoSandbox.set('acc-lr-lamp','power_state',false)
 }
 if(view==='tile'){
  const id=program==='week'?'home-temperature':program
  const preset=readyMadeTile(id)!
  state.tile={id:'preview-tile',name:preset.name,homeId:HOME_ID,kind:'program',appleHome:true,
    appearance:theme?{theme}:NEW_TILE_APPEARANCE,program:exampleProgram(program)}
  demoSaveTile(state.tile)
 }
 if(state.shared){
  // The guided Agent reads and writes this same demo home from its first request.
  for(const {id,key,value} of state.readings){
   if(demoSandbox.get(id,key)!=null&&demoSandbox.get(id,key)!==value)demoSandbox.set(id,key,fromReading(value))
  }
  if(state.needs)agentTile('needs')
  if(state.week)agentTile('week')
  connectDashboards()
 }
 // Only fast-forward preloaded conversations. Play a single request with
 // the demo Agent's usual activity, text and confirmation events.
 state.playReply=state.agent&&state.requests.length===1
 setDemoAgentPace(state.playReply?0.85:0)
}
// scrollIntoView also scrolls the outer landing page to the iframe, even
// when this dashboard is preloading below an active feature.
function centerLamp(el:Element){
 const rect=el.getBoundingClientRect()
 window.scrollTo({top:scrollY+rect.top+(rect.height-innerHeight)/2,behavior:'instant'})
}
export async function enter(){
 // Wait for the demo home, then for the requested editor to be mounted.
 const state=window.__EXAMPLE__
 const waitFor=async (test:()=>unknown)=>{
  for(let i=0;i<140;i++){if(test())return;await new Promise(r=>setTimeout(r,50))}
  throw Error('Example unavailable: '+state.view)
 }
 await waitFor(()=>state.entered)
 if(view==='api')await waitFor(()=>document.querySelector('[data-testid="api-endpoint"]'))
 if(state.routine||state.schedule&&!state.list||helper[view]||['gallery','tile','history','scene','webScene'].includes(view))await waitFor(()=>document.querySelector('[role="dialog"]'))
 if(state.playReply){
  await waitFor(()=>document.querySelector('[aria-live="polite"].overflow-y-auto .self-end')||state.spoken)
  parent.postMessage('hc:answering','*')
 }
 if(state.requests.length&&(state.agent||innerWidth>=1000))await waitFor(()=>state.spoken)
 setDemoAgentPace(0.85)
 if(state.thread)return
 if(view==='created'){
  await waitFor(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Create'))
  Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Create')!.click()
 }
 await new Promise(r=>setTimeout(r,180))
 // Open at the selected request instead of the follow-up suggestions.
 if(state.agent){
  const list=document.querySelector<HTMLElement>('.overflow-y-auto[aria-live="polite"]')
  if(list)list.scrollTop=0
 }
 // Start the cross-device example where its effect is visible.
 if(['web','webDone','phone','done'].includes(view)){
  const lamp=()=>Array.from(document.querySelectorAll('h3')).find(el=>el.childElementCount===0&&el.textContent==='Ceiling Light')
  await waitFor(lamp)
  centerLamp(lamp()!)
 }
 if(view==='hero'||view==='inline')connectDashboards()
}

// Only identified demo presets cross frame boundaries. A frame never runs
// a tile program received from the page or another dashboard.
const graphId='demo-tile-temperature', needsId='demo-tile-needs'
const fromReading=(v:string)=>v==='true'||v==='false'?v==='true':
 v.trim()!==''&&Number.isFinite(Number(v))?Number(v):v
function agentTile(change:string){
 if(change==='removeNeeds'){demoDeleteTile(needsId);return}
 const needs=change==='needs'
 const key=needs?'what-needs-me':'home-temperature'
 const id=needs?needsId:graphId
 const preset=readyMadeTile(key)!
 const prior=demoTile(id)
 const source=preset.source.replace("span: '24 h'","span: '7 days'").replace("right: '24 hours'","right: '7 days'")
 demoSaveTile({id,homeId:HOME_ID,kind:'program',appleHome:true,name:preset.name,
  nameIsAutomatic:true,appearance:prior?.appearance??NEW_TILE_APPEARANCE,
  program:change==='week'?{source,basedOn:key}:{source:preset.source,readyMade:key}})
}

export function connectDashboards(){
 const sources=()=>demoSandbox.accessories().filter(a=>a.homeId===HOME_ID)
 const keys=['motion_detected','heating_cooling_target','virtual_number','virtual_mode','current_temperature','current_position','lock_current_state','mute','power_state','brightness','color_temperature','hue','saturation','target_temperature','target_position','lock_target_state','active','volume']
 const entries=({id,name,roomName})=>keys
  .filter(key=>demoSandbox.get(id,key)!=null)
  .map(key=>({id,key,name,roomName,last:demoSandbox.get(id,key)}))
 const tracked=sources().flatMap(entries)
 // The demo stores values as strings, but a relay update carries the
 // original boolean or number to the widget.
 if(window.__EXAMPLE__.shared){
  let needs=!!demoTile(needsId), week=!!demoTile(graphId)?.program?.basedOn
  window.addEventListener(DEMO_TILES_CHANGED,()=>{
   const shown=!!demoTile(needsId), changed=!!demoTile(graphId)?.program?.basedOn
   if(shown!==needs)parent.postMessage({event:'sample:agentTile',change:shown?'needs':'removeNeeds'},'*')
   if(changed!==week)parent.postMessage({event:'sample:agentTile',change:changed?'week':'day'},'*')
   needs=shown;week=changed
  })
 }
 const publish=()=>{
  // Existing devices have stable ids. The live editor can publish a new helper.
  for(const device of sources()){
   if(tracked.some(row=>row.id===device.id))continue
   const added=entries(device)
   if(added.length){
    tracked.push(...added)
    parent.postMessage({event:'sample:added',readings:added.map(({last,...item})=>({...item,value:String(last)}))},'*')
   }
  }
  const updates=[]
  for(const item of tracked){
   const value=demoSandbox.get(item.id,item.key)
   if(value==null||String(item.last)===String(value))continue
   item.last=value
   updates.push({id:item.id,key:item.key,value:String(value)})
  }
  if(updates.length)parent.postMessage({event:'sample:changes',updates},'*')
 }
 const focusLights=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
  for(const el of document.querySelectorAll('h3')){
   if(el.textContent!=='Ceiling Light'&&el.textContent!=='Floor Lamp')continue
   const box=el.parentElement?.parentElement?.parentElement
   if(box&&!matchMedia('(prefers-reduced-motion: reduce)').matches)box.animate([
    {filter:'brightness(1)'},{filter:'brightness(1.28)'},{filter:'brightness(1)'}
   ],{duration:900})
  }
 }))
 // Leave the app in charge of notifications, scene execution and updates.
 let applying=false
 demoSandbox.subscribe(()=>{if(!applying)queueMicrotask(publish)})
 // HomeKit scene writes do not fire the device observer.
 setInterval(publish,700)
 window.addEventListener('message',e=>{
  if(e.source!==window.parent)return
  if(e.data?.event==='sample:agentTile'&&['needs','removeNeeds','day','week'].includes(e.data.change)){
   agentTile(e.data.change)
  }else if(e.data==='sample:camera'){
   const frame=demoCameraFrame('acc-fd-camera')
   if(frame)parent.postMessage({event:'sample:camera',image:'data:image/jpeg;base64,'+frame.jpeg},'*')
  }else if(e.data?.event==='sample:sync'&&Array.isArray(e.data.updates)){
   applying=true
   try{
    for(const {id,key,value} of e.data.updates){
     if(!tracked.some(row=>row.id===id)){
      const device=sources().find(row=>row.id===id)
      if(device)tracked.push(...entries(device))
     }
     const item=tracked.find(row=>row.id===id&&row.key===key)
     if(!item||typeof value!=='string'||item.last===value)continue
     item.last=value
     demoSandbox.set(id,key,fromReading(value))
    }
   }finally{applying=false}
  }else if(e.data?.event==='sample:bulb'&&typeof e.data.on==='boolean'){
   for(const id of ['acc-lr-ceiling','acc-lr-lamp'])demoSandbox.set(id,'power_state',e.data.on)
   publish()

  }else if(e.data==='sample:lights'){
   focusLights()
  }else if(e.data==='sample:night'||e.data==='sample:morning'){
   demoGraphQL('ExecuteScene',{sceneId:e.data==='sample:night'?'scene-night':'scene-morning',homeId:HOME_ID})
   for(const item of tracked){
    const next=demoSandbox.get(item.id,item.key)
    if(next!=null&&String(next)!==String(item.last))demoSandbox.set(item.id,item.key,fromReading(String(next)))
   }
   publish()
  }else if(e.data==='sample:reset'){
   for(const id of ['acc-lr-ceiling','acc-lr-lamp'])demoSandbox.set(id,'power_state',true)
   publish()
  }
 })
 if(window.__EXAMPLE__.shared)return
 const homes=demoGraphQL('GetHomes')?.homes.map(({id,name})=>({id,name}))
 parent.postMessage({event:'sample:start',homes,readings:tracked.map(({last,...item})=>({...item,value:String(last)}))},'*')
}
