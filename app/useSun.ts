import { useEffect, useState } from 'react'
import { localPlace, solarPosition } from './solar'

export function useSun(element:HTMLElement | null, pixelsPerDay=3600){
  const [place,setPlace]=useState(localPlace)
  const [now,setNow]=useState(Date.now)
  const [offset,setOffset]=useState(0)

  useEffect(()=>{
    let active=true
    // Only use coordinates if the visitor has already granted access.
    navigator.permissions?.query({name:'geolocation'}).then(permission=>{
      if(!active || permission.state!=='granted') return
      navigator.geolocation?.getCurrentPosition(({coords})=>{
        if(active) setPlace({latitude:coords.latitude,longitude:coords.longitude})
      },undefined,{maximumAge:3600000,timeout:5000})
    }).catch(()=>{/* Keep the time zone estimate. */})
    const update=()=>setNow(Date.now())
    const timer=setInterval(update,60000)
    document.addEventListener('visibilitychange',update)
    return ()=>{
      active=false
      clearInterval(timer)
      document.removeEventListener('visibilitychange',update)
    }
  },[])

  useEffect(()=>{
    if(!element) return
    const height=element.clientHeight
    function wheel(event:WheelEvent){
      if(event.ctrlKey || event.metaKey || !event.deltaY) return
      event.preventDefault()
      const unit=event.deltaMode===1 ? 16 : event.deltaMode===2 ? height : 1
      // Wrap the offset so repeated turns stay within a day of local time.
      const pixels=Math.max(-240,Math.min(240,event.deltaY*unit))
      setOffset(value=>(value+pixels*86400000/pixelsPerDay)%86400000)
    }
    element.addEventListener('wheel',wheel,{passive:false})
    return ()=>element.removeEventListener('wheel',wheel)
  },[element,pixelsPerDay])
  return solarPosition(now+offset,place)
}
