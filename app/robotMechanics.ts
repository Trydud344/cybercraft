import { Box3, BufferGeometry, Group, Mesh, Quaternion, Vector3 } from 'three'
import type { RobotPose } from './robotRig'

const X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1)
const mm = (x:number,y:number,z:number) => new Vector3(x,y,z).multiplyScalar(.001)

// The export batches disconnected solids by finish. Weld position seams for
// discovery only, retaining the original UVs, hard edges and single draw call.
function components(g:BufferGeometry) {
  const pos = g.attributes.position
  const parent = new Int32Array(pos.count)
  const seen = new Map<string,number>()
  function find(i:number):number {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let i=0;i<pos.count;i++) {
    const key = [pos.getX(i),pos.getY(i),pos.getZ(i)].join(',')
    parent[i] = seen.get(key) ?? i
    seen.set(key,i)
  }
  const index = g.index!.array
  for (let i=0;i<index.length;i+=3) {
    const a = find(index[i])
    parent[find(index[i+1])] = parent[find(index[i+2])] = a
  }
  const groups = new Map<number,number[]>()
  for (let i=0;i<pos.count;i++) {
    const key = find(i)
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key)!.push(i)
  }
  return groups.values()
}

export function linkMechanics(model:Group) {
  const buffers:BufferGeometry[] = []
  const actions:((p:RobotPose)=>void)[] = []
  const point = new Vector3(), q = new Quaternion()
  function edit(mesh:Mesh) {
    const original = mesh.geometry
    const g = mesh.geometry = original.clone()
    buffers.push(g)
    const {position,normal} = g.attributes
    function transform(i:number, pivot:Vector3, rotation:Quaternion, shift?:Vector3) {
      point.fromBufferAttribute(original.attributes.position,i).sub(pivot).applyQuaternion(rotation).add(pivot)
      if (shift) point.add(shift)
      position.setXYZ(i,point.x,point.y,point.z)
      point.fromBufferAttribute(original.attributes.normal,i).applyQuaternion(rotation)
      normal.setXYZ(i,point.x,point.y,point.z)
    }
    function spin(ids:number[],center:Vector3,axis:Vector3,angle:(p:RobotPose)=>number) {
      let last = 0
      actions.push(p=>{
        const a = angle(p)
        if (a===last) return
        last = a
        q.setFromAxisAngle(axis,a)
        for (const i of ids) transform(i,center,q)
        position.needsUpdate = normal.needsUpdate = true
      })
    }
    return {position,normal,transform,spin,groups:components(g)}
  }
  const cables = model.getObjectByName('TurretCables') as Mesh
  const wire = edit(cables)
  cables.frustumCulled = false
  // Each wire has a fixed run below the post, a free loop and a rigid
  // run along the turret. Measure the arch in its own vertical plane.
  for (const ids of wire.groups) {
    const pos = wire.position
    const left = ids.some(i=>pos.getX(i)<-.12)
    const pivot = model.getObjectByName(left?'Turret_L':'Turret_R')!.position
    const post = new Vector3(), end = new Vector3()
    let a=0,b=0
    for (const i of ids) {
      point.fromBufferAttribute(pos,i)
      if (point.y<.264 || point.y>.295 || point.z<-.031) continue
      if (point.z>0) { post.add(point); a++ }
      else { end.add(point); b++ }
    }
    if (!a || !b) continue
    post.divideScalar(a).setY(.264)
    end.divideScalar(b).setY(.277)
    // Fit a centerline to the authored crown, then transport its cross
    // sections along a 165 mm loop sampled by arc length. Vertical end
    // tangents keep both plugs seated as the span changes.
    const tip = end.clone(), samples=64
    const curve=Array.from({length:samples+1},()=>new Vector3())
    const lengths=new Float64Array(samples+1)
    function bend(height:number) {
      for(let j=0;j<=samples;j++){
        const t=j/samples
        curve[j].lerpVectors(post,tip,t*t*(3-2*t))
        curve[j].y+=4*height*t*(1-t)
        if(j)lengths[j]=lengths[j-1]+curve[j].distanceTo(curve[j-1])
      }
      return lengths[samples]
    }
    const total=bend(.080)
    const span = end.clone().sub(post).setY(0)
    const rigid:number[] = []
    const arch:{i:number,d:number,from:Vector3,tangent:Vector3}[] = []
    const segment=new Vector3(), relative=new Vector3(), closest=new Vector3()
    for (const i of ids) {
      point.fromBufferAttribute(pos,i)
      if (point.y<.26) continue
      const u = relative.copy(point).sub(post).dot(span)/span.lengthSq()
      if (point.z<-.031 || (u>.5 && point.y<end.y)) { rigid.push(i); continue }
      if (point.y<post.y) continue
      let min=Infinity, d=0
      const from=new Vector3(), tangent=new Vector3()
      for(let j=1;j<=samples;j++){
        segment.subVectors(curve[j],curve[j-1])
        const t=Math.max(0,Math.min(1,relative.subVectors(point,curve[j-1]).dot(segment)/segment.lengthSq()))
        closest.copy(curve[j-1]).addScaledVector(segment,t)
        const dist=closest.distanceToSquared(point)
        if(dist>=min) continue
        min=dist
        d=(lengths[j-1]+segment.length()*t)/total
        from.copy(closest)
        tangent.copy(segment).normalize()
      }
      arch.push({i,d,from,tangent})
    }
    const shift = new Vector3(), twist=new Quaternion()
    let last = NaN
    actions.push(p=>{
      const yaw = p.Turret_L ?? 0
      if (yaw===last) return
      last = yaw
      q.setFromAxisAngle(Y,yaw)
      for (const i of rigid) wire.transform(i,pivot,q)
      tip.copy(end).sub(pivot).applyQuaternion(q).add(pivot)
      let low=0, high=.09
      for(let j=0;j<13;j++){
        const h=(low+high)*.5
        if(bend(h)>.165) high=h
        else low=h
      }
      for(const {i,d,from,tangent} of arch){
        const distance=d*lengths[samples]
        let j=1
        while(j<samples && lengths[j]<distance) j++
        const t=(distance-lengths[j-1])/(lengths[j]-lengths[j-1])
        shift.lerpVectors(curve[j-1],curve[j],t).sub(from)
        segment.subVectors(curve[j],curve[j-1]).normalize()
        q.setFromUnitVectors(tangent,segment)
        q.premultiply(twist.setFromAxisAngle(segment,-yaw*d))
        wire.transform(i,from,q,shift)
      }
      wire.position.needsUpdate = wire.normal.needsUpdate = true
    })
  }
  const chassis = model.getObjectByName('Chassis')!
  const finishes = ['Aluminium_Satin','Print_Blue','Steel_Polished','Plastic_Black','Print_Navy']
  for (const mesh of chassis.children) {
    if (!(mesh instanceof Mesh) || !finishes.includes(mesh.material.name)) continue
    const {position,spin,groups} = edit(mesh)
    for (const ids of groups) {
      const box = new Box3()
      for (const i of ids) box.expandByPoint(point.fromBufferAttribute(position,i))
      const center = box.getCenter(new Vector3())
      const near = (x:number,y:number,z:number) => center.distanceTo(mm(x,y,z))<.001
      const size = box.getSize(new Vector3())
      if (near(68.54,185.85,196.11) || near(103.52,185.85,196.04))
        spin(ids,mm(0,185.85,196.11),X,p=>-88/48*(p.FlowerRamp??0))
      if (near(-132.81,174.99,198.91))
        spin(ids,center,X,p=>-2*(p.BallShutter??0))
      if (near(-190.73,128.85,148.74))
        spin(ids,center,new Vector3(0,-.233,.972).normalize(),p=>p.IntakeRoller??0)
      if (near(168.95,174.26,41.75))
        spin(ids,center,new Vector3(0,.573,.82).normalize(),p=>-(p.FeedRoller_Front??0))
      if (mesh.material.name==='Steel_Polished') {
        const front = center.z>0, left = center.x<0
        if (Math.abs(Math.abs(center.z)-.1543)<.001 && Math.abs(center.y-.0523)<.001 && size.x>.024)
          spin(ids,mm(left?-156:156,52.3,0),Z,p=>(left===front?1:-1)*(p[front?left?'Wheel_FL':'Wheel_FR':left?'Wheel_RL':'Wheel_RR']??0))
        if (Math.abs(center.y-.2323)<.0003 && size.y>.009 && size.y<.011)
          spin(ids,mm(left?-95.35:101.05,0,-68.6),Y,p=>(p.Turret_L??0)*.5)
      }
      if (mesh.material.name==='Plastic_Black') {
        if (box.min.y>.004 && box.max.y<.037 && Math.abs(center.z+.1203)<.017 && center.x<-.099 && center.x>-.117)
          spin(ids,mm(0,20.84,-120.3),X,p=>((p.Wheel_FL??0)+(p.Wheel_RL??0))*.0523/.032)
        if (box.min.y>.004 && box.max.y<.037 && Math.abs(center.x-.1067)<.017 && center.z<-.11 && center.z>-.128)
          spin(ids,mm(106.7,20.84,0),Z,p=>((p.Wheel_FR??0)-(p.Wheel_RR??0))*.0523/.032)
      }
    }
  }
  for (const name of ['Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR'] as const) {
    const wheel = model.getObjectByName(name)!
    const tire = wheel.children.find(m=>m instanceof Mesh && m.material.name==='Rubber_Black') as Mesh
    const {position,spin,groups} = edit(tire)
    const hand = name==='Wheel_FL'||name==='Wheel_RR' ? -1 : 1
    for (const ids of groups) {
      const box = new Box3()
      for (const i of ids) box.expandByPoint(point.fromBufferAttribute(position,i))
      const center = box.getCenter(new Vector3())
      const axis = new Vector3(hand,-center.z/.0434,center.y/.0434).normalize()
      // Only a roller passing through the ground contact patch is driven.
      const phase = Math.atan2(center.z,center.y)
      let previous=0, previousLateral=0, roll=0
      spin(ids,center,axis,p=>{
        const angle=p[name]??0
        const lateral=((p.Wheel_FR??0)-(p.Wheel_FL??0)+(p.Wheel_RL??0)-(p.Wheel_RR??0))*.25
        const contact = Math.max(0, -Math.cos(phase+(previous+angle)/2))
        roll += (lateral-previousLateral)*.0523/.009*Math.SQRT2*contact**32
        previous = angle
        previousLateral = lateral
        return roll
      })
    }
  }
  return {
    update(p:RobotPose){ for (const action of actions) action(p) },
    dispose(){ for (const g of buffers) g.dispose() },
  }
}
