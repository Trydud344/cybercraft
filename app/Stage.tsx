import { useSun } from './useSun'
import { previewPhase, type solarPosition } from './solar'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Robot, robotSize } from "./Robot"
import { CameraRig, framing } from './CameraRig'
import { useFBO, useTexture } from '@react-three/drei'
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { LinearMipmapLinearFilter, ShaderMaterial, Plane, Raycaster, Vector2, Vector3, Vector4 } from 'three'
import { Suspense, useState, useRef, useMemo, useEffect } from 'react'
import { useAtmosphere } from './atmosphere'
import { makeSky } from './stars'
import { vertexShader, fragmentShader } from './ocean'

const clickStrength = 2.5
const water = new Plane(new Vector3(0,1,0),0)

const meteorInterval = 10

type ReadyProps = { onReady?: () => void }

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

type SkyProps = ReadyProps & { position:ReturnType<typeof solarPosition> }

function Environment({onReady,position}: SkyProps) {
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
  const {sun, atmosphere} = useAtmosphere(position)
  const reflection = useFBO(896,512,{generateMipmaps:true,minFilter:LinearMipmapLinearFilter})
  const history = useFBO({depthBuffer:false})
  // NASA SVS, Moon Phase and Libration 2024, frame 0594 (https://svs.gsfc.nasa.gov/5187/)
  const moon = useTexture((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/moon.jpg')
  const material = useRef<ShaderMaterial>(null!)
  const duration = useRef(1)
  const nextMeteor = useRef(0)
  const uniforms = useMemo(()=>({
    sun:{value:sun}, atmosphere:{value:atmosphere},
    robot:{value:history.texture}, robotScale:{value:1},
    reflection:{value:reflection.texture}, sky:{value:makeSky()}, moon:{value:moon}, time:{value:0},
    meteorStart:{value:new Vector3()}, meteorEnd:{value:new Vector3()},
    meteorProgress:{value:1},
    drops:{value:Array.from({length:12},()=>new Vector4(0,0,-10,0))},
    aspect:{value:1}
  }),[moon,sun,atmosphere,reflection,history])
  useFrame(({size},dt)=>{
    const u = material.current.uniforms
    u.time.value += Math.min(dt,.1)
    u.aspect.value = size.width/size.height
    u.robotScale.value = robotSize*framing(u.aspect.value)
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
    function drop(x:number, y:number, strength:number) {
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
    canvas.addEventListener('pointermove',disturb)
    canvas.addEventListener('pointerdown',disturb)
    return ()=>{
      canvas.removeEventListener('pointermove',disturb)
      canvas.removeEventListener('pointerdown',disturb)
      uniforms.sky.value.dispose()
    }
  },[gl,camera,uniforms])
  return <>
  <Suspense fallback={null}>
    <Robot {...{sun,reflection,history,atmosphere}}/>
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

function ScenePreview({onReady,position}:SkyProps){
  const phase=previewPhase(position)%4
  const index=Math.floor(phase)
  const frames=[0,1,2,3]
  return <div className="scene-preview absolute inset-0 overflow-hidden"
    role="img" aria-label="Robot over water. Interactive 3D requires WebGL 2.">
    {frames.map((frame,i)=><img key={i} alt="" draggable={false}
      src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/scene-${frame}.webp`}
      onLoad={i===0 ? onReady : undefined} onError={i===0 ? onReady : undefined}
      style={{opacity:i===index ? 1 : i===(index+1)%frames.length ? phase-index : 0,
        zIndex:i===index ? 0 : 1}}/>)}
  </div>
}

function Scene({locked, onReady, position}:SkyProps & {locked:boolean}){
  if(!webgl) return <ScenePreview onReady={onReady} position={position}/>
  return <Canvas flat shadows="percentage" dpr={[1,1.6]} gl={{antialias:false,alpha:false,toneMappingExposure:1.18}}
    camera={{position:[0,.82,6],fov:48,near:.05,far:500}} fallback={<div/>}>
    <CameraRig locked={locked}/>
    <Environment onReady={onReady} position={position}/>
    <EffectComposer multisampling={0} depthBuffer={false}>
      <Bloom intensity={.65} luminanceThreshold={.85} luminanceSmoothing={.18} radius={.64} mipmapBlur/>
      <ToneMapping mode={ToneMappingMode.AGX}/>
    </EffectComposer>
  </Canvas>
}

type StageProps = ReadyProps & {locked:boolean, clockOpen:boolean, onCloseClock:()=>void}

export default function Stage({locked,onReady,clockOpen,onCloseClock}:StageProps){
  const [override,setOverride] = useState<number | null>(null)
  const {position,localMinutes} = useSun(override)
  const minutes = override ?? localMinutes
  const time = [Math.floor(minutes/60),minutes%60].map(n=>String(n).padStart(2,'0')).join(':')

  function close(){
    setOverride(null)
    onCloseClock()
  }

  return <>
    <Scene locked={locked} onReady={onReady} position={position}/>
    {clockOpen && <div className="scene-clock" role="group" aria-label="Scene lighting"
      onKeyDown={event=>{ if(event.key==='Escape') close() }}>
      <label htmlFor="scene-time">Time of day</label>
      <output htmlFor="scene-time">{time}</output>
      <button type="button" className="clock-live" aria-pressed={override===null}
        onClick={()=>setOverride(null)}>Live</button>
      <button type="button" aria-label="Close and restore live time" onClick={close}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </button>
      <input id="scene-time" type="range" min={0} max={1439} value={minutes}
        aria-valuetext={time} onChange={event=>setOverride(event.currentTarget.valueAsNumber)}/>
    </div>}
  </>
}
