// Run from the isolated web worktree. These entry points only set the initial
// selection of the actual app. Its controls, renderer and state stay intact.
import {build} from 'vite'
import react from '@vitejs/plugin-react-swc'
import {resolve} from 'node:path'
import {readFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {gzipSync} from 'node:zlib'

// Only full builds include Agent. Never bundle the private client into a
// Community release. No compiled client is kept in the source tree.
if(!existsSync('src/cloud/index.ts'))process.exit(0)
const out=mkdtempSync(resolve(tmpdir(),'homepage-'))
const destination=resolve('dist/interactive')
mkdirSync(destination,{recursive:true})
const roomTitle="(home.room(groups.keys().next().value)?.name || 'Home temperature')"

const hooks={
 'components/shared/ShareDialog.tsx':[
  ["const shareUrl = sharingInfo?.shareUrl || '';", `
    const link=new URL(window.__EXAMPLE__.shareBase || 'https://homecast.cloud/')
    link.searchParams.set('app','cast')
    if(['room','accessory'].includes(entityType)&&/^(room|acc)-[a-z0-9-]+$/.test(entityId))
      link.searchParams.set(entityType,entityId)
    link.hash='demo'
    const shareUrl=sharingInfo?.shareUrl?link.href:''
  `],
  ["window.open(shareUrl, '_blank');", "parent.postMessage({event:'hc:openDemo',link:shareUrl},'*');"],
  ['<Input value={shareUrl}', '<Input title="Demo link only. Opens the sample home." value={shareUrl}'],
  ['{shareUrl && (', '{shareUrl && <p className="text-xs text-muted-foreground">Demo links open the sample home. No access is granted.</p>}{shareUrl && (']
 ],
 'pages/Dashboard.tsx':[
  ['setAgentOpen(agentDocked);',"setAgentOpen((agentDocked && window.__EXAMPLE__.view==='desktop') || !!window.__EXAMPLE__.agent);"],
  ['const homeTilesHandle = useRef<HomeTilesHandle | null>(null);', `
  const homeTilesHandle = useRef<HomeTilesHandle | null>(null);
  // Report only the active surface. Never serialize app content for the guide.
  useEffect(()=>{
    window.__EXAMPLE__.screenChanged?.(
      historyTarget?'historyDetail':analyticsOpen?'history':helperEditorOpen?'helperEditor':
      settingsOpen?'settings':agentOpen?'agent':automationsView?'automations':
      selectedRoomId==='room-living-room'?'livingRoom':''
    )
  },[historyTarget,analyticsOpen,helperEditorOpen,settingsOpen,agentOpen,automationsView,selectedRoomId])
  useEffect(()=>{
   if(!isDemo||!['inline','hero'].includes(window.__EXAMPLE__.view))return
   function receive(e){
    if(e.source!==parent)return
    if(e.data==='sample:lights'||e.data==='sample:top'||e.data?.event==='sample:show'){
     // Select the same dashboard item a click would expand. Never click a
     // power switch or execute a scene as a side effect of switching tabs.
     const id=e.data.id||null
     const room=e.data==='sample:lights'?'room-living-room':e.data.room||null
     setSidebarOpen(false)
     setSearchOpen(false)
     setSettingsOpen(false)
     setAnalyticsOpen(false)
     setHistoryTarget(null)
     setAgentOpen(false)
     setHelperEditorOpen(false)
     setHomeView(null)
     setSelectedCollection(null)
     setSelectedCollectionId(null)
     setSelectedEnrollmentId(null)
     handleSelectRoom(room)
     if(id==='acc-fd-motion')setHideInfoDevices(false)
     clearTimeout(collapseTimeoutRef.current)
     setExpandedWidgetId(id)
     window.scrollTo({top:0,behavior:'instant'})
    }
    if(e.data==='sample:leave'){
     setExpandedWidgetId(null)
     setHelperEditorOpen(false)
    }
    if(e.data==='sample:gallery'||e.data?.event==='sample:preset'){
     window.__EXAMPLE__.newPreset=e.data?.event==='sample:preset'?e.data:null
     homeTilesHandle.current?.create()
    }
    if(e.data?.event==='sample:helper'){
     const helper=e.data.id?findVirtualAccessory(e.data.id):undefined
     openHelperEditor({helper})
    }
   }
   addEventListener('message',receive)
   return ()=>removeEventListener('message',receive)
  },[openHelperEditor,findVirtualAccessory,handleSelectRoom])
  useEffect(()=>{
   const state=window.__EXAMPLE__
   if(!isDemo||state.entered||!selectedHomeId||!accessories.length||!appleHome.info.available)return
   if((state.view==='gallery'||state.tile)&&!homeTilesHandle.current)return
   state.entered=true
   if(state.view==='inline')handleSelectRoom('room-living-room')
   // Connected apps contains the endpoint rows. The old api-access link
   // deliberately lands further down this page, at the token list.
   if(state.view==='api')openSettingsTo('integrations')
   if(state.helper)openHelperEditor()
   if(state.routine||state.view==='routines')openAutomations()
   if(state.view==='history')openAnalyticsScoped({level:'category',category:'climate',room:'Living Room',homeId:selectedHomeId})
   if(state.view==='gallery'||state.tile)homeTilesHandle.current?.create()
  })
  `]
 ],
 'components/widgets/WidgetCard.tsx':[
  ...['                ','            '].map(indent=>[
    '\n'+indent+'onClick={handleCardClick}',
    '\n'+indent+'onClick={handleCardClick} data-sample-id={accessory?.id} data-sample-card={isHomecastTile ? "widgetCard" : isVirtualAccessory ? ({"guest-demo":"switch","mode-demo":"mode","target-demo":"slider"}[accessory?.id] ?? "virtual") : undefined} data-sample-expanded={expanded || undefined}'
  ])
 ],
 'components/virtual-accessories/VirtualAccessoryEditorDialog.tsx':[
  ['setDraft(existing ? { ...existing } : null);',`setDraft(existing ? { ...existing } : window.__EXAMPLE__.helper ?? null);
   window.__EXAMPLE__.helper=undefined;`]
 ],
 'components/apple-home/TileDialog.tsx':[
  ["import {", "import { exampleProgram } from '../../../scripts/homepage/designs';\nimport {"],
  ['setShown(tile ? tile.appleHome === true : appleHomeOffered);', `setShown(tile ? tile.appleHome === true : appleHomeOffered);
    const sample=window.__EXAMPLE__.newPreset
    if(!tile&&sample){
     window.__EXAMPLE__.newPreset=null
     const chosen=exampleProgram(sample.program)
     if(chosen){
      setProgram(chosen)
      setAppearance({theme:sample.theme})
     }
    }`]
 ],
 'components/apple-home/AppleHomeShowProvider.tsx':[
  ['import { useCallback,', 'import { useEffect, useCallback,'],
  ['const notAdded = info.state', `useEffect(()=>{
    if(!window.__EXAMPLE__.mirror)return
    const leave=e=>{if(e.source===parent&&e.data==='sample:leave'){setDeleting(null);setEditor(null)}}
    addEventListener('message',leave)
    return ()=>removeEventListener('message',leave)
   },[])
   const notAdded = info.state`],
  ['import { HomeTilesContextProvider', "import { PublishedTiles } from '../../../scripts/homepage/PublishedTiles';\nimport { HomeTilesContextProvider"],
  ['<HomeTilesContextProvider value={homeTiles}>','<HomeTilesContextProvider value={homeTiles}>{window.__EXAMPLE__.mirror && <PublishedTiles helpers={things.accessories}/> }'],
  ['create: (roomId) => setEditor({ tile: null, roomId })', 'create: (roomId) => {setEditor({tile:window.__EXAMPLE__.tile ?? null, roomId});window.__EXAMPLE__.tile=null}']
 ],
 'components/automations/AutomationsSection.tsx':[
  ['const [newTypeOpen, setNewTypeOpen]',`useEffect(()=>{
   const state=window.__EXAMPLE__
   if(state.schedule&&!state.list&&!state.opened){state.opened=true;setEditingAutomation(state.schedule);setFormOpen(true)}
   if(state.routine&&!state.opened){state.opened=true;setEditingHcAutomation(state.routine);openEditor()}
  },[])
  const [newTypeOpen, setNewTypeOpen]`]
 ],
 'components/automation-editor/AutomationEditorDialog.tsx':[
  ['const [openId, setOpenId] = useState<string | null>(null);',`const [openId, setOpenId] = useState<string | null>(window.__EXAMPLE__.message?'notify-1':null);`]
 ],
 // Match the app's grouped selection in the pinned preview. StepRow is
 // shared by triggers, conditions, actions, run history and nested paths.
 'components/scenes/ScenesSection.tsx':[
  ["{ kind: 'scene'; id: string } | { kind: 'action'; id: HomeActionId } | null\n  >(null);",`{ kind: 'scene'; id: string } | { kind: 'action'; id: HomeActionId } | null
  >(['scene','webScene'].includes(window.__EXAMPLE__.view)?{kind:'scene',id:'scene-night'}:null);`]
 ],
 // Let the isolated conversation reuse the app's own suggestion buttons.
 'cloud/components/agent/AgentPanel.tsx':[
  ['function SayThis(', 'export function SayThis(']
 ],
 'cloud/components/agent/useAgent.ts':[
  ['const resolve = useCallback(async (actionId:',`
  useEffect(()=>{
    const state=window.__EXAMPLE__
    if(!demo||!active||!state.requests.length||state.speaking)return
    state.speaking=true
    ;(async()=>{
      for(const id of state.requests)await ask(id)
      state.spoken=true
    })()
  },[active,demo,ask])
  const resolve = useCallback(async (actionId:`]
 ],
 // Show the public addresses in Settings while the demo transport stays offline.
 'components/settings/ApiAccessSection.tsx':[
  ["import { config, isCommunity } from '@/lib/config';", "import { isCommunity } from '@/lib/config';\nconst config = { apiUrl: 'https://api.homecast.cloud' };"]
 ],
 'lib/config.ts':[
  ['const API_BASE = resolveApiBase();', "const API_BASE = 'https://demo.invalid';"]
 ],
 // The real Agent service saves the new-tile appearance. Do the same
 // for the in-memory Agent, which does not contact that service.
 'demo/agent.ts':[
  ["label: 'Every night at 11, check nothing is left on or open and tell me if it is'", "label: window.__EXAMPLE__.thread ? 'Tell me if anything is left on at 11 pm' : 'Every night at 11, check nothing is left on or open and tell me if it is'"],
  // Add one HomeKit example to the isolated conversation, using the same
  // in-memory automation as the Apple Home and editor walkthroughs.
  ["const REQUESTS: Request[] = [", `const REQUESTS: Request[] = [
    ...(window.__EXAMPLE__.thread ? [{
      id:'sunset',label:'Close the bedroom blinds at sunset',
      run:()=>{
        const actionId=nextId('action')
        return [
          {show:'say',text:'I can set up an Apple Home automation to close the bedroom blinds every day at sunset.'},
          {show:'card',action:{
            id:actionId,status:'pending',expiresAt:new Date(Date.now()+300000).toISOString(),
            kind:'save',tool:'create_automation',tools:['create_automation'],
            subjects:[{home:HOME_KEY,name:'Close Blinds at Sunset'}]
          },confirmed:()=>[
            {show:'activity',body:{tool:'create_automation',ok:true},apply:()=>{
              window.__EXAMPLE__.saved=window.__EXAMPLE__.saveSunset()
            }},
            {show:'resolved',actionId},
            {show:'say',text:'Created in Apple Home. The blinds will close at sunset.'}
          ]}
        ]
      }
    },{
      id:'run-sunset',label:'Run it now',
      run:()=>{
        const open=blindsOpen(),blind=home().find(a=>a.id===BLINDS)
        if(!open||!blind)return [{show:'say',text:'The blinds are already closed.'}]
        return [
          {show:'activity',body:{tool:'set_state',ok:true,updated:1,failed:0,
            changes:[{...subject(blind),type:'blind',before:{target:open},after:{target:0}}],
            undoUpdates:[{accessory:subject(blind).accessory,target:open}],undone:false},
           apply:()=>setBlindsOpen(0),undo:()=>setBlindsOpen(open)},
          {show:'say',text:'I closed the bedroom blinds.'}
        ]
      }
    }] : []),`],
  ["const led = REQUESTS.find", `if(window.__EXAMPLE__.thread){
      const follow=window.__EXAMPLE__.saved?'run-sunset':
        window.__EXAMPLE__.view==='checked'?'whats-on':null
      return offer(left.filter(r=>r.id===follow))
    }
    const led = REQUESTS.find`],
  // The small preview home has no kitchen. Only describe a sensor present in that home.
  ["in the living room and `", "in the living room. `"],
  ["+ `${degrees(number(KITCHEN_SENSOR, 'current_temperature'))} in the kitchen. `", ""],
  ["import { readyMadeTile }", "import { NEW_TILE_APPEARANCE, readyMadeTile }"],
  ["kind: 'program', appleHome: true,", "kind: 'program', appleHome: true, appearance: NEW_TILE_APPEARANCE,"]
 ],
 'demo/fetch.ts':[
  ['if (url.origin === window.location.origin || url.origin === DOCS_ORIGIN) return real(input, init);',`
    if(url.origin===DOCS_ORIGIN){
     const article=window.__HELP__[url.pathname.split('/').pop()]
     return new Response(article || '',{status:article?200:404})
    }
    if (url.protocol==='data:'||url.protocol==='blob:')return real(input,init);
  `]
 ],
 'lib/colorUtils.ts':[
  ["'/backgrounds/beach.webp'",JSON.stringify('data:image/webp;base64,'+readFileSync('public/backgrounds/beach.webp').toString('base64'))]
 ],
 'tile-engine/browser.ts':[
  ["import type { TileChecked", "import InlineTileEngine from './engine.worker.ts?worker&inline';\nimport type { TileChecked"],
  ["new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })","new InlineTileEngine()"]
 ]
}
// The sample home has one temperature source, so its tile names the room.
// A ready-made tile keeps its themed graph only while its source is still the
// preset's, and the engine compares the two where it runs: in a worker that
// is bundled apart from the page, and in the renders below. All three have to
// read the same text, or the graph is quietly drawn as a plain line.
const roomPreset={name:'room-preset',enforce:'pre',transform(source,id){
 if(id.endsWith('/tile-engine/presets/home-temperature.js?raw')){
  return 'export default '+JSON.stringify(readFileSync(id.split('?')[0],'utf8').replace("'One room'",roomTitle))
 }
}}
try {
await build({
 configFile:false, envFile:false,publicDir:false,
 resolve:{alias:{'@':resolve('src'),'@homecast/cloud':resolve('src/cloud/index.ts')}},
 esbuild:{keepNames:true},
 plugins:[roomPreset,{name:'example-entries',enforce:'pre',transform(source,id){
  const changes=hooks[id.split('/src/').pop()]
  if(!changes)return
  for(const [from,to] of changes){
   if(!source.includes(from))throw new Error('Missing demo selection in '+id+': '+from)
   source=from==='{shareUrl && ('?source.replaceAll(from,()=>to):source.replace(from,()=>to)
  }
  return source
 }},react()],
 worker:{format:'iife',plugins:()=>[roomPreset],rollupOptions:{output:{inlineDynamicImports:true}}},
 build:{outDir:out,emptyOutDir:true,target:'es2022',cssCodeSplit:false,assetsInlineLimit:10000000,modulePreload:false,
  rollupOptions:{input:resolve('scripts/homepage/entry.tsx'),output:{inlineDynamicImports:true,entryFileNames:'demo.js',assetFileNames:'[name][extname]'}}}
})

const index=readFileSync('index.html','utf8')
const start=index.indexOf('function memory(seed)')
if(start<0)throw Error('Missing demo memory storage')
const storage=index.slice(start,index.indexOf('})();',start))
let script=readFileSync(resolve(out,'demo.js'),'utf8')
for(const asset of ['icon-192.png','images/claude-icon.png','images/chatgpt-icon.webp']){
 const data=readFileSync('public/'+asset).toString('base64')
 script=script.replaceAll('"/'+asset+'"','"data:image/'+asset.split('.').pop()+';base64,'+data+'"')
}
const css=readFileSync(resolve(out,'style.css'),'utf8')
const html=`<!doctype html><html lang=en><head><meta charset="utf-8">
<meta name=viewport content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: data:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob: data:; connect-src blob: data:; base-uri 'none'; form-action 'none'">
<title>Homecast demo home</title><style>${css}</style></head><body><div id="root"></div>
<script>
window.__EXAMPLE__=__SELECTION__;
window.__HELP__={};
window.__HOMECAST_DEMO__=true;
window.__HOMECAST_FORCE_CLOUD__=true;
${storage}
</script><script type=module>${script.replace(/<\/script/gi,'<\\/script')}</script></body></html>`
writeFileSync(resolve(destination,'homecast-demo.bin'),gzipSync(html,{level:6}))
}finally{rmSync(out,{recursive:true,force:true})}

// Render the page's tiles with the app's own engine and sample sensor readings.
const {createServer}=await import('vite')
const server=await createServer({configFile:false,envFile:false,publicDir:false,plugins:[roomPreset],server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
try{
 const {render}=await server.ssrLoadModule('/scripts/homepage/tiles.ts')
 await render(destination)
}finally{await server.close()}
