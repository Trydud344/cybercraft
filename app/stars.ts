import { CanvasTexture, RepeatWrapping } from 'three'

// One full turn of sky, sampled by both the camera and the water.
export function makeSky() {
  const canvas = document.createElement('canvas')
  const width = canvas.width = 8192
  const height = canvas.height = width / 4
  const ctx = canvas.getContext('2d')!
  let seed = 41
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'lighter'

  for (let i = 0; i < 9800; i++) {
    // Uniform solid angle avoids a crowded zenith.
    const x = random() * width
    const elevation = Math.asin(random())
    const y = height * (1 - elevation / (Math.PI / 2))
    const bright = random() ** 5
    const radius = 1.65 + random() * 1.1 + 2.45 * bright
    const intensity = .43 + random() * .42 + .65 * bright
    const color = random() < .18 ? '255,250,242' : '244,248,255'

    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1 / Math.max(.18, Math.cos(elevation)), 1)
    // Tight optical core with a faint skirt only for the brightest stars.
    const profile = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 2)
    for (const [stop, weight] of [[0, 1], [.12, .85], [.24, .38], [.4, .055], [.55, .014 * bright], [1, 0]]) {
      profile.addColorStop(stop, `rgba(${color},${Math.min(1, weight * intensity)})`)
    }
    ctx.fillStyle = profile
    ctx.fillRect(-2 * radius, -2 * radius, 4 * radius, 4 * radius)
    ctx.restore()
  }
  const map = new CanvasTexture(canvas)
  map.wrapS = RepeatWrapping
  return map
}
