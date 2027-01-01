import { Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three'

export const robotAsset = (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/robot-38550.glb'

// The exported GLB is +Z forward. The arena uses -X forward and metres.
// Keep the authored node transforms, including the tilted side intake axes.
const x = new Vector3(1, 0, 0)
const y = new Vector3(0, 1, 0)
const axes = {
  Wheel_FL: x, Wheel_FR: x, Wheel_RL: x, Wheel_RR: x,
  Turret_L: y, Turret_R: y, TurretDriveGear: y,
  Hood_L: x, Hood_R: x, Flywheel_L: x, Flywheel_R: x,
  IntakeRoller: x, FeedRoller_Front: x, FeedRoller_Rear: x,
  SideIntake_L: y, SideIntake_R: y, BallSelector: y,
  BallShutter: x, ShutterPinion: x, FlowerRamp: x, FlowerRampPinion: x,
} as const

export type RobotJoint = keyof typeof axes
export type RobotPose = Partial<Record<RobotJoint, number>>

export function createRobotRig(source: Group) {
  const model = source.clone(true)
  const root = new Group()
  model.rotation.y = -Math.PI / 2
  root.add(model)
  const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  model.traverse(object => {
    if (!(object instanceof Mesh)) return
    const original = object.material as MeshStandardMaterial
    let material = materials.get(original)
    if (!material) {
      material = original.clone()
      materials.set(original, material)
    }
    object.material = material
    object.receiveShadow = true
    object.castShadow = !(material instanceof MeshPhysicalMaterial && material.transmission > 0)
  })
  const joints = Object.entries(axes).map(([name, axis]) => {
    const joint = model.getObjectByName(name)
    if (!joint) throw new Error(`Missing robot joint ${name}`)
    return { name: name as RobotJoint, joint, axis, rest: joint.quaternion.clone() }
  })
  const rotation = new Quaternion()
  return {
    root,
    materials: [...materials.values()],
    pose(angles: RobotPose) {
      for (const { name, joint, axis, rest } of joints) {
        joint.quaternion.copy(rest).multiply(rotation.setFromAxisAngle(axis, angles[name] ?? 0))
      }
    },
    dispose() {
      for (const material of materials.values()) material.dispose()
    },
  }
}

// Neutral, intermittent mechanism check for the stationary exploration display.
export function showcasePose(time: number): RobotPose | undefined {
  const phase = time % 16
  if (phase >= 5) return undefined
  const cycle = Math.sin(Math.PI * phase / 5) ** 2
  const turret = Math.sin(2 * Math.PI * phase / 5) * 0.32 * cycle
  const feed = Math.PI * 2 * 6 * (phase / 5 - Math.sin(2 * Math.PI * phase / 5) / (2 * Math.PI))
  return {
    Turret_L: turret, Turret_R: turret, TurretDriveGear: -2.6 * turret,
    Hood_L: 0.16 * cycle, Hood_R: 0.16 * cycle,
    Flywheel_L: feed * 2, Flywheel_R: feed * 2,
    IntakeRoller: feed, FeedRoller_Front: feed * 2,
    FeedRoller_Rear: feed * 2,
    SideIntake_L: feed, SideIntake_R: -feed,
    BallSelector: 0.22 * cycle, BallShutter: -0.12 * cycle,
    ShutterPinion: 0.36 * cycle, FlowerRamp: -0.1 * cycle, FlowerRampPinion: 0.3 * cycle,
  }
}
