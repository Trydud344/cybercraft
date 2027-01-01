import R from '@dimforge/rapier3d-compat'
import { Vector3, Quaternion, CatmullRomCurve3, MathUtils, type Group, Mesh } from 'three'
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
  path?: CatmullRomCurve3
  elapsed: number
  feed?: { path: CatmullRomCurve3; elapsed: number }
}
type Ball = { kind: Kind; body: R.RigidBody; position: Vector3; previous: Vector3; rotation: Quaternion; previousRotation: Quaternion; held: boolean; transport?: Transport }

const pickupDuration = .42
const feedDuration = .32
// The intake, feed rollers, and selector are aligned with the authored CAD pivots.
function storagePosition(slot: number, kind: Kind) {
  return new Vector3(slot < 2 ? .04 : -.075, .052 + radius(kind), slot % 2 ? -.055 : .055)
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
  position = new Vector3(-0.38, 0, 1.31)
  velocity = new Vector3()
  previousPosition = this.position.clone()
  yaw = -Math.PI / 2
  previousYaw = this.yaw
  turnSpeed = 0
  aim = this.yaw
  pitch = 1
  mechanisms: RobotPose = {}
  previousMechanisms: RobotPose = {}
  private flySpeed = [0, 0]
  private intakeSpeed = 0
  private feedSpeed = 0
  private feedTime = 0
  private pollenTime = 0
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
        ))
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
  store(ball: Ball, initial = false) {
    const slot = [0, 1, 2, 3].find(index => !this.inventory.some(item => item.transport?.slot === index))
    if (slot === undefined) return
    const destination = storagePosition(slot, ball.kind)
    const start = initial ? destination.clone() : ball.position.clone().sub(this.position).applyAxisAngle(up, -this.yaw)
    const transport: Transport = { slot, local: start, elapsed: initial ? pickupDuration : 0 }
    if (!initial) {
      transport.path = new CatmullRomCurve3([
        start.clone(),
        new Vector3(-.205, radius(ball.kind) + .008, clamp(start.z, -.105, .105)),
        new Vector3(-.115, .052 + radius(ball.kind), destination.z),
        destination,
      ])
    }
    ball.body.setEnabled(false)
    ball.held = true
    ball.transport = transport
    this.inventory.push(ball)
    this.updateHeldPosition(ball, start)
    if (initial) ball.previous.copy(ball.position)
    this.feedTime = pickupDuration
    if (ball.kind === 'Pollen') this.pollenTime = pickupDuration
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
        transport.elapsed = Math.min(pickupDuration, transport.elapsed + step)
        const progress = transport.elapsed / pickupDuration
        this.updateHeldPosition(ball, transport.path.getPoint(MathUtils.smoothstep(progress, 0, 1)))
        if (progress === 1) transport.path = undefined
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
    this.velocity.lerp(desired, 0.18)
    const p = this.position.addScaledVector(this.velocity, step)
    // Reserve the rotated chassis footprint, including corner clearance at the supports.
    const extent = 0.226 * (Math.abs(f.x) + Math.abs(f.z))
    for (const t of this.targets.slice(2)) {
      const delta = p.clone().sub(t.center)
      if (delta.length() < extent + 0.07) p.copy(t.center).addScaledVector(delta.normalize(), extent + 0.07)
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
    const travel = p.clone().sub(previousPosition)
    const distance = travel.dot(f)
    const strafe = travel.dot(f.clone().cross(up))
    // Mecanum inverse kinematics: actual chassis travel and yaw at the wheel radius.
    const rotation = turn * (0.168 + 0.205)
    this.advance('Wheel_FL', (distance - strafe + rotation) / 0.0523)
    this.advance('Wheel_FR', (distance + strafe - rotation) / 0.0523)
    this.advance('Wheel_RL', (distance + strafe + rotation) / 0.0523)
    this.advance('Wheel_RR', (distance - strafe - rotation) / 0.0523)
    const intake = p.clone().addScaledVector(f, 0.245)
    const near = (v: Vector3) => Math.hypot(v.x - intake.x, v.z - intake.z) < 0.175
    for (const b of this.balls)
      if (this.inventory.length < 4 && !this.inventory.some(item => item.transport?.path) && b.body.isEnabled() && b.position.y < 0.122 && near(b.position))
        this.store(b)
    this.chassis.setNextKinematicTranslation({ x: p.x, y: 0.13, z: p.z })
    this.chassis.setNextKinematicRotation({
      x: 0,
      y: Math.sin(this.yaw / 2),
      z: 0,
      w: Math.cos(this.yaw / 2),
    })
  }
  track() {
    const ball = this.inventory[0]
    const base = pivot(side(ball?.kind)).applyAxisAngle(up, this.yaw).add(this.position)
    this.target = undefined
    let distance = Infinity
    for (const t of this.targets) {
      if (!t.hive || t.progress) continue
      const delta = t.mouth.sub(base)
      if (-delta.z * t.facing < 0.12) continue
      const range = Math.hypot(delta.x, delta.z)
      if (range < 0.22 || range >= distance) continue
      distance = range
      this.target = t
    }
    this.ready = false
    this.cooldown = Math.max(0, this.cooldown - step)
    this.launchSpeed = 0
    this.trigger = Math.max(0, this.trigger - step)
    if (!this.target) {
      if (ball?.transport?.feed) {
        const transport = ball.transport
        transport.feed = undefined
        transport.elapsed = 0
        transport.path = new CatmullRomCurve3([transport.local.clone(), new Vector3(.10, .15, side(ball.kind) * .06), storagePosition(transport.slot, ball.kind)])
      }
      this.aim = MathUtils.damp(this.aim, this.yaw, 5, step)
      return
    }
    const delta = this.target.mouth.sub(base)
    const error = Math.atan2(delta.z, -delta.x) - this.aim
    this.aim += clamp(Math.atan2(Math.sin(error), Math.cos(error)), -0.105, 0.105)
    // The flywheel sits behind the turret axis. The ball exits above it,
    // through the adjustable hood, with the offset rotating with the turret.
    const muzzle = base.clone().addScaledVector(forward(this.aim), side(ball?.kind) > 0 ? -0.032 : -0.042)
    muzzle.y = 0.36
    const offset = this.target.mouth.sub(muzzle)
    // Solve vertical flight time from a chosen apex. Compensate for Rapier's linear damping.
    const apex = offset.y + 0.13
    const time = Math.sqrt((2 * apex) / gravity) + Math.sqrt((2 * (apex - offset.y)) / gravity)
    const effective = (1 - Math.exp(-0.42 * time)) / 0.42
    const launch = offset.clone().divideScalar(effective)
    launch.y += (gravity / 0.42) * (time / effective - 1) + (gravity * step) / 2
    const pitch = Math.atan2(launch.y, Math.hypot(launch.x, launch.z))
    this.pitch = MathUtils.damp(this.pitch, pitch, 11, step)
    this.launchSpeed = launch.length() / 0.035
    const flySpeed = this.flySpeed[side(ball?.kind) > 0 ? 1 : 0]
    this.ready = !!ball && !ball.transport?.path && !this.cooldown && Math.cos(error) > 0.998
      && Math.abs(this.pitch - pitch) < 0.035 && flySpeed >= this.launchSpeed * 0.92
    if (!ball?.transport) return
    const transport = ball.transport
    if (this.ready && !transport.feed && (this.trigger > 0 || this.keys.has('Space'))) {
      this.trigger = 0
      const end = muzzle.clone().sub(this.position).applyAxisAngle(up, -this.yaw)
      transport.feed = { elapsed: 0, path: new CatmullRomCurve3([
        transport.local.clone(),
        new Vector3(.125, .145, side(ball.kind) * .075),
        new Vector3(.0686, .2323, side(ball.kind) > 0 ? .1011 : -.0953),
        end,
      ]) }
      this.feedTime = feedDuration
    }
    if (transport.feed) {
      const feed = transport.feed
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
    pose.TurretDriveGear = -2.6 * turret
    pose.Hood_L = pose.Hood_R = clamp(1 - this.pitch, -0.35, 0.35)
    for (const [i, joint] of (['Flywheel_L', 'Flywheel_R'] as const).entries()) {
      const target = active === (i === 0 ? -1 : 1) ? this.launchSpeed : 0
      this.flySpeed[i] = MathUtils.damp(this.flySpeed[i], target, 8, step)
      this.advance(joint, this.flySpeed[i] * step)
    }
    this.feedTime = Math.max(0, this.feedTime - step)
    this.pollenTime = Math.max(0, this.pollenTime - step)
    this.intakeSpeed = MathUtils.damp(this.intakeSpeed, this.inventory.length < 4 ? 25 : 0, 12, step)
    this.feedSpeed = MathUtils.damp(this.feedSpeed, this.feedTime ? 36 : 0, 12, step)
    this.advance('IntakeRoller', this.intakeSpeed * step)
    this.advance('SideIntake_L', this.intakeSpeed * step)
    this.advance('SideIntake_R', -this.intakeSpeed * step)
    this.advance('FeedRoller_Front', this.feedSpeed * step)
    this.advance('FeedRoller_Rear', this.feedSpeed * step)
    pose.BallSelector = MathUtils.damp(pose.BallSelector ?? 0, active * 0.3, 10, step)
    pose.BallShutter = MathUtils.damp(pose.BallShutter ?? 0, this.feedTime ? -0.22 : 0, 12, step)
    pose.ShutterPinion = -3 * pose.BallShutter
    pose.FlowerRamp = MathUtils.damp(pose.FlowerRamp ?? 0, this.pollenTime ? -0.23 : 0, 10, step)
    pose.FlowerRampPinion = -3 * pose.FlowerRamp
  }
  tick() {
    this.previousPosition.copy(this.position)
    this.previousYaw = this.yaw
    Object.assign(this.previousMechanisms, this.mechanisms)
    for (const b of this.balls) {
      b.previous.copy(b.position)
      b.previousRotation.copy(b.rotation)
    }
    this.drive()
    this.advanceIntake()
    this.track()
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
      if (!b.body.isEnabled()) continue
      b.position.copy(b.body.translation())
      b.rotation.copy(b.body.rotation())
      if (b.position.y < -0.3 || Math.abs(b.position.x) > 1.86 || Math.abs(b.position.z) > 1.86) {
        this.release(b, new Vector3(1.2, 0.25, Math.random() * 2 - 1), new Vector3())
        continue
      }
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
