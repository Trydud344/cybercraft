import { moonPosition, robotYaw } from './ocean'
import { framing } from './CameraRig'
import { useEnvironment, useGLTF } from '@react-three/drei'
import { createPortal, useFrame, useThree } from '@react-three/fiber'
import {
  Box3, DirectionalLight, HemisphereLight, MathUtils, MeshStandardMaterial,
  PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderTarget
} from 'three'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Graphics } from './graphics'
import { createRobotPass } from './robotPass'
import { createRobotRig, robotAsset, showcasePose } from './robotRig'

export const robotSize = 5.75

type RobotProps = {
  quality: Graphics
  msaa: boolean
  reflection: WebGLRenderTarget
  history: WebGLRenderTarget
  sample: WebGLRenderTarget
  sun: Vector3
  atmosphere: Texture
}

export function Robot({reflection,history,sample,sun,atmosphere,quality,msaa}: RobotProps) {
  const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
  const {scene: source} = useGLTF(robotAsset, false, true)
  const maxAnisotropy = useThree(s => s.gl.capabilities.getMaxAnisotropy())
  const rig = useMemo(()=>createRobotRig(source,maxAnisotropy),[source,maxAnisotropy])
  const {root: model, materials} = rig
  const aluminium = useMemo(()=>materials.filter(material=>material.name === 'Aluminium_OuterPanels'),[materials])
  const animated = useRef(false)
  const studio = useEnvironment({files:base + '/robot-studio.hdr'})
  const scene = useMemo(()=>new Scene(),[])
  const aspect = useThree(s => s.size.width/s.size.height)
  const factor = framing(aspect)
  const scale = robotSize*factor
  const offset = useMemo(()=>{
    const box = new Box3().setFromObject(model,true)
    const center = box.getCenter(new Vector3())
    center.y = box.min.y
    return center.negate()
  },[model])

  useLayoutEffect(()=>{
    // Sample the same atmospheric scattering table as the horizon, along
    // the reflection vector. Keep the studio map for broad fill and detail.
    const finish = (brushed: boolean): MeshStandardMaterial['onBeforeCompile'] => shader => {
      shader.uniforms.brushedAluminium = {value:brushed ? 1 : 0}
      shader.uniforms.skyView = {value:atmosphere}
      shader.uniforms.sunDirection = {value:sun}
      shader.fragmentShader = `
        uniform float brushedAluminium;
        uniform sampler2D skyView;
        uniform vec3 sunDirection;
      ` + shader.fragmentShader
        .replace('#include <metalnessmap_fragment>', `
          #include <metalnessmap_fragment>
          roughnessFactor += 0.085 * metalnessFactor * (1.-brushedAluminium);
        `)
        .replace('#include <opaque_fragment>', `
          vec3 r = reflect(-normalize(vViewPosition), normal) * mat3(viewMatrix);
          float az = acos(clamp(dot(normalize(r.xz), normalize(sunDirection.xz)), -1., 1.));
          float el = asin(clamp(abs(r.y),0.,1.));
          vec3 skyLight = texture2D(skyView,vec2(az/PI,sqrt(el/(.5*PI)))).rgb;
          float upper = smoothstep(-.3,.3,r.y);
          // Tint the studio fill with low-angle sky light at dawn and dusk.
          float twilight = smoothstep(-.11,-.015,sunDirection.y)
                         * (1.-smoothstep(.035,.28,sunDirection.y));
          outgoingLight += twilight * vec3(.24,-.11,-.32)
                         * (reflectedLight.indirectSpecular + reflectedLight.indirectDiffuse);
          outgoingLight += material.specularColor * (1.-exp(-skyLight*7.))
                         * mix(.12,.54,upper) * (1.-.6*material.roughness);
          // Keep specular peaks from feeding excessive bloom before AgX.
          float peak = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
          float highlightLimit = mix(.55,.85,brushedAluminium);
          if (peak > highlightLimit) {
            float excess = peak - highlightLimit;
            outgoingLight *= (highlightLimit + .72 * excess / (.72 + excess)) / peak;
          }
          #include <opaque_fragment>
        `)
    }
    const restore = materials.map(material=>{
      const original = material.onBeforeCompile
      const brushed = aluminium.includes(material)
      const originalMap = material.envMap
      const originalIntensity = material.envMapIntensity
      material.onBeforeCompile = finish(brushed)
      if (brushed) {
        material.envMap = studio
        material.envMapIntensity = .75
      }
      material.needsUpdate = true
      return ()=>{
        material.onBeforeCompile = original
        material.envMap = originalMap
        material.envMapIntensity = originalIntensity
        material.needsUpdate = true
      }
    })
    scene.environment = studio
    return ()=>restore.forEach(reset=>reset())
  },[materials,scene,studio,sun,atmosphere,aluminium])
  useLayoutEffect(()=>()=>rig.dispose(),[rig])

  const key = useRef<DirectionalLight>(null!)
  const softbox = useRef<DirectionalLight>(null!)
  const fill = useRef<HemisphereLight>(null!)
  const mirror = useMemo(()=>new PerspectiveCamera(),[])
  const moon = useMemo(()=>new Vector3(...moonPosition(aspect)).normalize(),[aspect])
  const pass = useMemo(()=>createRobotPass(scene,sample,history,quality,msaa),[scene,sample,history,quality,msaa])
  const canvas = useThree(s=>s.gl.domElement)
  useLayoutEffect(()=>{
    pass.reset()
    canvas.addEventListener('webglcontextrestored', pass.reset)
    return ()=>{
      canvas.removeEventListener('webglcontextrestored', pass.reset)
      pass.dispose()
    }
  },[pass,canvas])

  useFrame(({camera,gl,clock})=>{
    if (!(camera instanceof PerspectiveCamera)) return
    const pose = showcasePose(clock.elapsedTime)
    const moving = !!pose || animated.current
    if (moving) rig.pose(pose ?? {})
    animated.current = !!pose
    pass.render(gl,camera,sun,scale,lightingChanged=>{
      if (lightingChanged) {
        const light = key.current
        const day = MathUtils.smoothstep(sun.y,-.13,.08)
        const high = MathUtils.smoothstep(sun.y,.01,.45)
        // The moon takes over as the shadow caster after sunset.
        light.position.copy(day < .5 ? moon : sun)
        light.position.y = Math.max(.12,light.position.y)
        light.position.setLength(6*factor)
        light.color.setRGB(.45+.55*day, .68-.21*day+.49*high, 1-.76*day+.65*high)
        light.intensity = .62*Math.abs(day*2-1)+.72*high
        light.shadow.needsUpdate = true
        fill.current.color.setRGB(.46+.49*day,.63+.13*high,1-.42*day+.4*high)
        fill.current.intensity = .28+.2*day
        softbox.current.color.setRGB(.48+.52*day,.66+.24*day,1-.28*day)
        softbox.current.intensity = .32+.36*day
        scene.environmentIntensity = .165+.135*day
        for (const material of aluminium) material.envMapIntensity = .52+.38*day
      }

      if (moving) key.current.shadow.needsUpdate = true
      // Reflect the camera across y=0, preserving the real light and shadow
      // directions. The ocean shader reverses the mirrored image vertically.
      mirror.copy(camera,false)
      mirror.position.y *= -1
      mirror.quaternion.x *= -1
      mirror.quaternion.z *= -1
      gl.setRenderTarget(reflection)
      gl.render(scene,mirror)
    },moving)
  })

  return createPortal(<>
    <directionalLight key={quality.shadow} ref={key} castShadow shadow-mapSize={[quality.shadow,quality.shadow]}
      shadow-bias={-.0002} shadow-normalBias={.004*factor}
      shadow-radius={2.5} shadow-autoUpdate={false}>
      <orthographicCamera attach="shadow-camera"
        args={[-3*factor,3*factor,3*factor,-3*factor,.01,10*factor]}/>
    </directionalLight>
    <hemisphereLight ref={fill} groundColor="#636b85"/>
    <directionalLight ref={softbox} position={[-4,6,3]}/>
    <directionalLight position={[3,3,-4]} intensity={.56} color="#bad9ff"/>
    <group scale={scale} rotation-y={robotYaw}>
      <primitive object={model} position={offset}/>
    </group>
  </>,scene)
}
