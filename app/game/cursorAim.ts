import { MathUtils, Vector3 } from 'three'

const drag = .42
const gravity = 9.81
const effectiveTime = (time:number) => -Math.expm1(-drag*time)/drag
const drop = (time:number,dt:number) => gravity*((time-effectiveTime(time))/drag - dt*effectiveTime(time)/2)

export type ShotPlan = { origin:Vector3; velocity:Vector3; duration:number }

export function flightPoint(plan:ShotPlan, fraction:number, dt:number, out:Vector3) {
  const time=plan.duration*fraction
  out.copy(plan.origin).addScaledVector(plan.velocity,effectiveTime(time))
  out.y-=drop(time,dt)
  return out
}

// For each hood angle, solve the vertical drop at the requested range.
// Use the same linear damping and timestep correction as hive tracking.
export function planShot(base:Vector3, point:Vector3, yaw:number, dt:number):ShotPlan | undefined {
  const direction=point.clone().sub(base).setY(0)
  const distance=direction.length()
  if(distance<.22) return
  direction.divideScalar(distance)
  if(-direction.x*Math.cos(yaw)+direction.z*Math.sin(yaw)<Math.cos(MathUtils.degToRad(70))) return
  const origin=base.clone().addScaledVector(direction,.0336).setY(.365)
  const range=distance-.0336
  let best:ShotPlan | undefined, cost=Infinity
  for(let degrees=55;degrees<=73;degrees++){
    const pitch=MathUtils.degToRad(degrees)
    const fall=range*Math.tan(pitch)-(point.y-origin.y)
    if(fall<=0) continue
    let low=0, high=2
    for(let i=0;i<16;i++){
      const time=(low+high)/2
      if(drop(time,dt)<fall) low=time
      else high=time
    }
    const duration=(low+high)/2
    const horizontal=range/effectiveTime(duration)
    const speed=horizontal/Math.cos(pitch)
    const score=Math.abs(speed-5.35)+Math.abs(degrees-62)*.035
    if(speed>7 || score>=cost) continue
    cost=score
    best={origin,duration,velocity:direction.clone().multiplyScalar(horizontal).setY(horizontal*Math.tan(pitch))}
  }
  return best
}
