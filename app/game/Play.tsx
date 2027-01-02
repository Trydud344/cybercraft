import { createPortal, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { createDemonstration, chassisMotion, period, showcasePose } from '../robotCycle'
import { createRobotRig, robotAsset, type RobotJoint, type RobotPose } from '../robotRig'
import { Fragment, useLayoutEffect, useMemo, useRef } from 'react'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { MeshBVH, acceleratedRaycast, type MeshBVHOptions } from 'three-mesh-bvh'
import {
  Group,
  BufferAttribute,
  BufferGeometry,
  type Intersection,
  Mesh,
  Plane,
  Vector2,
  Vector3,
  RingGeometry,
  MathUtils,
  TextureLoader,
  SRGBColorSpace,
  InstancedMesh,
  InstancedBufferAttribute,
  Sphere,
  Spherical,
  SphereGeometry,
  MeshStandardMaterial,
  Object3D,
  Color,
  PlaneGeometry,
  MeshBasicMaterial,
  DataTexture,
  RGBAFormat,
  LinearFilter,
  PerspectiveCamera,
  Raycaster,
} from 'three'
import R from '@dimforge/rapier3d-compat'
import { cameraLead, homePosition, returnCamera, shortestTurn } from './homeRoute'
import { flightPoint } from './cursorAim'
import { Simulation, forward, step, radius } from './simulation'
import { OutdoorLight } from './OutdoorLight'
import type { solarPosition } from '../solar'
import { finishMesh, ballFinish } from './finishes'

const path = (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/'
async function assets() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const textures = new TextureLoader()
  const [field, tags] = await Promise.all([
    loader.loadAsync(path + 'arena.glb'),
    Promise.all([1, 2, 3, 4].map((i) => textures.loadAsync(path + 'buzz-' + i + '.png'))),
    R.init(),
  ])
  tags.forEach((t) => (t.colorSpace = SRGBColorSpace))
  return { field, tags }
}
let cached: ReturnType<typeof assets>
function rig(scene: Group, anchors: Record<string, Vector3>, field = false) {
  const root = scene.clone()
  const joints: Record<string, Group> = {}
  for (const [name, point] of Object.entries(anchors)) {
    const joint = new Group()
    joint.position.copy(point)
    root.add(joint)
    joints[name] = joint
  }
  root.updateMatrixWorld(true)
  for (const mesh of [...root.children]) {
    if (!(mesh instanceof Mesh)) continue
    if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals()
    finishMesh(mesh, field)
    mesh.castShadow = !mesh.material.transparent
    mesh.receiveShadow = !mesh.material.transparent
    joints[mesh.name.split('_')[0]]?.attach(mesh)
  }
  // Split index lists while sharing the source vertex buffers and textures.
  const subset = (source: BufferGeometry, indices: number[]) => {
    const geometry = new BufferGeometry()
    for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute)
    geometry.setIndex(new BufferAttribute(Uint32Array.from(indices), 1))
    return geometry
  }
  const walls: Mesh[] = []
  const fixtures: Object3D[] = [...Object.values(joints)]
  const supports = new Group()
  root.add(supports)
  fixtures.push(supports)
  const flowers = Array.from({ length: 4 }, () => new Group())
  for (const flower of flowers) { root.add(flower); fixtures.push(flower) }
  for (const mesh of root.children.slice()) {
    if (!(mesh instanceof Mesh)) continue
    if (['field_11', 'field_12'].includes(mesh.name)) walls.push(mesh)
    if (mesh.name === 'field_19') supports.attach(mesh)
    if (['field_6', 'field_9', 'field_10'].includes(mesh.name)) {
      const geometry = mesh.geometry, positions = geometry.attributes.position, indices = geometry.index
      const groups: number[][] = [[], [], [], []]
      const center = new Vector3(), point = new Vector3()
      for (let i = 0; i < indices.count; i += 3) {
        center.set(0, 0, 0)
        for (let k = 0; k < 3; k++) center.add(point.fromBufferAttribute(positions, indices.getX(i + k)).applyMatrix4(mesh.matrixWorld))
        const group = groups[(center.x > 0 ? 2 : 0) + (center.z > 0 ? 1 : 0)]
        group.push(indices.getX(i), indices.getX(i + 1), indices.getX(i + 2))
      }
      for (let i = 0; i < flowers.length; i++) {
        const part = mesh.clone()
        part.geometry = subset(geometry, groups[i])
        part.material = (mesh.material as MeshStandardMaterial).clone()
        flowers[i].add(part)
      }
      root.remove(mesh)
      ;(mesh.material as MeshStandardMaterial).dispose()
    }
    if (!['field_7', 'field_8'].includes(mesh.name)) continue
    const geometry = mesh.geometry
    const indices = geometry.index
    const positions = geometry.attributes.position
    const perimeter: number[] = [], interior: number[] = []
    const point = new Vector3(), center = new Vector3()
    for (let i = 0; i < indices.count; i += 3) {
      center.set(0, 0, 0)
      for (let k = 0; k < 3; k++) center.add(point.fromBufferAttribute(positions, indices.getX(i + k)).applyMatrix4(mesh.matrixWorld))
      center.divideScalar(3)
      const group = Math.max(Math.abs(center.x), Math.abs(center.z)) > 1.65 ? perimeter : interior
      group.push(indices.getX(i), indices.getX(i + 1), indices.getX(i + 2))
    }
    const wall = mesh.clone()
    wall.material = (mesh.material as MeshStandardMaterial).clone()
    wall.geometry = subset(geometry, perimeter)
    mesh.geometry = subset(geometry, interior)
    root.add(wall)
    walls.push(wall)
    supports.attach(mesh)
  }
  return { root, joints, walls, fixtures, flowers, wallHeights: walls.map(wall => wall.position.y) }
}

// Track actual mesh intersections along several sightlines to the robot.
// A small delay between raycasts keeps dense CAD geometry affordable.
function createOcclusionFader(fixtures: Object3D[]) {
  const ray = new Raycaster()
  ray.firstHitOnly = true
  const hits: Intersection[] = []
  const lastCamera = new Vector3(Infinity, Infinity, Infinity), lastRobot = lastCamera.clone()
  const end = new Vector3(), direction = new Vector3()
  const samples = [new Vector3(0, .19, 0), new Vector3(0, .33, 0), new Vector3(-.14, .19, 0), new Vector3(.14, .19, 0), new Vector3(0, .12, -.14), new Vector3(0, .12, .14)]
  const objects = fixtures.map(root => {
    root.traverse(child => {
      if (!(child instanceof Mesh)) return
      child.geometry.boundsTree ??= new MeshBVH(child.geometry, { indirect: true } as MeshBVHOptions & { indirect: boolean })
      child.raycast = acceleratedRaycast
    })
    return { root, rotation: root.quaternion.clone(), position: root.position.clone(), visible: root.visible, blocked: false, opacity: 1,
      materials: new Map<Mesh, { opacity: number; transparent: boolean; depthWrite: boolean; shadow: boolean }>() }
  })
  let elapsed = .1
  return (camera: Vector3, robot: Vector3, dt: number) => {
    elapsed += dt
    const moved = lastCamera.distanceToSquared(camera) > .000004 || lastRobot.distanceToSquared(robot) > .000004
      || objects.some(object => object.visible !== object.root.visible || !object.rotation.equals(object.root.quaternion) || !object.position.equals(object.root.position))
    if (elapsed >= .075 && moved) {
      elapsed = 0
      lastCamera.copy(camera)
      lastRobot.copy(robot)
      for (const object of objects) {
        object.rotation.copy(object.root.quaternion)
        object.position.copy(object.root.position)
        object.visible = object.root.visible
        object.root.updateWorldMatrix(true, true)
        object.blocked = object.visible && samples.some(sample => {
          end.copy(robot).add(sample)
          direction.copy(end).sub(camera)
          ray.far = Math.max(0, direction.length() - .02)
          ray.set(camera, direction.normalize())
          hits.length = 0
          ray.intersectObject(object.root, true, hits)
          return hits.length > 0 && hits[0].distance < ray.far
        })
      }
    }
    for (const object of objects) {
      const target = object.blocked ? .08 : 1
      if (object.opacity === target && object.materials.size) continue
      const next = MathUtils.damp(object.opacity, target, object.blocked ? 23 : 8, dt)
      object.opacity = Math.abs(next - target) < .005 ? target : next
      const fading = object.opacity < .995
      object.root.traverse(child => {
        if (!(child instanceof Mesh) || Array.isArray(child.material)) return
        const material = child.material
        let original = object.materials.get(child)
        if (!original) {
          original = { opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite, shadow: child.castShadow }
          object.materials.set(child, original)
        }
        material.opacity = original.opacity * (fading ? object.opacity : 1)
        const transparent = original.transparent || fading
        if (material.transparent !== transparent) {
          material.transparent = transparent
          material.needsUpdate = true
        }
        material.depthWrite = original.depthWrite && !fading
        child.castShadow = original.shadow && !fading
      })
    }
  }

}
export async function prepare() {
  const { field, tags } = await (cached ??= assets().catch((e) => {
    cached = null
    throw e
  }))
  return function Play({
    command,
    cursorMode,
    rate,
    playing,
    orbitTarget,
    report,
    finish,
    shadowSize,
    sunPosition,
  }: {
    command: { exit: boolean; reset: boolean }
    cursorMode: boolean
    rate: number
    playing: boolean
    orbitTarget: Vector3
    report: (v: string) => void
    finish: (target: Vector3) => void
    shadowSize: number
    sunPosition: ReturnType<typeof solarPosition>
  }) {
    const { camera, gl } = useThree()
    const active = useRef(playing)
    active.current = playing
    const { scene: robot } = useGLTF(robotAsset, false, true)
    const state = useMemo(() => {
      const arena = rig(
        field.scene,
        {
          red: new Vector3(-0.324, 1.116, 0),
          blue: new Vector3(0.324, 1.116, 0),
        },
        true,
      )
      // Pick only arena solids. Exclude the driver, visual overlays,
      // animated demo feeder and other objects added to the scene below.
      const surfaces: Mesh[]=[]
      arena.root.traverse(object=>{
        if (!(object instanceof Mesh)) return
        object.geometry.boundsTree ??= new MeshBVH(object.geometry,{indirect:true} as MeshBVHOptions & {indirect:boolean})
        object.raycast=acceleratedRaycast
        surfaces.push(object)
      })
      const picker=new Raycaster()
      picker.firstHitOnly=true
      const sight=new MeshBasicMaterial({color:'#baff66',depthTest:false,depthWrite:false,transparent:true,toneMapped:false})
      const reticle=new Mesh(new RingGeometry(.78,1,40),sight)
      const trail=new InstancedMesh(new SphereGeometry(1,8,6),sight,28)
      reticle.renderOrder=trail.renderOrder=10
      trail.frustumCulled=false
      const driver = createRobotRig(robot, gl.capabilities.getMaxAnisotropy(), false)
      const demo = createDemonstration(robot)
      driver.root.add(demo.root)
      const feeder = arena.flowers[3].clone()
      arena.root.add(feeder)
      // Two authored halves share the rigid body's rotation. Instance
      // them so the perforations reveal rolling without extra draw calls per ball.
      const shells = ['Ball_Pollen_1','Ball_Pollen_2'].map(name=>{
        const mesh=robot.getObjectByName(name) as Mesh
        const batch=new InstancedMesh(mesh.geometry,mesh.material,64)
        batch.frustumCulled=false
        batch.castShadow=batch.receiveShadow=true
        arena.root.add(batch)
        return batch
      })
      const balls = new InstancedMesh(new SphereGeometry(1, 32, 24), ballFinish(), 64)
      const ballFade = new InstancedBufferAttribute(new Float32Array(64).fill(1), 1)
      balls.geometry.setAttribute('instanceFade', ballFade)
      const ballMaterial = balls.material as MeshStandardMaterial
      ballMaterial.alphaHash = true
      ballMaterial.onBeforeCompile = shader => {
        shader.vertexShader = 'attribute float instanceFade; varying float vInstanceFade;\n' + shader.vertexShader
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceFade = instanceFade;')
        shader.fragmentShader = 'varying float vInstanceFade;\n' + shader.fragmentShader
        shader.fragmentShader = shader.fragmentShader.replace('#include <alphahash_fragment>', 'diffuseColor.a *= vInstanceFade;\n#include <alphahash_fragment>')
      }
      balls.frustumCulled = false
      balls.castShadow = true
      balls.receiveShadow = true
      const marker = new Group()
      const contactData = new Uint8Array(64 * 64 * 4)
      for (let y = 0; y < 64; y++)
        for (let x = 0; x < 64; x++) {
          const distance = Math.hypot((x - 31.5) / 31.5, (y - 31.5) / 31.5)
          contactData[(y * 64 + x) * 4 + 3] = Math.round(
            255 * Math.exp(-distance * distance * 4.8) * Math.max(0, 1 - distance),
          )
        }
      const contactTexture = new DataTexture(contactData, 64, 64, RGBAFormat)
      contactTexture.minFilter = contactTexture.magFilter = LinearFilter
      contactTexture.needsUpdate = true
      const contact = new InstancedMesh(
        new PlaneGeometry(1, 1),
        new MeshBasicMaterial({ map: contactTexture, transparent: true, opacity: 0.8, depthWrite: false }),
        65,
      )
      contact.frustumCulled = false
      contact.renderOrder = 1
      return {
        arena,
        surfaces,picker,reticle,trail,sight,
        cursor:new Vector2(),
        cursorInside:false,
        hitPoint:new Vector3(),
        surfacePoint:new Vector3(),
        fadeOccluders: createOcclusionFader([...arena.fixtures, ...arena.walls]),
        ballFade,
        ballOccluder: new Raycaster(),
        ballSphere: new Sphere(),
        ballSightline: new Vector3(),
        ballOffset: new Vector3(0, .19, 0),
        ballHeight: new Vector3(0, .105, 0),
        ballDelta: new Vector3(),
        driver,
        demo,
        demoTime: 0,
        feeder,
        shells,

        balls,
        marker,
        contact,
        contactTexture,
        originalFov: camera instanceof PerspectiveCamera ? camera.fov : 48,
        sim: null as Simulation,
        clock: 0,
        blend: 0,
        last: '',
        home: camera.position.clone(),
        orientation: camera.quaternion.clone(),
        dummy: new Object3D(),
        follow: new Vector3(),
        lookTarget: new Vector3(),
        cameraReady: false,
        mouse: { pointer: null as number | null, x: 0, y: 0, lastInput: -Infinity, mix: 0,
          orbit: new Spherical(), desired: new Spherical(), chase: new Spherical(), offset: new Vector3(),
          target: new Vector3(), look: new Vector3() },
        wasPlaying: false,
        pose: {} as RobotPose,
        robotPosition: new Vector3(),
        wheelPose: {Wheel_FL:0,Wheel_FR:0,Wheel_RL:0,Wheel_RR:0},
        previousCenter: new Vector3(),
        previousHeading: undefined as number | undefined,
        exitCamera:camera.position.clone(),
        exitOrientation:camera.quaternion.clone(),
        homeOrbit:new Spherical(),
        viewOrbit:new Spherical(),
      }
    }, [camera, gl, robot])
    useLayoutEffect(() => {
      const planes = gl.clippingPlanes
      gl.clippingPlanes = [new Plane(new Vector3(0, 1, 0), 0)]
      const mouse = state.mouse
      const canvas = gl.domElement
      const clear = () => {
        if (mouse.pointer !== null && canvas.hasPointerCapture(mouse.pointer)) canvas.releasePointerCapture(mouse.pointer)
        mouse.pointer = null
        state.cursorInside=false
        mouse.lastInput = -Infinity
        state.sim.keys.clear()
        state.sim.trigger = 0
      }
      function key(e: KeyboardEvent) {
        if (!active.current || command.exit) return
        if (!['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'Space', 'KeyR'].includes(e.code)) return
        e.preventDefault()
        if (e.type === 'keyup') state.sim.keys.delete(e.code)
        else if (e.code === 'KeyR') {
          if (!e.repeat) command.reset = true
        } else {
          if (e.code === 'Space' && !e.repeat && state.sim.inventory.length) state.sim.trigger = 1.8
          state.sim.keys.add(e.code)
        }
      }
      function pointerDown(event: PointerEvent) {
        if (!active.current || command.exit || state.blend < 1 || event.button !== 0 || mouse.pointer !== null) return
        mouse.pointer = event.pointerId
        mouse.x = event.clientX
        mouse.y = event.clientY
        canvas.setPointerCapture(event.pointerId)
      }
      function beginManualCamera() {
        const now = performance.now()
        if (now - mouse.lastInput >= 4000) {
          mouse.target.copy(state.robotPosition).setY(.295)
          mouse.orbit.setFromVector3(mouse.offset.copy(camera.position).sub(mouse.target))
          mouse.desired.copy(mouse.orbit)
        }
        mouse.lastInput = now
      }
      function leaveCanvas() { state.cursorInside=false }
      function pointerMove(event: PointerEvent) {
        const bounds=canvas.getBoundingClientRect()
        state.cursor.set(2*(event.clientX-bounds.left)/bounds.width-1,1-2*(event.clientY-bounds.top)/bounds.height)
        state.cursorInside=Math.abs(state.cursor.x)<=1 && Math.abs(state.cursor.y)<=1
        if (mouse.pointer !== event.pointerId || !active.current || command.exit) return
        const dx = event.clientX - mouse.x, dy = event.clientY - mouse.y
        mouse.x = event.clientX
        mouse.y = event.clientY
        if (!dx && !dy) return
        beginManualCamera()
        const sensitivity = Math.PI / Math.max(240, canvas.clientHeight)
        mouse.desired.theta -= dx * sensitivity
        mouse.desired.phi = MathUtils.clamp(mouse.desired.phi - dy * sensitivity, .16, Math.PI / 2 - .05)
      }
      function wheel(event: WheelEvent) {
        if (!active.current || command.exit || state.blend < 1 || !event.deltaY) return
        event.preventDefault()
        beginManualCamera()
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1
        const delta = MathUtils.clamp(event.deltaY * unit, -240, 240)
        mouse.desired.radius = MathUtils.clamp(mouse.desired.radius * Math.exp(delta * .002), .65, 6)
      }
      function pointerEnd(event: PointerEvent) {
        if (mouse.pointer !== event.pointerId) return
        mouse.pointer = null
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      }
      canvas.addEventListener('wheel', wheel, { passive: false })
      canvas.addEventListener('pointerdown', pointerDown)
      canvas.addEventListener('pointermove', pointerMove)
      canvas.addEventListener('pointerleave', leaveCanvas)
      canvas.addEventListener('pointerup', pointerEnd)
      canvas.addEventListener('pointercancel', pointerEnd)
      canvas.addEventListener('lostpointercapture', pointerEnd)
      state.sim = new Simulation(field.scene)
      for (let i = 0; i < 60; i++) state.sim.tick()
      state.sim.keys.clear()
      window.addEventListener('keydown', key)
      window.addEventListener('keyup', key)
      window.addEventListener('blur', clear)
      document.addEventListener('visibilitychange', clear)
      return () => {
        canvas.removeEventListener('wheel', wheel)
        canvas.removeEventListener('pointerdown', pointerDown)
        canvas.removeEventListener('pointermove', pointerMove)
        canvas.removeEventListener('pointerleave', leaveCanvas)
        canvas.removeEventListener('pointerup', pointerEnd)
        canvas.removeEventListener('pointercancel', pointerEnd)
        canvas.removeEventListener('lostpointercapture', pointerEnd)
        window.removeEventListener('keydown', key)
        window.removeEventListener('keyup', key)
        window.removeEventListener('blur', clear)
        document.removeEventListener('visibilitychange', clear)
        state.sim.world.free()
        for (const root of [state.arena.root])
          root.traverse((object) => {
            if (object instanceof Mesh && object.material instanceof MeshStandardMaterial)
              object.material.dispose()
          })
        state.driver.dispose()
        state.trail.dispose()
        state.reticle.geometry.dispose()
        state.trail.geometry.dispose()
        state.sight.dispose()
        for (const shell of state.shells) shell.dispose()
        state.contact.dispose()
        state.contact.geometry.dispose()
        ;(state.contact.material as MeshBasicMaterial).dispose()
        state.contactTexture.dispose()
        if (camera instanceof PerspectiveCamera) {
          camera.fov = state.originalFov
          camera.updateProjectionMatrix()
        }
        balls.dispose()
        balls.geometry.dispose()
        ;(balls.material as MeshStandardMaterial).dispose()
        gl.clippingPlanes = planes
        camera.position.copy(state.home)
        camera.quaternion.copy(state.orientation)
      }
    }, [state, gl, camera, command])
    const { arena, driver, balls, marker, dummy } = state
    useFrame((_, delta) => {
      if (!state.sim) return
      const dt = Math.min(0.09, delta)
      if (command.reset && !command.exit) {
        state.sim.world.free()
        state.sim = new Simulation(field.scene)
        state.clock = 0
        state.pose = {}
        state.cameraReady = false
        state.mouse.lastInput = -Infinity
        state.mouse.mix = 0
        command.reset = false
      }
      const sim = state.sim
      if (playing && !state.wasPlaying) {
        sim.preparePlay()
        state.homeOrbit.setFromVector3(camera.position.clone().sub(orbitTarget))
        state.home.copy(camera.position)
        state.orientation.copy(camera.quaternion)
        state.originalFov = camera instanceof PerspectiveCamera ? camera.fov : 48
        state.cameraReady = false
        state.mouse.lastInput = -Infinity
        state.mouse.mix = 0
      }
      state.wasPlaying = playing
      if (playing && command.exit && state.blend===1 && !sim.returning) {
        state.exitCamera.copy(camera.position)
        state.exitOrientation.copy(camera.quaternion)
        sim.beginReturn()
        state.demoTime=0
      }
      const trip=playing && command.exit ? sim.returning : undefined
      if (trip) {
        state.clock+=dt
        while(state.clock>=step) {
          sim.tick()
          state.clock-=step
        }
        state.blend=1-trip.elapsed/trip.route.duration
      } else {
        // Cancelling during entry simply reverses the unfinished transition.
        state.blend=MathUtils.clamp(state.blend+dt*(playing && !command.exit?1:-1)/1.65,0,1)
      }
      const blend = MathUtils.smootherstep(state.blend, 0, 1)
      const exiting = playing && command.exit && !blend
      const height = 0.105
      const aiming=cursorMode && playing && !command.exit && blend===1
      if (sim.cursorMode!==aiming) sim.trigger=0
      sim.cursorMode=aiming
      sim.cursorPoint=undefined
      if(aiming && state.cursorInside){
        state.picker.setFromCamera(state.cursor,camera)
        const hit=state.picker.intersectObjects(state.surfaces,false).find(({object,point})=>
          object.visible && point.y>=height-.01 && object instanceof Mesh && object.material.opacity>.1)
        if(hit){
          state.surfacePoint.copy(hit.point)
          sim.cursorPoint=state.hitPoint.copy(hit.point)
          sim.cursorPoint.y=Math.max(radius(sim.inventory[0]?.kind ?? 'Pollen'),hit.point.y-height)
        }
      }
      if (playing && !command.exit && blend === 1 && document.hasFocus() && !document.hidden) {
        state.clock += dt
        while (state.clock >= step) {
          sim.tick()
          state.clock -= step
        }
      }
      const alpha = exiting ? 1 : state.clock / step
      const position = state.robotPosition.lerpVectors(sim.previousPosition, sim.position, alpha)
      const yaw = MathUtils.lerp(sim.previousYaw, sim.yaw, alpha)
      arena.root.position.y = height
      const wallRise = MathUtils.smoothstep(state.blend, .12, .95)
      arena.walls.forEach((wall, index) => {
        wall.position.y = arena.wallHeights[index] - .48 * (1 - wallRise)
        wall.visible = wallRise > 0
      })
      const demo = state.demo
      const show = !playing && !state.blend
      const demoMix = 1-MathUtils.smoothstep(blend,0,.24)
      demo.root.visible = demoMix>0
      if (show && rate) state.demoTime = (state.demoTime + dt*rate) % period
      const motion = chassisMotion(state.demoTime)
      const t = state.demoTime
      const lift = (a:number,b:number) => MathUtils.smoothstep(t,a,a+.42)-MathUtils.smoothstep(t,b,b+.42)
      const raised = lift(7,10.83)+lift(18.9,23.33)
      state.feeder.visible = demoMix>0 && raised>0
      state.feeder.position.set(position.x+.427-.594,(raised*demoMix-1)*.6,position.z-1.728)
      if (demo.root.visible) {
        demo.update(t)
        for(const ball of demo.root.children) ball.scale.multiplyScalar(demoMix)
      }
      const playCenter=position.clone()
      const heading = trip ? yaw : motion.yaw+shortestTurn(motion.yaw,yaw)*blend
      if (!trip) {
        position.x+=motion.advance*(1-blend)
        position.z+=motion.side*(1-blend)
      }
      driver.root.position.copy(position).setY(height)
      driver.root.rotation.y=heading
      const pose=state.pose
      for (const joint of Object.keys(sim.mechanisms) as RobotJoint[]) {
        pose[joint] = MathUtils.lerp(sim.previousMechanisms[joint] ?? 0, sim.mechanisms[joint], alpha)
      }
      if(blend<1) {
        const explore=showcasePose(t)
        for(const joint of Object.keys(explore) as RobotJoint[]) {
          const start=explore[joint], end=pose[joint]??0
          // Keep the spinning shafts from rewinding hundreds of turns.
          const spin=joint.startsWith('Flywheel') || joint==='IntakeRoller' || joint==='FeedRoller_Front'
          pose[joint]=spin ? start+shortestTurn(start,end)*blend : MathUtils.lerp(start,end,blend)
        }
      }
      // Integrate the displayed chassis movement across both modes, so
      // the wheels keep their phase even when the underlying clock changes.
      if(state.previousHeading!==undefined) {
        const turn=shortestTurn(state.previousHeading,heading)
        const travel=position.clone().sub(state.previousCenter)
        const ahead=forward(state.previousHeading+turn*.5)
        const distance=travel.dot(ahead), side=travel.dot(ahead.cross(new Vector3(0,1,0)))
        const rotation=turn*.373
        state.wheelPose.Wheel_FL+=(distance-side+rotation)/.0523
        state.wheelPose.Wheel_FR+=(distance+side-rotation)/.0523
        state.wheelPose.Wheel_RL+=(distance+side+rotation)/.0523
        state.wheelPose.Wheel_RR+=(distance-side-rotation)/.0523
      }
      state.previousHeading=heading
      state.previousCenter.copy(position)
      driver.pose(Object.assign(pose,state.wheelPose))
      const f = forward(yaw)
      arena.joints.red.rotation.x = MathUtils.lerp(sim.targets[0].previousAngle, sim.targets[0].angle, alpha)
      arena.joints.blue.rotation.x = MathUtils.lerp(sim.targets[1].previousAngle, sim.targets[1].angle, alpha)
      balls.position.y = marker.position.y = arena.root.position.y
      let shellCount=0
      balls.count = sim.balls.length
      sim.balls.forEach((b, i) => {
        dummy.position.lerpVectors(b.previous,b.position,alpha)
        if(b.held && blend<1) dummy.position.sub(playCenter).applyAxisAngle(new Vector3(0,1,0),heading-yaw).add(position)
        dummy.quaternion.slerpQuaternions(b.previousRotation, b.rotation, alpha)
        const useShell=b.flowerPollen && playing
        if (useShell) {
          dummy.scale.setScalar(b.held?1-demoMix:1)
          dummy.updateMatrix()
          for (const shell of state.shells) shell.setMatrixAt(shellCount,dummy.matrix)
          shellCount++
        }
        dummy.scale.setScalar(useShell ? 0 : radius(b.kind)*(b.held?1-demoMix:1))
        dummy.updateMatrix()
        balls.setMatrixAt(i, dummy.matrix)
        if (!balls.instanceColor || !state.last)
          balls.setColorAt(
            i,
            new Color(b.kind === 'Pollen' ? '#ffcd0b' : b.kind === 'Blue' ? '#145fff' : '#fa263f'),
          )
      })
      for (const shell of state.shells) {
        shell.count=shellCount
        shell.instanceMatrix.needsUpdate=true
      }
      balls.instanceMatrix.needsUpdate = true
      const contact = state.contact
      contact.position.y = arena.root.position.y + 0.003
      contact.count = sim.balls.length + 1
      dummy.rotation.set(-Math.PI / 2, 0, 0)
      dummy.position.set(position.x, 0, position.z)
      dummy.scale.set(0.73, 0.73, 1)
      dummy.updateMatrix()
      contact.setMatrixAt(0, dummy.matrix)
      sim.balls.forEach((b, i) => {
        const ground = b.held || b.position.y > 0.22 ? 0.00001 : radius(b.kind) * 3.8 * (1 + b.position.y * 2)
        dummy.position.set(b.position.x, 0, b.position.z)
        dummy.scale.set(ground, ground, 1)
        dummy.updateMatrix()
        contact.setMatrixAt(i + 1, dummy.matrix)
      })
      contact.instanceMatrix.needsUpdate = true
      dummy.rotation.set(0, 0, 0)
      marker.visible = playing && !!sim.target && blend === 1
      if (sim.target) marker.position.copy(sim.target.mouth).setY(sim.target.mouth.y + height + 0.12)
      const follow = position.clone().addScaledVector(f, -1.35).setY(1.55)
      // Lift the chase camera above the baskets when backing up against the frame.
      for (let i = 1; i <= 10; i++) {
        const sample = position.clone().lerp(follow, i / 10)
        if (Math.abs(sample.x) < 0.64 && Math.abs(sample.z) < 0.61) {
          follow
            .copy(position)
            .addScaledVector(f, -Math.max(0.18, (i - 1) * 0.245))
            .setY(2.6)
          break
        }
      }
      const lookTarget = position.clone().addScaledVector(f, 0.46).setY(0.76)
      // Ease into a three-quarter view so the chassis doesn't hide the
      // tines. The driver's manual orbit still takes priority below.
      const pickupView = MathUtils.smoothstep(state.pose.FlowerRamp ?? 0, 0, MathUtils.degToRad(142))
      if (pickupView>0) {
        const side = f.clone().cross(new Vector3(0,1,0))
        const intakeView = position.clone().addScaledVector(f,-.24).addScaledVector(side,.68).setY(.97)
        follow.lerp(intakeView,pickupView)
        lookTarget.lerp(position.clone().addScaledVector(f,.19).setY(.29),pickupView)
      }
      if (!state.cameraReady) {
        state.follow.copy(follow)
        state.lookTarget.copy(lookTarget)
        state.cameraReady = true
      }
      state.follow.lerp(follow, 1 - Math.exp(-5 * dt))
      state.lookTarget.lerp(lookTarget, 1 - Math.exp(-7 * dt))
      if (trip) {
        const destination=homePosition.clone().setY(height+.19)
        const eye=state.home.clone().sub(orbitTarget).add(destination)
        const progress=returnCamera(state.exitCamera,eye,trip.elapsed,trip.route.duration,camera.position)
        const focus=exiting ? destination : position.clone().setY(height+.19)
        camera.lookAt(focus)
        camera.quaternion.slerp(state.exitOrientation,1-MathUtils.smootherstep(trip.elapsed,0,cameraLead))
        if(camera instanceof PerspectiveCamera){
          camera.fov=MathUtils.lerp(60,state.originalFov,progress)
          camera.updateProjectionMatrix()
        }
        if(exiting) finish(destination)
      } else if (playing && camera instanceof PerspectiveCamera) {
        camera.fov = MathUtils.lerp(state.originalFov, 60, blend)
        camera.updateProjectionMatrix()
      }
      if (playing && !trip) {
        const target = position.clone().setY(height + 0.19)

        const mouse = state.mouse
        const manual = !command.exit && performance.now() - mouse.lastInput < 4000
        mouse.mix = MathUtils.damp(mouse.mix, manual ? 1 : 0, manual ? 14 : 4, dt)
        if (mouse.mix < .002) mouse.mix = 0
        mouse.target.copy(target)
        mouse.look.copy(state.lookTarget)
        mouse.offset.copy(state.follow)
        if (mouse.mix > 0) {
          mouse.orbit.theta = MathUtils.damp(mouse.orbit.theta, mouse.desired.theta, 18, dt)
          mouse.orbit.phi = MathUtils.damp(mouse.orbit.phi, mouse.desired.phi, 18, dt)
          mouse.orbit.radius = MathUtils.damp(mouse.orbit.radius, mouse.desired.radius, 14, dt)
          mouse.chase.setFromVector3(mouse.offset.sub(target))
          const angle = mouse.orbit.theta - mouse.chase.theta
          // Interpolate around the robot so returning never cuts through the chassis.
          mouse.chase.theta += Math.atan2(Math.sin(angle), Math.cos(angle)) * mouse.mix
          mouse.chase.phi = MathUtils.lerp(mouse.chase.phi, mouse.orbit.phi, mouse.mix)
          mouse.chase.radius = MathUtils.lerp(mouse.chase.radius, mouse.orbit.radius, mouse.mix)
          mouse.offset.setFromSpherical(mouse.chase).add(target)
          mouse.look.lerp(target, mouse.mix)
        }
        if (blend===1) {
          camera.position.copy(mouse.offset)
          camera.lookAt(mouse.look)
        } else {
          // Orbit around the moving chassis instead of crossing through it.
          const home=state.homeOrbit
          const view=state.viewOrbit.setFromVector3(mouse.offset.sub(target))
          view.theta=home.theta+shortestTurn(home.theta,view.theta)*blend
          view.phi=MathUtils.lerp(home.phi,view.phi,blend)
          view.radius=MathUtils.lerp(home.radius,view.radius,blend)
          const center=orbitTarget.clone().lerp(target,blend)
          camera.position.setFromSpherical(view).add(center)
          camera.lookAt(center.clone().lerp(mouse.look,blend))
        }
        if (exiting) {
          state.sim.keys.clear()
          state.sim.trigger = 0
          finish(orbitTarget)
        }
      }
      const {reticle,trail,sight}=state
      const plan=sim.plan
      reticle.visible=aiming && !!sim.cursorPoint
      trail.visible=aiming && !!plan && !!sim.cursorPoint
      if(reticle.visible){
        reticle.position.copy(state.surfacePoint)
        reticle.quaternion.copy(camera.quaternion)
        reticle.scale.setScalar(camera.position.distanceTo(reticle.position)*.014)
        sight.color.set(!plan?'#ff6655':sim.ready?'#baff66':'#ffce65')
      }
      if(trail.visible){
        dummy.quaternion.identity()
        for(let i=0;i<trail.count;i++){
          flightPoint(plan,(i+1)/(trail.count+1),step,dummy.position)
          dummy.position.y+=height
          dummy.scale.setScalar(.003*camera.position.distanceTo(dummy.position))
          dummy.updateMatrix()
          trail.setMatrixAt(i,dummy.matrix)
        }
        trail.instanceMatrix.needsUpdate=true
      }
      state.fadeOccluders(camera.position, driver.root.position, dt)
      const ray = state.ballOccluder.ray
      state.ballSightline.copy(driver.root.position).add(state.ballOffset).sub(camera.position)
      const targetDistance = state.ballSightline.length()
      ray.set(camera.position, state.ballSightline.normalize())
      sim.balls.forEach((ball, i) => {
        const sphere = state.ballSphere
        sphere.center.lerpVectors(ball.previous, ball.position, alpha).add(state.ballHeight)
        // Include some clearance around the chassis silhouette.
        sphere.radius = radius(ball.kind) + .10
        const distance = state.ballSightline.dot(state.ballDelta.copy(sphere.center).sub(camera.position))
        const blocked = !ball.held && distance > -sphere.radius && distance < targetDistance - .16 && ray.intersectsSphere(sphere)
        state.ballFade.setX(i, MathUtils.damp(state.ballFade.getX(i), blocked ? .03 : 1, blocked ? 25 : 8, dt))
      })
      state.ballFade.needsUpdate = true
      const aimStatus = !sim.cursorPoint?'Point at field':!plan?'Out of reach':sim.ready?'Ready':'Aiming'
      const status =
        !playing || blend < 1 || trip
          ? (trip && !exiting ? 'returning' : '')
          : sim.inventory.map((b) => b.kind).join(',') +
            '|' +
            (aiming?'Cursor':sim.target?.name || 'Straight ahead') +
            '|' +
            (!sim.inventory.length?'Empty':aiming?aimStatus:sim.ready?(sim.target?'Locked':'Ready'):sim.target?'Tracking':'Preparing')
      if (status !== state.last) {
        state.last = status
        report(status)
      }
    }, -0.5)
    return (
      <>
        <primitive object={arena.root} />
        <primitive object={driver.root} />
        <directionalLight position={[3,4,4]} color="#e2efff" intensity={.82} />
        <primitive object={balls} />
        <primitive object={state.contact} />
        <primitive object={state.trail} />
        <primitive object={state.reticle} />
        <primitive object={marker}>
          <mesh rotation-z={Math.PI}>
            <coneGeometry args={[0.054, 0.078, 4]} />
            <meshBasicMaterial color="#baff66" />
          </mesh>
        </primitive>
        {['red', 'blue'].flatMap((color, i) =>
          [-1, 1].map((sign, k) => {
            const dir = i ? -1 : 1
            const top = sign === dir
            return (
              <Fragment key={color + k}>
                {createPortal(
                  <>
                    <mesh
                      position={[0, top ? 0.142 : -0.214, sign * (top ? 0.331 : 0.293)]}
                      rotation={[
                        top ? (-sign * Math.PI) / 3 : (-sign * 2 * Math.PI) / 3,
                        sign < 0 ? Math.PI : 0,
                        0,
                      ]}
                    >
                      <planeGeometry args={[0.432, 0.127]} />
                      <meshBasicMaterial map={tags[i * 2 + k]} side={2} />
                    </mesh>
                  </>,
                  arena.joints[color],
                )}
              </Fragment>
            )
          }),
        )}
        <OutdoorLight position={sunPosition} shadowSize={shadowSize} />
      </>
    )
  }
}
