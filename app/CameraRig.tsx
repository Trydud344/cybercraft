import { OrbitControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Vector3 } from 'three'

export function framing(aspect:number) {
  return Math.min(1,aspect*.7)
}

export function CameraRig({locked}:{locked:boolean}) {
  const {size:{width,height},camera,gl} = useThree()
  const aspect = width/height
  const factor = framing(aspect)
  const target = useMemo(()=>new Vector3(0,.78*factor,0),[factor])
  const initialTarget = useRef(target)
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

  useLayoutEffect(()=>{
    camera.position.setFromSphericalCoords(5.8,1.54,0).add(initialTarget.current)
    camera.lookAt(initialTarget.current)
    camera.updateMatrixWorld()
  },[camera])

  return <OrbitControls domElement={gl.domElement} target={target}
    enablePan={false} minDistance={closest} maxDistance={10}
    minPolarAngle={.14} maxPolarAngle={Math.acos((.14-target.y)/10)}
    rotateSpeed={.62} dampingFactor={.075}/>
}
