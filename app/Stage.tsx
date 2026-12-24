import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Robot } from "./Robot"
import { CameraRig, type StageProps } from "./CameraRig"
import { useFBO, useTexture } from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { ShaderMaterial, Plane, Raycaster, Vector2, Vector3, Vector4 } from 'three'
import { Suspense, useState, useRef, useMemo, useEffect, type RefObject } from 'react'
import { useAtmosphere } from './atmosphere'
import { makeSky } from './stars'
import { vertexShader, fragmentShader } from './ocean'

const clickStrength = 2.5
const water = new Plane(new Vector3(0,1,0),0)

const meteorInterval = 10

type ReadyProps = { onReady?: () => void }
type WaterProps = { ripple: RefObject<((x:number, y:number)=>void) | null> }

function FirstFrame({onReady}: Required<ReadyProps>) {
  const reported = useRef(false)
  // Run after the bloom composer's render pass (priority 1).
  useFrame(()=>{
    if (reported.current) return
    reported.current = true
    document.fonts.ready.then(onReady)
  }, 2)
  return null
}

function Environment({onReady, ripple}: ReadyProps & WaterProps) {
  const {gl,camera,setFrameloop,invalidate} = useThree()
  // Keep the camera and assets mounted, but stop rendering once the slide
  // has carried the entire canvas outside the viewport.
  useEffect(()=>{
    const observer = new IntersectionObserver(([entry])=>{
      setFrameloop(entry.intersectionRatio > 0 ? 'always' : 'demand')
      if (entry.intersectionRatio > 0) invalidate()
    }, {threshold: .001})
    observer.observe(gl.domElement)
    return ()=>observer.disconnect()
  },[gl,setFrameloop,invalidate])
  const {sun, atmosphere} = useAtmosphere()
  const reflection = useFBO(768,512)
  // NASA SVS, Moon Phase and Libration 2024, frame 0594 (https://svs.gsfc.nasa.gov/5187/)
  const moon = useTexture((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/moon.jpg')
  const material = useRef<ShaderMaterial>(null!)
  const duration = useRef(1)
  const nextMeteor = useRef(0)
  const uniforms = useMemo(()=>({
    sun:{value:sun}, atmosphere:{value:atmosphere},
    reflection:{value:reflection.texture}, sky:{value:makeSky()}, moon:{value:moon}, time:{value:0},
    meteorStart:{value:new Vector3()}, meteorEnd:{value:new Vector3()},
    meteorProgress:{value:1},
    drops:{value:Array.from({length:12},()=>new Vector4(0,0,-10,0))},
    aspect:{value:1}
  }),[moon,sun,atmosphere,reflection])
  useFrame(({size},dt)=>{
    const u = material.current.uniforms
    u.time.value += Math.min(dt,.1)
    u.aspect.value = size.width/size.height
    const now = u.time.value
    u.meteorProgress.value += Math.min(dt,.1) / duration.current
    if (!nextMeteor.current) nextMeteor.current = now + meteorInterval * (.22 + Math.random()*.4)
    if (now < nextMeteor.current) return
    nextMeteor.current = now + meteorInterval * (.57 + Math.random()*.86)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // Pick a short diagonal in the visible sky, then anchor it in world space.
    const sign = Math.random() < .5 ? -1 : 1
    const x = (Math.random()-.5)*.8
    const y = .68 + Math.random()*.19
    const span = sign*Math.min(.92, (.58+Math.random()*.36)/u.aspect.value)
    const start = u.meteorStart.value.set(x-span/2,y,0).unproject(camera).sub(camera.position).normalize()
    const end = u.meteorEnd.value.set(x+span/2,y-(.16+Math.random()*.18),0).unproject(camera).sub(camera.position).normalize()
    if (end.y < .025 || start.y <= end.y) return
    u.meteorProgress.value = 0
    duration.current = .72 + Math.random()*.38
  })
  useEffect(()=>{
    const ray = new Raycaster()
    const hit = new Vector3()
    let last = -1, index = 0
    const canvas = gl.domElement
    function drop(x:number, y:number, strength = clickStrength) {
      const now = material.current.uniforms.time.value
      const bounds = canvas.getBoundingClientRect()
      ray.setFromCamera(new Vector2(2*(x-bounds.left)/bounds.width-1,1-2*(y-bounds.top)/bounds.height),camera)
      if(!ray.ray.intersectPlane(water,hit) || hit.distanceTo(camera.position)>90) return
      material.current.uniforms.drops.value[index++%12].set(hit.x,hit.z,now,strength)
      last = now
    }
    function disturb(e:PointerEvent) {
      if(e.type==='pointermove' && (e.buttons || material.current.uniforms.time.value-last<.085)) return
      drop(e.clientX,e.clientY,e.type === "pointermove" ? 1 : clickStrength)
    }
    ripple.current = drop
    canvas.addEventListener('pointermove',disturb)
    canvas.addEventListener('pointerdown',disturb)
    return ()=>{
      ripple.current = null
      canvas.removeEventListener('pointermove',disturb)
      canvas.removeEventListener('pointerdown',disturb)
      uniforms.sky.value.dispose()
    }
  },[gl,camera,uniforms,ripple])
  return <>
  <Suspense fallback={null}>
    <Robot sun={sun} reflection={reflection}/>
    {onReady && <FirstFrame onReady={onReady}/>}
  </Suspense>
  <mesh name="water" frustumCulled={false} renderOrder={-1}>
    <planeGeometry args={[2,2]} />
    <shaderMaterial ref={material} {...{uniforms,vertexShader,fragmentShader}} depthWrite={false}/>
  </mesh>
  </>
}

// Stage is client-only. Probe before mounting Canvas because Three throws
// during renderer construction when the browser disables WebGL.
function supportsWebGL(){
  const context=document.createElement('canvas').getContext('webgl2',{antialias:false,alpha:false})
  if(!context) return false
  const supported=!!context.getExtension('EXT_color_buffer_float')
  context.getExtension('WEBGL_lose_context')?.loseContext()
  return supported
}
const webgl=supportsWebGL()

function ScenePreview({onReady}:ReadyProps){
  const scene=useRef<HTMLDivElement>(null)
  const [phase,setPhase]=useState(0)
  useEffect(()=>{
    const element=scene.current!
    let position=0
    function wheel(event:WheelEvent){
      if(event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const unit=event.deltaMode===1 ? 16 : event.deltaMode===2 ? element.clientHeight : 1
      position=(position+Math.max(-240,Math.min(240,event.deltaY*unit))/200+4)%4
      setPhase(position)
    }
    element.addEventListener('wheel',wheel,{passive:false})
    return ()=>element.removeEventListener('wheel',wheel)
  },[])
  const index=Math.floor(phase)
  const frames=[0,1,2,3]
  return <div ref={scene} className="scene-preview absolute inset-0 overflow-hidden"
    role="img" aria-label="Robot over water. Interactive 3D requires WebGL 2.">
    {frames.map((frame,i)=><img key={i} alt="" draggable={false}
      src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/scene-${frame}.webp`}
      onLoad={i===0 ? onReady : undefined} onError={i===0 ? onReady : undefined}
      style={{opacity:i===index ? 1 : i===(index+1)%frames.length ? phase-index : 0,
        zIndex:i===index ? 0 : 1}}/>)}
  </div>
}

export default function Stage({exploring, onReady, ripple}:StageProps & ReadyProps & WaterProps){
  if(!webgl) return <ScenePreview onReady={onReady}/>
  return <Canvas flat dpr={[1,1.6]} gl={{antialias:false,alpha:false}}
    camera={{position:[0,.82,6],fov:48,near:.05,far:500}} fallback={<div/>}>
    <CameraRig exploring={exploring}/>
    <Environment ripple={ripple} onReady={onReady}/>
    <EffectComposer multisampling={4}>
      <Bloom intensity={.65} luminanceThreshold={.85} luminanceSmoothing={.18} radius={.64} mipmapBlur/>
    </EffectComposer>
  </Canvas>
}
