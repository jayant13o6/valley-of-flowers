// Shared world logic: terrain height (mirrored in GLSL), chunks, species, global state.
export const CHUNK = 16
export const RAD = 2 // 5x5 chunks live => 25 * 38 = 950 flowers
export const PER_CHUNK = 38
export const MAX_PONDS = 25

export const SPECIES = [
  { key: 'rose', name: 'Rose', biome: 'Rose garden', day: '#c8102e', night: '#ff2a6d' },
  { key: 'peony', name: 'Peony', biome: 'Peony grove', day: '#f6a9c4', night: '#ff9ef0' },
  { key: 'tulip', name: 'Tulip', biome: 'Tulip field', day: '#ef4a2a', night: '#ffb02e' },
  { key: 'ranunculus', name: 'Ranunculus', biome: 'Ranunculus bank', day: '#ff8a70', night: '#ff6040' },
  { key: 'marigold', name: 'Marigold', biome: 'Marigold meadow', day: '#ff9500', night: '#ffd400' },
  { key: 'lotus', name: 'Lotus', biome: 'Lotus pond', day: '#ff7fb0', night: '#8a6bff' },
  { key: 'lavender', name: 'Lavender', biome: 'Lavender rows', day: '#8a6fd1', night: '#5f8dff' },
  { key: 'mogra', name: 'Mogra', biome: 'Mogra bushes', day: '#f4f4ec', night: '#c4fff2' },
  { key: 'chrysanthemum', name: 'Chrysanthemum', biome: 'Chrysanthemum hill', day: '#c2408f', night: '#46fff0' },
]
export const LOTUS = 5

// Global mutable state shared by scene components and UI
export const S = {
  mode: 'reel', // 'reel' | 'explore'
  reelT: +(new URLSearchParams(location.search).get('t') || 0),
  tod: 16.9,
  live: true,
  manualTod: 12,
  night: 0,
  grow: 0,
  userMoved: false,
  cam: { x: 0, z: 0, yaw: 0 },
  windowCenter: [0, 0],
  ponds: [], // {x,z,r,level}
  drifts: [], // live drifts in window
  found: new Set(),
  input: { f: 0, b: 0, l: 0, r: 0 },
  replayId: 0,
}

export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function baseHeight(x, z) {
  let h = 0
  h += 2.2 * Math.sin(x * 0.031 + 0.7) * Math.cos(z * 0.027 - 0.4)
  h += 1.1 * Math.sin(x * 0.067 + z * 0.043 + 1.9)
  h += 0.45 * Math.sin(x * 0.13 - z * 0.11 + 0.3) * Math.cos(z * 0.15 + x * 0.05)
  h += 9.0 * (1.0 - Math.exp(-(x * x + z * z) / 3600))
  return h
}

export function terrainHeight(x, z) {
  let h = baseHeight(x, z)
  for (const p of S.ponds) {
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < p.r) {
      const k = 1 - smooth(p.r * 0.55, p.r, d)
      h = h + (p.level - 0.6 - h) * k
    }
  }
  return h
}

// walking height: on water you float on its surface
export function groundHeight(x, z) {
  let h = terrainHeight(x, z)
  for (const p of S.ponds) if (Math.hypot(x - p.x, z - p.z) < p.r) h = Math.max(h, p.level)
  return h
}

function hash2(x, z) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return (h ^ (h >>> 16)) >>> 0
}
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const cache = new Map()
export function chunkInfo(cx, cz) {
  const k = cx + ',' + cz
  if (cache.has(k)) return cache.get(k)
  const R = rng(hash2(cx, cz) + 9137)
  const valley = Math.abs(cx) <= 2 && Math.abs(cz) <= 2
  let primary = valley ? -1 : Math.floor(R() * 9)
  let secondary = valley ? -1 : (primary + 1 + Math.floor(R() * 8)) % 9
  const x0 = cx * CHUNK - CHUNK / 2, z0 = cz * CHUNK - CHUNK / 2
  const drifts = []
  let pond = null
  const nD = 3
  for (let i = 0; i < nD; i++) {
    let sp = valley ? Math.floor(R() * 9) : i < 2 ? primary : secondary
    if (sp === LOTUS && (pond || (valley && ((Math.abs(cx) <= 1 && Math.abs(cz) <= 1) || (cx + cz) % 2 !== 0)))) sp = (LOTUS + 1 + i) % 9
    const isLotus = sp === LOTUS
    const margin = isLotus ? 5.5 : 2.5
    const d = {
      x: x0 + margin + R() * (CHUNK - margin * 2),
      z: z0 + margin + R() * (CHUNK - margin * 2),
      r: isLotus ? 2.6 : 1.8 + R() * 2.2,
      sp,
    }
    if (isLotus) {
      const pr = 5
      let level = Infinity
      for (let a = 0; a < 20; a++) {
        const t = (a / 20) * Math.PI * 2
        level = Math.min(level, baseHeight(d.x + Math.cos(t) * pr, d.z + Math.sin(t) * pr))
      }
      pond = { x: d.x, z: d.z, r: pr, level: level - 0.05 }
    }
    drifts.push(d)
  }
  // flower positions
  const flowers = []
  for (let i = 0; i < PER_CHUNK; i++) {
    const d = drifts[i % nD]
    const a = R() * Math.PI * 2
    const rr = Math.sqrt(R()) * d.r
    flowers.push({
      sp: d.sp,
      x: d.x + Math.cos(a) * rr,
      z: d.z + Math.sin(a) * rr,
      rot: R() * Math.PI * 2,
      scale: 0.85 + R() * 0.45,
      seed: R(),
      bright: 0.82 + R() * 0.3,
      tilt: (R() - 0.5) * 0.25,
    })
  }
  const info = { cx, cz, valley, primary, secondary, drifts, pond, flowers }
  info.biome = valley ? 'The valley' : SPECIES[primary].biome
  if (pond && !valley && primary === LOTUS) info.biome = 'Lotus pond'
  cache.set(k, info)
  return info
}

export const chunkOf = (x, z) => [Math.floor(x / CHUNK + 0.5), Math.floor(z / CHUNK + 0.5)]

export function localHours() {
  const d = new Date()
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600
}

export function phaseName(tod) {
  const e = sunElev(tod)
  if (e > 0.32) return tod < 12 ? 'Morning' : 'Afternoon'
  if (e > 0.1) return tod < 12 ? 'Morning light' : 'Golden hour'
  if (e > -0.04) return tod < 12 ? 'Sunrise' : 'Sunset'
  if (e > -0.14) return tod < 12 ? 'Dawn' : 'Dusk'
  return 'Blue night'
}

export function sunElev(tod) {
  return Math.sin(((tod - 6) / 12) * Math.PI) * 0.9
}
