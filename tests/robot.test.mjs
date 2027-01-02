import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createJiti } from 'jiti'
import R from '@dimforge/rapier3d-compat'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

const { Simulation, forward } = await createJiti(import.meta.url).import('../app/game/simulation.ts')
await R.init()
const file = await readFile(new URL('../public/arena.glb',import.meta.url))
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(()=>({name:'physicsOnly',loadTexture:async()=>null}))
const {scene} = await loader.parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'')

for (const [index,yaw] of [Math.PI/2,-Math.PI/2,Math.PI,0].entries()) {
  test(`Flower ${index+1} deploys before pickup, rolls pollen in, then folds after retreat`, t=>{
    const sim=new Simulation(scene)
    t.after(()=>sim.world.free())
    const flower=sim.targets[index+2]
    for(let i=0;i<90;i++) sim.tick()
    if(index!==0) sim.inventory.length=0
    const initial=sim.inventory.length
    sim.position.copy(flower.center).addScaledVector(forward(yaw),-.62)
    sim.yaw=sim.aim=yaw
    sim.keys.add('KeyW')
    const down=142*Math.PI/180
    let previous=0, count=initial, rolling=false, wiggled=false, deployed=false
    for(let i=0;i<290;i++){
      sim.tick()
      const angle=sim.mechanisms.FlowerRamp
      if (!deployed) {
        assert.ok(angle>=previous && angle-previous<.11)
        deployed = angle===down
      } else {
        assert.ok(angle<=down && down-angle<=2*Math.PI/180+1e-8)
        assert.ok(Math.abs(angle-previous)<.008)
        if (angle<down-.02) {
          assert.ok(sim.position.distanceTo(flower.center)<.32)
          wiggled=true
        }
      }
      previous=angle
      if(sim.inventory.length>count){
        assert.ok(deployed)
        assert.equal(sim.inventory.length,++count)
        assert.equal(sim.inventory.at(-1).kind,'Pollen')
      }
      const ball=sim.inventory.at(-1)
      if(ball?.transport.fromFork && ball.transport.local.x<-.23 && ball.transport.local.x>-.28) {
        rolling=true
        assert.ok(ball.transport.local.y>.04)
        assert.ok(ball.rotation.angleTo(ball.previousRotation)>.001)
      }
    }
    assert.ok(wiggled)
    assert.equal(previous,down)
    assert.ok(rolling)
    assert.equal(sim.inventory.length,4)
    assert.equal(flower.balls.length,initial)
    sim.keys.clear()
    sim.keys.add('KeyS')
    for(let i=0;i<90;i++){
      sim.tick()
      if(sim.position.distanceTo(flower.center)<.425) assert.equal(sim.mechanisms.FlowerRamp,down)
    }
    assert.equal(sim.mechanisms.FlowerRamp,0)
  })
}

test('Space shoots forward without a reachable hive and the ball returns in bounds',t=>{
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  sim.yaw=sim.aim=Math.PI/2
  const shot=sim.inventory[0]
  sim.trigger=1.8
  for(let i=0;i<150 && shot.held;i++)sim.tick()
  assert.equal(sim.target,undefined)
  assert.equal(sim.inventory.length,1)
  assert.ok(shot.body.linvel().z>2 && shot.body.linvel().y>4)
  for(let i=0;i<100;i++)sim.tick()
  assert.ok(Math.max(Math.abs(shot.position.x),Math.abs(shot.position.z))<1.8)
  assert.ok(shot.position.y<.2)
})

test('pollen refills a vacancy, simultaneous overflow and nectar return to open field',t=>{
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  for(let i=0;i<90;i++)sim.tick()
  const flower=sim.targets[2]
  const pollen=flower.balls.at(-1)
  const overflow=sim.balls.find(b=>b.kind==='Pollen' && !b.flowerPollen && !b.held)
  const nectar=sim.balls.find(b=>b.kind==='Red' && !b.held && b.position.y<.1)
  const escaped=[pollen,overflow,nectar]
  escaped.forEach((b,i)=>b.body.setTranslation({x:2,y:.4,z:i*.3},true))
  sim.tick()
  assert.ok(pollen.position.distanceTo(flower.center.clone().setY(.47))<.001)
  for(const ball of [overflow,nectar]){
    assert.ok(Math.max(Math.abs(ball.position.x),Math.abs(ball.position.z))<=1.54)
    assert.ok(ball.position.distanceTo(sim.position)>.5)
    assert.ok(ball.position.equals(ball.previous))
  }
  for(let i=0;i<120;i++)sim.tick()
  assert.equal(flower.balls.length,4)
  assert.ok(flower.balls.includes(pollen))
})

test('a reachable hive still locks and fires',t=>{
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  for(let i=0;i<120;i++)sim.tick()
  assert.equal(sim.target.name,'Red Hive')
  assert.ok(sim.ready)
  const shot=sim.inventory[0]
  sim.trigger=1.8
  for(let i=0;i<45 && shot.held;i++)sim.tick()
  assert.equal(sim.inventory.length,1)
  assert.ok(shot.body.linvel().z<0)
})

test('cursor aim overrides the hive and lands at the selected floor point',t=>{
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  sim.cursorMode=true
  sim.cursorPoint=sim.position.clone().set(-1.06,.0356,.26)
  sim.trigger=1.8
  const shot=sim.inventory[0]
  for(let i=0;i<150 && shot.held;i++)sim.tick()
  assert.equal(sim.target,undefined)
  assert.ok(!shot.held)
  assert.ok(shot.body.linvel().x<0)
  for(let i=0;i<120 && shot.position.y>.043;i++)sim.tick()
  assert.ok(shot.position.distanceTo(sim.cursorPoint)<.055,JSON.stringify(shot.position))
})

test('cursor aim respects elevated surfaces and rejects unreachable points',t=>{
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  sim.cursorMode=true
  sim.cursorPoint=sim.position.clone().set(-.32,1.42,.32)
  for(let i=0;i<120;i++)sim.tick()
  assert.ok(sim.ready)
  const {flightPoint}=createJiti(import.meta.url)('../app/game/cursorAim.ts')
  const end=flightPoint(sim.plan,1,1/60,sim.position.clone())
  assert.ok(end.distanceTo(sim.cursorPoint)<.001)
  sim.cursorPoint.set(-.38,.036,1.7)
  sim.keys.add('Space')
  for(let i=0;i<80;i++)sim.tick()
  assert.equal(sim.plan,undefined)
  assert.equal(sim.inventory.length,2)
  assert.ok(Math.abs(sim.aim-sim.yaw)<=70*Math.PI/180)
  sim.cursorPoint=undefined
  sim.tick()
  assert.equal(sim.ready,false)
})

test('return trip drives around the supports, parks and preserves inventory', t=>{
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  sim.position.set(.66,0,-1.23)
  sim.yaw=sim.aim=4*Math.PI+.2
  const inventory=sim.inventory.map(b=>b.kind)
  sim.keys.add('KeyW')
  sim.beginReturn()
  const trip=sim.returning
  let distance=0, turn=0
  while(trip.elapsed<trip.route.duration){
    sim.tick()
    const travel=sim.position.distanceTo(sim.previousPosition)
    assert.ok(travel<.023)
    distance+=travel
    turn+=Math.abs(sim.yaw-sim.previousYaw)
    const extent=.226*(Math.abs(Math.cos(sim.yaw))+Math.abs(Math.sin(sim.yaw)))
    assert.ok(Math.abs(Math.abs(sim.position.x)-.55)>=extent+.08 ||
      Math.abs(Math.abs(sim.position.z)-.39)>=extent+.11)
  }
  assert.ok(distance>2.75)
  assert.ok(turn<Math.PI)
  assert.ok(Math.cos(sim.yaw)<-.99999)
  assert.deepEqual(sim.position.toArray(),[-.38,0,1.31])
  assert.deepEqual(sim.inventory.map(b=>b.kind),inventory)
  sim.preparePlay()
  assert.equal(sim.yaw,-Math.PI/2)
  assert.equal(sim.keys.size,0)
})

test('home routes from both sides of the field and all four flower docks avoid posts',()=>{
  const {homeRoute,homePosition,shortestTurn}=createJiti(import.meta.url)('../app/game/homeRoute.ts')
  const flowers=[[.594,1.728],[-.594,-1.728],[1.728,-.594],[-1.728,.594]].map(([x,z])=>homePosition.clone().set(x,0,z))
  const starts=flowers.map(c=>c.clone().clampScalar(-1.419,1.419))
  for(const x of [-1.4,1.4]) for(const z of [-1.35,1.35]) starts.push(homePosition.clone().set(x,0,z))
  for(const start of starts){
    const route=homeRoute(start,flowers)
    const p=start.clone()
    assert.ok(route.position(0,p).distanceTo(start)<1e-6)
    for(let i=1;i<=240;i++){
      const before=p.clone()
      route.position(i/240,p)
      assert.ok(before.distanceTo(p)<.04)
      for(const c of flowers) assert.ok(p.distanceTo(c)>.295)
    }
    assert.ok(p.distanceTo(homePosition)<1e-6)
  }
  assert.ok(Math.abs(shortestTurn(Math.PI-.1,-Math.PI+.1)-.2)<1e-6)
})

test('camera gets ahead, holds its viewpoint and watches the robot park',t=>{
  const {returnCamera,homePosition,cameraLead}=createJiti(import.meta.url)('../app/game/homeRoute.ts')
  const sim=new Simulation(scene)
  t.after(()=>sim.world.free())
  const start=sim.position.set(1.12,0,-1.2).clone()
  const from=start.clone().setY(1.55)
  const home=homePosition.clone().add(start.clone().set(.8,.6,.9))
  const eye=from.clone()
  sim.beginReturn()
  const trip=sim.returning
  let early=false, watching=false
  while(trip.elapsed<trip.route.duration) {
    sim.tick()
    const progress=returnCamera(from,home,trip.elapsed,trip.route.duration,eye)
    if(trip.elapsed<cameraLead) {
      assert.ok(sim.position.equals(start))
      early ||= eye.distanceTo(from)>.01
    }
    if(progress===1) {
      assert.ok(eye.equals(home))
      watching ||= sim.position.distanceTo(homePosition)>.2
    }
  }
  assert.ok(early && watching)
  assert.ok(sim.position.distanceTo(homePosition)<1e-6)
})
