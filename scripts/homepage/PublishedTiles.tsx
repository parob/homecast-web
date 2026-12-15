// Only the isolated web demo includes this component. Render the actual published
// snapshots under the same providers as the dashboard, even with a room closed.
import {useEffect, useRef, useState} from 'react'
import {useHomeTiles} from '@/contexts/HomeTilesContext'
import {TilePicture} from '@/components/apple-home/TilePicture'
import {HOME_ID} from '@/demo/fixtures'
import {readyMadeTile} from '@/tile-engine'
import week from './week.js?raw'

export function PublishedTiles({helpers}){
 const home=useHomeTiles()
 const surface=useRef<HTMLDivElement>(null)
 const [extra,setExtra]=useState(null)
 const shown=home.tiles.filter(t=>t.appleHome&&t.homeId===HOME_ID)
 const description=JSON.stringify({
  tiles:shown.map(t=>({id:t.id,name:t.name,theme:t.appearance?.theme,room:t.appleHomeRoomId||t.roomId,week:t.id==='demo-tile-temperature'&&!!t.program?.basedOn})),
  helpers:helpers.filter(t=>t.appleHome).map(({id,name,type,min,max,step,unit,roomId,options,initialValue})=>
   ({id,name,type,min,max,step,unit,roomId,options,initialValue}))
 })
 useEffect(()=>{parent.postMessage({event:'sample:published',...JSON.parse(description)},'*')},[description])
 useEffect(()=>{
  function receive(e:MessageEvent){
   if(e.source!==parent)return
   if(e.data?.event==='sample:edit'){
    const tile=home.tiles.find(t=>t.id===e.data.id)
    if(tile)home.edit?.(tile)
   }
   if(e.data?.event!=='sample:illustrate')return
   const {id,program,theme}=e.data
   if(!program){setExtra(null);return}
   const preset=readyMadeTile(program==='week'?'home-temperature':program)
   if(!preset)return
   setExtra({id,name:preset.name,homeId:HOME_ID,kind:'program',appleHome:true,
    settings:program==='room-now'?{room:'room-living-room'}:{},appearance:{theme},program:program==='week'?{source:week,basedOn:preset.id}:{source:preset.source,readyMade:preset.id}})
  }
  addEventListener('message',receive)
  return ()=>removeEventListener('message',receive)
 },[home])
 useEffect(()=>{
  const sent=new Map<string,string>()
  let timer=0
  function publish(){
   const nodes=[...(surface.current?.children||[])]
   for(const id of sent.keys())if(!nodes.some(node=>node.getAttribute('data-published-id')===id))sent.delete(id)
   for(const node of nodes){
    const media=node.querySelector('img,canvas')
    if(!media)continue
    const id=node.getAttribute('data-published-id')
    const image=media instanceof HTMLCanvasElement?media.toDataURL():media.src
    if(!image||sent.get(id)===image)continue
    sent.set(id,image)
    const label=media.getAttribute('alt')||media.getAttribute('aria-label')||''
    parent.postMessage({event:'sample:picture',id,image,label},'*')
   }
  }
  const queue=()=>{clearTimeout(timer);timer=window.setTimeout(publish,55)}
  const observer=new MutationObserver(queue)
  observer.observe(surface.current!,{subtree:true,childList:true,attributes:true,attributeFilter:['src','aria-label','width']})
  queue()
  return ()=>{observer.disconnect();clearTimeout(timer)}
 },[])
 return <div aria-hidden="true" ref={surface} style={{position:'fixed',left:-1800,top:0,width:640,visibility:'hidden',pointerEvents:'none'}}>
  {home.accessories.length>0&&(extra?[...shown,extra]:shown).map(tile=><div data-published-id={tile.id} key={tile.id}>
    <TilePicture tile={tile} accessories={home.accessories} view="picture"/>
  </div>)}
 </div>
}
