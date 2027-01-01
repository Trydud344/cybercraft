import {
  BufferAttribute,
  Color,
  DataTexture,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  LinearMipmapLinearFilter,
  Vector3,
} from 'three'

// A repeating macro texture with fine foam pores, abrasion and tile joins.
// Generated locally so the arena adds no texture downloads.
function surfaceTexture(type: 'foam' | 'metal' | 'rubber' | 'ball', height: boolean) {
  const size = 512
  const data = new Uint8Array(size * size * 4)
  let seed = 93751
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const grain = Array.from({ length: size }, () => random())
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = random(),
        b = random()
      let value = 0
      if (type === 'foam') {
        const edge = Math.min(x, y, size - 1 - x, size - 1 - y)
        const seam = Math.min(1, edge / 2.4)
        const patch = Math.sin(x * 0.027 + y * 0.016) * Math.cos(y * 0.038 - x * 0.01)
        value = height
          ? (0.32 + 0.55 * a) * seam
          : (0.78 + a * 0.13 + patch * 0.08 - (a < 0.04 ? 0.28 : 0)) * (0.48 + 0.52 * seam)
        const scuff =
          Math.exp(-Math.pow((x - y * 0.42 - 145) / 5, 2)) * Math.exp(-Math.pow((y - 280) / 100, 2))
        if (!height) value -= scuff * 0.12
      } else if (type === 'metal') {
        value = height ? 0.45 + grain[y] * 0.14 + a * 0.07 : 0.82 + grain[y] * 0.15 - (b < 0.012 ? 0.22 : 0)
      } else if (type === 'ball') {
        value = height ? 0.25 + 0.65 * a : 0.82 + 0.18 * a
      } else {
        value = height ? 0.2 + 0.65 * a : 0.67 + 0.28 * a
      }
      const i = (y * size + x) * 4
      data[i] = data[i + 1] = data[i + 2] = Math.round(value * 255)
      data[i + 3] = 255
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.anisotropy = 8
  if (!height) texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

const textures = new Map<string, DataTexture>()
function texture(type: Parameters<typeof surfaceTexture>[0], height = false) {
  const key = type + height
  if (!textures.has(key)) textures.set(key, surfaceTexture(type, height))
  return textures.get(key)!
}

export function ballFinish() {
  return new MeshStandardMaterial({
    roughness: 0.72,
    metalness: 0,
    map: texture('ball'),
    bumpMap: texture('ball', true),
    bumpScale: 0.0009,
    envMapIntensity: 0.8,
  })
}

export function finishMesh(mesh: Mesh, field: boolean) {
  const source = mesh.material as MeshStandardMaterial
  // Each exported CAD group corresponds to one original color and finish.
  const c = source.color
  const max = Math.max(c.r, c.g, c.b),
    min = Math.min(c.r, c.g, c.b)
  const neutral = max - min < 0.1
  const floor = field && mesh.name === 'field_20'
  const markings = field && ['field_21', 'field_22', 'field_19'].includes(mesh.name)
  const rubber = !field && (max < 0.085 || mesh.name.startsWith('roller') || mesh.name.startsWith('feed'))
  const black = neutral && max < 0.13
  const aluminum = neutral && !black && !floor && !markings
  const anodized = !field && !neutral && c.b > c.r * 2 && c.b > c.g * 1.35
  const paintedMetal =
    field && !floor && !markings && !black && !neutral && mesh.name.match(/^(red_0|blue_16)$/)
  const metal = aluminum || anodized || paintedMetal || (field && black)
  const material = new MeshPhysicalMaterial({
    color: c.clone(),
    metalness: metal ? 0.76 : 0,
    roughness: metal ? 0.35 : 0.64,
    envMapIntensity: metal ? 0.9 : 0.8,
    side: source.side,
  })
  if (source.transparent) {
    material.color.set('#b8c5cc')
    material.transparent = true
    material.opacity = 0.15
    material.depthWrite = false
    material.roughness = 0.12
    material.metalness = 0.08
    material.clearcoat = 0.23
    material.clearcoatRoughness = 0.08
    material.envMapIntensity = 1.15
    mesh.material = material
    return
  }
  if (floor) {
    material.color.set('#34383c')
    material.roughness = 0.96
    material.envMapIntensity = 0.7
  } else if (aluminum) {
    material.color.lerp(new Color('#8c9399'), 0.7)
    material.color.multiplyScalar(0.63)
    material.roughness = 0.43
  } else if (rubber) {
    material.color.set('#25282c').multiplyScalar(0.65 + max * 2)
    material.roughness = 0.88
    material.metalness = 0
  } else if (anodized) {
    material.color.set('#244b9e')
    material.roughness = 0.3
    material.clearcoat = 0.14
  } else if (paintedMetal) {
    material.color.multiplyScalar(0.63)
    material.clearcoat = 0.22
    material.roughness = 0.46
  } else if (!markings) {
    material.roughness = 0.54
    material.clearcoat = 0.12
  }
  const type = floor ? 'foam' : metal ? 'metal' : 'rubber'
  if (!markings) {
    material.map = texture(type)
    material.bumpMap = texture(type, true)
    material.bumpScale = floor ? 0.0007 : metal ? 0.00012 : 0.00035
    const geometry = mesh.geometry
    if (!geometry.attributes.uv) {
      const position = geometry.attributes.position,
        normal = geometry.attributes.normal
      const uv = new Float32Array(position.count * 2)
      const p = new Vector3(),
        n = new Vector3()
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
        n.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld)
        const scale = floor ? 1 / 0.596 : metal ? 22 : 14
        if (floor || Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z))) {
          uv[i * 2] = (p.x + (floor ? 1.788 : 0)) * scale
          uv[i * 2 + 1] = (p.z + (floor ? 1.788 : 0)) * scale
        } else if (Math.abs(n.x) > Math.abs(n.z)) {
          uv[i * 2] = p.z * scale
          uv[i * 2 + 1] = p.y * scale
        } else {
          uv[i * 2] = p.x * scale
          uv[i * 2 + 1] = p.y * scale
        }
      }
      geometry.setAttribute('uv', new BufferAttribute(uv, 2))
    }
  }
  mesh.material = material
}
