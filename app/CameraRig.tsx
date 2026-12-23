import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MathUtils, PerspectiveCamera, Spherical, Vector3 } from 'three'

export type StageProps = {onExplore: (enabled:boolean)=>void}

export function framing(aspect:number) {
  return Math.min(1,aspect*.7)
}

export function CameraRig({onExplore}:StageProps) {
  const {size:{width,height},camera,gl} = useThree()
  const aspect = width/height
  const factor = framing(aspect)
  const target = useMemo(()=>new Vector3(0,.78*factor,0),[factor])
  const [free,setFree] = useState(false)
  const progress = useRef(0)
  const initialized = useRef(false)
  const pose = useMemo(()=>new Spherical(),[])
  const delta = useMemo(()=>new Vector3(),[])
  const landscape = MathUtils.smoothstep(aspect,.72,1.26)
  // Half-diagonal of the CAD bounds at full scale, with a small margin.
  const halfFov = Math.atan(Math.tan(Math.PI*48/360)*Math.min(1,aspect))
  const closest = 2.16*factor/Math.sin(halfFov)

  useEffect(()=>{
    // Leave ordinary wheel events to the document, including on the way back.
    const canvas = gl.domElement
    function wheel(event:WheelEvent) {
      if(!event.shiftKey && !event.ctrlKey) event.stopImmediatePropagation()
    }
    canvas.addEventListener('wheel',wheel,true)
    return ()=>canvas.removeEventListener('wheel',wheel,true)
  },[gl])

  useFrame((_,dt)=>{
    if(!(camera instanceof PerspectiveCamera)) return
    const range = document.documentElement.scrollHeight-document.documentElement.clientHeight
    // Scroll offsets can land a fractional CSS pixel short of the snap point.
    const goal = range > 0 && scrollY >= range-1 ? 1 : MathUtils.clamp(scrollY/Math.max(1,range),0,1)
    const next = MathUtils.damp(progress.current,goal,9,dt)
    const t = progress.current = Math.abs(next-goal)<.002 ? goal : next
    if(free && goal>.998) return
    const unlocked = t===1 && goal===1
    if(free !== unlocked) {
      setFree(unlocked)
      onExplore(unlocked)
    }
    // Return along an orbit instead of cutting through the assembly.
    pose.setFromVector3(delta.copy(camera.position).sub(target))
    const blend = initialized.current ? 1-Math.exp(-10*dt) : 1
    initialized.current = true
    pose.theta = MathUtils.lerp(pose.theta,0,blend)
    pose.phi = MathUtils.lerp(pose.phi,1.54,blend)
    pose.radius = MathUtils.lerp(pose.radius,6.35-.55*t,blend)
    camera.position.setFromSpherical(pose).add(target)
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
    rotateSpeed={.62} dampingFactor={.075}/> : null
}
