// The frame's origin is isolated. Only the frame can locate and mark its own
// controls. Accept a small set of examples, never a parent-supplied selector.
const page=window.__EXAMPLE__
const style=document.createElement('style')
style.textContent=`
 /* Draw above images and glass, inside the scrollable area. The frame is
    decorative and never changes the target's size or intercepts a tap. */
 [data-guide-focus]:not(input){position:relative}
 [data-guide-focus]:not(input)::after{
  content:"";pointer-events:none;position:absolute;inset:2px;z-index:2;
  border:var(--guide-stroke,2.5px) solid #3387ff;border-radius:var(--guide-radius,inherit);
  box-shadow:0 0 0 1px #ffffffb3,inset 0 0 0 1px #ffffff80
 }
 input[data-guide-focus]{outline:var(--guide-stroke,2.5px) solid #3387ff!important;outline-offset:calc(-2px - var(--guide-stroke,2.5px))}
 [data-guide-focus="widget"]{border-radius:22px}
 [data-guide-focus="endpoint"],[data-guide-focus="message"],[data-guide-focus="routines"],[data-guide-focus="advanced"]{
  background:#2878ff12;border-radius:var(--guide-radius,16px)
 }
 /* Selection is a fill. Keep a separate, visible keyboard focus indicator
    within the rounded group, including the buttons that add new rows. */
 [data-testid^="steps-"] button.w-full:focus-visible{
  outline:2px solid hsl(var(--primary));outline-offset:-5px;border-radius:1.4rem
 }
 @media(prefers-reduced-motion:no-preference){[data-guide-focus]::after{animation:previewFocus .35s ease-out}}
 @keyframes previewFocus{from{opacity:.18}to{opacity:1}}
`
document.head.append(style)
const find=selector=>document.querySelector(selector)
// Track the app's own route together with editors mounted in portals.
// Only the two main demo frames opt in. Inline samples are independent.
if(page.guide)observeDemo()
function observeDemo(){
 let base='',last='',picked=null,queued=false,started=false,api=page.endpoint||'MCP'
 const present=selector=>{
  const el=find(selector)
  return el?.getClientRects().length&&!el.closest('[role="dialog"][data-state="closed"]')
 }
 function screen(){
  if(present('[data-testid="share-link"]'))return 'sharing'
  if(present('[data-testid="tile-dialog"]'))return present('[data-testid="tile-previews"]')?'widget':'gallery'
  if(present('[data-testid="helper-name"],[data-testid^="helper-type-"]'))return 'helperEditor'
  if(present('[data-testid="home-automation-editor"]'))return 'routines'
  if(present('[data-testid="automation-editor"]')){
   if(present('[data-testid="notify-message"],[data-testid="notify-title"]'))return 'notifyEdit'
   if(present('[data-testid="step-guest-check"]'))return 'advanced'
   return present('[data-testid="step-notify-1"]')?'message':'automationEditor'
  }
  if(base==='settings'){
   if(present('[data-testid="api-endpoint"]')){
    page.activeEndpoint=api
    return 'api-'+api
   }
   if(present('[data-testid="notifications-settings"]'))return 'notifications'
   return ''
  }
  if(['agent','history','historyDetail','helperEditor'].includes(base))return base
  const expanded=find('[data-expanded-overlay="open"] [data-sample-expanded="true"]')
  if(expanded?.getClientRects().length)return expanded.dataset.sampleCard||'accessory-'+expanded.dataset.sampleId
  if(picked?.isConnected&&picked.getClientRects().length)return picked.dataset.sampleCard
  return base
 }
 function report(){
  queued=false
  const key=screen()
  if(last===key)return
  last=key
  parent.postMessage({event:'hc:screen',key},'*')
 }
 function schedule(){
  if(started&&!queued){queued=true;requestAnimationFrame(report)}
 }
 page.screenChanged=next=>{if(next!==base)picked=null;base=next;schedule()}
 page.observeScreen=()=>{
  started=true
  new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-state','data-expanded-overlay','data-sample-expanded','hidden']})
  schedule()
 }
 const pickedCard=event=>{
  picked=event.target.closest?.('[data-sample-card]')||null
  const row=event.target.closest?.('[data-testid="api-endpoint"]')
  const name=row?.querySelector('[aria-label^="Copy "]')?.getAttribute('aria-label')?.split(' ')[1]
  if(['MCP','REST','GraphQL','MQTT'].includes(name))api=name
  schedule()
 }
 document.addEventListener('pointerdown',pickedCard,true)
 document.addEventListener('keydown',e=>{
  if(e.key==='Enter'||e.key===' ')pickedCard(e)
  else if(e.key==='Escape'||e.key==='Tab'){picked=null;schedule()}
 },true)
 document.addEventListener('scroll',()=>{if(picked){picked=null;schedule()}},true)
}
let timer,marked
function clear(){
 clearTimeout(timer)
 marked?.removeAttribute('data-guide-focus')
 marked?.style.removeProperty('--guide-radius')
 marked=null
}
function locate(key,manual){
 if(key==='api'){
  const name=page.activeEndpoint||page.endpoint
  if(!['MCP','REST','GraphQL','MQTT'].includes(name))return
  return find('[aria-label="Copy '+name+' URL"]')?.closest('[data-testid="api-endpoint"]')
 }
 if(key==='message')return find('[data-testid="step-notify-1"]')
 if(key==='advanced')return find('[data-testid="step-guest-check"]')
 if(key==='history')return find('[data-testid="measure-card-temperature"]')
 if(key==='agent')return find('[aria-live="polite"].overflow-y-auto > div > .self-end')
 if(key==='widget')return find('[data-testid="tile-previews"] figure')
 if(key==='routines')return find('[data-testid="home-automation-when"] button')
 if(key==='helperEditor')return find('[data-testid="helper-name"]')
 const name={switch:'Guest Mode',mode:'Home Mode',slider:'Comfort target',dashboard:'Ceiling Light'}[key]
 if(!name)return
 const expanded=find('[data-expanded-overlay="open"] [data-sample-card="'+key+'"]')
 // A guided virtual accessory always opens its panel. While it mounts the
 // dashboard still has a matching title, but that card will be obscured.
 if(expanded||(!manual&&key!=='dashboard'))return expanded
 const heading=Array.from(document.querySelectorAll('h3')).find(h=>h.textContent===name&&h.offsetWidth>0)
 return heading?.closest('.rounded-2xl.h-fit')||heading?.closest('.rounded-2xl')||heading?.closest('[role=button]')
}
// A clipping group can sit several wrappers above its rows. Apply the same
// geometry to every guide target, even when a new example is added later.
function fitCorners(node){
 const row=node.getBoundingClientRect()
 const corners=['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius']
 const css=getComputedStyle(node)
 const radius=corners.map(k=>css[k])
 let changed=false
 for(let parent=node.parentElement;parent;parent=parent.parentElement){
  const group=getComputedStyle(parent)
  if(group.overflowX==='visible'&&group.overflowY==='visible')continue
  const box=parent.getBoundingClientRect()
  const left=row.left-box.left,right=box.right-row.right,top=row.top-box.top,bottom=box.bottom-row.bottom
  const distance=[Math.max(top,left),Math.max(top,right),Math.max(bottom,right),Math.max(bottom,left)]
  corners.forEach((k,i)=>{
   // Keep the card's own radius on inside corners and middle rows.
   if(distance[i]>2||parseFloat(group[k])<=parseFloat(radius[i]))return
   radius[i]=group[k]
   changed=true
  })
 }
 if(changed)node.style.setProperty('--guide-radius',radius.join(' '))
}
function mark(key,retries=40,manual=false){
 clear()
 const node=locate(key,manual)
 if(!node?.offsetWidth){
  if(retries>0)timer=setTimeout(()=>mark(key,retries-1,manual),80)
  return
 }
 marked=node
 node.dataset.guideFocus=key==='api'?'endpoint':key
 fitCorners(node)
 // The touch and mouse layouts replace their card wrappers after resizing.
 if(retries>0)timer=setTimeout(()=>{
  if(!node.isConnected||!node.offsetWidth||locate(key,manual)!==node)mark(key,retries-1,manual)
 },420)
 if(key==='agent'||manual||node.closest('[data-expanded-overlay]'))return
 // Confine scrolling to the frame. scrollIntoView moves the parent document.
 const rect=node.getBoundingClientRect()
 for(let parent=node.parentElement;parent;parent=parent.parentElement){
  if(parent.scrollHeight<=parent.clientHeight||!/(auto|scroll)/.test(getComputedStyle(parent).overflowY))continue
  const box=parent.getBoundingClientRect()
  if(rect.top<box.top+6||rect.bottom>box.bottom-6||key==='api')
   parent.scrollTop+=rect.top-box.top-Math.max(10,(parent.clientHeight-rect.height)*.42)
  return
 }
 if(rect.top<0||rect.bottom>innerHeight)scrollBy(0,rect.top-Math.max(8,(innerHeight-rect.height)/2))
}
addEventListener('message',e=>{
 if(e.source!==parent||e.data?.event!=='sample:focus')return
 clear()
 const {key,scale}=e.data
 // Keep at least a visible line after the parent scales the whole window.
 const stroke=scale>0?Math.min(7,Math.max(2.5,Math.ceil(1.7/scale))):2.5
 document.documentElement.style.setProperty('--guide-stroke',stroke+'px')
 if(key)timer=setTimeout(()=>mark(key,e.data.manual?4:40,e.data.manual),100)
})
for(const event of ['pointerdown','keydown'])addEventListener(event,clear,true)
