import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFrameMonitor, profiles, startingLevel } from '../app/graphics.ts'

test('startup uses hardware and display load, including missing estimates',()=>{
  const hardware = {cores:8,memory:8,textureSize:16384,pixels:1920*1080}
  const scale = overrides => profiles[startingLevel({...hardware,...overrides})].scale
  assert.equal(scale({}),100)
  assert.equal(scale({cores:2}),60)
  assert.equal(scale({memory:2}),60)
  assert.equal(scale({textureSize:4096}),60)
  assert.equal(scale({cores:undefined,memory:undefined}),90)
  assert.equal(scale({pixels:3840*2160}),70)
})

function simulate(start){
  let level = start
  const monitor = createFrameMonitor()
  return {
    run(fps,seconds){
      for(let i=0;i<fps*seconds;i++) level = monitor.sample(1/fps,level)
      return profiles[level].scale
    },
    reset:monitor.reset
  }
}

test('sustained load reduces scale quickly and recovery is gradual',()=>{
  const device = simulate(4)
  assert.equal(device.run(40,4),90)
  assert.equal(device.run(20,9),60)
  assert.equal(device.run(60,8),60)
  assert.equal(device.run(60,7),70)
  assert.equal(device.run(60,35),100)
  assert.equal(device.run(120,12),100)
})

test('ignores startup, isolated stalls and incomplete windows after a reset',()=>{
  const device = simulate(2)
  assert.equal(device.run(10,1),80)
  assert.equal(device.run(50,5),80)
  assert.equal(device.run(1,1),80)
  assert.equal(device.run(50,6),80)
  device.run(40,1)
  device.reset()
  assert.equal(device.run(40,2),80)
})
