import './focus.js'
// The landing page uses the app's own sandbox, providers, Dashboard and dialogs.
// This entry point only runs inside the offline frame. No host storage or relay.
import React from 'react'
import {createRoot} from 'react-dom/client'
import {MemoryRouter} from 'react-router-dom'
import {ApolloProvider} from '@apollo/client/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {apolloClient} from '@/lib/apollo'
import {initCloud} from '@/lib/cloud'
import {isDemo} from '@/demo/mode'
import {installDemoFetch} from '@/demo/fetch'
import {prepare, enter, selectConversation, connectDashboards} from './examples'
import {Showpiece} from './Showpiece'
import {AgentPanel,SayThis} from '@/cloud/components/agent/AgentPanel'
import {useAgent} from '@/cloud/components/agent/useAgent'
import {demoAgent} from '@/demo/agent'
import {AuthProvider} from '@/contexts/AuthContext'
import {WebSocketProvider} from '@/contexts/WebSocketContext'
import {DebugDock} from '@/components/debug/DebugDock'
import {TooltipProvider} from '@/components/ui/tooltip'
import {ActionFailureSheet} from '@/components/actions/ActionFailureSheet'
import {Toaster} from '@/components/ui/sonner'
import {AppBootFallback} from '@/components/LoadingSkeletons'
import '@/index.css'

// The selected question is already in the conversation. Offer the other
// three here using the same suggested replies as the app's demo.
function Conversation(){
 const agent=useAgent(true,undefined,undefined,undefined,demoAgent)
 const {view,prompts=[]}=window.__EXAMPLE__
 const active=prompts.find(p=>p.thread===view)
 return <div id="thread">
  <style>{`
   html,body,#root{background:transparent!important}
   #thread{display:flex;flex-direction:column;justify-content:space-between;height:100dvh;padding-block:3dvh;--text-scale:1.36}
   #thread>div{width:100%;height:auto!important;max-height:100%;min-height:0;background:transparent}
   #thread>div>:not([aria-live="polite"]){display:none!important}
   #thread>div>[aria-live="polite"]{flex:0 1 auto;padding:8px 2px;scrollbar-width:thin}
   #thread>section{display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex:none;padding:0 4px 6px;font-size:15px;line-height:1.35;letter-spacing:-.015em}
   #thread>section p{align-self:flex-start;margin:3px 0 12px;font-size:14px;color:#5e626a;line-height:1.45;text-wrap:pretty}
   @media(max-width:388px){#thread>section{font-size:14px}}
   @media(max-width:388px){#thread{--text-scale:1.24}}
   @media(max-width:363px){#thread{--text-scale:1.16}}
   @media(max-width:349px){#thread li .truncate.flex-1{display:none}}
  `}</style>
  <AgentPanel agent={agent} onClose={()=>{}}/>
  {active&&<section aria-label="Things to ask Agent">
   <p role="status" style={{visibility:agent.busy?'hidden':'visible'}}>{active.caption}</p>
   {prompts.filter(p=>p!==active).map(p=>
    <SayThis key={p.key} text={p.label} disabled={agent.busy} onPick={()=>parent.postMessage({event:'hc:choosePrompt',key:p.key},'*')}/>
   )}
  </section>}
 </div>
}

async function boot(){
 if(!isDemo) throw Error('Demo storage unavailable')
 installDemoFetch()
 await initCloud()
 const {default:Dashboard}=await import('@/pages/Dashboard')
 prepare()
 const thread=window.__EXAMPLE__.thread
 // One accessory's tile and panel, with no dashboard around it.
 const widgets=window.__EXAMPLE__.widgets
 if(thread||widgets)window.__EXAMPLE__.entered=true
 const root=createRoot(document.getElementById('root')!)
 const client=new QueryClient()
 let turn=0
 const render=()=>root.render(
  <ApolloProvider client={apolloClient}>
   <QueryClientProvider client={client}>
    <TooltipProvider>
     <Toaster/><ActionFailureSheet/>
     <MemoryRouter initialEntries={['/demo']} future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
      <WebSocketProvider><AuthProvider><DebugDock>
       <React.Suspense fallback={<AppBootFallback/>}>{thread?<Conversation key={turn}/>:widgets?<Showpiece/>:<Dashboard/>}</React.Suspense>
      </DebugDock></AuthProvider></WebSocketProvider>
     </MemoryRouter>
    </TooltipProvider>
   </QueryClientProvider>
  </ApolloProvider>
 )
 render()
 if(widgets){
  // Share the sample home's readings with the page's other windows.
  connectDashboards()
  parent.postMessage('hc:ready','*')
  return
 }
 if(thread){
  await enter()
  window.addEventListener('message',async event=>{
   if(event.source!==parent||event.data?.event!=='sample:prompt'||!selectConversation(event.data.view))return
   const next=++turn
   render()
   await enter()
   if(next===turn)parent.postMessage({event:'hc:prompt',version:event.data.version},'*')
  })
  parent.postMessage('hc:ready','*')
  return
 }
 // Only the real tile preview is passed back, never the rest of a document.
 let lastPicture=''
 const publish=()=>{
  const previews=document.querySelector('[data-testid="tile-previews"]')
  const media=previews?.querySelector('img,canvas')
  if(previews&&!media)return // New appearance is still being rendered
  const data=media instanceof HTMLCanvasElement?media.toDataURL():media?.src||''
  if(data===lastPicture)return
  lastPicture=data
  parent.postMessage({event:'hc:tile',src:data},'*')
 }
 let task=0
 new MutationObserver(()=>{clearTimeout(task);task=window.setTimeout(publish,32)}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['src','aria-label','width']})
 await enter()

 parent.postMessage('hc:ready','*')
 window.__EXAMPLE__.observeScreen?.()
}
document.addEventListener('click',e=>{
 const link=(e.target as Element).closest('a')
 if(!link)return
 e.preventDefault()
 if(link.getAttribute('href')==='/login')parent.postMessage('hc:login','*')
},true)
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!document.querySelector('[role="dialog"],[role="alertdialog"],[data-state="open"][role="menu"]'))parent.postMessage('hc:close','*')
},true)
boot().catch(e=>{console.error('Demo failed to start',e);parent.postMessage('hc:error','*')})
