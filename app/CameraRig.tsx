import { OrbitControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Vector3 } from 'three'

export function framing(aspect:number) {
  return Math.min(1,aspect*.7)
}

export function CameraRig({locked,playing,target}:{locked:boolean,playing:boolean,target:Vector3}) {
  const {size:{width,height},camera,gl} = useThree()
  const aspect = width/height
  const initialTarget = useRef(target)
  const initialDistance = useRef(Math.max(1.25, 1.05/aspect))
  const closest = .62

  useEffect(()=>{
    // In the locked mobile view OrbitControls owns both swipes and wheel zoom.
    if(locked || playing) return
    const canvas = gl.domElement
    function wheel(event:WheelEvent) {
      if(!event.shiftKey && !event.ctrlKey) event.stopImmediatePropagation()
    }
    canvas.addEventListener('wheel',wheel,true)
    return ()=>canvas.removeEventListener('wheel',wheel,true)
  },[gl,locked,playing])

  useLayoutEffect(()=>{
    camera.position.setFromSphericalCoords(initialDistance.current,1.33,.75).add(initialTarget.current)
    camera.lookAt(initialTarget.current)
    camera.updateMatrixWorld()
  },[camera])

  return <OrbitControls enabled={!playing} domElement={gl.domElement} target={target}
    enablePan={false} minDistance={closest} maxDistance={6}
    minPolarAngle={.14} maxPolarAngle={Math.PI/2-.025}
    rotateSpeed={.55} dampingFactor={.06}/>
}
