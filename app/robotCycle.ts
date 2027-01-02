import { CatmullRomCurve3, Group, MathUtils, Vector3 } from 'three'
import { flowerPath, rampAngle, forkLift, liftPollen } from './game/flower'
import type { RobotPose } from './robotRig'

const rad = Math.PI/180
const up = new Vector3(0,1,0)
const ease = (t:number,start:number,duration:number)=>MathUtils.smoothstep(t,start,start+duration)
// Integral of a smoothstep speed envelope, so starting and braking never
// reset the phase of a wheel. Speeds are design estimates, in rpm.
function spin(t:number,start:number,stop:number,rpm:number,rise=.15,fall=.18) {
  function integral(x:number,d:number) {
    if (x<=0) return 0
    if (x>=d) return x-d/2
    const u=x/d
    return d*u*u*u*(1-u/2)
  }
  return (integral(t-start,rise)-integral(t-stop,fall))*rpm*Math.PI/30
}
const shots = [2.5,3.2,3.9,4.6,15,15.7,16.4,17.55]
const pickups = [8.52,9.1,9.68,11.86,20.52,21.1,21.68,22.26]
export const period = 24
export function chassisMotion(t:number) {
  const pulse=(a:number,b:number,d:number)=>ease(t,a,d)-ease(t,b,d)
  const advance = .117*(pulse(8.27,10.38,.4)+pulse(20.15,22.92,.4))
  const side = .062*pulse(11,12.65,.78)
  const yaw = -Math.PI + .91*pulse(.32,5.45,1.56)+1.08*pulse(12.68,18.3,1.14)
  return {advance,side,yaw}
}
function demoLift(t:number) {
  const pulse=(start:number,end:number)=>forkLift(t-start)*ease(t,start,.16)*(1-ease(t,end,.16))
  return pulse(8.67,9.82)+pulse(20.55,22.4)
}

export function showcasePose(time:number):RobotPose {
  const t = time%period
  const pulse=(a:number,b:number,d:number)=>ease(t,a,d)-ease(t,b,d)
  const {advance,side,yaw}=chassisMotion(t)
  const turn = (yaw+Math.PI)*.373
  const turret = rad*(46*pulse(.65,5.3,.85)+35*pulse(13.13,18.24,.72)-13*pulse(16.93,18.2,.31))
  const intake = spin(t,8.35,10.32,340)+spin(t,11.65,12.4,325)+spin(t,20.35,22.86,340)
  let right = spin(t,.45,5.1,4200,1.55,.8)+spin(t,12.7,16.96,4550,1.5,.8)
  let left = spin(t,14.9,18.1,3950,1.65,.8)
  let feed=0, selector=0
  for (const shot of shots) {
    const nectar = shot===shots[7]
    selector += (nectar?-17:17)*pulse(shot,shot+.36,.13)
    feed += spin(t,shot+.13,shot+.49,510,.065,.09)
    const dip = spin(t,shot+.44,shot+.51,440,.04,.16)
    if (nectar) left-=dip
    else right-=dip
  }
  for(const pickup of pickups) feed+=spin(t,pickup+.26,pickup+.54,470,.08,.08)
  return {
    Wheel_FL:(advance-side+turn)/.0523, Wheel_FR:(advance+side-turn)/.0523,
    Wheel_RL:(advance+side+turn)/.0523, Wheel_RR:(advance-side-turn)/.0523,
    Turret_L:turret, Turret_R:turret, TurretDriveGear:-2*turret,
    Hood_R:rad*(9*pulse(1.48,5.4,.45)+12*pulse(13.87,17.05,.48)),
    Hood_L:rad*8*pulse(16.96,18.35,.35),
    Flywheel_R:-right,Flywheel_L:-left,
    IntakeRoller:intake, FeedRoller_Front:feed,
    BallSelector:selector*rad,
    BallShutter:-100*rad*(1-ease(t,5.45,.42)+pulse(12.6,18.35,.42)+ease(t,23.08,.42)),
    FlowerRamp:rampAngle(pulse(7.43,10.94,.8)+pulse(19.35,23.35,.65))-demoLift(t),
  }
}

// CAD space (mm) to the arena's local frame (m).
const at=(x:number,y:number,z:number)=>new Vector3((x+23)/1000,z/1000,-y/1000)
const queue=[at(26,-101,138),at(-47,-101,128),at(-105,-96,84),at(-72,-32,110)]
const nectar = at(26,95,138)
const paths = queue.map(destination=>flowerPath(new Vector3(-.31,.036,0),destination))
const bigPath = new CatmullRomCurve3([
  at(-355,60,46),at(-270,60,46),at(-189,70,50),at(-110,85,90),at(-47,95,138),nectar,
])
const launches = shots.map((shot,i)=>{
  const large=i===7, y=large?95.3:-101.1
  const pose=showcasePose(shot+.46)
  const yaw=pose.Turret_L
  const pitch=73*rad-(large?pose.Hood_L:pose.Hood_R)
  const pivot=at(45.6,y,232)
  const rotate=(v:Vector3)=>v.sub(pivot).applyAxisAngle(up,yaw).add(pivot)
  const exit=rotate(at(12,y,365))
  const curve=new CatmullRomCurve3([large?nectar:queue[0],at(47,y,185),pivot,rotate(at(39,y,285)),exit])
  // Choose the speed required to descend into the near hive at the
  // selected hood angle, accounting for the lateral launcher offset.
  const bodyYaw=chassisMotion(shot).yaw
  const origin=exit.clone().applyAxisAngle(up,bodyYaw)
  const range=Math.hypot(.056-origin.x,-.99-origin.z)
  const speed=Math.sqrt(4.905*range*range/(range*Math.tan(pitch)-1.14))/Math.cos(pitch)
  const velocity = new Vector3(-Math.cos(pitch),Math.sin(pitch),0).applyAxisAngle(up,yaw).multiplyScalar(speed)
  return {curve,exit,velocity,arrival:range/(speed*Math.cos(pitch))}
})

export function createDemonstration(source:Group) {
  const root=new Group()
  const balls=Array.from({length:12},(_,i)=>{
    const ball=new Group()
    for(const name of i===7?['Ball_Nectar']:['Ball_Pollen_1','Ball_Pollen_2']){
      const half=source.getObjectByName(name)!.clone()
      half.position.setScalar(0)
      half.rotation.y=-Math.PI/2
      half.traverse(o=>{o.castShadow=o.receiveShadow=true})
      ball.add(half)
    }
    root.add(ball)
    return ball
  })
  return {root,update(t:number) {
    const {advance}=chassisMotion(t)
    balls.forEach((ball,i)=>{
      const large=i===7, slot=i%4, shot=shots[i]??Infinity
      const pickup=pickups[i-4]??-Infinity
      const p=ball.position
      const arrival=shot+.49+(launches[i]?.arrival??0)
      ball.visible=t<arrival+.07 && t>pickup-(large?.48:slot*.58+1.04)
      if(!ball.visible)return
      ball.scale.setScalar(ease(t,pickup-(large?.48:slot*.58+1.04),.2)*(1-ease(t,arrival,.07)))
      ball.rotation.z=i>=4?-(large?bigPath.getLength()/.046:paths[slot].getLength()/.036):0
      if(t< pickup) {
        ball.rotation.z=0
        let drop=0
        if(!large)for(let j=1;j<=slot;j++)drop+=1-ease(t,pickup-j*.58+.16,.15)
        p.set(-.427+advance,(large?.046:.036)+drop*.072,large?-.06:-.001)
      } else if(t<pickup+.58) {
        const u=ease(t,pickup,.58)
        const path=large?bigPath:paths[slot]
        path.getPointAt(u,p)
        p.x+=(advance-(large?.095:.117))*(1-u)**3
        if (!large) liftPollen(p,demoLift(t))
        ball.rotation.z=-u*path.getLength()/(large?.046:.036)
      } else if(t<shot+.13) {
        p.copy(large?nectar:queue[slot])
        if(!large) for(let j=0;j<slot;j++){
          const start=shots[i-slot+j]
          if(start!==undefined)p.lerp(queue[slot-j-1],ease(t,start+.3,.27))
        }
      } else {
        const {curve,exit,velocity}=launches[i]
        const flight=t-shot-.49
        if(flight<0)curve.getPoint((flight+.36)/.36,p)
        else {
          p.copy(exit).addScaledVector(velocity,flight)
          p.y-=4.905*flight*flight
        }
        ball.rotation.z+=(t-shot-.13)*18+Math.max(0,flight)*70
      }
    })
  }}
}
