// The sample home's virtual accessories on its wallpaper: the dashboard's own
// tiles, and the panel each one opens. Only the isolated homepage frame includes
// this. Nothing here is drawn for the page; it is the app's widget, fed by
// the same sandbox the demo dashboards read and write.
import {useCallback, useEffect, useMemo, useReducer, useState} from 'react'
import {AccessoryWidget} from '@/components/widgets/AccessoryWidget'
import {ExpandedOverlay} from '@/components/shared/ExpandedOverlay'
import {BackgroundContext} from '@/contexts/BackgroundContext'
import {BackgroundImage} from '@/components/BackgroundImage'
import {useBackgroundDarkness} from '@/hooks/useBackgroundDarkness'
import {demoRelay, demoSetCharacteristic, onDemoBroadcast} from '@/demo/backend'
import {HOME_ID} from '@/demo/fixtures'

const SHOWN = ['guest-demo', 'mode-demo', 'target-demo']
// The demo home's own wallpaper, as its dashboard wears it.
const WALLPAPER = {type: 'preset', presetId: 'nature-beach', blur: 20, brightness: 55} as const

export function Showpiece() {
 const [chosen, setChosen] = useState<string>(() => SHOWN.includes(window.__EXAMPLE__.widget) ? window.__EXAMPLE__.widget : SHOWN[0])
 const [open, setOpen] = useState<string | null>(null)
 const [, redraw] = useReducer((n: number) => n + 1, 0)
 const [luminance, setLuminance] = useState<number | null>(null)
 const [wallpaperImage, setWallpaperImage] = useState<HTMLImageElement | null>(null)
 const {hasBackground, isDarkBackground, effectiveLuminance} = useBackgroundDarkness(WALLPAPER, luminance)
 const background = useMemo(
  () => ({hasBackground, isDarkBackground, effectiveLuminance, wallpaperImage, wallpaperBrightness: WALLPAPER.brightness}),
  [hasBackground, isDarkBackground, effectiveLuminance, wallpaperImage],
 )

 // A change made here, in a dashboard beside it or in Apple Home all arrive
 // as the sandbox's own broadcast.
 useEffect(() => onDemoBroadcast(redraw), [])
 useEffect(() => {
  function receive(e: MessageEvent) {
   if (e.source !== parent) return
   if (e.data?.event === 'sample:widget' && SHOWN.includes(e.data.id)) {
    setOpen(null)
    setChosen(e.data.id)
   }
   if (e.data === 'sample:leave') setOpen(null)
  }
  addEventListener('message', receive)
  return () => removeEventListener('message', receive)
 }, [])
 // Using a tile chooses its example on the page, as its tab does.
 const choose = useCallback((id: string) => {
  setChosen(id)
  parent.postMessage({event: 'hc:widget', id}, '*')
 }, [])

 const close = useCallback(() => setOpen(null), [])
 const write = useCallback((id: string, type: string, value: unknown) => { demoSetCharacteristic(id, type, value) }, [])
 const toggle = useCallback((id: string, type: string, current: boolean) => { demoSetCharacteristic(id, type, !current) }, [])
 const effective = useCallback((_id: string, _type: string, value: unknown) => value, [])

 const accessories = (demoRelay('accessories.list', {homeId: HOME_ID}).accessories ?? []) as Array<{id: string}>
 const shown = SHOWN.map(id => accessories.find(a => a.id === id)).filter(Boolean) as Array<{id: string}>
 const props = (accessory: {id: string}) => ({
  accessory, onToggle: toggle, onSlider: write, onSetValue: write, getEffectiveValue: effective,
  onFinishEditing: close, iconStyle: 'colourful', homeName: 'Demo Home',
 }) as never

 return <BackgroundContext.Provider value={background}>
  <style>{`
   html,body,#root{height:100%;overflow:hidden}
   #stage{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px}
   #stage [data-expandable-widget]{width:252px;transition:opacity .2s}
   #stage [data-expandable-widget][data-chosen=false]{opacity:.62}
   @media(prefers-reduced-motion:reduce){#stage [data-expandable-widget]{transition:none}}
  `}</style>
  <BackgroundImage settings={WALLPAPER} onLuminanceChange={setLuminance} onVisibleImageChange={setWallpaperImage}/>
  <div id="stage">
   {shown.map(accessory => <div key={accessory.id} data-expandable-widget data-chosen={accessory.id === chosen}
     className="relative cursor-pointer"
     onPointerDownCapture={() => { if (accessory.id !== chosen) choose(accessory.id) }}
     onClick={() => setOpen(id => id === accessory.id ? null : accessory.id)}>
    <AccessoryWidget {...props(accessory)} compact/>
    <ExpandedOverlay isExpanded={open === accessory.id} onClose={close}>
     <AccessoryWidget {...props(accessory)} compact={false} expanded/>
    </ExpandedOverlay>
   </div>)}
  </div>
 </BackgroundContext.Provider>
}
