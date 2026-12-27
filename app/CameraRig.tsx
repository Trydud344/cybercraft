import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { MathUtils, PerspectiveCamera, Vector3 } from 'three'

export type StageProps = {locked:boolean, exploring:boolean, introProgress:RefObject<number>}

export function framing(aspect:number) {
  return Math.min(1,aspect*.7)
}

export function CameraRig({locked,exploring,introProgress}:StageProps) {
  const {size:{width,height},camera,gl} = useThree()
  const aspect = width/height
  const factor = framing(aspect)
  const target = useMemo(()=>new Vector3(0,.78*factor,0),[factor])
  const [free,setFree] = useState(false)
  const progress = useRef(exploring ? 1 : 0)
  const landscape = MathUtils.smoothstep(aspect,.72,1.26)
  // Half-diagonal of the CAD bounds at full scale, with a small margin.
  const halfFov = Math.atan(Math.tan(Math.PI*48/360)*Math.min(1,aspect))
  const closest = 2.16*factor/Math.sin(halfFov)

  useEffect(()=>{
    // In the locked mobile view OrbitControls owns both swipes and wheel zoom.
    if(locked) return
    const canvas = gl.domElement
    function wheel(event:WheelEvent) {
      if(!event.shiftKey && !event.ctrlKey) event.stopImmediatePropagation()
    }
    canvas.addEventListener('wheel',wheel,true)
    return ()=>canvas.removeEventListener('wheel',wheel,true)
  },[gl,locked])

  useFrame((_,dt)=>{
    if(free || !(camera instanceof PerspectiveCamera)) return
    const goal = exploring ? 1 : introProgress.current
    // Ease framing and dolly together. A slow frame should not skip the move.
    const next = MathUtils.damp(progress.current,goal,6,Math.min(dt,1/30))
    progress.current = Math.abs(next-goal)<.012 ? goal : next
    const t = MathUtils.smoothstep(progress.current,0,1)
    if(exploring && t===1) setFree(true)
    camera.position.setFromSphericalCoords(6.35-.55*t,1.54,0).add(target)
    camera.lookAt(target)
    const intro = 1-t
    if(intro===0) camera.clearViewOffset()
    else camera.setViewOffset(width,height,-width*.20*landscape*intro,
      -height*.135*(1-landscape)*intro,width,height)
    camera.updateMatrixWorld()
  },-2)

  return free ? <OrbitControls domElement={gl.domElement} target={target}
    enablePan={false} minDistance={closest} maxDistance={10}
    minPolarAngle={.14} maxPolarAngle={Math.acos((.14-target.y)/10)}
    reverseVerticalOrbit={locked} rotateSpeed={.62} dampingFactor={.075}/> : null
}
