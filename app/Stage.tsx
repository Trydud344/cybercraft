import type {ReactNode} from 'react'
import { useSun } from './useSun'
import { previewPhase, type solarPosition } from './solar'
import { Canvas, useFrame, useThree } from '@react-three/fiber'

import { CameraRig } from './CameraRig'
import { useFBO, useTexture } from '@react-three/drei'
import { SceneOutput } from './SceneOutput'
import { LinearMipmapLinearFilter, ShaderMaterial, Plane, PerspectiveCamera, Raycaster, Vector2, Vector3, Vector4 } from 'three'
import { Suspense, useState, useRef, useMemo, useEffect } from 'react'
import { useAtmosphere } from './atmosphere'
import { createFrameMonitor, profiles, startingLevel } from './graphics'
import { makeSky } from './stars'
import { vertexShader, fragmentShader } from './ocean'

const clickStrength = 2.5
const water = new Plane(new Vector3(0,1,0),0)

const meteorInterval = 10

type ReadyProps = { onReady?: () => void }

function FirstFrame({onReady}: Required<ReadyProps>) {
  const reported = useRef(false)
  // Run after the final output pass (priority 1).
  useFrame(()=>{
    if (reported.current) return
    reported.current = true
    document.fonts.ready.then(onReady)
  }, 2)
  return null
}

type SkyProps = ReadyProps & {game?:ReactNode, playing?:boolean, position:ReturnType<typeof solarPosition> }

type QualityProps = { level:number, onLevel?: (level:number)=>void }

function FrameMonitor({level,onLevel}:Required<QualityProps>){
  const monitor = useMemo(createFrameMonitor,[])
  const {size,frameloop} = useThree()
  useEffect(()=>{
    monitor.reset()
    document.addEventListener('visibilitychange',monitor.reset)
    return ()=>document.removeEventListener('visibilitychange',monitor.reset)
  },[monitor,size,frameloop,level])
  useFrame((_,dt)=>{
    if (frameloop !== 'always' || document.hidden) return
    const next = monitor.sample(dt,level)
    if (next !== level) onLevel(next)
  })
  return null
}

function Environment({game,onReady,position,level,onLevel,upscale}: SkyProps & QualityProps & {upscale:boolean}) {
  const quality = profiles[level]
  const {gl,camera,setFrameloop,invalidate,size,viewport} = useThree()
  const ratio = viewport.dpr*(upscale ? (game ? Math.max(.72,quality.scale/100) : quality.scale/100) : 1)
  const width = Math.max(2,Math.floor(size.width*ratio))
  const height = Math.max(2,Math.floor(size.height*ratio))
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
  const reflection = useFBO(quality.reflection,quality.reflection*4/7,{generateMipmaps:true,minFilter:LinearMipmapLinearFilter})
  // NASA SVS, Moon Phase and Libration 2024, frame 0594 (https://svs.gsfc.nasa.gov/5187/)
  const moon = useTexture((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/moon.jpg')
  const material = useRef<ShaderMaterial>(null!)
  const mirrorCamera = useMemo(()=>new PerspectiveCamera(),[])
  const reflectionTime = useRef(0)
  const duration = useRef(1)
  const nextMeteor = useRef(0)
  const uniforms = useMemo(()=>({
    sun:{value:sun}, atmosphere:{value:atmosphere},
    playing:{value:true},waveCount:{value:17}, robot:{value:reflection.texture}, robotScale:{value:1},
    reflection:{value:reflection.texture}, sky:{value:makeSky()}, moon:{value:moon}, time:{value:0},
    meteorStart:{value:new Vector3()}, meteorEnd:{value:new Vector3()},
    meteorProgress:{value:1},
    drops:{value:Array.from({length:12},()=>new Vector4(0,0,-10,0))},
    aspect:{value:1}
  }),[moon,sun,atmosphere,reflection])
  useFrame(({size},dt)=>{
    const u = material.current.uniforms
    u.waveCount.value = quality.waves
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
  // Render the live arena from below the water plane. Update at 30 Hz
  // and reuse the shadow maps from the main camera's previous frame.
  useFrame(({scene,camera,gl},dt)=>{
    if(!game || !(camera instanceof PerspectiveCamera))return
    reflectionTime.current+=dt
    if(reflectionTime.current<1/(quality.scale>=80?30:15))return
    reflectionTime.current=0
    const surface=scene.getObjectByName('water')
    if(!surface)return
    const target=gl.getRenderTarget(), alpha=gl.getClearAlpha(), auto=gl.shadowMap.autoUpdate
    mirrorCamera.copy(camera,false)
    mirrorCamera.position.y*=-1
    mirrorCamera.quaternion.x*=-1
    mirrorCamera.quaternion.z*=-1
    mirrorCamera.updateMatrixWorld()
    try {
      surface.visible=false
      gl.shadowMap.autoUpdate=false
      gl.setClearAlpha(0)
      gl.setRenderTarget(reflection)
      gl.clear()
      gl.render(scene,mirrorCamera)
    } finally {
      surface.visible=true
      gl.shadowMap.autoUpdate=auto
      gl.setClearAlpha(alpha)
      gl.setRenderTarget(target)
    }
  },.5)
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
      if(canvas.closest(".robot-scene")?.querySelector(".play-hud"))return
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
    {game}
    {onLevel && <FrameMonitor level={level} onLevel={onLevel}/>}
    {game && onReady && <FirstFrame onReady={onReady}/>}
  </Suspense>
  <mesh name="water" frustumCulled={false} renderOrder={-1}>
    <planeGeometry args={[2,2]} />
    <shaderMaterial ref={material} {...{uniforms,vertexShader,fragmentShader}} depthWrite={false}/>
  </mesh>
  <SceneOutput playing={true} aoSamples={quality.ao} msaa={hardware.msaa && quality.scale>=80} width={width} height={height} levels={quality.bloom} upscale={upscale}/>
  </>
}

// Stage is client-only. Probe before mounting Canvas because Three throws
// during renderer construction when the browser disables WebGL.
function probeGraphics(){
  const context=document.createElement('canvas').getContext('webgl2',{antialias:false,alpha:false})
  if(!context) return null
  const supported=!!context.getExtension('EXT_color_buffer_float')
  const textureSize = context.getParameter(context.MAX_TEXTURE_SIZE)
  const samples = context.getInternalformatParameter(context.RENDERBUFFER,context.RGBA16F,context.SAMPLES)
  const msaa = samples?.some((n:number)=>n>=2) ?? false
  context.getExtension('WEBGL_lose_context')?.loseContext()
  return supported ? {textureSize,msaa} : null
}
const hardware=probeGraphics()

function fullDpr(){
  return Math.max(1,Math.min(1.6,window.devicePixelRatio || 1))
}

function initialQuality(){
  if(!hardware) return 0
  return startingLevel({
    cores:navigator.hardwareConcurrency,
    memory:(navigator as Navigator & {deviceMemory?:number}).deviceMemory,
    textureSize:hardware.textureSize,
    pixels:window.innerWidth*window.innerHeight*fullDpr()**2
  })
}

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

function Scene({game,playing,locked,onReady,position,level,onLevel,upscale,orbitTarget}:SkyProps & QualityProps & {locked:boolean,upscale:boolean,orbitTarget:Vector3}){
  const [dpr,setDpr] = useState(fullDpr)
  useEffect(()=>{
    const update=()=>setDpr(fullDpr())
    window.addEventListener('resize',update)
    return ()=>window.removeEventListener('resize',update)
  },[])
  const quality = profiles[level]
  if(!hardware) return <ScenePreview onReady={onReady} position={position}/>
  return <Canvas flat shadows="percentage" dpr={upscale ? dpr : dpr*quality.scale/100} gl={{antialias:false,alpha:false,toneMappingExposure:1.18}}
    camera={{position:[0,.82,6],fov:48,near:.05,far:500}} fallback={<div/>}>
    <CameraRig locked={locked} playing={!!playing} target={orbitTarget}/>
    <Environment {...{game,onReady,position,level,onLevel,upscale}}/>
  </Canvas>
}

type StageProps = ReadyProps & {locked:boolean, clockOpen:boolean, onCloseClock:()=>void}

export default function Stage({locked,onReady,clockOpen,onCloseClock}:StageProps){
  const [autoLevel,setAutoLevel] = useState(initialQuality)
  const [manualLevel,setManualLevel] = useState<number | null>(null)
  const level = manualLevel ?? autoLevel
  const [upscaling,setUpscaling] = useState(true)
  const upscale = upscaling && profiles[level].scale < 100
  const [override,setOverride] = useState<number | null>(null)
  const {position,localMinutes} = useSun(override)
  const minutes = override ?? localMinutes
  const time = [Math.floor(minutes/60),minutes%60].map(n=>String(n).padStart(2,'0')).join(':')

  const [Play,setPlay]=useState<Awaited<ReturnType<typeof import('./game/Play').prepare>>>(null)
  // Low late-afternoon light keeps the arena readable during overnight sessions.
  const scenePosition = position
  const fieldLight = position.up < .36 ? {east:-.65,up:.36,north:.669} : position
  const [playing,setPlaying]=useState(false)
  const [cursorMode,setCursorMode]=useState(false)
  const [rate,setRate]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches?0:1)
  const [orbitTarget,setOrbitTarget]=useState(()=>new Vector3(-.38,.295,1.31))
  const [loading,setLoading]=useState(false)
  const [failed,setFailed]=useState(false)
  const [status,report]=useState('')
  const command=useRef({exit:false,reset:false})
  const [ammo,target,lock]=status.split('|')
  function finish(target?:Vector3){
    if(target)setOrbitTarget(target)
    setPlaying(false)
    setCursorMode(false)
    setLoading(false)
    report('')
  }
  function exit(){
    command.current.exit=true
    if(!playing)finish()
  }
  useEffect(()=>{
    if(!playing&&!loading)return
    function escape(e:KeyboardEvent){
      if(e.key==='Escape')exit()
      if(e.code==='KeyF' && playing && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey)
        setCursorMode(value=>!value)
    }
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[playing,loading])
  useEffect(()=>{
    if(!hardware)return
    let cancelled=false
    import('./game/Play').then(module=>module.prepare()).then(component=>{
      if(!cancelled)setPlay(()=>component)
    }).catch(error=>{if(!cancelled){setFailed(true);console.error(error)}})
    return ()=>{cancelled=true}
  },[])
  async function start(){
    window.scrollTo({top:0,behavior:'instant'})
    setLoading(true)
    setFailed(false)
    command.current.exit=false
    command.current.reset=false
    try{
      if(!Play){
        const component=await (await import('./game/Play')).prepare()
        setPlay(()=>component)
      }
      if(!command.current.exit)setPlaying(true)
    }catch(error){setFailed(true);console.error(error)}
    finally{setLoading(false)}
  }

  function close(){
    setOverride(null)
    onCloseClock()
  }

  return <>
    <Scene orbitTarget={orbitTarget} playing={playing} game={Play && <Play cursorMode={cursorMode} rate={rate} orbitTarget={orbitTarget} playing={playing} command={command.current} finish={finish} report={report} shadowSize={profiles[level].shadow*2} sunPosition={fieldLight}/>} upscale={upscale} level={level} onLevel={manualLevel===null ? setAutoLevel : undefined}
      locked={locked} onReady={onReady} position={scenePosition}/>
    {hardware && !clockOpen && (playing||loading ? <div className="play-hud">
      <div className="play-strip">
        {status==='returning'?<strong>Returning to start…</strong>:<>
        {loading?'Loading field…':status?<><strong>{lock} · {target}</strong>
          <span aria-label="Ball inventory">{Array.from({length:4},(_,i)=><i key={i} title={ammo.split(',')[i]} className={ammo.split(',')[i]}/>)}</span>
          <button aria-pressed={cursorMode} title="Toggle cursor aim (F)" onClick={e=>{
            setCursorMode(value=>!value)
            e.currentTarget.blur()
          }}>Free aim</button>
          <button onClick={()=>{command.current.reset=true}}>Reset</button></>:null}
        <button onClick={exit}>Exit ↗</button></>}
      </div>
      {status && status!=='returning' && <div className="play-help">WASD  Drive　 Q / E  Turn　 Drag  Camera　 F  {cursorMode?'Auto aim':'Free aim'}　 Space  Shoot　 Esc  Exit</div>}
    </div>:<>
      <button className="play-start" onClick={start}>▶　{failed?'Retry':'Play'}</button>
      <div className="demo-controls" role="group" aria-label="Robot demonstration">
        <button aria-label={rate?'Pause robot':'Resume robot'} onClick={()=>setRate(rate?0:1)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d={rate?'M3 2h3v12H3zm7 0h3v12h-3z':'M3 2l11 6-11 6z'}/>
          </svg>
        </button>
        <button aria-label="Slow motion" aria-pressed={rate===.25}
          onClick={()=>setRate(rate===.25?1:.25)}>{rate===.25?'0.25×':'1×'}</button>
      </div>
    </>)}
    {clockOpen && <div className="scene-clock" role="group" aria-label="Scene settings"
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
      {hardware && <div className="scene-graphics">
        <label htmlFor="scene-quality">Graphics</label>
        <label htmlFor="scene-upscaling">Upscaling</label>
        <select id="scene-quality" value={manualLevel ?? 'auto'}
          onChange={event=>{
            const value=event.currentTarget.value
            setManualLevel(value==='auto' ? null : Number(value))
          }}>
          <option value="auto">Auto · {profiles[autoLevel].scale}%</option>
          {profiles.map(({scale},index)=>
            <option key={scale} value={index}>{scale}%</option>
          )}
        </select>
        <select id="scene-upscaling" value={upscaling ? 'auto' : 'off'}
          onChange={event=>setUpscaling(event.currentTarget.value==='auto')}>
          <option value="auto">Auto · Cubic</option>
          <option value="off">Off · Linear</option>
        </select>
      </div>}
    </div>}
  </>
}
