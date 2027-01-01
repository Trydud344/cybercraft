import { useMemo, useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { Environment } from '@react-three/drei'
import {
  Color,
  DataTexture,
  EquirectangularReflectionMapping,
  FloatType,
  LinearFilter,
  RGBAFormat,
  Vector3,
} from 'three'
import type { solarPosition } from '../solar'

// A broad sky reflection, with a warm horizon and dark water beneath it.
// Direct sunlight is handled separately by the shadow-casting light.
function skyEnvironment(sun: Vector3) {
  const width = 256,
    height = 128
  const pixels = new Float32Array(width * height * 4)
  const zenith = new Color('#8199b5').multiplyScalar(1.05)
  const horizon = new Color('#adb9c6').multiplyScalar(0.92)
  const warm = new Color('#eab98b').multiplyScalar(0.72)
  const water = new Color('#203344').multiplyScalar(0.58)
  const sunlight = new Color('#fff0d4')
  const color = new Color()
  const direction = new Vector3()
  for (let y = 0; y < height; y++) {
    const elevation = ((y + 0.5) / height) * Math.PI - Math.PI / 2
    for (let x = 0; x < width; x++) {
      const angle = ((x + 0.5) / width) * Math.PI * 2 - Math.PI
      direction.set(
        Math.cos(angle) * Math.cos(elevation),
        Math.sin(elevation),
        Math.sin(angle) * Math.cos(elevation),
      )
      const vertical = direction.y
      const horizonMix = Math.exp(-Math.abs(vertical) * 5)
      if (vertical >= 0) {
        color.copy(zenith).lerp(horizon, horizonMix)
        const sunset = Math.pow(Math.max(0, direction.dot(sun)), 4) * horizonMix
        color.lerp(warm, sunset * 0.65)
        // The narrow circumsolar highlight restores a directional reflection on polished metal.
        const alignment = Math.max(0, direction.dot(sun))
        const glow = Math.pow(alignment, 32) * .32 + Math.pow(alignment, 850) * 7
        color.r += sunlight.r * glow
        color.g += sunlight.g * glow
        color.b += sunlight.b * glow
      } else {
        color.copy(water).lerp(horizon, horizonMix * 0.22)
      }
      const i = (y * width + x) * 4
      pixels[i] = color.r
      pixels[i + 1] = color.g
      pixels[i + 2] = color.b
      pixels[i + 3] = 1
    }
  }
  const map = new DataTexture(pixels, width, height, RGBAFormat, FloatType)
  map.mapping = EquirectangularReflectionMapping
  map.minFilter = map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}

export function OutdoorLight({
  position,
  shadowSize,
}: {
  position: ReturnType<typeof solarPosition>
  shadowSize: number
}) {
  const { size } = useThree()
  const az = Math.atan(0.095 * Math.min(size.width / size.height, 1.8))
  const sun = useMemo(
    () =>
      new Vector3(-position.north, position.up, -position.east)
        .applyAxisAngle(new Vector3(0, 1, 0), -az)
        .normalize(),
    [position.north, position.up, position.east, az],
  )
  const map = useMemo(() => skyEnvironment(sun), [sun])
  useEffect(() => () => map.dispose(), [map])
  const low = Math.max(0, Math.min(1, (sun.y - 0.12) / 0.65))
  const lightColor = new Color('#ffcb9c').lerp(new Color('#fff1dc'), low)
  return (
    <>
      <Environment map={map} environmentIntensity={0.92} />
      <directionalLight
        key={shadowSize}
        position={sun.clone().multiplyScalar(8)}
        color={lightColor}
        intensity={1.55 + low * 0.55}
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.00035}
        shadow-normalBias={0.0014}
        shadow-radius={2.2}
        shadow-camera-left={-3.5}
        shadow-camera-right={3.5}
        shadow-camera-top={3.5}
        shadow-camera-bottom={-3.5}
        shadow-camera-near={0.1}
        shadow-camera-far={18}
      />
    </>
  )
}
