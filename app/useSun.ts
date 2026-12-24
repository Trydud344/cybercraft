import { useEffect, useState } from 'react'
import { localPlace, solarPosition } from './solar'

export function useSun(){
  const [place,setPlace]=useState(localPlace)
  const [now,setNow]=useState(Date.now)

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

  return solarPosition(now,place)
}
