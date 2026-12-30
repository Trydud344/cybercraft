// Scale is relative to the original canvas DPR. Keep the 2D interface native.
export const profiles = [
  {scale:60,  waves:8,  reflection:448, shadow:512,  ao:6,  temporal:5, bloom:4},
  {scale:70,  waves:10, reflection:560, shadow:512,  ao:6,  temporal:5, bloom:5},
  {scale:80,  waves:12, reflection:672, shadow:768,  ao:9,  temporal:5, bloom:6},
  {scale:90,  waves:15, reflection:784, shadow:1024, ao:12, temporal:7, bloom:7},
  {scale:100, waves:17, reflection:896, shadow:1024, ao:12, temporal:9, bloom:8},
] as const

export type Graphics = typeof profiles[number]

type Hardware = {
  cores?:number
  memory?:number
  textureSize:number
  pixels:number
}

// Browser hardware hints can be rounded or absent. They only seed the first
// frame. Actual frame pacing determines the sustained quality.
export function startingLevel({cores,memory,textureSize,pixels}:Hardware) {
  if (cores <= 2 || memory <= 2 || textureSize <= 4096) return 0
  if (cores <= 4 || memory <= 4 || textureSize <= 8192) return pixels > 2e6 ? 1 : 2
  if (pixels > 6e6) return 1
  if (pixels > 3e6 || !cores) return 3
  return 4
}

export function createFrameMonitor(){
  let elapsed = 0, frames = 0, slow = 0, fast = 0
  let warmup = 1.5
  let recovery = 6

  function reset(){
    elapsed = frames = slow = fast = 0
    warmup = 1.5
  }

  return {
    reset,
    sample(seconds:number, level:number) {
      if (seconds <= 0) return level
      if (warmup > 0) {
        warmup -= seconds
        return level
      }
      // A single main-thread stall should not decide a full measurement window.
      elapsed += Math.min(seconds,.1)
      frames++
      if (elapsed < 1) return level
      const fps = frames/elapsed
      frames = elapsed = 0
      slow = fps < 46 ? slow+1 : 0
      fast = fps >= 56 ? fast+1 : 0

      if (level > 0 && (slow >= 2 || fps < 30)) {
        reset()
        recovery = 12
        return Math.max(0,level-(fps < 30 ? 2 : 1))
      }
      if (level < profiles.length-1 && fast >= recovery) {
        reset()
        recovery = 6
        return level+1
      }
      return level
    }
  }
}
