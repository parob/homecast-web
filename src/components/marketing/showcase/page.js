import opening from './opening.json';
import {captures,looks,summaries,tileKey} from './samples';
import {getPricing} from '@/lib/pricing';

// All the windows on the page share the same sample state. Keep listeners,
// timers and observers scoped to a visit, including client-side navigation.
export function startShowcase(page) {
const controller=new AbortController();
const {signal}=controller;
const restoration=history.scrollRestoration;
const addEventListener=(type,listener,options)=>window.addEventListener(type,listener,{...options,signal});
function observe(Observer,...args){
 const observer=new Observer(...args);
 signal.addEventListener('abort',()=>observer.disconnect());
 return observer;
}
let showAgentExample,showWidget;
const $=selector=>page.querySelector(selector);
const all=selector=>Array.from(page.querySelectorAll(selector));
const icon=name=>'<svg aria-hidden="true"><use href="#glyph-'+name+'"/></svg>';
all('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon));
$('#standardPrice').textContent=getPricing().standard.formatted;
const src=key=>'/interactive/'+captures[key][0];
// Reuse the app's image and accessible description in the page illustration.
// The test renders remain a fallback while a new style is being drawn.
const liveTiles=new Map();
function matchingTile(theme,key){return liveTiles.get(tileKey(theme,key))}
function displayLiveTile(theme,key,data){
 const id=tileKey(theme,key);
 liveTiles.set(id,data);
 for(const slot of [$('#tilePicture'),$('#recordPicture')]){
  if(slot.dataset.picture!==id)continue;
  const button=slot.querySelector('.screen'),image=button?.querySelector('img');
  if(!image)continue;
  if(image.src!==data.image)image.src=data.image;
  image.alt=data.label;
  button.title=data.label;
 }
}
function updateDefaultPicture(data){
 const key={'tile-doors':'doors','tile-temperature':'roomNow','tile-home':'lights','demo-tile-temperature':'day'}[data.id];
 if(key)displayLiveTile('ember',key,data);
}
const ratios={home:792/768,native:792/768,history:1120/910,bed:403/705,night:403/705,checked:403/705,chart:403/905};
for(const theme of Object.keys(looks)){
 for(const range of ['day','week',...Object.keys(summaries)]) ratios[tileKey(theme,range)]=16/9;
}
const motion=matchMedia('(prefers-reduced-motion: reduce)');
// The sections use passive illustrations. Only the explicit demo link navigates.
function showScreen(slot,key){
 const node=typeof slot==='string'?$(slot):slot;
 const [,title,desc]=captures[key];
 const ratio=ratios[key];
 const interactive=!!node.closest('.connection');
 let button=node.querySelector('.screen');
 const change=!!button && node.dataset.picture!==key;
 if(!button){
  button=document.createElement(interactive?'button':'div');
  button.append(new Image());
  node.append(button);
 }
 node.dataset.picture=key;
 button.className='screen '+key+(['bed','checked','night','chart'].includes(key)?' panel':'');
 if(interactive)button.dataset.open=key;
 button.style.setProperty('--ratio',ratio);
 if(interactive){button.setAttribute('aria-controls','demo');button.setAttribute('aria-label','Explore '+title+'. '+desc)}
 const img=button.firstElementChild;
 const live=liveTiles.get(key);
 img.alt=live?.label||desc;
 img.src=live?.image||src(key);
 if(change && !motion.matches && img.animate){
  img.animate([{opacity:.4},{opacity:1}],{duration:190,easing:'ease-out'});
 }
}

function action(node,key,label){
 node.dataset.open=key;
 node.setAttribute('aria-label','See in demo · '+label);
}
const examples={
 alert:{
  outline:['If the bedside lamp is still on at 11 pm.','Bedtime check','The bedside lamp is still on.','message'],
  motion:['When the front door sensor detects motion.','Front door','Motion detected at the front door.','motionMessage'],
  heat:['When the living room passes 24 °C.','Living room','The living room is warmer than 24°C.','heatMessage']
 },
 record:{
  analytics:['history','Compare the lights and temperature in the living room over 24 hours.','Explore Analytics','history'],
  query:['chart','“How has the living room temperature changed today?”','Open the conversation','chart'],
  weekGraph:['week','A week of temperature readings in one Apple Home tile.','See in Apple Home','weekRoom']
 },
 agent:{
  bed:{thread:'bed',label:'Get the house ready for bed',caption:'Review what changed or undo it in one tap.',view:'bed'},
  checked:{thread:'checked',label:'Is anything unlocked or left open?',caption:'Ask a follow-up to see what’s still on.',view:'checked'},
  sunset:{thread:'sunset',label:'Close the bedroom blinds at sunset',caption:'Create the automation in Apple Home, then try it now. Your home hub runs it at sunset.',view:'native'},
  nightly:{thread:'night',label:'Tell me if anything is left on at 11 pm',caption:'Review a Homecast automation that checks your accessories and sends a notification.',view:'night'}
 }
};

// The two mode switches share one value. The other illustrations use the
// dashboard captures. All interactions operate on the sample home only.
function modeSwitches(labels){
 const row=document.createElement('div');
 row.className='homeModes';
 labels.forEach((label,index)=>{
  const button=document.createElement('button');
  button.type='button';
  button.setAttribute('role','switch');
  button.dataset.choice=index;
  button.innerHTML='<span class="modeTrack" aria-hidden="true"><span class="modeHandle"><i></i></span></span><b></b>';
  button.lastChild.textContent=label;
  row.append(button);
 });
 return row.outerHTML;
}
function markMode(row,index){
 for(const button of row.children)button.setAttribute('aria-checked',String(Number(button.dataset.choice)===index));
}
// A short tap selects a choice. Dragging the inactive rocker up selects it
// too. A mode cannot have zero selected choices.
function bindModeSwitches(container,choose){
 let drag=null,ignoreClick=null;
 container.addEventListener('pointerdown',e=>{
  ignoreClick=null;
  if(!e.isPrimary||e.button!==0)return;
  const button=e.target.closest('[data-choice]');
  if(!button)return;
  const handle=button.querySelector('.modeHandle');
  const travel=handle.parentElement.getBoundingClientRect().height/2;
  button.setPointerCapture(e.pointerId);
  drag={button,handle,id:e.pointerId,y:e.clientY,travel,start:button.getAttribute('aria-checked')==='true'?travel:0};
 });
 container.addEventListener('pointermove',e=>{
  if(e.pointerId!==drag?.id)return;
  const dy=drag.y-e.clientY;
  if(Math.abs(dy)<5&&drag.shift===undefined)return;
  drag.shift=Math.max(0,Math.min(drag.travel,drag.start+dy));
  drag.handle.style.transition='none';
  drag.handle.style.transform='translateY(-'+drag.shift+'px)';
 });
 function finish(e){
  if(e.pointerId!==drag?.id)return;
  const {button,handle,shift,travel}=drag;
  drag=null;
  handle.removeAttribute('style');
  if(shift===undefined)return;
  ignoreClick=button;
  if(e.type==='pointerup'&&shift>=travel/2)choose(Number(button.dataset.choice));
 }
 for(const kind of ['pointerup','pointercancel','lostpointercapture'])container.addEventListener(kind,finish);
 container.addEventListener('click',e=>{
  const button=e.target.closest('[data-choice]');
  if(button&&(!e.detail||button!==ignoreClick))choose(Number(button.dataset.choice));
  ignoreClick=null;
 });
}
// Each example is the app's own widget for that accessory, in a frame of its
// own. It shares the sample home's readings with the windows above.
const controls={
 switch:{
  id:'guest-demo',name:'Guest Mode',
  example:'Let several routines check one on/off setting. With Guest Mode on, bedtime routines can skip the guest room lights.'
 },
 mode:{
  id:'mode-demo',name:'Home Mode',
  example:'Choose from modes you define. Switching from Home to Away can lower the heating and turn off the lights.'
 },
 slider:{
  id:'target-demo',name:'Comfort target',
  example:'Set a value that several automations use. One temperature slider can set the heating target for two rooms.'
 }
};
const widgetBox=$('#accessoryWidget');
function showAccessory(kind){
 const control=controls[kind];
 widgetBox.dataset.kind=kind;
 $('#accessoryExample').textContent=control.example;
 action($('#setupLink'),'helper',control.name);
 showWidget?.(control.id);
}

// The tile and its colour choices come from the Homecast renderer.
// The section illustrates the choice in place until the visitor opens the demo.
let tileRange='day',tileContent='graph';
function showTile(){
 const theme=$('#tiles').dataset.style;
 const graph=tileContent==='graph';

 if($('[data-view=weekGraph]').getAttribute('aria-pressed')==='true')updateHistory('weekGraph');
 $('[data-group=tile]').hidden=!graph;
 showScreen('#tilePicture',tileKey(theme,graph?tileRange:tileContent));
 $('#tileCaption').textContent=looks[theme][0];
}
all('#styles button').forEach(btn=>{
 btn.onclick=()=>{
  $('#tiles').dataset.style=btn.dataset.style;
  all('#styles button').forEach(s=>s.setAttribute('aria-pressed',String(s===btn)));
  showTile();
 };
});
function updateHistory(key){
 const [shot,caption,link,view]=examples.record[key];
 $('#recordCaption').textContent=caption;
 showScreen('#recordPicture',key==='weekGraph'?tileKey($('#tiles').dataset.style,shot):shot);
 action($('#historyAction'),view,link);

}
function showNotification(){
 const banner=$('#alertRule');
 if(motion.matches)return;
 banner.getAnimations().forEach(a=>a.cancel());
 banner.animate([{opacity:0,transform:'translateY(-17px) scale(.97)'},{opacity:1,transform:'translateY(1px)',offset:.78},{opacity:1,transform:'none'}],{duration:390,easing:'cubic-bezier(.2,.7,.25,1)'});
}
const alertObserver=observe(IntersectionObserver,([e])=>{
 if(!e.isIntersecting)return;
 alertObserver.disconnect();
 e.target.dataset.visible='true';
 showNotification();
},{threshold:.6});
alertObserver.observe($('#alertRule'));
function updateAlert(key){
 const [trigger,title,body]=examples.alert[key];
 $('#alertCaption').textContent=trigger;
 $('#alertTitle').textContent=title;
 $('#alertMessage').textContent=body;
 action($('#messageLink'),key,title);
 if($('#alertRule').dataset.visible)showNotification();
}
function select(group,key){
 const control=$('[data-group="'+group+'"]');
 control.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===key)));
 if(group==='device'){
  $('#devices').classList.toggle('computer',key==='desktop');
 }else if(group==='api')selectApi(key);
 else if(group==='accessory')showAccessory(key);
 else if(group==='tile'||group==='content'){
  if(group==='tile')tileRange=key;
  else tileContent=key;
  showTile();
 }else if(group==='engine'){
  const advanced=key==='homecast';
  for(const step of all('#routineExample .advancedStep'))step.hidden=!advanced;
  $('#routineCaption').textContent=advanced?
   'If Guest Mode is off, wait ten minutes after sunset, close the blinds and send a message.':
   'At sunset, your Apple home hub closes the bedroom blinds every day.';
  action($('#routineAction'),advanced?'advanced':'native',advanced?'Homecast automation':'HomeKit automation');
 }else if(group==='alert')updateAlert(key);
 else if(group==='record')updateHistory(key);
}
// Copyable examples only. Any connection and authentication happen in the visitor’s client.
const apiSamples={
 mcp: ['MCP', JSON.stringify({mcpServers:{homecast:{type:'http',url:'https://api.homecast.cloud/mcp'}}},null,2)],
 rest: ['REST', String.raw`# Read your home’s current state
curl https://api.homecast.cloud/rest/state \
  -H "Authorization: Bearer $HOMECAST_TOKEN"`],
 graphql: ['GraphQL', `# https://api.homecast.cloud/graphql
query GetHomes {
  homes {
    id
    name
  }
}`],
 mqtt: ['MQTT', `# Subscribe to accessory state
# homecast / home / room / accessory
homecast/+/+/+`]
};
let copyTimer;
function selectApi(key){
 const [name,snippet]=apiSamples[key];
 const code=$('#snippet');
 code.replaceChildren();
 // Colour literal values and comments while keeping the snippet plain text to copy.
 const pieces=snippet.split(/("[A-Za-z_0-9:./$ -]+"|^#.*$|^curl|^query|^homecast.*$)/gm);
 for(const [i,text] of pieces.entries()){
  if(i%2===0){code.append(text);continue}
  const token=document.createElement('span');
  token.className=text[0]==='#'?'comment':pieces[i+1]?.startsWith(':')?'property':'value';
  token.textContent=text;
  code.append(token);
 }
 $('#apiLink').setAttribute('aria-label','See in demo · '+name);
 $('#copyStatus').textContent='';
}
$('#copyExample').onclick=async()=>{
 const node=$('#snippet');
 try {
  await navigator.clipboard.writeText(node.textContent);
  $('#copyStatus').textContent='Copied';
 }catch{
  const range=document.createRange(),selection=window.getSelection();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
  $('#copyStatus').textContent='Selected for copying';
 }
 clearTimeout(copyTimer);
 copyTimer=setTimeout(()=>$('#copyStatus').textContent='',3000);
};

all('[data-group]').forEach(group=>{
 select(group.dataset.group,group.querySelector('button').dataset.view);
 group.querySelectorAll('button').forEach(b=>{
  b.onclick=()=>select(group.dataset.group,b.dataset.view);
 });
});

// Keep long journeys short, and give a wheel, touch or keyboard gesture
// immediate control. The embedded app can receive focus while this runs.
let scrollFrame=0;
function stopScroll(){cancelAnimationFrame(scrollFrame);scrollFrame=0}
for(const event of ['wheel','touchstart','pointerdown','keydown'])addEventListener(event,stopScroll,{passive:true,capture:true});
function scrollPage(top){
 stopScroll();
 const start=scrollY;
 const destination=()=>Math.max(0,Math.min(typeof top==='function'?top():top,document.documentElement.scrollHeight-innerHeight));
 const distance=destination()-start;
 if(motion.matches||Math.abs(distance)<3){window.scrollTo({top:start+distance,behavior:'instant'});return}
 const duration=Math.min(750,260+Math.sqrt(Math.abs(distance))*7);
 let last,elapsed=0;
 function tick(now){
  // A long task or a cold frame should not skip the entire journey.
  elapsed+=last===undefined?0:Math.min(48,now-last);
  last=now;
  const t=Math.min(1,elapsed/duration);
  const eased=t<.5?4*t*t*t:1-Math.pow(2-2*t,3)/2;
  window.scrollTo({top:start+(destination()-start)*eased,behavior:'instant'});
  if(t<1)scrollFrame=requestAnimationFrame(tick);
  else scrollFrame=0;
 }
 scrollFrame=requestAnimationFrame(tick);
}
// The phone and Mac layouts share one sample home, wallpaper, symbols and controls.
// The sidebar is specific to the Mac. On iPhone the tabs and More menu handle navigation.
// Every widget is a picture drawn by the Homecast app in the neighbouring tab.
function createAppleDemo(root,bridge){
 const icon=name=>'<i aria-hidden="true" class="sf sf-'+name+'"></i>';
 const devicesById={
  'acc-lr-ceiling':['Ceiling Light','LampCeiling','power_state','Living Room','brightness',1,100,1,'%'],
  'acc-lr-lamp':['Floor Lamp','Lamp','power_state','Living Room','brightness',1,100,1,'%'],
  'acc-br-light':['Bedside Lamp','Bulb','power_state','Bedroom','brightness',1,100,1,'%'],
  'acc-br-blinds':['Bedroom Blinds','Blinds','target_position','Bedroom','target_position',0,100,1,'% closed'],
  'acc-lr-thermo':['Thermostat','Thermometer','target_temperature','Living Room','target_temperature',10,30,.5,'°C'],
  'acc-lr-speaker':['HomePod','Pod','mute','Living Room','volume',0,100,1,'%'],
  'acc-fd-lock':['Front Door Lock','LockKeyhole','lock_target_state','Front Door'],
  'acc-fd-motion':['Motion Sensor','bell','motion_detected','Front Door'],
  'guest-demo':['Guest Mode','Power','power_state','Virtual accessory'],
  'mode-demo':['Home Mode','HomeMode','virtual_mode','Virtual accessory'],
  'target-demo':['Comfort target','SlidersHorizontal','virtual_number','Virtual accessory','virtual_number',19,21,1,'°C']
 };
 const lightIds=['acc-lr-ceiling','acc-lr-lamp','acc-br-light'];
 const virtual=['guest-demo','mode-demo','target-demo'];
 const rooms=['Living Room','Bedroom','Front Door'];
 const roomIds={'Living Room':'room-living-room',Bedroom:'room-bedroom','Front Door':'room-front-door'};
 const tabNames=['Home','Automation','Discover'];
 let phone=false,homeOffset=0;
 const sections={
  Home:['House'],Automation:['Clock3'],Discover:['Star'],Energy:['Bolt'],
  Climate:['Fan','acc-lr-thermo','acc-br-blinds','target-demo'],
  Lights:['Lightbulb',...lightIds],
  'Speakers & TVs':['Speaker','acc-lr-speaker'],
  Security:['Lock','acc-fd-lock','acc-fd-motion'],
  'Living Room':['Room','acc-lr-ceiling','acc-lr-lamp','acc-lr-thermo','acc-lr-speaker','mode-demo','target-demo'],
  Bedroom:['Room','acc-br-light','acc-br-blinds','guest-demo'],
  'Front Door':['Room','acc-fd-lock','acc-fd-motion']
 };
 const helperKeys={'guest-demo':'setup','mode-demo':'modeSetup','target-demo':'targetSetup'};
 const encode=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const snapshots=new Map(Object.entries(opening.pictures));
 let tiles=opening.publication.tiles,helpers=virtual,example=null,view='Home',panel='',ready=false,highlight='',returnFocus=null,toastTimer,request=0;
 let lastPublication='',featured='',pendingPoint='';
 const helperRooms=new Map();
 let queue=[],cameraTimer;
 signal.addEventListener('abort',()=>clearInterval(cameraTimer));
 const read=(id,key=devicesById[id][2])=>readings.get(id+'/'+key)?.value;
 const active=id=>['1','true'].includes(read(id));
 const value=(id,prop)=>Number(read(id,prop));
 const options=new Map();
 const link=(id,title,symbol)=>'<button data-destination="'+encode(id)+'">'+icon(symbol)+'<span>'+encode(title)+'</span></button>';
 const pageLink=name=>link(name,name,sections[name][0]);
 const action=(name,title,symbol)=>'<button data-action="'+name+'">'+icon(symbol)+'<span>'+title+'</span></button>';
 root.innerHTML=`
  <div class="appleShell">
   <nav class="appleNav" aria-label="Demo rooms and categories">
    <div class="appleChrome" aria-hidden="true"></div>
    ${pageLink('Home')}${pageLink('Automation')}${pageLink('Discover')}
    <button class="navSection" data-group-toggle="cat" aria-expanded="true">Categories${icon('ChevronDown')}</button>
    <div data-nav-group="cat">${['Climate','Lights','Speakers & TVs','Security','Energy'].map(pageLink).join('')}</div>
    <button class="navSection" data-group-toggle="rooms" aria-expanded="true">Rooms${icon('ChevronDown')}</button>
    <div data-nav-group="rooms">${rooms.map(pageLink).join('')}</div>
   </nav>
   <button class="appleShade" aria-label="Close rooms" data-action="nav"></button>
   <div class="appleMain">
    <div class="appleToolbar">
     <button aria-label="Rooms and categories" aria-expanded="false" data-action="nav">${icon('PanelLeft')}</button>
     <button aria-label="Go to Home" data-destination="Home" class="homeBack">${icon('ChevronLeft')}</button>
     <h2></h2>
     <div><button aria-label="Intercom" data-action="intercom">${icon('Intercom')}</button>
     <button aria-label="Add widget or virtual accessory" title="Add" data-action="add">${icon('Plus')}</button>
     <button aria-label="More options" data-action="menu">${icon('Ellipsis')}</button></div>
    </div>
    <div class="appleBody" tabindex="0"></div>
    <nav class="appleTabs" aria-label="Home tabs">
     ${tabNames.map(name=>link(name,name,name+'Tab')).join('')}
    </nav>
   </div>
  </div>
  <div class="appleOverlay" hidden><section class="appleSheet" role="dialog" tabindex="-1" aria-labelledby="sheetHeading"></section></div>
  <div role="status" class="appleToast" hidden></div>`;
 const shell=root.querySelector('.appleShell'),body=root.querySelector('.appleBody');
 const overlay=root.querySelector('.appleOverlay'),sheet=root.querySelector('.appleSheet');
 const tabBar=root.querySelector('.appleTabs');
 // Describe the actual open sheet, including navigation initiated inside Home.
 // An icon tap operates a switch in place without opening its detail sheet.
 let selected='',reported='',draft=null;
 // Use the actual open item, including user-created tiles and helpers. The
 // guide's category alone cannot tell two widgets of the same type apart.
 function destination(){
  if(panel==='tile'){
   const id=sheet.querySelector('[data-picture-key]').dataset.pictureKey;
   if(id==='custom')return {kind:'draft'};
   if(id===example?.id)return {kind:'preset',id,theme:example.theme,program:programs[example.key]};
   return {kind:'tile',id};
  }
  if(panel==='sunset')return {kind:'sunset'};
  if(panel==='camera')return {kind:'control',id:'acc-fd-camera',room:roomIds['Front Door']};
  const id=panel||selected;
  if(devicesById[id])return {kind:'control',id,room:helperRooms.get(id)||roomIds[devicesById[id][3]]};
  if(panel)return null;
  if(view==='All widgets')return {kind:'gallery'};
  if(view==='Automation')return {kind:'automation'};
  if(roomIds[view])return {kind:'room',room:roomIds[view]};
  return null;
 }
 function previewDraft(image){
  if(panel!=='tile')return false;
  draft=image;
  refresh();
  return true;
 }
 function feature(){
  if(panel==='tile'){
   const id=sheet.querySelector('[data-picture-key]')?.dataset.pictureKey;
   const key=id===example?.id?example.key:
    ({'demo-tile-temperature':'day','tile-home':'lights','tile-temperature':'roomNow','tile-doors':'doors'})[id];
   return 'picture-'+(key||'custom');
  }
  const id=panel||selected;
  if(virtual.includes(id)){
   const kind=({'guest-demo':'switch','mode-demo':'mode','target-demo':'slider'})[id]||'virtual';
   return (panel?'control-':'card-')+kind;
  }
  if(panel==='sunset')return 'sunset';
  if(panel)return 'other-'+panel;
  return view==='All widgets'?'widgets':view==='Automation'?'native':'page-'+view;
 }
 function changed(){
  // A route change can dismiss a sheet and open the next one in one turn.
  queueMicrotask(()=>{
   const next=feature();
   if(next===reported)return;
   reported=next;
   bridge.screen?.(next);
  });
 }
 function forgetSelection(){if(selected){selected='';changed()}}
 body.addEventListener('scroll',forgetSelection,{passive:true});
 root.addEventListener('focusout',e=>{if(!e.relatedTarget?.closest?.('[data-control],[data-app]'))forgetSelection()});
 function setPhone(next){
  if(phone===next)return;
  const y=body.scrollTop;
  phone=next;
  if(panel==='phoneMenu'||shell.classList.contains('navOpen'))dismiss();
  render();
  body.scrollTop=y;
 }
 function tell(message){
  const toast=root.querySelector('.appleToast');
  toast.textContent=message;toast.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,2100);
 }
 function sendToApp(message){
  if(!ready){queue.push(message);return}
  send(dashboards.get(heroDashboard)?.app,message);
 }
 function change(id,next,key=devicesById[id][2]){
  const entry=readings.get(id+'/'+key);
  if(!entry)return;
  syncReadings([{...entry,value:String(next)}]);
 }
 function state(id){
  const [name,symbol,key,,prop]=devicesById[id];
  const val=value(id);
  const on=active(id);
  if(key==='virtual_mode')return [read(id),read(id)!==(options.get(id)?.[0]||'Home')];
  if(key==='motion_detected')return [on?'Motion detected':'No motion',on];
  if(key==='target_temperature'&&!value(id,'heating_cooling_target'))return ['Off',false];
  if(key==='virtual_number'||key==='target_temperature')return [val+(devicesById[id][8]||''),true];
  if(key==='lock_target_state'){
   const locked=value(id,'lock_current_state')===1;
   return [locked!==on?(on?'Locking…':'Unlocking…'):locked?'Locked':'Unlocked',!locked];
  }
  if(key==='target_position'){
   const pos=value(id,'current_position');
   return [pos!==val?(pos>val?'Opening…':'Closing…'):val===100?'Closed':val===0?'Open':val+'% closed',val!==100];
  }
  if(key==='mute')return [on?'Muted':value(id,prop)+'% volume',!on];
  return [on?(prop?value(id,prop)+'%':'On'):'Off',on];
 }
 function toggle(id){
  const key=devicesById[id][2];
  if(['target_temperature','virtual_number','motion_detected'].includes(key))return details(id);
  const choices=options.get(id)||['Home','Away'];
  const next=key==='virtual_mode'?choices[(choices.indexOf(read(id))+1)%choices.length]:
   key==='target_position'?(value(id)>0?0:100):
   key==='lock_target_state'?Number(!active(id)):!active(id);
  change(id,next);
 }
 function card(id){
  const [title,symbol]=devicesById[id];
  const name=encode(title);
  const short=({'acc-br-blinds':'Blinds','acc-fd-lock':'Lock'})[id]||name;
  return `<div data-control="${id}" class="appleCard">
   <button data-toggle="${id}" aria-label="${name}" title="${name}"><span class="appleDisc">${icon(symbol)}</span></button>
   <button data-details="${id}" aria-label="${name} controls"><strong>${short}</strong><small></small></button>
  </div>`;
 }
 function group(title,ids){
  const cards=ids.filter(id=>!virtual.includes(id)||helpers.includes(id));
  if(!cards.length)return '';
  const heading=phone&&rooms.includes(title)?'<button data-destination="'+title+'">'+title+icon('More')+'</button>':title;
  return '<section><h3>'+heading+'</h3><div class="appleGrid">'+cards.map(card).join('')+'</div></section>';
 }
 function pictures(ids){
  const matches=ids.map(id=>id==='camera'?{id,name:'Doorbell Camera'}:example?.id===id?example:tiles.find(t=>t.id===id)).filter(Boolean);
  if(ids.includes('camera'))sendToApp('sample:camera');
  if(!matches.length)return '';
  const heading=phone&&view==='Home'?'<button data-action="widgets">Cameras'+icon('More')+'</button>':'Cameras';
  return '<section><h3>'+heading+'</h3><div class="appleCameras">'+matches.map(t=>`
   <button class="applePicture" data-picture-key="${encode(t.id)}" aria-label="Open ${encode(t.name)}">
    <img alt=""><span>Loading widget…</span>
   </button>`).join('')+'</div></section>';
 }
 function stats(){
  const status=[phone&&view==='Home'?['Climate','Climate','Climate']:['Climate','Thermometer','Temperature'],['Lights','StatusLights','Lights'],['Security','LockKeyhole','Security']];
  if(phone&&view==='Home')status.push(['Speakers & TVs','Speaker','Speakers & TVs'],['Energy','Energy','Energy']);
  const rows=view==='Living Room'?status.slice(0,2):view==='Bedroom'?[status[1]]:view==='Front Door'?[status[2],['Motion','Motion','Motion']]:status;
  return `<div class="appleStats" aria-label="Home status">${rows.map(([id,symbol,label])=>`
   <button data-destination="${id}">${icon(symbol)}<span>${label}<small data-status="${id}"></small></span></button>`).join('')}</div>`;
 }
 const scenes='<section><h3>Scenes</h3><div class="appleScenes">'+action('morning','Good Morning','sunrise')+action('night','Good Night','moon')+'</div></section>';
 function render(){
  root.dataset.page=view;
  const title=view==='Home'?'Demo Home':phone&&view==='All widgets'?'Cameras':view;
  root.querySelector('.appleToolbar h2').textContent=title;
  root.querySelector('.homeBack').hidden=tabNames.includes(view);
  for(const tab of tabBar.children)tab.setAttribute('aria-current',tab.dataset.destination===(tabNames.includes(view)?view:'Home')?'page':'false');
  for(const el of root.querySelectorAll('.appleNav button'))el.setAttribute('aria-current',el.dataset.destination===view?'page':'false');
  const other=tiles.filter(t=>!['demo-tile-temperature','tile-home','tile-temperature','tile-doors'].includes(t.id)).map(t=>t.id);
  const homeTiles=example?[example.id,'demo-tile-temperature','tile-home'].filter(id=>id!==example.replaces).slice(0,2):
   [...new Set([featured,...other.slice(-1),'demo-tile-temperature','tile-home'])].filter(id=>tiles.some(t=>t.id===id)).slice(0,2);
  if(view==='Home'){
   body.innerHTML='<div class="homeOverview">'+stats()+pictures(homeTiles)+scenes+group('Favorites',virtual)+'</div>'+group('Living Room',sections['Living Room'].slice(1,5))+
    group('Bedroom',sections.Bedroom.slice(1,3))+group('Front Door',sections['Front Door'].slice(1))+pictures([...other,'demo-tile-temperature','tile-home'].filter(id=>!homeTiles.includes(id)&&!example));
  }else if(view==='Discover'){
   body.innerHTML='<div class="appleExplore"><h3>Explore Demo Home</h3>'+action('widgets','Widgets in Apple Home','PanelsTopLeft')+action('showGuest','Guest Mode','Power')+pageLink('Automation')+pageLink('Living Room')+'</div>';
  }else if(view==='Energy'){
   body.innerHTML='<div class="energyEmpty">'+icon('Energy')+'<h3>No energy data</h3><p>Demo Home has no energy meter.</p>'+pageLink('Home')+'</div>';
  }else if(view==='All widgets'){
   body.innerHTML=pictures([...(example?[example.id]:[]),...tiles.map(t=>t.id),...(phone?['camera']:[])])+(phone?'':action('gallery','Widget gallery','Plus'));
  }else if(view==='Automation'){
   body.innerHTML='<p>Have your accessories react to changes at home.</p><div class="appleRules">'+
    '<button data-action="sunset"><span class="ruleIcons">'+icon('Clock')+icon('Next')+icon('Blinds')+'</span><strong>Schedule: Close Blinds at Sunset</strong><small>1 accessory</small>'+icon('More')+'</button></div>';
  }else{
   const widgets={'Lights':['tile-home'],Climate:['demo-tile-temperature'],Security:['tile-doors','camera']};
   const roomId=roomIds[view];
   const inRoom=roomId?tiles.filter(t=>t.room===roomId).map(t=>t.id):[];
   if(view==='Front Door')inRoom.push('camera');
   const controls=sections[view].slice(1);
   const ids=roomId?[...controls.filter(id=>!virtual.includes(id)),...helpers.filter(id=>helperRooms.get(id)===roomId)]:controls;
   const categories=roomId?[
    ['Climate',ids.filter(id=>['acc-lr-thermo','acc-br-blinds','target-demo'].includes(id))],
    ['Lights',ids.filter(id=>lightIds.includes(id))],
    ['Speakers & TVs',ids.filter(id=>id==='acc-lr-speaker')],
    ['Security',ids.filter(id=>id.startsWith('acc-fd-'))],
    ['Accessories',ids.filter(id=>virtual.includes(id)&&id!=='target-demo')]
   ]:[['Accessories',ids]];
   const groups=phone&&!roomId?rooms.map(room=>[room,ids.filter(id=>devicesById[id][3]===room||virtual.includes(id)&&sections[room].includes(id))]):categories;
   body.innerHTML=(roomId?stats():'')+pictures(widgets[view]||inRoom)+groups.map(([title,list])=>group(title,list)).join('')+
    (view==='Bedroom'||view==='Living Room'?scenes:'');
  }
  refresh();
 }
 function refresh(){
  if(root.hidden)return;
  if(pendingPoint){const key=pendingPoint;pendingPoint='';point(key)}
  for(const button of root.querySelectorAll('[data-picture-key]')){
   const picture=snapshots.get(button.dataset.pictureKey);
   const img=button.querySelector('img');
   if(picture){
    const image=draft&&sheet.contains(button)?draft:picture.image;
    if(img.src!==image)img.src=image;
    img.alt=picture.label;
    button.dataset.loaded='true';
   }
  }
  const lights=view==='Bedroom'?lightIds.slice(2):view==='Living Room'?lightIds.slice(0,2):lightIds;
  const count=lights.filter(active).length;
  for(const status of root.querySelectorAll('[data-status]')){
   status.textContent=({Climate:read('acc-lr-thermo','current_temperature')+(phone?'°':'°C'),Lights:count?count+(phone?' On':' on'):'Off',Security:state('acc-fd-lock')[0],Motion:active('acc-fd-motion')?'Detected':'None','Speakers & TVs':active('acc-lr-speaker')?'Muted':'Paused',Energy:'No data'})[status.dataset.status];
  }
  for(const el of body.querySelectorAll('[data-control]')){
   const id=el.dataset.control;
   const [text,on]=state(id);
   const button=el.querySelector('button');
   const symbol=({
    'acc-fd-lock':on?'LockKeyholeOpen':'LockKeyhole',
    'acc-lr-speaker':on?'Pod':'VolumeX',
    'acc-br-blinds':value(id,'current_position')===0?'Shade':'Blinds',
    'acc-fd-motion':on?'Motion':'bell','mode-demo':on?'Away':'HomeMode'
   })[id]||devicesById[id][1];
   const disc=button.querySelector('.appleDisc');
   if(devicesById[id][4]==='brightness'){
    const colour=tint(id);
    disc.style.backgroundColor=on?colour:'';
    disc.style.color=on?'#563b20b8':'';
   }
   if(id==='acc-lr-thermo')disc.textContent=Number(read(id,'current_temperature')).toFixed(1)+'°';
   else if(disc.dataset.symbol!==symbol){disc.innerHTML=icon(symbol);disc.dataset.symbol=symbol}
   el.dataset.on=String(on);
   if(['motion_detected','target_temperature','virtual_number'].includes(devicesById[id][2]))button.setAttribute('aria-haspopup','dialog');
   else button.setAttribute('aria-pressed',String(on));
   el.querySelector('small').textContent=text;
  }
  if(panel&&devicesById[panel])syncControl(panel);
 }
 // Build each control once. Updates to the shared home change its state
 // without replacing the input under a finger or the keyboard focus.
 const whites=[[450,'Candlelight','#ffae58'],[400,'Warm white','#ffc57b'],[320,'Soft white','#ffdc9e'],[250,'Neutral white','#fff4df'],[190,'Daylight','#f9fcff'],[140,'Cool white','#c5ddff']];
 const colours=[[28,'Amber','#ffb452',75],[45,'Warm white','#ffe196',50],[210,'Cool white','#dceeff',14],[7,'Coral','#ff6351',78],[277,'Violet','#b67dff',65],[214,'Blue','#4697ff',88]];
 const colourList=id=>read(id,'hue')!=null?colours:read(id,'color_temperature')!=null?whites:[];
 function tint(id){
  const list=colourList(id);
  const reading=value(id,list===colours?'hue':'color_temperature');
  const selected=list.find(([v])=>v===reading);
  return selected?.[2]||(list===colours?'hsl('+reading+' '+value(id,'saturation')+'% 68%)':'#ffcf76');
 }
 function pickColour(id,index){
  const list=colourList(id),[v,,,sat]=list[index];
  if(list===colours){
   change(id,v,'hue');change(id,sat,'saturation');
  }else change(id,v,'color_temperature');
  if(!active(id))change(id,true);
 }
 function syncControl(id){
  const [,symbol,key,,prop,min,max]=devicesById[id];
  const [text,on]=state(id);
  const roomTemp=key==='target_temperature';
  const status=sheet.querySelector('output');
  const modes=sheet.querySelector('.homeModes');
  let label=roomTemp?'Current '+read(id,'current_temperature')+'°C':text;
  if(modes){
   const selected=options.get(id).indexOf(read(id));
   const count=Number(selected>=0);
   label=count+' On • '+(modes.children.length-count)+' Off';
   markMode(modes,selected);
  }
  if(status.textContent!==label)status.textContent=label;
  sheet.dataset.on=String(on);
  const switcher=sheet.querySelector('.powerToggle');
  if(switcher){
   const isLock=key==='lock_target_state',enabled=active(id);
   switcher.setAttribute('aria-checked',String(enabled));
   const name=isLock?(enabled?'LockKeyhole':'LockKeyholeOpen'):'OnOff';
   if(switcher.dataset.symbol!==name){
    switcher.querySelector('span').innerHTML=icon(name);
    switcher.dataset.symbol=name;
   }
  }
  const slider=sheet.querySelector('[role=slider]');
  if(!slider)return;
  const n=value(id,prop),fraction=(n-min)/(max-min);
  const display=(!on&&(prop==='brightness'||prop==='volume'))?0:n;
  slider.setAttribute('aria-valuenow',String(display));
  slider.setAttribute('aria-valuetext',roomTemp?n+'°C':prop==='target_position'?n+'% closed':text);
  if(roomTemp){
   const mode=value(id,'heating_cooling_target');
   for(const btn of sheet.querySelectorAll('[data-mode]'))btn.setAttribute('aria-pressed',String(mode===Number(btn.dataset.mode)));
   slider.style.setProperty('--angle',(fraction*270-135)+'deg');
   slider.querySelector('b').textContent=mode?n.toFixed(1)+'°':'Off';
   slider.querySelector('small').textContent=['','Heat to','Cool to','Auto'][mode];
   sheet.querySelector('[data-step="-1"]').disabled=n<=min;
   sheet.querySelector('[data-step="1"]').disabled=n>=max;
  }else{
   slider.style.setProperty('--amount',(display!==n?0:fraction*100)+'%');
   if(prop==='brightness'){
    slider.style.setProperty('--tint',tint(id));
    const list=colourList(id),chosen=value(id,list===colours?'hue':'color_temperature');
    for(const btn of sheet.querySelectorAll('[data-swatch]'))btn.setAttribute('aria-pressed',String(list[Number(btn.dataset.swatch)][0]===chosen));
   }
   const mute=sheet.querySelector('[data-toggle]');
   if(mute){
    mute.setAttribute('aria-pressed',String(on));
    mute.setAttribute('aria-label',prop==='volume'?(on?'Mute':'Unmute'):(on?'Turn off':'Turn on'));
    const glyph=prop==='volume'?(on?'Volume':'VolumeX'):symbol;
    if(mute.dataset.symbol!==glyph){mute.innerHTML=icon(glyph);mute.dataset.symbol=glyph}
   }
  }
 }
 function nav(open){
  shell.classList.toggle('navOpen',open);
  root.querySelector('[data-action=nav][aria-expanded]').setAttribute('aria-expanded',String(open));
 }
 function dismiss(focus=false,slide=false){
  if(focus&&!overlay.hidden&&!motion.matches&&!closing&&sheet.animate){
   const end=slide?{transform:'translateY(104%)'}:originFrame();
   closing=sheet.animate([{opacity:1,transform:sheet.style.transform||'none'},end],{duration:175,easing:'cubic-bezier(.3,0,.75,.55)'});
   closing.onfinish=()=>dismiss(true);
   return;
  }
  if(closing){closing.onfinish=null;closing.cancel();closing=null}
  clearInterval(cameraTimer);cameraTimer=null;
  pull=null;
  sheet.style.removeProperty('transform');
  handoff.hidden=true;
  delete handoff.dataset.action;
  sheet.getAnimations().forEach(a=>a.cancel());
  nav(false);overlay.hidden=true;panel='';selected='';draft=null;shell.inert=false;
  changed();
  if(focus&&returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
  returnFocus=null;
 }
 function escape(){
  if(!overlay.hidden){dismiss(true);return true}
  if(shell.classList.contains('navOpen')){nav(false);return true}
  return false;
 }
 function point(key){
  for(const el of body.querySelectorAll('.spotlight'))el.classList.remove('spotlight');
  const el=[...body.querySelectorAll('[data-control],[data-picture-key],[data-action]')].find(b=>[b.dataset.control,b.dataset.pictureKey,b.dataset.action].includes(key));
  if(!el)return;
  el.classList.add('spotlight');
  reveal(el);
  clearTimeout(highlight);highlight=setTimeout(()=>el.classList.remove('spotlight'),4200);
 }
 function reveal(el){
  if(!body.contains(el)||root.hidden)return;
  const rect=el.getBoundingClientRect(),viewport=body.getBoundingClientRect();
  const bottom=phone?Math.min(viewport.bottom,tabBar.getBoundingClientRect().top-8):viewport.bottom;
  if(rect.top<viewport.top+5||rect.bottom>bottom-5)body.scrollTop+=rect.top-viewport.top-(bottom-viewport.top-rect.height)/2;
 }
 body.addEventListener('focusin',e=>{
  if(phone&&e.target.matches('button:focus-visible'))reveal(e.target.closest('.appleCard')||e.target);
 });
 function navigate(next,key,back=false){
  dismiss();
  if(view==='Home')homeOffset=body.scrollTop;
  pendingPoint='';
  view=next;
  render();
  changed();
  body.scrollTop=back?homeOffset:0;
  if(key)point(key);
 }
 // Keep the Homecast editor outside the Home window. The picture and
 // accessory controls inside it only operate on the sample home.
 const handoff=document.createElement('button');
 let closing=null;
 function originFrame(){
  if(phone&&sheet.classList.contains('controlSheet'))return {transform:'translateY(104%)'};
  if(phone&&sheet.classList.contains('popoverSheet'))return {opacity:0,transform:'scale(.7)'};
  const a=returnFocus?.closest?.('.appleCard,.applePicture')?.getBoundingClientRect();
  const b=sheet.getBoundingClientRect();
  const dx=a?a.left+a.width/2-b.left-b.width/2:0;
  const dy=a?a.top+a.height/2-b.top-b.height/2:12;
  const scale=a&&sheet.classList.contains('viewerSheet')?a.width/b.width:.83;
  return {opacity:0,transform:'translate('+dx+'px,'+dy+'px) scale('+scale+')'};
 }
 handoff.className='appleHandoff';
 handoff.hidden=true;
 root.after(handoff);
 handoff.onclick=()=>actions[handoff.dataset.action]();
 function dialog(title,markup,id='options',layout='menu',link){
  if(closing)dismiss();
  if(overlay.hidden)returnFocus=page.activeElement;
  panel=id;
  handoff.hidden=!link;
  if(link){
   handoff.dataset.action=link[0];
   handoff.innerHTML='<img alt="" src="'+$('.brand img').src+'">'+link[1];
  }else delete handoff.dataset.action;
  overlay.dataset.layout=layout;
  sheet.className='appleSheet '+layout+'Sheet'+(devicesById[id]?.[2]==='virtual_mode'?' modePanel':'');
  const close='<button data-action="dismiss" aria-label="Close controls">'+icon('x')+'</button>';
  const heading='<h3 id="sheetHeading">'+encode(title)+'</h3>';
  sheet.innerHTML=close+(layout==='menu'||layout==='popover'?heading+markup:markup.replace('<!--heading-->',()=>heading));
  shell.inert=true;overlay.hidden=false;sheet.scrollTop=0;
  changed();
  refresh();
  sheet.focus({preventScroll:true});
  sheet.getAnimations().forEach(a=>a.cancel());
  if(!motion.matches&&sheet.animate){
   sheet.animate([originFrame(),{opacity:1,transform:'none'}],{duration:260,easing:'cubic-bezier(.18,.8,.25,1)'});
  }
 }
 function details(id){
  const [name,symbol,key,location,prop,min,max]=devicesById[id];
  const room=helperRooms.get(id);
  const roomName=({'room-bedroom':'Bedroom','room-living-room':'Living Room','room-front-door':'Front Door'})[room]||(virtual.includes(id)?'Demo Home':location);
  const title='<header><small>'+encode(roomName)+'</small><!--heading--><output aria-live="polite"></output></header>';
  const label=prop==='brightness'?'Brightness':prop==='volume'?'Volume':prop==='target_position'?'Blinds closed':name;
  const attr='role="slider" tabindex="0" aria-label="'+encode(label)+'" aria-valuemin="'+(prop==='brightness'?0:min)+'" aria-valuemax="'+max+'"';
  let control='',footer='',link=helperKeys[id]?['configure','Edit in Homecast']:null;
  if(key==='virtual_mode'){
   control=modeSwitches(options.get(id));
   footer='<button class="modeSettings" data-action="configure" aria-label="Edit '+encode(name)+' in Homecast" title="Edit in Homecast">'+icon('HomeSettings')+'</button>';
   link=null;
  }else if(key==='motion_detected'){
   control='<div class="motionStatus">'+icon('Motion')+'</div>';
   link=['motion','Open motion alert'];
  }else if(key==='target_temperature'){
   control='<div class="dial" '+attr+'><div class="dialRing"><i></i></div><small></small><b></b></div>'+
    '<div class="dialSteps"><button aria-label="Lower temperature" data-step="-1">'+icon('Minus')+'</button><button aria-label="Raise temperature" data-step="1">'+icon('Plus')+'</button></div>';
   footer='<div class="hvac">'+['Off','Heat','Cool','Auto'].map((v,i)=>'<button data-mode="'+i+'">'+v+'</button>').join('')+'</div>';
  }else if(prop){
   const sound=prop==='volume',dimmer=prop==='brightness';
   control='<div class="homeLevel"><div class="levelTrack" aria-orientation="vertical" '+attr+'><span></span></div>'+
     (dimmer||sound?'<button class="levelGlyph" data-toggle="'+id+'"></button>':'<span class="levelGlyph">'+icon(symbol)+'</span>')+'</div>';
   const palette=colourList(id);
   if(palette.length)footer='<div class="lightPresets">'+palette.map(([,label,colour],i)=>
    '<button data-swatch="'+i+'" aria-label="'+label+'" style="--colour:'+colour+'"></button>').join('')+'</div>';
  }else{
   control='<button class="powerToggle toggleRail" role="switch" aria-label="'+encode(key==='lock_target_state'?'Door locked':name)+'" data-toggle="'+id+'"><span></span></button>';
  }
  dialog(name,title+'<div class="controlSurface" data-type="'+(prop||key)+'">'+control+'</div>'+footer,id,'control',link);
 }
 function openPicture(id){
  const camera=id==='camera';
  const item=camera?{name:'Front Door'}:id===example?.id?example:tiles.find(t=>t.id===id);
  if(!item)return;
  const frame='<div class="'+(camera?'doorCamera':'fullPicture')+'" data-picture-key="'+encode(id)+'"><img draggable="false" alt=""></div>';
  const bar='<header><!--heading-->'+(camera?'<span>LIVE</span>':'')+'</header>'+
   '<button data-action="zoom" aria-label="Zoom in" aria-pressed="false">'+icon('Fill')+'</button>';
  dialog(item.name,frame+bar,camera?'camera':'tile','viewer',camera?null:['editTile',id==='custom'?'Return to editor':'Edit in Homecast']);
  if(camera){
   sendToApp('sample:camera');
   cameraTimer=setInterval(()=>{
    if(!root.hidden&&!document.hidden)sendToApp('sample:camera');
   },350);
  }
 }
 function illustrate(key,theme){
  if(example)snapshots.delete(example.id);
  const id='example-'+(++request);
  const replaces=['day','week'].includes(key)?'demo-tile-temperature':'tile-home';
  example={id,replaces,name:tileNames[key],key,theme};
  snapshots.set(id,matchingTile(theme,key)||{image:src(tileKey(theme,key)),label:example.name});
  sendToApp({event:'sample:illustrate',id,program:programs[key],theme});
  navigate('Home',id);
 }
 function custom(image){
  if(example)snapshots.delete(example.id);
  example={id:'custom',name:'Your widget',replaces:'demo-tile-temperature'};
  snapshots.set('custom',{image,label:example.name});
  navigate('Home','custom');
 }
 function discardDraft(){
  if(example?.id!=='custom')return;
  snapshots.delete('custom');example=null;render();
 }
 function clearExample(){
  if(!example)return;
  snapshots.delete(example.id);
  example=null;
  sendToApp({event:'sample:illustrate'});
  render();
 }
 function receive(data){
  if(data==='hc:ready'){
   ready=true;queue.forEach(sendToApp);queue=[];refresh();
  }
  if(data?.event==='hc:tile'&&!data.src){draft=null;discardDraft()}
  if(data?.event==='sample:camera'&&typeof data.image==='string'&&data.image.startsWith('data:image/jpeg;base64,')){
   snapshots.set('camera',{image:data.image,label:'Front door in the Homecast demo'});refresh();
  }
  if(data?.event==='sample:published'){
   const publication=JSON.stringify(data);
   if(publication===lastPublication)return;
   const newTile=data.tiles.find(next=>!tiles.some(t=>t.id===next.id));
   const newHelper=data.helpers.find(next=>!helpers.includes(next.id));
   if(lastPublication&&(newTile||newHelper)){
    if(newTile)featured=newTile.id;
    example=null;
    pendingPoint=(newTile||newHelper).id;
    view='Home';
   }
   lastPublication=publication;
   tiles=data.tiles;
   helpers=[];
   for(const helper of data.helpers){
    const {id,name,type,initialValue}=helper;
    if(!/^[a-zA-Z0-9_-]+$/.test(id)||id.startsWith('acc-'))continue;
    const spec=({input_boolean:['Power','power_state'],input_select:['House','virtual_mode'],input_number:['SlidersHorizontal','virtual_number']})[type];
    if(!spec)continue;
    if(!virtual.includes(id))virtual.push(id);
    helpers.push(id);
    helperKeys[id]=true;
    helperRooms.set(id,helper.roomId);
    if(helper.options?.length)options.set(id,helper.options);
    const bounds=type==='input_number'?['virtual_number',Number(helper.min),Number(helper.max),Number(helper.step)||1,encode(helper.unit||'')]:[];
    devicesById[id]=[name,...spec,'Virtual accessory',...bounds];
    const k=id+'/'+spec[1];
    if(!readings.has(k))readings.set(k,{id,key:spec[1],value:String(initialValue)});
   }
   const scroll=pendingPoint?0:body.scrollTop;
   render();body.scrollTop=scroll;
   if(example)point(example.id);
  }
  if(data?.event==='sample:picture'&&typeof data.image==='string'&&data.image.length<8000000&&/^data:image\/(png|svg\+xml)[;,]/.test(data.image)){
   if(data.id.startsWith('example-')&&data.id!==example?.id)return;
   snapshots.set(data.id,data);
   if(data.id===example?.id&&example.key)displayLiveTile(example.theme,example.key,data);
   else {
    const tile=tiles.find(t=>t.id===data.id);
    if(tile?.theme==='ember'&&!tile.week)updateDefaultPicture(data);
   }
   refresh();
  }
 }
 function apply(id,on){
  const next=id==='guest-demo'?on:id==='mode-demo'?(on?'Away':'Home'):on?21:20;
  change(id,next);
 }
 const actions={
  dismiss:()=>dismiss(true),
  zoom:()=>{
   const zoom=sheet.classList.toggle('zoomed');
   const btn=sheet.querySelector('[data-action=zoom]');
   btn.innerHTML=icon(zoom?'Fit':'Fill');
   btn.setAttribute('aria-pressed',String(zoom));
   btn.setAttribute('aria-label',zoom?'Zoom out':'Zoom in');
  },
  nav:()=>nav(!shell.classList.contains('navOpen')),
  morning:()=>{sendToApp('sample:morning');tell('Good Morning ran')},
  night:()=>{sendToApp('sample:night');tell('Good Night ran')},
  sunset:()=>dialog('Close Blinds at Sunset','<p>At sunset, close the bedroom blinds.</p>'+action('runSunset','Run now','Blinds')+action('editSunset','Open automation','Settings2'),'sunset'),
  runSunset:()=>{change('acc-br-blinds',100);navigate('Bedroom','acc-br-blinds');tell('Closing bedroom blinds')},
  editSunset:()=>bridge.open('routines'),
  motion:()=>bridge.open('motion'),
  configure:()=>bridge.editor({event:'sample:helper',id:panel}),
  add:()=>dialog('Add to Apple Home',action('gallery','Widget gallery','PanelsTopLeft')+action('accessory','Virtual accessory','toggle-right')),
  gallery:()=>bridge.editor('sample:gallery'),accessory:()=>bridge.editor({event:'sample:helper'}),
  editTile:()=>{
   const id=sheet.querySelector('[data-picture-key]').dataset.pictureKey;
   dismiss();
   if(id==='custom')bridge.cast();
   else if(id===example?.id)bridge.open('selectedTile',{widget:example});
   else bridge.edit(id);
  },
  intercom:()=>dialog('Intercom','<p>Intercom sends a voice message to the HomePod in the Living Room. This demo leaves your microphone off.</p>'+pageLink('Living Room')),
  menu:()=>{
   if(!phone)return dialog('Demo Home',pageLink('Home')+pageLink('Automation')+action('widgets','All widgets','PanelsTopLeft')+action('restore','Reset devices','RotateCcw'));
   const items=rooms.map((name,i)=>link(name,name,['LivingRoom','Bedroom','Entry'][i])).join('');
   dialog('Demo Home',link('Home','Home','HomeTab')+action('widgets','Cameras','CameraGroup')+
    '<h4>Rooms</h4>'+items+'<hr>'+action('restore','Reset devices','RotateCcw'),'phoneMenu','popover');
  },
  showGuest:()=>{navigate('Home','guest-demo');details('guest-demo')},
  widgets:()=>navigate('All widgets'),
  restore:()=>{
   syncReadings([...initial.values()]);
   clearExample();navigate('Home');tell('Device settings restored');
  }
 };
 const initial=new Map(opening.readings.map(row=>[row.id+'/'+row.key,row]));
 function adjust(id,n){
  const [,,,,prop,min,max,step]=devicesById[id];
  const clipped=Math.max(min,Math.min(max,min+Math.round((n-min)/step)*step));
  if(prop==='brightness'&&n<.5){change(id,false);return}
  change(id,Number(clipped.toFixed(6)),prop);
  if(prop==='target_temperature'&&!value(id,'heating_cooling_target'))change(id,1,'heating_cooling_target');
  if(prop==='brightness'&&!active(id))change(id,true);
  if(prop==='volume'&&active(id))change(id,false);
 }
 function drag(slider,e){
  const b=slider.getBoundingClientRect();
  const [,,,,prop,min,max]=devicesById[panel];
  let fraction=(e.clientY-b.top)/b.height;
  if(prop==='target_temperature'){
   const x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2;
   if(Math.hypot(x,y)<b.width*.27)return;
   fraction=(Math.atan2(x,-y)*180/Math.PI+135)/270;
  }else if(prop!=='target_position')fraction=1-fraction;
  const low=prop==='brightness'?0:min;
  adjust(panel,low+(max-low)*Math.min(1,Math.max(0,fraction)));
 }
 // A tap toggles the switch. A drag settles the thumb in the chosen half.
 let press=null,dragged=null,pull=null;
 bindModeSwitches(sheet,index=>change(panel,options.get(panel)[index]));
 // Drag down on the sheet background. Dimmers and switches own their own
 // vertical gestures, and a tap on the camera still toggles its zoom.
 function finishPull(e){
  if(pull?.id!==e.pointerId)return;
  const {dy}=pull;
  pull=null;
  if(e.type==='pointerup'&&dy>Math.min(78,sheet.offsetHeight*.16)){
   dismiss(true,true);
   return;
  }
  if(dy&&!motion.matches)sheet.animate([{transform:sheet.style.transform},{transform:'none'}],{duration:160,easing:'ease-out'});
  sheet.style.removeProperty('transform');
 }
 sheet.addEventListener('pointerup',finishPull);
 sheet.addEventListener('pointercancel',finishPull);
 sheet.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  dragged=null;
  if(phone&&sheet.matches('.viewerSheet,.controlSheet')&&!e.target.closest('button,[role=slider]')&&!closing){
   pull={id:e.pointerId,y:e.clientY,dy:0};
   return;
  }
  const rail=e.target.closest('.powerToggle');
  if(rail){
   rail.setPointerCapture(e.pointerId);
   press={rail,y:e.clientY};
   return;
  }
  const slider=e.target.closest('[role=slider]');
  if(!slider)return;
  slider.focus({preventScroll:true});
  slider.setPointerCapture(e.pointerId);
  drag(slider,e);
 });
 sheet.addEventListener('pointermove',e=>{
  if(pull?.id===e.pointerId){
   pull.dy=Math.max(0,e.clientY-pull.y);
   if(pull.dy>6&&!sheet.hasPointerCapture(e.pointerId))sheet.setPointerCapture(e.pointerId);
   if(sheet.hasPointerCapture(e.pointerId))sheet.style.transform='translateY('+pull.dy+'px)';
   return;
  }
  if(press?.rail.hasPointerCapture(e.pointerId)){
   const {rail,y}=press;
   if(!dragged&&Math.abs(y-e.clientY)<5)return;
   dragged=rail;
   const rect=rail.getBoundingClientRect();
   const distance=rect.height-rect.width;
   press.travel=Math.min(distance,Math.max(0,rect.bottom-rect.width/2-e.clientY));
   const thumb=rail.firstElementChild;
   thumb.style.transition='none';
   thumb.style.transform='translateY(-'+press.travel+'px)';
   return;
  }
  if(e.target.matches('[role=slider]')&&e.target.hasPointerCapture(e.pointerId))drag(e.target,e);
 });
 sheet.addEventListener('lostpointercapture',e=>{
  if(press?.rail!==e.target)return;
  press.rail.firstElementChild.removeAttribute('style');
  press=null;
 });
 sheet.addEventListener('pointerup',e=>{
  if(!press||dragged!==press.rail)return;
  const {rail,travel}=press;
  const enable=travel>(rail.offsetHeight-rail.offsetWidth)/2;
  if(enable!==active(panel))toggle(panel);
 });
 sheet.addEventListener('keydown',e=>{
  if(!e.target.matches('[role=slider]'))return;
  const [,,,,prop,,,step]=devicesById[panel];
  const n=Number(e.target.getAttribute('aria-valuenow'));
  const dy=prop==='target_position'?-step:step;
  const next=({ArrowUp:n+dy,ArrowDown:n-dy,ArrowRight:n+step,ArrowLeft:n-step,
   Home:Number(e.target.getAttribute('aria-valuemin')),End:Number(e.target.getAttribute('aria-valuemax'))})[e.key];
  if(next===undefined)return;
  e.preventDefault();
  adjust(panel,next);
 });
 root.addEventListener('click',e=>{
  forgetSelection();
  if(e.target===overlay)return dismiss(true);
  if(e.target.closest('.fullPicture,.doorCamera'))return actions.zoom();
  const btn=e.target.closest('button');
  if(!btn)return;
  if(btn===dragged&&e.detail){dragged=null;return}
  const {action,destination,toggle:toggleId,details:detail,pictureKey}=btn.dataset;
  if(btn.dataset.groupToggle){
   const links=root.querySelector('[data-nav-group="'+btn.dataset.groupToggle+'"]');
   links.hidden=!links.hidden;
   btn.setAttribute('aria-expanded',String(!links.hidden));
  }
  else if(btn.hasAttribute('data-swatch'))pickColour(panel,Number(btn.dataset.swatch));
  else if(btn.hasAttribute('data-step'))adjust(panel,value(panel)+Number(btn.dataset.step)*devicesById[panel][7]);
  else if(btn.hasAttribute('data-mode'))change(panel,btn.dataset.mode,'heating_cooling_target');
  else if(action==='add'&&view==='Automation')bridge.open('routines');
  else if(action)actions[action]?.();
  else if(destination==='Motion')details('acc-fd-motion');
  else if(destination)navigate(destination,undefined,phone&&btn.classList.contains('homeBack'));
  else if(toggleId){
   toggle(toggleId);
   if(!panel&&virtual.includes(toggleId)){selected=toggleId;changed()}
  }
  else if(detail)details(detail);
  else if(pictureKey)openPicture(pictureKey);
 });
 receive(opening.publication);
 for(const data of snapshots.values())updateDefaultPicture(data);
 return {refresh,navigate,dismiss,details,escape,illustrate,custom,previewDraft,destination,clearExample,apply,setPhone,reveal,feature,receive(data){
  if(data?.event==='sample:start')for(const row of data.readings)initial.set(row.id+'/'+row.key,row);
  receive(data);
 }};
}
// One switcher stays in place while a feature is open. The two app views keep
// their state, and an editor can stay mounted while its snapshot is inspected.
function createStage(){
 demo.classList.add('switched');
 demo.insertAdjacentHTML('afterbegin',`
  <div id="demoDeck">
   <div id="demoSizer"><div id="demoSurface"></div></div>
   <div id="guideSlot"><aside id="demoHint" hidden aria-live="polite">
    <h3></h3><p></p><div id="hintTools" hidden></div>
   </aside></div>
   <div class="stageBar">
    <div class="demoSwitch">
     <div role="group" aria-label="Choose a demo app" class="appTabs">
      <button data-app="apple" aria-controls="appleWorkspace" aria-label="Apple Home">
       <span class="appName"><img alt="" src="/interactive/home-macos.png">Apple Home</span>
      </button>
      <button data-app="cast" aria-controls="homeDashboard" aria-label="Homecast">
       <span class="appName"><img alt="" src="${$('.brand img').src}">Homecast</span>
      </button>
     </div>
     <div class="viewModes" role="group" aria-label="Demo layout">
      <button data-screen="mobile" aria-label="Mobile view" title="Mobile view">${icon('Smartphone')}</button>
      <button data-screen="desktop" aria-label="Horizontal view" title="Horizontal view">${icon('Monitor')}</button>
     </div>
    </div>
    <div id="appPlatforms" role="status" aria-label="Supported platforms"></div>
   </div>
  </div>
  <section id="appleWorkspace" aria-label="Interactive Apple Home preview"></section>
 `);
 const area=$('#appleWorkspace');
 $('#demoSurface').append(area,connection,preview);
 // Guided views use exactly the same app window as the opening dashboard.


 $('#hintTools').append($('#editAlert'),$('#resetView'));
 const app=createAppleDemo(area,{open:go,edit,editor,screen:key=>report(area,key),cast:()=>tour?showTour('cast'):choose('cast')});
 const tabs=all('.appTabs button');
 const origin=()=>returnTo?.closest('.section,.finish');
 // Treat a visit from the feature list as one history step.
 let hasVisit=false;
 function visit(section){
  const state={...history.state,hcFeature:section.id||'finish',app:current};
  if(!hasVisit)history.scrollRestoration='manual';
  const params=new URLSearchParams({feature:section.id});
  if(preference)params.set('screen',preference);
  if(section.id==='tiles')params.set('style',section.dataset.style);
  if(section.id==='agent')params.set('agent',$('#agentPicture').dataset.choice);
  for(const group of section.querySelectorAll('[data-group]:not([hidden])')){
   const choice=group.querySelector('[aria-pressed=true]');
   if(choice)params.set(group.dataset.group,choice.dataset.view);
  }
  const href=section.classList.contains('finish')?'#demo':'?'+params+'#demo';
  if(hasVisit)history.replaceState(state,'',href);
  else history.pushState(state,'',href);
  hasVisit=true;
 }
 addEventListener('popstate',event=>{
  if(event.state?.hcFeature){
   hasVisit=true;
   openFeature(event.state.hcFeature);
  }else if(hasVisit){
   hasVisit=false;
   close();
  }
 });
 let current=designQuery.get('app')==='apple'?'apple':'cast';
 let device='',liveEditorTile=null,pendingEditor=null,editing=false;
 const sizer=$('#demoSizer'),surface=$('#demoSurface');
 const hint=$('#demoHint');
 const screenButtons=all('[data-screen]');
 const smallWindow=matchMedia('(max-width:819px), (orientation:portrait) and (max-width:899px), (pointer:coarse) and (max-height:480px) and (max-width:1000px)');
 // Leave space for readable controls, the gap and a short paragraph.
 // The phone needs less room than the horizontal dashboard.
 const beside={mobile:matchMedia('(min-width:600px)'),desktop:matchMedia('(min-width:820px)')};
 const placeGuide=()=>demo.classList.toggle('sideGuide',beside[demo.dataset.device].matches);
 for(const query of Object.values(beside))query.addEventListener('change',placeGuide,{signal});
 // Allow for wrapping in the headline and platform list. The opening view
 // and the guided view reserve the same amount of space around the app.
 const surrounding=[$('header.bar'),$('.hero'),$('.stageBar')];
 const chromeSize=observe(ResizeObserver,()=>{
  const chrome=surrounding.reduce((height,el)=>height+el.offsetHeight,0);
  demo.style.setProperty('--opening-space',chrome+34+'px');
 });
 for(const el of surrounding)chromeSize.observe(el,{box:'border-box'});
 const layout=designQuery.get('screen');
 const initialScreen=({ios:'mobile',horizontal:'desktop',tablet:'desktop'})[layout]||layout;
 let tour=null,preference=['mobile','desktop'].includes(initialScreen)?initialScreen:'',sequence=0;
 // A narrow browser can still show the actual desktop layout. Only scale
 // down the inner surface, leaving the explanation and toolbar at text size.
 function fitScreen(){
  const width=sizer.getBoundingClientRect().width;
  const scaled=demo.dataset.device==='desktop'&&width>0&&width<770;
  surface.classList.toggle('fitted',scaled);
  const factor=scaled?width/1024:1;
  surface.style.setProperty('--fit',factor);
  sizer.style.height=scaled?'min(var(--window-h),'+Math.ceil(factor*680)+'px)':'';
  if(scaled)surface.style.setProperty('--window-h',Math.floor(sizer.clientHeight/factor)+'px');
  else surface.style.removeProperty('--window-h');
  resizeDemo();
 }
 // Fitting a wide view changes the sizer's own height. Apply it after the
 // resize delivery so rotating the device can't trigger an observer loop.
 observe(ResizeObserver,()=>requestAnimationFrame(()=>{
  const priorFit=surface.style.getPropertyValue('--fit');
  fitScreen();
  if(current==='cast'&&!hint.hidden&&surface.style.getPropertyValue('--fit')!==priorFit)refreshGuide();
 })).observe(sizer);
 function screen(mode){
  demo.dataset.device=mode||preference||(smallWindow.matches?'mobile':'desktop');
  placeGuide();
  app.setPhone(demo.dataset.device==='mobile');
  for(const button of screenButtons)button.setAttribute('aria-pressed',String(demo.dataset.device===button.dataset.screen));
  fitScreen();
 }
 for(const button of screenButtons)button.onclick=()=>{
  preference=button.dataset.screen;
  screen(preference);
  refreshGuide();
 };
 smallWindow.addEventListener('change',()=>{if(!preference){screen();refreshGuide()}},{signal});
 screen();
 function unmark(){
  ++sequence;
  for(const el of demo.querySelectorAll('.featureFocus'))el.classList.remove('featureFocus');
  for(const iframe of [frame,dashboards.get(heroDashboard)?.app])send(iframe,{event:'sample:focus'});
 }
 // Describing a screen never navigates. The other app follows only on a
 // deliberate tab switch or when a feature link starts a walkthrough.
 const screens=new WeakMap();
 screens.set(area,app.feature());
 const front=()=>current==='apple'?area:preview.hidden?dashboards.get(heroDashboard)?.app:frame;
 let leaveTimer,hideTimer;
 function hideGuide(){
  clearTimeout(leaveTimer);
  clearTimeout(hideTimer);
  unmark();
  demo.classList.remove('hasHint');
  hint.classList.remove('visible');
  hint.inert=true;
  const finish=()=>{hint.hidden=true};
  if(motion.matches)finish();
  else hideTimer=setTimeout(finish,390);
 }
 function report(source,key){
  const previous=screens.get(source);
  if(!source||typeof key!=='string'||previous===key)return;
  screens.set(source,key);
  if(front()!==source)return;
  // A guided screen can arrive after its asynchronous editor has mounted.
  // Seeing it arrive is not a departure from the original walkthrough.
  if(tour){
   const requested=current==='apple'?tour.home.focus:tour.cast.focus;
   if(current==='apple'){
    if(requested==='picture'&&key==='picture-'+tour.apple.tile)return refreshGuide();
    if(tour.key==='native'&&key==='sunset')return refreshGuide();
    if(requested==='card'&&key==='other-'+tour.apple.id)return;
   }else{
    // Presets mount the gallery before the editor. Going back to the
    // gallery from an open editor is a real change of screen.
    if(requested==='widget'&&key==='gallery'&&previous!=='widget')return;
    // A hidden dashboard can still report the previous visit's reset just
    // before it enters the requested room. Keep the paired guide through it.
    if(requested==='dashboard'&&key===''){
     const visit=tour;
     clearTimeout(leaveTimer);
     leaveTimer=setTimeout(()=>{
      if(tour===visit&&front()===source&&screens.get(source)===''){
       tour=null;
       hideGuide();
      }
     },280);
     return;
    }
    if(key===requested||key==='livingRoom'&&requested==='dashboard'||
       requested==='api'&&key==='api-'+apiSamples[tour.api][0]||
       requested==='message'&&key==='notifyEdit'||
       requested==='history'&&key==='historyDetail')return;
   }
   tour=null;
  }
  refreshGuide();
 }
 function refreshGuide(){
  const apple=current==='apple',source=front();
  const key=apple?app.feature():screens.get(source);
  const guide=tour||discoveredFeature(key,apple);
  clearTimeout(leaveTimer);
  if(!guide){
   // Open on entry, but tolerate transitions between nested screens.
   if(!hint.hidden)leaveTimer=setTimeout(hideGuide,280);
   return;
  }
  clearTimeout(hideTimer);
  unmark();
  const revision=sequence;
  const note=apple?guide.home:guide.cast;
  const {title,text}=note.focus==='dashboard'?note[demo.dataset.device]:note;
  if(hint.querySelector('h3').textContent!==title)hint.querySelector('h3').textContent=title;
  if(hint.querySelector('p').textContent!==text)hint.querySelector('p').textContent=text;
  $('#hintTools').hidden=apple||preview.hidden||!tour;
  hint.inert=false;
  hint.hidden=false;
  demo.classList.add('hasHint');
  fitScreen();
  function reveal(){
   if(revision!==sequence)return;
   if(scrollFrame)return requestAnimationFrame(reveal);
   if(!apple&&!preview.hidden&&host.getAttribute('aria-busy')==='true')return;
   hint.classList.add('visible');
   let target;
   if(note.focus==='tabs')target=$('.appTabs');
   else if(note.focus==='dashboard')target=$('.viewModes');
   else if(apple){
    if(note.focus==='control')target=area.querySelector('.appleOverlay:not([hidden]) .controlSurface > :first-child');
    if(note.focus==='picture')target=area.querySelector('.appleOverlay:not([hidden]) .viewerSheet')||area.querySelector('.applePicture');
    if(!target&&guide.apple?.id)target=area.querySelector('.appleBody [data-control="'+guide.apple.id+'"],.appleBody [data-action="'+guide.apple.id+'"]');
   }else if(note.focus){
    // A phone can show the wide app scaled down to a third of its size.
    // Include both the outer fit and the embedded dashboard's own scale.
    const scale=source?.offsetWidth?source.getBoundingClientRect().width/source.offsetWidth:1;
    send(source,{event:'sample:focus',key:note.focus,manual:!tour,scale});
   }
   if(target){
    if(apple&&tour&&area.contains(target))app.reveal(target);
    target.classList.remove('spotlight');
    target.classList.add('featureFocus');
   }
  }
  requestAnimationFrame(reveal);
 }
 area.addEventListener('pointerdown',()=>{
  for(const el of area.querySelectorAll('.featureFocus'))el.classList.remove('featureFocus');
 },true);
 function showApple(){
  const {room,id,tile,detail}=tour.apple;
  app.dismiss();
  if(tile)app.illustrate(tile,tour.theme);
  else{
   app.navigate(room,id);
   if(detail)app.details(id);
  }
  screens.set(area,app.feature());
  tour.appleReady=true;
 }
 function sendEditor(request){
  editing=true;
  const dashboard=dashboards.get(heroDashboard);
  if(dashboard?.ready)send(dashboard.app,request);
  else pendingEditor=request;
 }
 function showCast(){
  const {key,api,tile,theme}=tour;
  if(key==='home'||key==='weekRoom'){
   sendEditor({event:'sample:preset',theme,program:programs[tile]});
  }else if(key==='dashboard'){
   device=demo.dataset.device;
   focusDevice();
  }else if(key==='helper'){
   sendEditor({event:'sample:show',id:tour.apple.id});
  }else if(['appleOverview','castOverview'].includes(key)){
   send(dashboards.get(heroDashboard)?.app,'sample:top');
  }else{
   preview.hidden=false;
   if(key==='api')openAPI(api);
   else openApp({view:key==='native'?'routines':key});
  }
  tour.castReady=true;
 }
 function showTour(tab){
  if(tab==='cast'&&!tour.castReady)showCast();
  choose(tab);
  if(tab==='apple'){
   if(!tour.appleReady)showApple();
   else if(tour.apple.tile&&liveEditorTile&&tour.editorPicture!==liveEditorTile){
    tour.editorPicture=liveEditorTile;
    if(!app.previewDraft(liveEditorTile))app.custom(liveEditorTile);
    screens.set(area,app.feature());
   }
  }
  refreshGuide();
 }
 function focus(previousTop){
  // If a larger demo was mounted above the viewport, retain the visible
  // section in exactly the same place before the first animation frame.
  if(previousTop!==undefined&&returnTo?.isConnected){
   const shift=returnTo.getBoundingClientRect().top-previousTop;
   if(Math.abs(shift)>0.5)window.scrollBy({top:shift,behavior:'instant'});
  }
  const y=demo.getBoundingClientRect().top+scrollY-12;
  scrollPage(y);
  const target=current==='apple'&&!area.querySelector('.appleOverlay').hidden
   ?area.querySelector('.appleSheet'):tabs.find(b=>b.dataset.app===current);
  target?.focus({preventScroll:true});
 }
 function choose(key,describe=true){
  current=key;
  demo.dataset.surface=key;
  const apple=key==='apple';
  $('#appPlatforms').textContent=apple?'iOS · iPadOS · macOS':'iOS · iPadOS · macOS · Android · Windows · Linux · Web';
  area.hidden=!apple;
  connection.inert=apple||!preview.hidden;
  preview.inert=apple;
  $('#hintTools').hidden=apple||preview.hidden;
  for(const tab of tabs){
   tab.setAttribute('aria-pressed',String(tab.dataset.app===key));
   if(tab.dataset.app==='cast')tab.setAttribute('aria-controls',preview.hidden?'homeDashboard':'preview');
  }
  if(apple)app.refresh();
  resizeDemo();
  if(describe&&!tour)refreshGuide();
 }
 function editor(request){
  if(tour?.key==='helper'&&request.event==='sample:helper'&&request.id===tour.apple.id){
   tour.castReady=true;
   tour.cast={...tour.cast,focus:'helperEditor'};
   sendEditor(request);
   showTour('cast');
   return;
  }
  app.dismiss();
  clearExample(true);
  choose('cast',false);
  sendEditor(request);
 }
 function edit(id){
  editor({event:'sample:edit',id});
 }
 // A direct switch has no feature link, browser history entry or page scroll.
 // Keep a matching editor mounted, so switching back and forth preserves
 // unsaved changes. An unrelated Homecast screen is free to stay open when
 // Apple Home has no corresponding selection.
 let linked=null;
 function follows(target){
  const key=screens.get(preview.hidden?dashboards.get(heroDashboard)?.app:frame);
  switch(target.kind){
   case 'control':return key==='accessory-'+target.id||['switch','mode','slider','virtual'].includes(key);
   case 'room':return !key||key==='livingRoom';
   case 'tile':case 'preset':case 'gallery':return key==='widget'||key==='gallery';
   case 'automation':return key==='automations';
   case 'sunset':return key==='routines';
  }
 }
 function followApple(){
  const target=app.destination();
  if(target?.kind==='draft')return choose('cast');
  if(!target){
   if(linked&&follows(linked)){
    clearCast();
    sendEditor('sample:top');
   }
   return choose('cast');
  }
  const {kind,id,room}=target;
  if(linked&&linked.kind===kind&&linked.id===id&&linked.room===room&&
     (follows(target)||pendingEditor||!preview.hidden&&host.getAttribute('aria-busy')==='true')){
   if(kind==='room'||kind==='control')sendEditor({event:'sample:show',id,room});
   return choose('cast');
  }
  clearCast();
  linked=target;
  if(kind==='sunset'||kind==='automation'){
   preview.hidden=false;
   openApp({view:'routines',list:kind==='automation'});
  }else if(kind==='tile')sendEditor({event:'sample:edit',id});
  else if(kind==='preset')sendEditor({event:'sample:preset',theme:target.theme,program:target.program});
  else if(kind==='gallery')sendEditor('sample:gallery');
  else sendEditor({event:'sample:show',id,room});
  choose('cast');
 }
 for(const tab of tabs)tab.onclick=()=>{
  if(tab.dataset.app===current)return;
  if(tour)return showTour(tab.dataset.app);
  if(tab.dataset.app==='cast')return followApple();
  const picture=preview.hidden?liveEditorTile:customTile;
  if(picture&&!app.previewDraft(picture))app.custom(picture);
  choose('apple');
 };
 function clearCast(){
  linked=null;
  if(editing)send(dashboards.get(heroDashboard)?.app,'sample:leave');
  if(device)send(dashboards.get(heroDashboard)?.app,'sample:top');
  editing=false;
  pendingEditor=null;
  liveEditorTile=null;
  preview.hidden=true;
  forgetApp();

  settings=null;
  device='';
 }
 function clearExample(handoff=false){
  tour=null;
  if(handoff){
   clearTimeout(leaveTimer);
   leaveTimer=setTimeout(hideGuide,280);
  }else hideGuide();
  clearCast();
  app.clearExample();
  screen();
 }
 function go(key,button){
  if(key==='selectedTile'&&['home','weekRoom'].includes(tour?.key))return showTour('cast');
  if(tour?.key==='native'&&key==='routines')return showTour('cast');
  const previousTop=button?.closest?.('.section,.finish')?button.getBoundingClientRect().top:undefined;
  if(previousTop!==undefined){
   returnTo=button;
   if(handlingFeatureClick)visit(origin());
  }

  const section=origin();
  if(previousTop!==undefined){
   app.dismiss();
   clearExample();
   tour=featureGuide(key,section.id);
   if(section.id==='devices')screen($('#devices [aria-pressed=true][data-view]').dataset.view);
   showTour(['home','native','weekRoom','helper','appleOverview'].includes(key)?'apple':'cast');
   focus(previousTop);
   return;
  }
  const helpers={setup:'guest-demo',modeSetup:'mode-demo',targetSetup:'target-demo'};
  if(helpers[key])return editor({event:'sample:helper',id:helpers[key]});
  if(key==='gallery')return editor('sample:gallery');
  if(key==='selectedTile'||button?.closest?.('#tilePicture')){
   const {theme,key:kind}=button.widget||{theme:$('#tiles').dataset.style,key:currentTile()};
   return editor({event:'sample:preset',theme,program:programs[kind]});
  }
  app.dismiss();
  clearExample();
  if(key==='appleOverview'||key==='castOverview'){
   choose(key==='appleOverview'?'apple':'cast');
   app.navigate('Home');
   send(dashboards.get(heroDashboard)?.app,'sample:top');
  }else if(key==='dashboard'){
   choose('cast');
  }else{
   preview.hidden=false;
   if(key==='api')openAPI();
   else openApp({view:key});
   choose('cast');
  }
  focus(previousTop);
 }
 function close(){
  const item=returnTo;
  const from=origin();
  returnTo=null;
  clearExample();
  if(from)app.navigate('Home');
  else app.dismiss();
  screens.set(area,app.feature());
  choose(current,false);
  const anchor=from||demo;
  // On a phone the guide collapses above the destination during the trip.
  // Follow the section as it moves so Back keeps the original button in view.
  scrollPage(()=>{
   const top=anchor.getBoundingClientRect().top+scrollY-(from?0:12);
   const limit=item?.isConnected?item.getBoundingClientRect().bottom+scrollY-innerHeight+24:0;
   return Math.max(top,limit);
  });
  const fallback=tabs.find(b=>b.dataset.app===current);
  (item?.isConnected?item:fallback).focus({preventScroll:true});
  if(hasVisit&&history.state?.hcFeature){
   hasVisit=false;
   history.back();
  }
 }
 function receive(data){
  if(data?.event==='hc:tile'){
   liveEditorTile=typeof data.src==='string'&&data.src.length<8000000&&/^data:image\/(png|svg\+xml|jpeg)[;,]/.test(data.src)?data.src:null;
   // A colour or data change can finish rendering after the tab switch.
   if(current==='apple'&&liveEditorTile&&linked?.id&&linked.id===app.destination()?.id)app.previewDraft(liveEditorTile);
  }
  app.receive(data);
  if(data==='hc:ready'&&tour&&preview.hidden)refreshGuide();
  if(data==='hc:ready'&&pendingEditor){
   send(dashboards.get(heroDashboard)?.app,pendingEditor);
   pendingEditor=null;
  }
 }
 function custom(){app.custom(customTile);choose('apple');focus()}
 function escape(){
  if(current==='apple'&&app.escape())return;
  if(returnTo||!preview.hidden)close();
 }
 choose(current);
 return {go,close,focus,receive,report,custom,escape,loaded:refreshGuide,refresh:app.refresh,showingLights:()=>!!device};
}

const pushIntro='Homecast Cloud automations can send custom push notifications to your devices.';

// Each visit owns its selection. Switching apps or changing size never
// reads a different example from the page or repeats an Agent action.
function featureGuide(key,section,selection={}){
 const selected=group=>$('[data-group='+group+'] [aria-pressed=true]')?.dataset.view;
 const choice=selection.choice||selected('accessory'),api=selection.api||selected('api');
 const theme=$('#tiles').dataset.style;
 const tile=selection.tile||(key==='weekRoom'?'week':currentTile());
 const apple={room:'Home'};
 const guide={key,section,apple,theme,tile,api,choice};
 const explain=(title,text,focus)=>({title,text,focus});
 const pair=(home,cast)=>Object.assign(guide,{home,cast});
 // Lead with the capability, then illustrate it with the selected example.
 // Either app can be a visitor’s first encounter with the feature.
 if(key==='helper'){
  const [id,title,home,cast]={
   switch:['guest-demo','Virtual switches',
    'Homecast lets you add virtual switches to Apple Home. Create a Guest Mode switch so bedtime routines can leave the guest room lights alone.',
    'Create virtual switches in Homecast and use them in Apple Home. One Guest Mode switch can pause both lighting and blind schedules for visitors.'],
   mode:['mode-demo','Custom modes',
    'Homecast lets you add custom modes to Apple Home. Switch to Away and several routines can respond, lowering the heat and turning off lights.',
    'Create modes in Homecast that several automations can use. Add Home and Away to Apple Home so one choice can change both lighting and heating.'],
   slider:['target-demo','Virtual sliders',
    'Homecast adds virtual sliders to Apple Home so several automations can share one setting. Adjust the temperature for two rooms with one slider.',
    'Create virtual sliders in Homecast and set their range. Let heating routines in several rooms use the temperature you choose in Apple Home.']
  }[choice];
  apple.id=id;apple.detail=true;
  return pair(explain(title,home,'control'),explain(title,cast,choice));
 }
 if(key==='home'||key==='weekRoom'){
  const graphs='Homecast records device history and lets you add custom widgets to Apple Home.';
  const graphEditor='Homecast can turn recorded device history into custom widgets for Apple Home.';
  const [home,cast]={
   day:[
    graphs+' This graph shows how the living room temperature changed over 24 hours.',
    graphEditor+' Choose a sensor to graph its readings over the last 24 hours.'],
   week:[
    graphs+' A week of temperatures shows when the living room warms up each day.',
    graphEditor+' Plot a week of temperatures to spot daily patterns.'],
   lights:[
    'Homecast lets you add custom widgets to Apple Home. Count the lights left on across several rooms and see the total update as you switch them off.',
    'Build a custom Apple Home widget in Homecast. Choose which lights to count and see how many are on across the house.'],
   roomNow:[
    'Homecast lets you combine live readings in a custom Apple Home widget. See the living room temperature and lights together.',
    'Create a custom widget in Homecast using several accessories. Show the temperature and lights side by side in Apple Home.'],
   doors:[
    'Homecast lets you group accessories in a custom Apple Home widget. Check whether any doors are open or unlocked before you leave.',
    'Build a custom Apple Home widget in Homecast. Choose which doors and locks to include so you can check them all at once.']
  }[tile];
  apple.tile=tile;
  if(key==='weekRoom'){
   return pair(
    explain('History in Apple Home','Only Homecast shows the full device history. Add a custom widget to Apple Home to see a graph of the past week’s temperatures.','picture'),
    explain('History widgets',graphEditor+' Choose a sensor to graph the past week’s temperatures.','widget'));
  }
  return pair(explain('Custom widgets',home,'picture'),explain('Custom widgets',cast,'widget'));
 }
 if(key==='native'){
  apple.room='Automation';apple.id='sunset';
  return pair(
   explain('HomeKit automations','Homecast Agent turns your requests into automations. Ask it to close the blinds at sunset, then manage the HomeKit routine in Apple Home.','card'),
   explain('HomeKit automations','Homecast Agent builds HomeKit automations from your instructions. Ask it to close the blinds at sunset. Once you approve, your Apple home hub runs the routine.','routines'));
 }
 if(key==='advanced'){
  apple.room='Bedroom';apple.id='acc-br-blinds';
  return pair(
   explain('Homecast automations','Homecast runs advanced automations alongside HomeKit on the same accessories. These blinds stay open in Guest Mode. Otherwise, you get an alert when they close.','card'),
   explain('Homecast automations','Homecast runs advanced automations alongside your HomeKit routines. If Guest Mode is off at sunset, it waits 10 minutes, closes the blinds and sends a custom alert.','advanced'));
 }
 if(['outline','motion','heat'].includes(key)){
  const [room,id,home,cast]={
   outline:['Bedroom','acc-br-light',
    'Get a reminder at 11 pm only if this Apple Home light is still on.',
    'Get a reminder at 11 pm only if the bedside lamp is still on.'],
   motion:['Front Door','acc-fd-motion',
    'Get an alert when this Apple Home sensor detects motion at the front door.',
    'Choose what the alert says when the front door sensor detects motion.'],
   heat:['Living Room','acc-lr-thermo',
    'Get an alert when this Apple Home thermostat reports a temperature above 24°C.',
    'Set a limit and get an alert when the living room temperature rises above 24°C.']
  }[key];
  apple.room=room;apple.id=id;
  const notification=(example,focus)=>explain('Push notifications',pushIntro+' '+example,focus);
  return pair(notification(home,'card'),notification(cast,'message'));
 }
 if(key==='history'||key==='chart'){
  apple.tile='day';
  if(key==='chart'){
   return pair(
    explain('Ask about history','Homecast Agent can answer questions about recorded device history. Ask when the room was warmest or show the same readings in an Apple Home widget.','picture'),
    explain('Ask about history','Homecast Agent can analyse recorded device history. Ask how the temperature changed today to see a graph and the warmest and coolest times.','agent'));
  }
  return pair(
   explain('History in Apple Home','Only Homecast shows the full device history. A custom widget in Apple Home can show how the temperature changed over the last 24 hours.','picture'),
   explain('Accessory history','Homecast records sensor readings and accessory changes. Compare temperature and lighting over time, or open a chart to inspect individual readings.','history'));
 }
 if(['bed','checked','night'].includes(key)){
  const [home,cast]={
   bed:[
    'Homecast Agent can control several Apple Home accessories in one request. Ask it to turn off the lights and close the blinds at bedtime.',
    'Homecast Agent can control several devices in one request. Ask it to turn off the lights and close the blinds, then review or undo the changes.'],
   checked:[
    'Homecast Agent can check Apple Home accessories across rooms. Ask what’s open or unlocked and it checks this lock alongside other doors and sensors.',
    'Homecast Agent can check devices across your home in one go. Ask what’s open or unlocked to get one answer for all your doors and locks.'],
   night:[
    'Homecast Agent can build automations that check Apple Home accessories. Ask it to check for unlocked doors and lights left on every night at 11 pm.',
    'Homecast Agent can build automations for you to review and approve. Ask for an 11 pm check that sends you a report on lights, doors and locks.']
  }[key];
  const bedtime=key==='bed';
  apple.room=bedtime?'Living Room':'Front Door';
  apple.id=bedtime?'acc-lr-ceiling':'acc-fd-lock';
  return pair(explain('Homecast Agent',home,'card'),explain('Homecast Agent',cast,'agent'));
 }
 if(key==='api'){
  const [name,home,cast]={
   mcp:['MCP',
    'Homecast connects AI assistants to Apple Home through MCP. Ask which lights are on or tell your assistant to switch them off.',
    'Homecast’s MCP endpoint lets AI assistants read and control Apple Home accessories. Connect an assistant to check lights or run a scene.'],
   rest:['REST',
    'Homecast’s REST API lets scripts read and control Apple Home accessories. A script can check which lights are on and switch them off.',
    'Homecast’s REST API lets apps and scripts control Apple Home accessories. Use an access token to check which lights are on.'],
   graphql:['GraphQL',
    'Homecast’s GraphQL API lets apps request just the Apple Home data they need. A dashboard can show the brightness of these living room lights.',
    'Homecast’s GraphQL API lets you choose which Apple Home data to fetch. Request rooms, accessories and their readings in one query.'],
   mqtt:['MQTT',
    'Homecast connects Apple Home to other systems over MQTT. A connected app can follow this light’s state and send a command to turn it off.',
    'Homecast’s MQTT broker lets other systems monitor and control Apple Home accessories. Subscribe to a light’s state or publish a command.']
  }[api];
  apple.room='Living Room';apple.id='acc-lr-ceiling';
  return pair(explain(name+' integration',home,'card'),explain(name+(api==='mqtt'?' broker':' endpoint'),cast,'api'));
 }
 if(key==='dashboard'){
  apple.room='Living Room';
  return pair(explain('Android and web','Homecast brings your Apple Home accessories and scenes to Android and the web. Changes in the native Android app or a browser appear in Apple Home.','tabs'),{
   focus:'dashboard',
   mobile:{title:'Homecast on Android',text:'Homecast’s native Android app lets you control Apple Home from a phone or tablet. Run scenes, adjust accessories or check sensor history.'},
   desktop:{title:'Homecast on the web',text:'Homecast lets you control Apple Home in a browser on Windows, Mac or Linux. Open a room, adjust accessories or run a scene.'}
  });
 }
 return pair(
  explain('One home, two apps','Homecast adds custom widgets and virtual accessories to Apple Home. Switch apps to see the same lights, sensors and controls in both.','tabs'),
  explain('One home, two apps','Homecast connects to your existing Apple Home. Turn a light on here, then switch to Apple Home to see the change.','tabs'));
}

// A sheet opened by hand has no connection to the last selected example below.
// Reuse those explanations for known content, and use general copy for new items.
function discoveredFeature(key,apple){
 if(!key)return null;
 const explain=(title,text,focus)=>({[apple?'home':'cast']:{title,text,focus}});
 const helper=key.replace(/^(control|card)-/,'');
 if(['switch','mode','slider'].includes(helper)){
  const guide=featureGuide('helper','accessories',{choice:helper});
  if(key.startsWith('card-'))guide.home.focus='card';
  return guide;
 }
 if(key.startsWith('picture-')){
  const tile=key.slice(8);
  if(['day','week','roomNow','doors','lights'].includes(tile))return featureGuide('home','tiles',{tile});
  return explain('Custom widgets','Design a widget in Homecast and publish it to Apple Home. Combine live readings, counts and graphs from different accessories.','picture');
 }
 if(key.startsWith('api-')){
  const api=key.slice(4).toLowerCase();
  if(Object.hasOwn(apiSamples,api))return featureGuide('api','developers',{api});
 }
 switch(key){
  case 'sharing':return explain('Share access','Homecast lets you share just a room or accessory, set visiting hours and choose who can control it. Demo links only open the sample home.');
  case 'sunset':return featureGuide('native','automations');
  case 'native':case 'advanced':return featureGuide(key,'automations');
  case 'widgets':return explain('Custom widgets','Homecast lets you add custom widgets to Apple Home. Graph recorded device history or check a live summary of lights, doors and locks.','picture');
  case 'control-virtual':case 'card-virtual':case 'virtual':return explain('Virtual accessories','Homecast adds controls to Apple Home without extra hardware. Several automations can share one setting, like whether guests are staying.',apple?'control':null);
  case 'helperEditor':return explain('Virtual accessories','Homecast lets you add virtual switches, modes and sliders to Apple Home. Create one setting that several automations can use.','helperEditor');
  case 'gallery':return explain('Widget gallery','Homecast lets you create custom widgets for Apple Home. Start with a template or ask Homecast Agent to design a widget for you.');
  case 'widget':case 'widgetCard':return explain('Custom widgets','Homecast lets you add custom widgets to Apple Home. Show live readings, count devices or graph the device history Homecast records.',key==='widget'?'widget':null);
  case 'routines':return explain('HomeKit automations','Homecast Agent can build HomeKit automations from your instructions. Review the triggers and actions, then let your Apple home hub run the routine.','routines');
  case 'automations':return explain('Automations','Homecast automations run alongside existing HomeKit routines and use the same Apple Home accessories. Add branches, delays and custom notifications.');
  case 'automationEditor':return explain('Homecast automations','Build advanced Homecast automations alongside your HomeKit routines. Branch on a sensor reading, wait, then check again before sending a custom alert.');
  case 'message':case 'notifyEdit':return explain('Push notifications',pushIntro+' Choose a schedule or an Apple Home event, add conditions and write the message.',key==='message'?'message':null);
  case 'notifications':return explain('Notification settings','Homecast Cloud lets you choose which push notifications you receive on each device. Mute a home or automation here and keep alerts on other devices.');
  case 'history':case 'historyDetail':return explain('Accessory history','Homecast records readings and accessory changes over time. Ask Homecast Agent about a trend or publish a graph as an Apple Home widget.',key==='history'?'history':null);
  case 'agent':return explain('Homecast Agent','Homecast Agent lets you control Apple Home in your own words. Ask about past readings, adjust several devices or build a routine you can review.','agent');
  case 'livingRoom':return featureGuide('dashboard','devices');
  default:return null;
 }
}
// The focused example lives in the hero. Switching to Apple Home keeps
// the editor mounted, so the visitor can return to exactly what they were editing.
const designQuery=new URLSearchParams(location.search);
let handlingFeatureClick=false;
let stage;
const preview=$('#preview');
const host=$('#frameHost');
const titles={
 api:'Settings · Connected apps',desktop:'Dashboard',mobile:'Dashboard',gallery:'Tile gallery',tile:'Tile editor',
 setup:'Virtual switch',modeSetup:'Virtual mode',targetSetup:'Virtual slider',
 motion:'Motion alert',heat:'Temperature alert',outline:'Scheduled alert',advanced:'Homecast automation',
 message:'Notification',motionMessage:'Notification',heatMessage:'Notification',
 history:'Analytics',chart:'Agent · History',made:'Agent · Tiles',
 checked:'Agent',bed:'Agent',night:'Agent · Automations',created:'Agent · Automations',
 web:'Dashboard',webScene:'Good Night',webDone:'Good Night',
 phone:'Mobile dashboard',scene:'Good Night',done:'Good Night',routines:'HomeKit automation'
};
const programs={doors:'doors-and-locks',roomNow:'room-now',lights:'lights-on',day:'home-temperature',week:'week'};
const tileNames={doors:'Doors and locks',roomNow:'Room now',lights:'Lights',day:'Home temperature',week:'Seven days'};
const currentTile=()=>tileContent==='graph'?tileRange:tileContent;
let loadingDemo,serial=0,expiry,settings,frame,customTile;
async function demoHTML(){
 const data=await fetch('/interactive/homecast-demo.bin',{signal});
 if(!data.ok)throw Error('The demo package was unavailable.');
 return new Response(data.body.pipeThrough(new DecompressionStream('gzip'))).text();
}
function forgetApp(){
 ++serial;
 clearTimeout(expiry);
 frame?.remove();
 frame=null;
 customTile=null;
}
async function openApp(input){
 forgetApp();
 const revision=serial;
 settings=input;
 $('#previewTitle').textContent=titles[input.view];
 $('#editAlert').hidden=!['outline','motion','heat'].includes(input.view);
 preview.classList.toggle('narrow',['phone','scene','done','mobile'].includes(input.view));
 const loader=$('#demoLoading');
 loader.hidden=false;
 $('#retryView').hidden=true;
 $('#demoLoading strong').textContent='Opening '+titles[input.view]+'…';
 host.setAttribute('aria-busy','true');
 try{
  const html=await (loadingDemo??=demoHTML());
  if(signal.aborted)return;
  // Parsing the whole embedded app can block the first animation frames.
  // A later choice or Back cancels this example before it is constructed.
  while(scrollFrame&&serial===revision)await new Promise(requestAnimationFrame);
  if(serial!==revision||preview.hidden)return;
  const shared=['bed','checked','night','created','chart','made','history','advanced'].includes(input.view);
  const app=makeFrame(html,{guide:true,...input,...(shared?{shared,readings:[...readings.values()],...agentPresets}:{})},titles[input.view]);
  frame=app;
  host.append(app);
  resizeDemo();
  expiry=setTimeout(()=>{if(revision===serial)failed()},18000);
 }catch{
  loadingDemo=null;
  if(serial===revision)failed();
 }
}
function failed(){
 clearTimeout(expiry);
 $('#demoLoading').hidden=false;
 $('#demoLoading strong').textContent='The demo couldn’t open.';
 $('#retryView').hidden=false;
}
addEventListener('message',e=>{
 if(!frame||e.source!==frame.contentWindow||preview.hidden)return;
 if(e.data?.event==='hc:screen'){
  stage?.report(frame,e.data.key);
 }else if(e.data?.event==='sample:changes'){
  syncReadings(e.data.updates,frame);
 }else if(e.data?.event==='sample:agentTile'){
  if(['needs','removeNeeds','day','week'].includes(e.data.change)){
   for(const d of dashboards.values())if(d.ready)send(d.app,e.data);
  }
 }else if(e.data==='hc:answering'){
  $('#demoLoading').hidden=true;
 }else if(e.data==='hc:ready'){
  clearTimeout(expiry);
  $('#demoLoading').hidden=true;
  host.setAttribute('aria-busy','false');
  stage?.loaded();
 }else if(e.data==='hc:close')closeDemo();
 else if(e.data==='hc:error')failed();
 else if(e.data==='hc:login')location.assign('https://homecast.cloud/login');
 else if(e.data?.event==='hc:tile'){
  // Data images are displayed only through img, never injected as markup.
  const img=e.data.src;
  if(typeof img!=='string'||img.length>8000000)return;
  customTile=/^data:image\/(svg\+xml|png|jpeg)[,;]/.test(img)?img:null;
 }
});
const demo=$('#demo');
const connection=$('.connection');
let returnTo=null;
function openAPI(key=$('[data-group=api] [aria-pressed=true]').dataset.view){
 openApp({view:'api',endpoint:apiSamples[key][0]});
}
function closeDemo(){stage.close()}
function launch(key,button){stage.go(key,button)}
function focusExample(){stage.focus()}
function openFeature(id){
 const button=$('#'+id+' .seeDemo');
 if(button)launch(button.dataset.open,button);
}
page.addEventListener('click',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.button!==0)return;
 const button=e.target.closest('[data-open]');
 if(!button||button.closest('.section,.finish')&&!button.matches('.seeDemo'))return;
 e.preventDefault();
 handlingFeatureClick=e.isTrusted;
 try{launch(button.dataset.open,button)}
 finally{handlingFeatureClick=false}
},{signal});
$('#editAlert').onclick=()=>{
 const next={outline:'message',heat:'heatMessage',motion:'motionMessage'}[settings?.view];
 if(next)openApp({view:next});
};
$('#resetView').onclick=$('#retryView').onclick=()=>openApp(settings);
page.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  if(stage)stage.escape();
  else if(!preview.hidden||demo.classList.contains('wide'))closeDemo();
 }
},{signal});
all('[data-open]').forEach(b=>b.setAttribute('aria-controls','demo'));
// The same in-memory sample home in two independently responsive app windows.
// Only known frames can contribute accessory readings. Do not pass app commands
// or HTML between them. Each maintains its own navigation and editing state.
function makeFrame(html,input,title){
 const app=document.createElement('iframe');
 app.setAttribute('sandbox','allow-scripts');
 app.allow='clipboard-write *';
 input.shareBase=location.origin+'/';
 app.title='Homecast demo · '+title;
 app.srcdoc=html.replace('__SELECTION__',()=>JSON.stringify(input).replaceAll('<','\\u003c'));
 return app;
}
const heroDashboard=$('#homeDashboard');
// The inline Agent has its own sample home. Reuse the same frame between
// prompts so selecting a message doesn't reload the app or move the page.
const threadBox=$('#agentPicture');
const prompts=Object.entries(examples.agent).map(([key,example])=>({key,...example}));
function selectPrompt(key){
 if(!Object.hasOwn(examples.agent,key))return;
 const {thread,label,view}=examples.agent[key];
 threadBox.dataset.choice=key;
 threadBox.dataset.thread=thread;
 action($('#agentAction'),view,label);
 showAgentExample(thread);
}
const threadLoading=threadBox.querySelector('.threadLoading');
let conversation,threadTimer,threadVersion=0,threadReady=false;
function threadFailed(){
 clearTimeout(threadTimer);
 conversation?.remove();
 conversation=null;
 threadReady=false;
 threadBox.setAttribute('aria-busy','false');
 const retry=document.createElement('button');
 retry.className='textlink';
 retry.textContent='Reload conversation';
 retry.onclick=()=>showAgentExample(threadBox.dataset.thread);
 threadLoading.hidden=false;
 threadLoading.replaceChildren(retry);
}
showAgentExample=async view=>{
 const version=++threadVersion;
 clearTimeout(threadTimer);
 threadTimer=setTimeout(threadFailed,18000);
 threadBox.setAttribute('aria-busy','true');
 if(conversation){
  if(threadReady)send(conversation,{event:'sample:prompt',view,version});
  return;
 }
 threadLoading.hidden=false;
 threadLoading.textContent='Opening conversation…';
 try{
  const html=await (loadingDemo??=demoHTML());
  if(signal.aborted)return;
  if(version!==threadVersion)return;
  conversation=makeFrame(html,{view,thread:true,prompts},'Agent conversation');
  conversation.dataset.initial=view;
  threadBox.append(conversation);
 }catch{
  if(version===threadVersion){loadingDemo=null;threadFailed()}
 }
};
addEventListener('message',e=>{
 if(!conversation||e.source!==conversation.contentWindow)return;
 if(e.data?.event==='hc:choosePrompt')return selectPrompt(e.data.key);
 if(e.data==='hc:error')return threadFailed();
 if(e.data==='hc:answering'){threadLoading.hidden=true;return}
 if(e.data==='hc:ready'){
  threadReady=true;
  if(conversation.dataset.initial!==threadBox.dataset.thread)return showAgentExample(threadBox.dataset.thread);
 }else if(e.data?.event!=='hc:prompt'||e.data.version!==threadVersion)return;
 clearTimeout(threadTimer);
 threadLoading.hidden=true;
 threadBox.setAttribute('aria-busy','false');
});
const threadWatch=observe(IntersectionObserver,([entry])=>{
 if(!entry.isIntersecting)return;
 threadWatch.disconnect();
 if(!threadVersion)showAgentExample(threadBox.dataset.thread);
},{rootMargin:'480px'});
threadWatch.observe(threadBox);
// The virtual accessory examples: the app's own tiles, and the panel each
// opens. The frame is laid out at a phone's width and scaled to the box.
const widget={app:null,ready:false,timer:0};
const widgetLoading=widgetBox.querySelector('.widgetLoading');
const WIDGET_SIZE=[360,468];
function sizeWidget(){
 if(!widget.app||!widgetBox.clientWidth)return;
 widget.app.style.transform='scale('+widgetBox.clientWidth/WIDGET_SIZE[0]+')';
}
function widgetFailed(){
 clearTimeout(widget.timer);
 widget.app?.remove();
 Object.assign(widget,{app:null,ready:false});
 widgetBox.setAttribute('aria-busy','false');
 const retry=document.createElement('button');
 retry.className='textlink';
 retry.textContent='Reload widget';
 retry.onclick=()=>{widgetLoading.textContent='Opening widget…';mountWidget()};
 widgetLoading.hidden=false;
 widgetLoading.replaceChildren(retry);
}
async function mountWidget(){
 if(widget.app)return;
 widgetBox.setAttribute('aria-busy','true');
 clearTimeout(widget.timer);
 widget.timer=setTimeout(widgetFailed,24000);
 try{
  const html=await (loadingDemo??=demoHTML());
  if(signal.aborted||widget.app)return;
  const id=controls[widgetBox.dataset.kind].id;
  widget.app=makeFrame(html,{view:'widget',widgets:true,widget:id},'Virtual accessory');
  widget.app.dataset.shown=id;
  widget.app.style.width=WIDGET_SIZE[0]+'px';
  widget.app.style.height=WIDGET_SIZE[1]+'px';
  widgetBox.append(widget.app);
  sizeWidget();
 }catch{
  loadingDemo=null;
  if(!signal.aborted)widgetFailed();
 }
}
showWidget=id=>{
 if(!widget.ready||widget.app.dataset.shown===id)return;
 widget.app.dataset.shown=id;
 send(widget.app,{event:'sample:widget',id});
};
addEventListener('message',e=>{
 if(!widget.app||e.source!==widget.app.contentWindow)return;
 if(e.data==='hc:error')return widgetFailed();
 if(e.data?.event==='sample:start'){
  // Open on what the other windows already show.
  send(widget.app,{event:'sample:sync',updates:[...readings.values()]});
 }else if(e.data?.event==='sample:changes'){
  syncReadings(e.data.updates,widget.app);
 }else if(e.data?.event==='hc:widget'){
  // A tile that was used becomes the chosen example, as its tab would.
  const kind=Object.keys(controls).find(key=>controls[key].id===e.data.id);
  if(!kind)return;
  widget.app.dataset.shown=e.data.id;
  select('accessory',kind);
 }else if(e.data==='hc:ready'){
  clearTimeout(widget.timer);
  widget.ready=true;
  widgetLoading.hidden=true;
  widgetBox.setAttribute('aria-busy','false');
  // A choice made while the frame was loading.
  const id=controls[widgetBox.dataset.kind].id;
  if(widget.app.dataset.shown!==id)showWidget(id);
 }
});
observe(ResizeObserver,sizeWidget).observe(widgetBox);
const widgetWatch=observe(IntersectionObserver,([entry])=>{
 if(!entry.isIntersecting)return;
 widgetWatch.disconnect();
 mountWidget();
},{rootMargin:'480px'});
widgetWatch.observe(widgetBox);
const devices=$('#deviceDashboard');
const dashboards=new Map();
const readings=new Map();
const agentPresets={needs:false,week:false};
for(const item of opening.readings)readings.set(item.id+'/'+item.key,item);

const send=(app,data)=>app?.contentWindow?.postMessage(data,'*');
function syncReadings(rows,source){
 const updates=[];
 for(const {id,key,value} of rows){
  const k=id+'/'+key;
  const old=readings.get(k);
  if(!old||typeof value!=='string'||old.value===value)continue;
  const item={...old,value};
  readings.set(k,item);
  updates.push(item);
 }
 if(!updates.length)return;
 const message={event:'sample:sync',updates};
 for(const peer of dashboards.values())if(peer.ready&&peer.app!==source)send(peer.app,message);
 if(frame&&source!==frame)send(frame,message);
 if(widget.ready&&source!==widget.app)send(widget.app,message);

 stage?.refresh();
}
function resizeDemo(){
 const surfaces=[...dashboards];
 if(frame)surfaces.push([host,{app:frame}]);
 for(const [box,{app}] of surfaces){
  if(!box.clientWidth||!app)continue;
  const hero=box===heroDashboard||box===host;
  const web=hero
   ?(demo.dataset.device?demo.dataset.device==='desktop':innerWidth>640)
   :$('#devices').classList.contains('computer');
  const w=box.clientWidth,h=box.clientHeight;
  const browserWidth=w<440?Math.max(w,410):Math.max(w,800);
  const layout=web?(hero?Math.max(w,w>=790?1050:800):browserWidth):Math.max(hero?390:360,w);
  const factor=w/layout;
  app.style.cssText='width:'+layout+'px;height:'+Math.round(h/factor)+'px;transform:scale('+factor+')';
 }
}
const sizer=observe(ResizeObserver,resizeDemo);
sizer.observe(heroDashboard);
sizer.observe(devices);
sizer.observe(host);
function focusDevice(){
 const d=dashboards.get(heroDashboard);
 if(!d?.ready)return;
 requestAnimationFrame(()=>{
  // A chosen screen size alone should never select the Living Room.
  if(stage?stage.showingLights():demo.dataset.device)send(d.app,'sample:lights');
 });
}
async function mount(box){
 if(dashboards.has(box))return;
 const state={app:null,ready:false};
 dashboards.set(box,state);
 box.setAttribute('aria-busy','true');
 const note=box.querySelector('.dashLoading');
 note.hidden=false;
 state.fail=()=>{
  clearTimeout(state.timer);
  state.app?.remove();dashboards.delete(box);
  box.setAttribute('aria-busy','false');
  const retry=document.createElement('button');
  retry.className='textlink';retry.textContent='Reload dashboard';
  retry.onclick=()=>{note.textContent='Opening demo…';mount(box)};
  note.replaceChildren(retry);
 };
 try{
  const html=await (loadingDemo??=demoHTML());
  if(signal.aborted)return;
  const hero=box===heroDashboard;
  state.app=makeFrame(html,{view:hero?'hero':'inline',guide:hero,mirror:hero},hero?'Home dashboard':'Android and web');
  state.app.tabIndex=-1;
  state.timer=setTimeout(state.fail,24000);
  box.append(state.app);
  resizeDemo();
 }catch{loadingDemo=null;if(!signal.aborted)state.fail()}
}
addEventListener('message',e=>{
 const source=[...dashboards].find(([,d])=>d.app&&e.source===d.app.contentWindow);
 if(!source)return;
 const [box,state]=source;
 if(e.data?.event==='hc:openDemo'){
  // Only this site's sample-home route may be opened by the opaque frame.
  if(typeof e.data.link!=='string'||!e.data.link.startsWith(location.origin+'/?app=cast'))return;
  const target=new URL('/',location.origin);
  target.searchParams.set('app','cast');
  const requested=new URL(e.data.link,location.origin);
  for(const key of ['room','accessory']){
   const id=requested.searchParams.get(key);
   if(id&&/^(room|acc)-[a-z0-9-]{1,80}$/.test(id))target.searchParams.set(key,id);
  }
  target.hash='demo';
  window.open(target.href,'_blank','noopener,noreferrer');
  return;
 }
 if(box===heroDashboard){
  if(e.data?.event==='hc:screen')return stage?.report(state.app,e.data.key);
  if(e.data?.event==='sample:published'){
   agentPresets.needs=e.data.tiles.some(t=>t.id==='demo-tile-needs');
   agentPresets.week=e.data.tiles.some(t=>t.week);
  }
  stage?.receive(e.data);
 }
 if(e.data?.event==='sample:added'&&box===heroDashboard){
  for(const item of e.data.readings)if(!readings.has(item.id+'/'+item.key))readings.set(item.id+'/'+item.key,item);
  stage?.refresh();
 }else if(e.data==='hc:ready'){
  clearTimeout(state.timer);
  state.ready=true;state.app.tabIndex=0;
  box.setAttribute('aria-busy','false');
  box.querySelector('.dashLoading').hidden=true;
  if(box===heroDashboard){
   focusDevice();
   if(params.get('app')==='cast'&&location.hash==='#demo'){
    const room=params.get('room'),id=params.get('accessory');
    if(/^room-[a-z0-9-]+$/.test(room)||/^acc-[a-z0-9-]+$/.test(id)){
     send(state.app,{event:'sample:show',room:/^room-[a-z0-9-]+$/.test(room)?room:null,id:/^acc-[a-z0-9-]+$/.test(id)?id:null});
    }
   }
  }

  stage?.refresh();
 }else if(e.data==='hc:error')state.fail();
 else if(e.data==='hc:login')location.assign('https://homecast.cloud/login');
 else if(e.data==='hc:close'&&box===heroDashboard){
  if(stage)stage.escape();
  else if(demo.classList.contains('wide'))closeDemo();
 }
 else if(e.data?.event==='sample:start'){
  for(const item of e.data.readings){
   const k=item.id+'/'+item.key;
   if(!readings.has(k))readings.set(k,item);
  }
  send(state.app,{event:'sample:sync',updates:[...readings.values()]});
 }else if(e.data?.event==='sample:changes'){
  syncReadings(e.data.updates,state.app);
 }
});
stage=createStage();
mount(heroDashboard);
const watch=observe(IntersectionObserver,([e])=>{
 if(e.isIntersecting){watch.disconnect();mount(devices)}
},{rootMargin:'720px'});
watch.observe(devices);
$('[data-group=device]').addEventListener('click',()=>{
 resizeDemo();
 const d=dashboards.get(devices);
 if(d?.ready)requestAnimationFrame(()=>send(d.app,'sample:lights'));
});
const params=new URLSearchParams(location.search);
const initial=params.get('open');
const feature=all('.section').find(section=>section.id===params.get('feature'));
if(feature){
 if(feature.id==='agent')selectPrompt(params.get('agent'));
 for(const group of feature.querySelectorAll('[data-group]')){
  const choice=params.get(group.dataset.group);
  if([...group.children].some(b=>b.dataset.view===choice))select(group.dataset.group,choice);
 }
 if(feature.id==='tiles'){
  all('#styles button').find(b=>b.dataset.style===params.get('style'))?.onclick();
 }
 openFeature(feature.id);
 requestAnimationFrame(focusExample);
}else if(initial&&['gallery','home','native','history','desktop','bed','message','setup','api','dashboard'].includes(initial)){
 launch(initial);
 // Deep links may retain a section hash from older previews.
 requestAnimationFrame(focusExample);
}

function visitAnchor(){
 const destination=page.getElementById(location.hash.slice(1));
 if(destination)destination.scrollIntoView({behavior:motion.matches?'instant':'smooth'});
}
page.addEventListener('click',e=>{
 const anchor=e.target.closest('a[href^="#"]');
 if(!anchor||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 e.preventDefault();
 history.pushState(history.state,'',anchor.hash);
 visitAnchor();
},{signal});
addEventListener('hashchange',visitAnchor);
if(!feature&&!initial&&location.hash)requestAnimationFrame(visitAnchor);
return ()=>{
 controller.abort();
 history.scrollRestoration=restoration;
 stopScroll();
 clearTimeout(threadTimer);
 clearTimeout(copyTimer);
 for(const d of dashboards.values())clearTimeout(d.timer);
 forgetApp();
};
}
