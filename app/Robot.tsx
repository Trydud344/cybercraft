import { moonPosition } from './ocean'
import { framing } from "./CameraRig"
import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, DirectionalLight, Group, Matrix4, Mesh, Vector3, WebGLRenderTarget } from 'three'
import { useEffect, useMemo, useRef } from 'react'

export function Robot({reflection,sun}: {sun: Vector3, reflection: WebGLRenderTarget}) {
  const {scene: model} = useGLTF((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/starter-bot.glb', false, true)
  const aspect = useThree(s => s.size.width/s.size.height)
  const scale = 6.35*framing(aspect)
  const offset = useMemo(()=>{
    const box = new Box3().setFromObject(model,true)
    const center = box.getCenter(new Vector3())
    center.y = box.min.y
    return center.negate()
  },[model])
  const group = useRef<Group>(null!)
  const sunlight = useRef<DirectionalLight>(null!)
  const view = useMemo(()=>new Matrix4(),[])
  const last = useMemo(()=>new Matrix4(),[scale,reflection.width,reflection.height])

  // A remount can recreate the reflection target without moving the camera.
  useEffect(()=>{ last.identity() },[last,reflection])

  // Cache the mirrored pass while the camera is stationary. Water distortion
  // is applied separately on every frame by the ocean shader.
  useFrame(({camera,gl,scene})=>{
    camera.updateMatrixWorld()
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    const light=sunlight.current
    if(last.equals(view) && light.position.equals(sun)) return
    light.position.copy(sun)
    light.intensity=Math.min(3,Math.max(0,sun.y*12))
    light.color.setRGB(1,.55+.4*Math.max(0,sun.y),.29+.6*Math.max(0,sun.y))
    last.copy(view)
    const ocean = scene.getObjectByName('water') as Mesh
    const target = gl.getRenderTarget()
    const alpha = gl.getClearAlpha()
    ocean.visible = false
    group.current.scale.y = -1
    gl.setRenderTarget(reflection)
    gl.setClearAlpha(0)
    gl.clear()
    gl.render(scene,camera)
    gl.setClearAlpha(alpha)
    gl.setRenderTarget(target)
    group.current.scale.y = 1
    ocean.visible = true
  })
  return <group ref={group}>
    <directionalLight ref={sunlight}/>
    <hemisphereLight args={['#dbe9ff','#878aaf',.59]}/>
    <directionalLight position={[-4,6,3]} intensity={2.25} color="#fff4e3"/>
    <directionalLight position={[3,3,-4]} intensity={2.45} color="#bad9ff"/>
    <directionalLight position={moonPosition(aspect)} intensity={2.1} color="#dceaff"/>
    <group scale={scale} rotation-y={.64}>
      <primitive object={model} position={offset}/>
    </group>
  </group>
}
