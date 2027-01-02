import R from '@dimforge/rapier3d-compat'
import { Vector3, Quaternion, CatmullRomCurve3, MathUtils, type Group, Mesh } from 'three'
import { approach, clearance, dock, rampSeconds, rampAngle, transferSeconds, flowerPath, forkLift, liftPollen } from './flower'
import { cameraLead, homePosition, homeRoute, playYaw, shortestTurn } from './homeRoute'
import { planShot, type ShotPlan } from './cursorAim'
import type { RobotPose } from '../robotRig'

export const step = 1 / 60
const up = new Vector3(0, 1, 0)
const gravity = 9.81
const clamp = MathUtils.clamp
export type Kind = 'Pollen' | 'Red' | 'Blue'
export const radius = (kind: Kind) => (kind === 'Pollen' ? 0.0356 : 0.0457)
export const side = (kind: Kind) => (kind === 'Pollen' ? 1 : -1)
export const pivot = (sign: number) => new Vector3(0.0686, 0.2323, sign > 0 ? 0.1011 : -0.0953)
export const forward = (yaw: number) => new Vector3(-Math.cos(yaw), 0, Math.sin(yaw))
const axis = new Vector3(1, 0, 0)
type Transport = {
  slot: number
  local: Vector3
  fromFork?: boolean
  path?: CatmullRomCurve3
  elapsed: number
  feed?: { path: CatmullRomCurve3; elapsed: number; manual: boolean; point?: Vector3 }
}
type Ball = { flowerPollen?: boolean; kind: Kind; body: R.RigidBody; position: Vector3; previous: Vector3; rotation: Quaternion; previousRotation: Quaternion; held: boolean; transport?: Transport }

const pickupDuration = .42
const feedDuration = .32
// The intake, feed rollers, and selector are aligned with the authored CAD pivots.
function storagePosition(slot: number, kind: Kind) {
  if (kind==='Pollen') return [
    new Vector3(.049,.138,.101), new Vector3(-.024,.128,.101),
    new Vector3(-.082,.084,.096), new Vector3(-.049,.11,.032),
  ][slot]
  return new Vector3([.049,-.044,-.12,-.166][slot],[.138,.128,.076,.046][slot],-.095)
}
export class Target {
  balls: Ball[] = []
  basket?: R.RigidBody
  turn = 0
  progress = 0
  constructor(
    public name: string,
    public center: Vector3,
    public direction = 0,
  ) {}
  get hive() {
    return this.direction !== 0
  }
  get facing() {
    return this.direction * (this.turn ? -1 : 1)
  }
  previousAngle = 0
  get angle() {
    const q = this.basket?.rotation()
    return q ? 2 * Math.atan2(q.x, q.w) : 0
  }
  get mouth() {
    return this.center.clone().add(this.hive
      ? new Vector3(0, 0.39, this.facing * 0.32)
      : new Vector3(0, 0.55, 0))
  }

}

export class Simulation {
  world = new R.World({ x: 0, y: -gravity, z: 0 })
  keys = new Set<string>()
  position = homePosition.clone()
  velocity = new Vector3()
  previousPosition = this.position.clone()
  yaw = playYaw
  previousYaw = this.yaw
  turnSpeed = 0
  returning?: { route: ReturnType<typeof homeRoute>; elapsed:number; heading:number }
  cursorMode = false
  cursorPoint?: Vector3
  plan?: ShotPlan
  aim = this.yaw
  pitch = 1
  mechanisms: RobotPose = {}
  previousMechanisms: RobotPose = {}
  private flySpeed = [0, 0]
  private intakeSpeed = 0
  private feedSpeed = 0
  private feedTime = 0
  private gateTime = 0
  private flower?: Target
  private rampPhase = 0
  private shakeTime = 0
  private shakeStrength = 0
  private lift = 0
  private launchSpeed = 0
  trigger = 0
  cooldown = 0
  targets = [
    new Target('Red Hive', new Vector3(-0.324, 1.116, 0), 1),
    new Target('Blue Hive', new Vector3(0.324, 1.116, 0), -1),
    ...[
      [0.594, 1.728],
      [-0.594, -1.728],
      [1.728, -0.594],
      [-1.728, 0.594],
    ].map(([x, z], i) => new Target('Flower ' + (i + 1), new Vector3(x, 0, z))),
  ]
  balls: Ball[] = []
  inventory: Ball[] = []
  chassis = this.world.createRigidBody(
    R.RigidBodyDesc.kinematicPositionBased().setTranslation(-0.38, 0.13, 1.31),
  )
  target: Target
  ready = false
  constructor(arena: Group) {
    arena.updateMatrixWorld(true)
    const box = (x: number, y: number, z: number, w: number, h: number, d: number) =>
      this.world.createCollider(R.ColliderDesc.cuboid(w, h, d).setTranslation(x, y, z).setRestitution(0.34))
    box(0, -0.05, 0, 1.82, 0.05, 1.82)
    for (const s of [-1, 1]) {
      box(1.81 * s, 0.15, 0, 0.015, 0.15, 1.81)
      box(0, 0.15, 1.81 * s, 1.81, 0.15, 0.015)
      for (const z of [-0.46, 0.46]) box(0.6 * s, 0.08, z, 0.036, 0.08, 0.04)
    }
    box(0, 0.94, 0, 0.385, 0.08, 0.085)
    this.world.createCollider(R.ColliderDesc.cuboid(0.185, 0.116, 0.208), this.chassis)
    for (const t of this.targets) {
      if (t.hive) {
        const anchor = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(t.center.x, t.center.y, 0))
        const body = (t.basket = this.world.createRigidBody(
          R.RigidBodyDesc.dynamic().setTranslation(t.center.x, t.center.y, 0)
            .setAngularDamping(1.8).setCanSleep(false).setCcdEnabled(true),
        ))
        const zero = { x: 0, y: 0, z: 0 }
        const hinge = this.world.createImpulseJoint(R.JointData.revolute(zero, zero, axis), anchor, body, true) as R.RevoluteImpulseJoint
        hinge.setLimits(Math.min(0, t.direction * Math.PI / 3), Math.max(0, t.direction * Math.PI / 3))
        // The transparent polycarbonate mesh contains the real sloped floors and walls.
        const panel = arena.getObjectByName(t.direction > 0 ? 'red_2' : 'blue_13') as Mesh
        const geometry = panel.geometry
        const positions = geometry.attributes.position
        const vertices = new Float32Array(positions.count * 3)
        const point = new Vector3()
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(panel.matrixWorld).sub(t.center)
          point.toArray(vertices, i * 3)
        }
        const indices = Uint32Array.from(geometry.index.array)
        this.world.createCollider(R.ColliderDesc.trimesh(vertices, indices)
          .setMassProperties(0.65, zero, { x: 0.065, y: 0.08, z: 0.04 }, { x: 0, y: 0, z: 0, w: 1 })
          .setFriction(0.4).setRestitution(0.05), body)
      }
      if (!t.hive)
        for (const x of [-0.044, 0.044])
          for (const z of [-0.044, 0.044])
            this.world.createCollider(
              R.ColliderDesc.cylinder(0.217, 0.012).setTranslation(t.center.x + x, 0.324, t.center.z + z),
            )
      for (let i = 0; i < (t.hive ? 3 : 4); i++)
        this.create(t.hive ? (t.direction === 1 ? 'Red' : 'Blue') : 'Pollen', t.center.clone().add(
          t.hive ? new Vector3((i - 1) * 0.1, 0.04, t.direction * 0.34).applyAxisAngle(axis, -t.direction * Math.PI / 6) : new Vector3(0, 0.036 + i * 0.072, 0),
        )).flowerPollen = !t.hive
    }
    for (const s of [-1, 1]) {
      for (const x of [-1.34, -0.92, -0.38, 0.05, 0.43, 0.98, 1.35]) {
        for (const z of [0.77, 1.12]) {
          if (s === 1 && x === -0.38 && z === 1.12) continue
          this.create(
            z === 0.77 || x === 0.05 ? 'Pollen' : s === 1 ? 'Red' : 'Blue',
            new Vector3(x, 0.055, z * s),
          )
        }
      }
    }
    for (const kind of ['Pollen', 'Blue'] as Kind[]) this.store(this.create(kind, this.position), true)
  }
  create(kind: Kind, position: Vector3) {
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setCcdEnabled(true)
        .setLinearDamping(0.42)
        .setAngularDamping(1.6),
    )
    this.world.createCollider(
      R.ColliderDesc.ball(radius(kind))
        .setMass(kind === 'Pollen' ? 0.025 : 0.0413)
        .setRestitution(0.46)
        .setFriction(0.6),
      body,
    )
    const ball: Ball = { body, kind, position: position.clone(), previous: position.clone(), rotation: new Quaternion(), previousRotation: new Quaternion(), held: false }
    this.balls.push(ball)
    return ball
  }
  store(ball: Ball, initial = false, fromFork = false) {
    const slot = [0, 1, 2, 3].find(index => !this.inventory.some(item => side(item.kind)===side(ball.kind) && item.transport?.slot === index))
    if (slot === undefined) return
    const destination = storagePosition(slot, ball.kind)
    const start = initial ? destination.clone() : ball.position.clone().sub(this.position).applyAxisAngle(up, -this.yaw)
    const transport: Transport = { slot, fromFork, local: start, elapsed: initial ? pickupDuration : 0 }
    if (fromFork) {
      transport.path = flowerPath(start,destination)
    } else if (!initial) {
      transport.path = new CatmullRomCurve3([
        start.clone(),
        new Vector3(-.205, radius(ball.kind) + .008, clamp(start.z, -.105, .105)),
        new Vector3(-.115, .052 + radius(ball.kind), destination.z),
        destination,
      ])
    }
    // Keep supporting the next ball until the bottom one rolls clear.
    if (fromFork) ball.body.setBodyType(R.RigidBodyType.KinematicPositionBased,true)
    else ball.body.setEnabled(false)
    ball.held = true
    ball.transport = transport
    this.inventory.push(ball)
    this.updateHeldPosition(ball, start)
    if (initial) ball.previous.copy(ball.position)
    if (!fromFork && !initial) this.feedTime = pickupDuration
  }
  private updateHeldPosition(ball: Ball, local: Vector3) {
    const transport = ball.transport!
    const travel = local.clone().sub(transport.local)
    const spin = up.clone().cross(travel)
    if (spin.lengthSq() > 1e-10) {
      const angle = spin.length() / radius(ball.kind)
      spin.normalize().applyAxisAngle(up, this.yaw)
      ball.rotation.premultiply(new Quaternion().setFromAxisAngle(spin, angle))
    }
    transport.local.copy(local)
    ball.position.copy(local).applyAxisAngle(up, this.yaw).add(this.position)
  }
  private advanceIntake() {
    for (const ball of this.inventory) {
      const transport = ball.transport!
      if (transport.feed) {
        this.updateHeldPosition(ball, transport.local)
        continue
      }
      if (transport.path) {
        const duration = transport.fromFork ? transferSeconds : pickupDuration
        transport.elapsed = Math.min(duration, transport.elapsed + step)
        const progress = transport.elapsed / duration
        const local = transport.path.getPointAt(MathUtils.smoothstep(progress, 0, 1))
        if (transport.fromFork) liftPollen(local,this.lift)
        this.updateHeldPosition(ball,local)
        if (transport.fromFork) {
          if (progress>.52) this.feedTime = .08
          if (ball.body.isEnabled()) {
            if (transport.local.x<-.221) {
              ball.body.setEnabled(false)
              ball.body.setBodyType(R.RigidBodyType.Dynamic,true)
            } else ball.body.setNextKinematicTranslation(ball.position)
          }
        }
        if (progress === 1) {
          transport.path = undefined
          transport.fromFork = false
        }
      } else {
        this.updateHeldPosition(ball, storagePosition(transport.slot, ball.kind))
      }
    }
  }
  release(ball: Ball, p: Vector3, v: Vector3) {
    const wasHeld = ball.held
    ball.held = false
    ball.transport = undefined
    ball.position.copy(p)
    if (!wasHeld) ball.previous.copy(p)
    ball.body.setEnabled(true)
    ball.body.setTranslation(p, true)
    ball.body.setRotation(ball.rotation, true)
    ball.body.setLinvel(v, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }
  private approachFlower(f:Vector3, desired:Vector3) {
    const right = f.clone().cross(up)
    const onFork = this.inventory.some(b=>b.transport?.fromFork)
    const flowers = this.targets.slice(2)
    if (!this.flower && this.inventory.length<4 && desired.dot(f)>=0 && this.velocity.dot(f)>-.05) {
      this.flower = flowers.find(t=>{
        const offset = t.center.clone().sub(this.position)
        const distance = offset.dot(f)
        return distance>.25 && distance<approach && Math.abs(offset.dot(right))<.13 &&
          t.balls.some(b=>b.kind==='Pollen' && !b.held)
      })
    }
    const flower = this.flower
    let seated = false
    if (flower) {
      const offset=flower.center.clone().sub(this.position)
      const distance=offset.dot(f), lateral=offset.dot(right)
      const aligned = Math.abs(lateral)<.18 && distance>.20
      const clear = offset.length()>clearance || !aligned
      const finished = this.inventory.length===4 || !flower.balls.some(b=>b.kind==='Pollen' && !b.held)
      seated = !finished && this.rampPhase===1 && Math.abs(distance-dock)<.009 &&
        Math.abs(lateral)<.045 && desired.dot(f)>=0
      if (!onFork && clear && (finished || !aligned || distance>approach+.08 || desired.dot(f)<-.1)) {
        this.flower = undefined
      } else if (aligned) {
        // Brake before the sweep, then allow a gentle final approach.
        const stop = this.rampPhase<1 ? clearance : dock
        const speed = desired.dot(f)
        if (speed>0) {
          const max = Math.min(this.rampPhase<1 ? 1.32 : .22,Math.max(0,distance-stop)*5)
          desired.addScaledVector(f,Math.min(max,speed)-speed)
          if (Math.abs(desired.dot(right))<.01)
            desired.addScaledVector(right,clamp(lateral*5,-.32,.32))
        }
      }
    }
    this.shakeStrength = clamp(this.shakeStrength + (seated ? 1 : -1)*step/.16,0,1)
    this.shakeTime = this.shakeStrength>0 ? this.shakeTime+step : 0
    this.lift = forkLift(this.shakeTime)*MathUtils.smootherstep(this.shakeStrength,0,1)
    this.rampPhase = clamp(this.rampPhase + (this.flower ? 1 : -1)*step/rampSeconds,0,1)
  }
  drive() {
    const key = (code: string) => Number(this.keys.has(code))
    const previousPosition = this.position.clone()
    this.turnSpeed = MathUtils.damp(this.turnSpeed, (key('KeyQ') - key('KeyE')) * 2.35, 10, step)
    const turn = this.turnSpeed * step
    this.yaw += turn
    const f = forward(this.yaw)
    const desired = f
      .clone()
      .multiplyScalar(key('KeyW') - key('KeyS'))
      .addScaledVector(f.clone().cross(up), key('KeyD') - key('KeyA'))
      .normalize()
      .multiplyScalar(1.32)
    this.approachFlower(f,desired)
    this.velocity.lerp(desired, 0.18)
    if (this.flower) {
      const gap=this.flower.center.clone().sub(this.position).dot(f)-(this.rampPhase<1 ? clearance : dock)
      const max = Math.max(0,gap/step)
      if (this.velocity.dot(f)>max) this.velocity.addScaledVector(f,max-this.velocity.dot(f))
    }
    const p = this.position.addScaledVector(this.velocity, step)
    // Reserve the rotated chassis footprint, including corner clearance at the supports.
    const extent = 0.226 * (Math.abs(f.x) + Math.abs(f.z))
    for (const t of this.targets.slice(2)) {
      const delta = p.clone().sub(t.center)
      const separation = t===this.flower && delta.dot(f)<-.25 ? .296 : extent+.07
      if (delta.length() < separation) p.copy(t.center).addScaledVector(delta.normalize(), separation)
    }
    // Each angled leg occupies its own footprint up to the robot's height.
    // Leave the central aisles open in both directions.
    for (const x of [-0.55, 0.55]) {
      for (const z of [-0.39, 0.39]) {
        const dx = p.x - x
        const dz = p.z - z
        const overlapX = 0.08 + extent - Math.abs(dx)
        const overlapZ = 0.11 + extent - Math.abs(dz)
        if (overlapX <= 0 || overlapZ <= 0) continue
        if (overlapX < overlapZ) p.x += Math.sign(dx || previousPosition.x - x || 1) * overlapX
        else p.z += Math.sign(dz || previousPosition.z - z || 1) * overlapZ
      }
    }
    for (const k of ['x', 'z'] as const) p[k] = clamp(p[k], extent - 1.79, 1.79 - extent)
    this.moveChassis(previousPosition,turn)
    const intake = p.clone().addScaledVector(f, 0.245)
    const near = (v: Vector3) => Math.hypot(v.x - intake.x, v.z - intake.z) < 0.175
    const available = this.inventory.length<4 && !this.inventory.some(b=>b.transport?.path || b.transport?.feed)
      && Math.abs(this.mechanisms.BallShutter??0)<.01
    if (available && this.flower && this.rampPhase===1) {
      const offset=this.flower.center.clone().sub(p)
      if (this.velocity.dot(f)>-.01 && offset.dot(f)<=.334 && offset.dot(f)>.25 && Math.abs(offset.dot(f.clone().cross(up)))<.064) {
        const bottom=this.flower.balls.find(b=>b.kind==='Pollen' && !b.held && b.position.y<.06)
        if (bottom) this.store(bottom,false,true)
      }
    } else if (available && !this.rampPhase) {
      const loose=this.balls.find(b=>b.body.isEnabled() && b.position.y<.122 && near(b.position)
        && !this.targets.some(t=>!t.hive && t.center.distanceToSquared(b.position)<.095**2))
      if (loose) this.store(loose)
    }
  }
  private moveChassis(previousPosition:Vector3,turn:number) {
    const p=this.position, f=forward(this.yaw)
    const travel = p.clone().sub(previousPosition)
    const distance = travel.dot(f)
    const strafe = travel.dot(f.clone().cross(up))
    // Mecanum inverse kinematics: actual chassis travel and yaw at the wheel radius.
    const rotation = turn * (0.168 + 0.205)
    this.advance('Wheel_FL', (distance - strafe + rotation) / 0.0523)
    this.advance('Wheel_FR', (distance + strafe - rotation) / 0.0523)
    this.advance('Wheel_RL', (distance + strafe + rotation) / 0.0523)
    this.advance('Wheel_RR', (distance - strafe - rotation) / 0.0523)
    this.chassis.setNextKinematicTranslation({ x: p.x, y: 0.13, z: p.z })
    this.chassis.setNextKinematicRotation({
      x: 0,
      y: Math.sin(this.yaw / 2),
      z: 0,
      w: Math.cos(this.yaw / 2),
    })
  }
  beginReturn() {
    this.keys.clear()
    this.trigger=this.turnSpeed=0
    this.velocity.setScalar(0)
    this.flower=undefined
    this.target=undefined
    this.ready=false
    this.launchSpeed=this.gateTime=this.feedTime=0
    this.plan=undefined
    this.returning={
      route:homeRoute(this.position,this.targets.filter(t=>!t.hive).map(t=>t.center)),
      elapsed:0, heading:this.yaw,
    }
    for(const ball of this.inventory){
      const transport=ball.transport!
      if(transport.feed){
        transport.feed=undefined
        transport.elapsed=0
        transport.path=new CatmullRomCurve3([transport.local.clone(),pivot(side(ball.kind)),storagePosition(transport.slot,ball.kind)])
      }
    }
  }
  private driveHome() {
    const trip=this.returning!
    trip.elapsed=Math.min(trip.elapsed+step,trip.route.duration)
    const t=Math.max(0,trip.elapsed-cameraLead)/(trip.route.duration-cameraLead)
    trip.route.position(t,this.position)
    const turn=MathUtils.smootherstep(t,trip.route.turnStart,1)
    this.yaw=trip.heading+shortestTurn(trip.heading,-Math.PI)*turn
    this.aim=this.yaw+MathUtils.damp(this.aim-this.previousYaw,0,5,step)
    this.rampPhase=Math.max(0,this.rampPhase-step/rampSeconds)
    this.lift=MathUtils.damp(this.lift,0,12,step)
    this.moveChassis(this.previousPosition,this.yaw-this.previousYaw)
  }
  preparePlay() {
    // Explore owns the visible pose while the physics frame is reoriented.
    this.returning=undefined
    this.keys.clear()
    this.trigger=0
    this.yaw=this.previousYaw=this.aim=playYaw
    this.previousPosition.copy(this.position)
    this.chassis.setRotation(new Quaternion().setFromAxisAngle(up,this.yaw),true)
    for(const ball of this.inventory){
      this.updateHeldPosition(ball,ball.transport!.local)
      ball.previous.copy(ball.position)
    }
  }
  private respawn(ball: Ball) {
    const horizontal = (a:Vector3,b:Vector3)=>Math.hypot(a.x-b.x,a.z-b.z)
    const free = (p:Vector3)=>this.balls.every(other=>other===ball || other.held ||
      horizontal(other.position,p)>radius(ball.kind)+radius(other.kind)+.025)
    const flowers = this.targets.filter(t=>!t.hive)
    if (ball.kind==='Pollen') {
      // Include falling balls, even when two leave the field in one tick.
      const options=flowers.filter(t=>{
        const stack=this.balls.filter(b=>!b.held && b!==ball && horizontal(b.position,t.center)<.075)
        return stack.length<4 && stack.every(b=>b.position.y<.36 && b.kind==='Pollen')
      })
      if (options.length) {
        const flower=options[Math.floor(Math.random()*options.length)]
        ball.flowerPollen=true
        this.release(ball,flower.center.clone().setY(.47),new Vector3())
        return
      }
    }
    // A shuffled starting cell keeps the drop varied. Scan the rest if
    // occupied, avoiding the hive frame, flower posts and robot footprint.
    const start=Math.floor(Math.random()*361)
    for (let n=0;n<361;n++) {
      const cell=(start+n)%361
      const p=new Vector3((cell%19-9)*.17,.18,(Math.floor(cell/19)-9)*.17)
      if (Math.abs(p.x)<.75 && Math.abs(p.z)<.65) continue
      if (horizontal(p,this.position)<.5 || flowers.some(t=>horizontal(p,t.center)<.25) || !free(p)) continue
      ball.flowerPollen=false
      this.release(ball,p,new Vector3())
      return
    }
  }
  track() {
    const ball = this.inventory[0]
    const base = pivot(side(ball?.kind)).applyAxisAngle(up, this.yaw).add(this.position)
    const feedPoint=ball?.transport?.feed?.point
    const cursor=!!feedPoint || (this.cursorMode && !ball?.transport?.feed)
    const point=feedPoint ?? (cursor ? this.cursorPoint : undefined)
    this.plan=point ? planShot(base,point,this.yaw,step) : undefined
    this.target = undefined
    let distance = Infinity
    const limit = MathUtils.degToRad(70)
    const heading = forward(this.yaw)
    for (const t of this.targets) {
      if (cursor || !t.hive || t.progress || ball?.transport?.feed?.manual) continue
      const delta = t.mouth.sub(base)
      if (-delta.z * t.facing < 0.12) continue
      const range = Math.hypot(delta.x, delta.z)
      if (range < 0.22 || range >= distance || delta.dot(heading)<range*Math.cos(limit)) continue
      distance = range
      this.target = t
    }
    this.ready = false
    this.cooldown = Math.max(0, this.cooldown - step)
    this.launchSpeed = 0
    this.trigger = Math.max(0, this.trigger - step)
    const delta = point?.clone().sub(base) ?? this.target?.mouth.sub(base)
    const error = delta ? Math.atan2(delta.z,-delta.x)-this.aim : this.yaw-this.aim
    const requested = this.aim + clamp(Math.atan2(Math.sin(error), Math.cos(error)), -2.7*step, 2.7*step)
    this.aim = this.yaw + clamp(requested-this.yaw,-limit,limit)
    const direction = forward(this.aim)
    const muzzle = base.clone().addScaledVector(direction,.0336)
    muzzle.y = .365
    let launch: Vector3
    if (this.plan) {
      launch = this.plan.velocity
    } else if (this.target) {
      const offset = this.target.mouth.sub(muzzle)
      // Solve vertical flight time from a chosen apex, including linear damping.
      const apex = offset.y + .13
      const time = Math.sqrt(2*apex/gravity) + Math.sqrt(2*(apex-offset.y)/gravity)
      const effective = (1-Math.exp(-.42*time))/.42
      launch = offset.divideScalar(effective)
      launch.y += gravity/.42*(time/effective-1) + gravity*step/2
    } else {
      // With no reachable hive, use the actual turret heading and a mid-range hood angle.
      const elevation = MathUtils.degToRad(62)
      launch = direction.multiplyScalar(Math.cos(elevation)).setY(Math.sin(elevation)).multiplyScalar(5.35)
    }
    const pitch = Math.atan2(launch.y, Math.hypot(launch.x, launch.z))
    this.pitch = MathUtils.damp(this.pitch, pitch, 11, step)
    this.launchSpeed = clamp(launch.length() / .013, cursor ? 0 : 367, 576)
    if(cursor && !this.plan) this.trigger=0
    const flySpeed = this.flySpeed[side(ball?.kind) > 0 ? 1 : 0]
    this.ready = (!cursor || !!this.plan) && !!ball && !this.inventory.some(b=>b.transport?.path) && !this.cooldown && Math.cos(error) > 0.998
      && Math.abs(this.pitch - pitch) < 0.035 && flySpeed >= this.launchSpeed * 0.92
    if (!ball?.transport) return
    const transport = ball.transport
    if (this.ready && !transport.feed && (this.trigger > 0 || this.keys.has('Space'))) {
      this.trigger = 0
      const end = muzzle.clone().sub(this.position).applyAxisAngle(up, -this.yaw)
      transport.feed = { elapsed: 0, manual: !this.target, point:point?.clone(), path: new CatmullRomCurve3([
        transport.local.clone(),
        new Vector3(.07, .185, side(ball.kind) > 0 ? .1011 : -.0953),
        new Vector3(.0686, .2323, side(ball.kind) > 0 ? .1011 : -.0953),
        end,
      ]) }
      this.gateTime = .14
    }
    if (transport.feed) {
      const feed = transport.feed
      if (feed.point && !this.plan) {
        // If the driver turns out of range mid-feed, return the ball to its lane.
        transport.feed=undefined
        transport.elapsed=0
        transport.path=new CatmullRomCurve3([transport.local.clone(),pivot(side(ball.kind)),storagePosition(transport.slot,ball.kind)])
        return
      }
      if (!this.target) feed.manual=true
      if (this.gateTime > 0) {
        this.gateTime = Math.max(0, this.gateTime-step)
        this.ready = false
        return
      }
      this.feedTime = feedDuration-feed.elapsed
      feed.elapsed = Math.min(feedDuration, feed.elapsed + step)
      const end = muzzle.clone().sub(this.position).applyAxisAngle(up, -this.yaw)
      feed.path.points[3].copy(end)
      this.updateHeldPosition(ball, feed.path.getPoint(MathUtils.smoothstep(feed.elapsed / feedDuration, 0, 1)))
      if (feed.elapsed >= feedDuration && this.ready) {
        this.release(this.inventory.shift()!, muzzle, launch)
        this.cooldown = .36
      }
      this.ready = false
    }
  }
  private advance(joint: keyof RobotPose, angle: number) {
    this.mechanisms[joint] = (this.mechanisms[joint] ?? 0) + angle
  }
  private updateMechanisms() {
    const pose = this.mechanisms
    const ball = this.inventory[0]
    const active = ball ? side(ball.kind) : 0
    const turret = this.aim - this.yaw
    pose.Turret_L = pose.Turret_R = turret

    pose.Hood_L = pose.Hood_R = clamp(MathUtils.degToRad(73) - this.pitch, 0, MathUtils.degToRad(18))
    for (const [i, joint] of (['Flywheel_L', 'Flywheel_R'] as const).entries()) {
      const target = active === (i === 0 ? -1 : 1) ? this.launchSpeed : 0
      this.flySpeed[i] = MathUtils.damp(this.flySpeed[i], target, 1.95, step)
      this.advance(joint, -this.flySpeed[i] * step)
    }
    this.feedTime = Math.max(0, this.feedTime - step)

    const collecting = this.inventory.length<4 || this.inventory.some(b=>b.transport?.path)
    const open = (!this.flower || this.rampPhase===1) && Math.abs(pose.BallShutter??0)<.01
    this.intakeSpeed = MathUtils.damp(this.intakeSpeed, !this.returning && collecting && open ? 35 : 0, 12, step)
    this.feedSpeed = MathUtils.damp(this.feedSpeed, this.feedTime ? 52 : 0, 12, step)
    this.advance('IntakeRoller', this.intakeSpeed * step)
    this.advance('SideIntake_L', this.intakeSpeed * step)
    this.advance('SideIntake_R', -this.intakeSpeed * step)
    this.advance('FeedRoller_Front', this.feedSpeed * step)
    this.advance('FeedRoller_Rear', this.feedSpeed * step)
    const feeding = ball?.transport?.feed
    const gate = feeding && feeding.elapsed < .2 ? active * MathUtils.degToRad(17) : 0
    pose.BallSelector = MathUtils.damp(pose.BallSelector ?? 0, gate, 28, step)
    const full = this.inventory.length===4 && this.intakeSpeed<.1 && !this.inventory.some(b=>b.transport?.path)
    pose.BallShutter = MathUtils.damp(pose.BallShutter ?? 0, full ? -MathUtils.degToRad(100) : 0, 12, step)
    pose.FlowerRamp = rampAngle(this.rampPhase)-this.lift
  }
  tick() {
    this.previousPosition.copy(this.position)
    this.previousYaw = this.yaw
    Object.assign(this.previousMechanisms, this.mechanisms)
    for (const b of this.balls) {
      b.previous.copy(b.position)
      b.previousRotation.copy(b.rotation)
    }
    if(this.returning) this.driveHome()
    else this.drive()
    this.advanceIntake()
    if(!this.returning) this.track()
    this.updateMechanisms()
    for (const t of this.targets) {
      t.previousAngle = t.angle
      if (!t.basket) continue
      if (!t.progress && t.balls.reduce((sum, b) => sum + (b.kind === 'Pollen' ? 1 : 1.65), 0) >= 7.94)
        t.progress = 1
      const destination = t.direction * (t.progress ? 1 - t.turn : t.turn) * Math.PI / 3
      const error = destination - t.angle
      // A torque-controlled hinge holds the detent and accelerates/decelerates under load.
      t.basket.resetTorques(false)
      t.basket.addTorque({ x: clamp(error * 7 - t.basket.angvel().x * 1.8, -4, 4), y: 0, z: 0 }, true)
      if (t.progress && Math.abs(error) < 0.025 && Math.abs(t.basket.angvel().x) < 0.15) {
        t.turn = 1 - t.turn
        t.progress = 0
      }
    }
    this.world.step()
    for (const b of this.balls) {
      if (b.held || !b.body.isEnabled()) continue
      b.position.copy(b.body.translation())
      b.rotation.copy(b.body.rotation())
    }
    for (const b of this.balls) {
      if (!b.held && (b.position.y<-.3 || Math.max(Math.abs(b.position.x),Math.abs(b.position.z))>1.82+radius(b.kind)))
        this.respawn(b)
    }
    // Occupancy comes from the actual ball centers inside the active tray or flower.
    for (const t of this.targets) {
      t.balls = this.balls.filter(b => {
        if (b.held || !b.body.isEnabled()) return false
        const p = b.position.clone().sub(t.center)
        if (!t.hive) return Math.hypot(p.x, p.z) < 0.065 && p.y < 0.55
        if (t.progress) return false
        p.applyAxisAngle(axis, t.facing * Math.PI / 6)
        return Math.abs(p.x) < 0.253 && p.y > -0.06 && p.y < 0.28
          && p.z * t.facing > 0.20 && p.z * t.facing < 0.55 && Math.abs(b.body.linvel().y) < 0.5
      })
    }
  }
}
