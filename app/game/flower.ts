import { CatmullRomCurve3, MathUtils, Vector3 } from 'three'

// Distances from the chassis center, in metres. The fork tip passes
// through 349 mm on its way to the floor, then settles at 312 mm.
export const approach = .72
export const clearance = .425
export const dock = .309
export const rampSeconds = .8
export const transferSeconds = .74
export const rampAngle = (phase:number) => MathUtils.degToRad(142)*MathUtils.smootherstep(phase,0,1)

// Lift only, never push beyond the 142° stop. Two degrees gives about
// 5 mm of vertical travel at the fork tip.
export function forkLift(seconds:number) {
  return MathUtils.degToRad(2)*Math.sin(Math.PI*2.4*seconds)**2
}

export function liftPollen(local:Vector3, lift:number) {
  // Transfer support progressively to the intake as the ball leaves the tines.
  local.y += Math.max(0,-local.x-.1662)*Math.sin(lift)*MathUtils.smoothstep(-local.x,.205,.26)
}

export function flowerPath(start:Vector3, destination:Vector3) {
  // Support the ball on the two tines, then roll under the intake shaft.
  const path = [
    start.clone(),
    new Vector3(-.289,.055,start.z*.65),
    new Vector3(-.247,.053,start.z*.33),
    new Vector3(-.211,.045,.006),
    new Vector3(-.166,.04,.025),
    new Vector3(-.087,.08,Math.min(.091,destination.z)),
  ]
  if (destination.x>0) path.push(new Vector3(-.024,.128,.101))
  path.push(destination.clone())
  return new CatmullRomCurve3(path)
}
