import { Box3, Line3, MathUtils, Ray, Vector3 } from 'three'

export const homePosition = new Vector3(-.38,0,1.31)
export const playYaw = -Math.PI/2
export const shortestTurn = (from:number,to:number)=>Math.atan2(Math.sin(to-from),Math.cos(to-from))

// Allow space for the chassis corners at any heading. Treat each pair
// of angled supports as one island, leaving the central aisle open.
const islands = [-.55,.55].map(x=>new Box3(
  new Vector3(x-.41,-1,-.83), new Vector3(x+.41,1,.83)))
const margin=.405
const point = (x:number,z:number)=>new Vector3(x,0,z)

function clearSegment(a:Vector3,b:Vector3,flowers:Vector3[]) {
  const edge=new Line3(a,b), nearest=new Vector3()
  const ray=new Ray(a,b.clone().sub(a).normalize())
  for(const box of islands) {
    if(ray.intersectBox(box,nearest) && nearest.distanceToSquared(a)<=edge.distanceSq()) return false
  }
  return flowers.every(c=>edge.closestPointToPoint(c,true,nearest).distanceTo(c)>margin)
}

// Start by slipping out of tight parking spaces without rotating.
function departure(start:Vector3,flowers:Vector3[]) {
  const p=start.clone()
  for(const box of islands) {
    if(!box.containsPoint(p)) continue
    const x=Math.abs(p.x-box.min.x)<Math.abs(p.x-box.max.x) ? box.min.x-.04 : box.max.x+.04
    const z=Math.sign(p.z)*.87
    if(Math.abs(p.z)>.39 && Math.abs(z-p.z)<Math.abs(x-p.x)) p.z=z
    else p.x=x
  }
  for(const center of flowers) {
    if(p.distanceTo(center)<margin+.04) p.sub(center).setLength(margin+.05).add(center)
  }
  return p.clampScalar(-1.455,1.455)
}

// Visibility graph with Dijkstra search. Only the expanded corners
// and tangents near the four wall flowers need to be considered.
export function homeRoute(start:Vector3,flowers:Vector3[]) {
  const safe=departure(start,flowers)
  const nodes=[safe,homePosition]
  for(const box of islands)
    for(const x of [box.min.x-.05,box.max.x+.05])
      for(const z of [-.89,.89]) nodes.push(point(x,z))
  for(const c of flowers) for(let i=0;i<16;i++){
    const a=i*Math.PI/8
    const p=point(c.x+.46*Math.cos(a),c.z+.46*Math.sin(a))
    if(Math.max(Math.abs(p.x),Math.abs(p.z))<1.46) nodes.push(p)
  }
  const cost=nodes.map(()=>Infinity), previous=nodes.map(()=>-1)
  const open=new Set(nodes.keys())
  cost[0]=0
  while(open.size){
    let u=-1
    for(const i of open) if(u<0 || cost[i]<cost[u]) u=i
    if(u===1 || !Number.isFinite(cost[u])) break
    open.delete(u)
    for(const v of open){
      const next=cost[u]+nodes[u].distanceTo(nodes[v])
      if(next<cost[v] && clearSegment(nodes[u],nodes[v],flowers)){
        cost[v]=next
        previous[v]=u
      }
    }
  }
  const points:Vector3[]=[]
  for(let i=1;i>=0;i=previous[i]) points.unshift(nodes[i])
  const escape=start.distanceTo(safe)
  if(escape>1e-6) points.unshift(start.clone())
  // Ease to a stop before changing direction at tight corners. Weight
  // each leg by its distance so small corrections stay short.
  const legs=points.slice(1).map((end,i)=>{
    const from=points[i], distance=from.distanceTo(end)
    return {from,end,duration:Math.max(.22,distance*1.5/1.26,Math.sqrt(distance)*.8)}
  })
  const driveTime=legs.reduce((s,l)=>s+l.duration,0)
  const turnStart=escape>1e-6 ? legs[0].duration/driveTime : 0
  const duration=cameraLead+Math.max(1.65,driveTime)
  return {
    duration,turnStart,
    position(t:number,out:Vector3){
      let elapsed=t*driveTime
      for(const leg of legs){
        if(elapsed<leg.duration) return out.lerpVectors(leg.from,leg.end,MathUtils.smoothstep(elapsed,0,leg.duration))
        elapsed-=leg.duration
      }
      return out.copy(homePosition)
    },
  }
}

// Give the camera a head start, then hold its world position while the
// robot finishes the route. The orbit pivot is fixed only once parked.
export const cameraLead=.38
export function returnCamera(from:Vector3, home:Vector3, elapsed:number, duration:number, out:Vector3) {
  const travelTime=Math.min(2.15,duration*.62)
  const progress=MathUtils.smootherstep(elapsed,0,travelTime)
  if(progress===1) out.copy(home)
  else {
    out.lerpVectors(from,home,progress)
    const lift=Math.min(1.65,from.distanceTo(home)*.42)
    out.y+=lift*4*progress*(1-progress)
  }
  return progress
}
