import { linkMechanics } from './robotMechanics'
import { Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three'

export const robotAsset = (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/robot-brushed.glb'

// The exported GLB is +Z forward. The arena uses -X forward and metres.
// Keep the authored node transforms, including the tilted side intake axes.
const x = new Vector3(1, 0, 0)
const y = new Vector3(0, 1, 0)
const axes = {
  Wheel_FL: x, Wheel_FR: x, Wheel_RL: x, Wheel_RR: x,
  Turret_L: y, Turret_R: y, TurretDriveGear: y,
  Hood_L: x, Hood_R: x, HoodShaft_L: x, HoodShaft_R: x, Flywheel_L: x, Flywheel_R: x,
  IntakeRoller: x, FeedRoller_Front: x, FeedRoller_Rear: x,
  SideIntake_L: y, SideIntake_R: y, BallSelector: y,
  BallShutter: x, FlowerRamp: x,
} as const

export type RobotJoint = keyof typeof axes
export type RobotPose = Partial<Record<RobotJoint, number>>

export function createRobotRig(source: Group, maxAnisotropy: number, showDisplayBalls = true) {
  const model = source.clone(true)
  const root = new Group()
  model.rotation.y = -Math.PI / 2
  root.add(model)
  if (!showDisplayBalls) {
    for (const name of ['Ball_Nectar', 'Ball_Pollen_1', 'Ball_Pollen_2']) {
      model.getObjectByName(name)?.removeFromParent()
    }
  }
  const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  model.traverse(object => {
    if (!(object instanceof Mesh)) return
    const original = object.material as MeshStandardMaterial
    let material = materials.get(original)
    if (!material) {
      material = original.clone()
      if (material.name === 'Aluminium_OuterPanels') {
        for (const texture of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap]) {
          if (texture) {
            texture.anisotropy = Math.min(8, maxAnisotropy)
            texture.needsUpdate = true
          }
        }
      }
      materials.set(original, material)
    }
    object.material = material
    object.receiveShadow = true
    object.castShadow = !(material instanceof MeshPhysicalMaterial && material.transmission > 0)
  })
  const aliases: Partial<Record<RobotJoint, string>> = { SideIntake_L: 'SideRoller_L', SideIntake_R: 'SideRoller_R' }
  const joints = Object.entries(axes).flatMap(([name, axis]) => {
    const joint = model.getObjectByName(aliases[name as RobotJoint] ?? name)
    if (!joint) throw new Error(`Missing robot joint ${name}`)
    return [{ name: name as RobotJoint, joint, axis, rest: joint.quaternion.clone() }]
  })
  const mechanics = linkMechanics(model)
  const rotation = new Quaternion()
  return {
    root,
    materials: [...materials.values()],
    pose(input: RobotPose) {
      const angles = { ...input }
      const limit = Math.PI / 180
      const turret = Math.max(-70*limit,Math.min(70*limit,input.Turret_L ?? 0))
      angles.Turret_L = angles.Turret_R = turret
      angles.TurretDriveGear = -2 * turret
      for (const side of ['L','R'] as const) {
        const hood = Math.max(0,Math.min(18*limit,input[`Hood_${side}`] ?? 0))
        angles[`Hood_${side}`] = hood
        angles[`HoodShaft_${side}`] = -192/18 * hood
      }
      angles.SideIntake_L = input.IntakeRoller ?? 0
      angles.SideIntake_R = -angles.SideIntake_L
      angles.FeedRoller_Rear = input.FeedRoller_Front ?? 0
      mechanics.update(angles)
      for (const { name, joint, axis, rest } of joints) {
        joint.quaternion.copy(rest).multiply(rotation.setFromAxisAngle(axis, angles[name] ?? 0))
      }
    },
    dispose() {
      mechanics.dispose()
      for (const material of materials.values()) material.dispose()
    },
  }
}

export { showcasePose } from './robotCycle'
